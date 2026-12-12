// Serves `levels` and the station list for the api.openwaters.io gateway, bound
// to it as WATER_LEVELS: answers from Cloudflare's cache when it can, otherwise
// reads D1 and the store's files on R2 itself, and when those don't answer
// serves the last good copy of levels, marked stale (README.md).

import { CATALOG_MAX_AGE_MS, type Catalog } from "../../src/api/catalog.ts";
import { apiHandler } from "../../src/api/handler.ts";
import { parseInstant, STEPS, WINDOW_MS } from "../../src/api/levels.ts";
import { parseStations, stationsKey } from "../../src/api/stations.ts";
import { type Bucket, type D1, loadCatalog, storeData, type VersionedCatalog } from "./store.ts";

export interface Env {
  /** D1 `stillwell-live`: the poller's last 8 days (workers/live/schema.sql). */
  LIVE: D1;
  /** R2 `stillwell`, the store. */
  STORE: Bucket;
}

interface Context {
  waitUntil(promise: Promise<unknown>): void;
}

interface Cache {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, response: Response): Promise<void>;
  delete(key: Request): Promise<boolean>;
}

const MINUTE = 60_000;
const PARAMS = ["datum", "end", "include", "includeBad", "official", "start", "step", "units"];
const LEVELS = /^\/water-levels\/stations\/[^/]+\/[^/]+\/levels$/;
const STATIONS = "/water-levels/stations";
/** How long the last good copy of a range is kept for when the levels can't be read. */
const LAST_GOOD_S = 86_400;
/** When a cached copy expires, in epoch milliseconds, stored with it. */
const EXPIRES = "X-Levels-Expires";
/** The version of stations.parquet used for a cached answer. */
const CATALOG = "X-Levels-Catalog";
/** How often an isolate reads the station list again, and how soon after a failed read. */
const RELOAD_MS = 10 * MINUTE;
const RETRY_MS = 30_000;

/** This isolate's station list, when its read began, and when to read it again. */
const stations: {
  catalog: VersionedCatalog | null;
  read: number;
  next: number;
  loading: Promise<void> | null;
} = {
  catalog: null,
  read: 0,
  next: 0,
  loading: null,
};

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD")
      return json(405, { message: "Only GET is served" });
    const url = new URL(request.url);
    const list = url.pathname === STATIONS;
    if (!list && !LEVELS.test(url.pathname)) return json(404, { message: "Not found" });

    let canonical: string;
    let lastParams = "";
    if (list) {
      // Judged here as the handler would, so the key is made from what it would read and a refusal never meets the cache.
      const parsed = parseStations(url.searchParams);
      if ("errors" in parsed)
        return json(400, { message: parsed.errors[0]!.message, errors: parsed.errors });
      canonical = stationsKey(parsed.query);
    } else ({ canonical, last: lastParams } = normalize(url.searchParams, Date.now()));
    const cache = (globalThis as unknown as { caches: { default: Cache } }).caches.default;
    const key = new Request(`${url.origin}${url.pathname}?${canonical}`);
    // A cache hit must still start a due reload. Hold this request to the same
    // version through cache lookup, conversion and cache write.
    // Remember the version separately from any one query. During an R2 outage
    // a cold isolate can find different versions under different datum keys.
    const versionKey = new Request(`${url.origin}${STATIONS}?catalog-version`);
    const catalog = await catalogFor(env, ctx, cache, versionKey);
    let version = catalog?.etag;
    if (!version) {
      const saved = await cache.match(versionKey);
      if (saved && Number(saved.headers.get(EXPIRES)) > Date.now())
        version = saved.headers.get(CATALOG) ?? undefined;
      version ??= stations.catalog?.etag;
    }
    const cached = async (key: Request) => {
      if (!version) return;
      const hit = await cache.match(key);
      return hit?.headers.get(CATALOG) === version ? hit : undefined;
    };
    const hit = await cached(key);
    // Rebuilt, not passed on: the zone's Browser Cache TTL raises a cached
    // response's max-age to 4 hours, and may keep it that long, so a copy
    // past its own expiry, or without one, is a miss, and a hit tells the
    // client only the time it has left.
    const left = hit && Math.ceil((Number(hit.headers.get(EXPIRES)) - Date.now()) / 1000);
    if (hit && left && left > 0)
      return new Response(hit.body, { headers: headers(`public, max-age=${left}`) });

    const lastKey = new Request(`${url.origin}${url.pathname}?${lastParams}&last-good`);
    const answer = catalog && (await ask(`${url.pathname}?${canonical}`, env, catalog));
    if (catalog && answer) {
      const reply = respond(answer.status, answer.body, answer.cacheControl);
      if (answer.status === 200) {
        const kept = reply.clone();
        kept.headers.set(CATALOG, catalog.etag);
        const maxAge = Number(/max-age=(\d+)/.exec(answer.cacheControl)?.[1] ?? 0);
        kept.headers.set(EXPIRES, String(Date.now() + maxAge * 1000));
        ctx.waitUntil(cache.put(key, kept));
        if (!list) {
          const last = respond(200, answer.body, `public, max-age=${LAST_GOOD_S}`);
          last.headers.set(CATALOG, catalog.etag);
          ctx.waitUntil(cache.put(lastKey, last));
        }
      }
      // A station withheld or no longer served is never served from an older copy.
      if (answer.status === 404 || answer.status === 451)
        ctx.waitUntil(Promise.all([cache.delete(key), cache.delete(lastKey)]));
      return reply;
    }

    // No older list serves: one could name a station withheld since, which no request for the list would drop.
    if (list) return json(503, { message: "The station list is unavailable; try again shortly" });
    const last = await cached(lastKey);
    const kept = last && ((await last.json().catch(() => null)) as object | null);
    if (!kept) return json(503, { message: "Levels are unavailable; try again shortly" });
    return json(200, { ...kept, status: "stale" }, "public, max-age=60");
  },
};

/**
 * The handler's answer, when it gave one: a 200, or a 4xx such as an
 * unknown station or a bad parameter. Anything else, such as a 503 for a
 * station list, D1 or R2 that couldn't be read, or an error, is undefined,
 * so the last good copy of levels is served.
 */
async function ask(
  path: string,
  env: Env,
  catalog: Catalog,
): Promise<{ status: number; body: string; cacheControl: string } | undefined> {
  try {
    const handle = apiHandler({ data: storeData(env.LIVE, env.STORE), catalog: () => catalog });
    const answer = await handle("GET", path);
    if (answer.status !== 200 && (answer.status < 400 || answer.status >= 500)) {
      console.error(`levels answered ${answer.status}: ${answer.body}`);
      return undefined;
    }
    return {
      status: answer.status,
      body: answer.body,
      cacheControl: answer.headers["cache-control"] ?? "no-store",
    };
  } catch (error) {
    console.error(`levels failed: ${(error as Error).message}`);
    return undefined;
  }
}

/**
 * The isolate's station list: read from R2 when it has none, and again in
 * the background every 10 minutes. A failed read keeps the last list, and is
 * tried again after 30 seconds, but a list whose read began over
 * `CATALOG_MAX_AGE_MS` ago isn't answered from, so `levels` serves its last
 * good copy and the station list is a 503: `misplaced` drops rows from files that only an earlier list reads,
 * once the new one has been published for longer.
 */
async function catalogFor(
  env: Env,
  ctx: Context,
  cache: Cache,
  versionKey: Request,
): Promise<VersionedCatalog | null> {
  if (Date.now() >= stations.next) {
    const read = Date.now();
    stations.loading ??= loadCatalog(env.STORE, stations.catalog)
      .then(
        (catalog) => {
          Object.assign(stations, { catalog, read, next: Date.now() + RELOAD_MS });
          ctx.waitUntil(
            cache.put(
              versionKey,
              new Response(null, {
                headers: {
                  "Cache-Control": `public, max-age=${CATALOG_MAX_AGE_MS / 1000}`,
                  [CATALOG]: catalog.etag,
                  [EXPIRES]: String(read + CATALOG_MAX_AGE_MS),
                },
              }),
            ),
          );
        },
        (error: Error) => {
          console.error(`station list not read: ${error.message}`);
          stations.next = Date.now() + RETRY_MS;
        },
      )
      .finally(() => (stations.loading = null));
  }
  const fresh = () => Date.now() - stations.read < CATALOG_MAX_AGE_MS;
  if ((!stations.catalog || !fresh()) && stations.loading) await stations.loading;
  else if (stations.loading) ctx.waitUntil(stations.loading);
  return stations.catalog && fresh() ? stations.catalog : null;
}

/** Forgets this isolate's station list, for tests. */
export function resetCatalog(): void {
  Object.assign(stations, { catalog: null, read: 0, next: 0, loading: null });
}

/**
 * The request's parameters in one order, so every client asking for the same
 * thing shares a cache key (`canonical`), and the key of its last good copy
 * (`last`).
 *
 * - A range relative to now becomes the 7 days to now rounded up to the
 *   step, or to the minute at `raw`; its last good copy leaves the range out.
 * - A start and end given together round inward to the step, which keeps the
 *   same step times.
 * - A start alone, as Slackwater asks, rounds down to the step, or to the
 *   minute at `raw`, which adds at most a value before it, unless it would
 *   then start over 7 days back, where moving the start would move its end,
 *   7 days after it, to before now; its last good copy is keyed by how far
 *   back it reaches, rounded the same way, so the next request finds it.
 */
export function normalize(
  params: URLSearchParams,
  now: number,
): { canonical: string; last: string } {
  const out = new URLSearchParams();
  // An empty value is no value, to the handler too.
  for (const name of PARAMS) for (const v of params.getAll(name)) if (v) out.append(name, v);
  const given = out.toString();
  const stepName = out.get("step") ?? "6m";
  const step = Object.hasOwn(STEPS, stepName) ? STEPS[stepName] : undefined;
  if (step === undefined || out.getAll("start").length > 1 || out.getAll("end").length > 1)
    return { canonical: given, last: given };
  const unit = step || MINUTE;
  const start = parse(out.get("start"));
  const end = parse(out.get("end"));
  if (!out.has("start") && !out.has("end")) {
    const to = Math.ceil(now / unit) * unit;
    out.set("start", iso(to - WINDOW_MS));
    out.set("end", iso(to));
    out.sort();
    return { canonical: out.toString(), last: given };
  }
  if (step && start !== null && end !== null) {
    const [from, to] = [Math.ceil(start / step) * step, Math.floor(end / step) * step];
    if (from <= to) {
      out.set("start", iso(from));
      out.set("end", iso(to));
    }
  } else if (start !== null && !out.has("end")) {
    const from = Math.floor(start / unit) * unit;
    if (from >= now - WINDOW_MS) out.set("start", iso(from));
    const back = new URLSearchParams(out);
    back.delete("start");
    back.set("ago", String(Math.round((now - start) / unit) * unit));
    back.sort();
    out.sort();
    return { canonical: out.toString(), last: back.toString() };
  }
  out.sort();
  return { canonical: out.toString(), last: out.toString() };
}

function parse(value: string | null): number | null {
  return value ? parseInstant(value) : null;
}

function iso(time: number): string {
  return new Date(time).toISOString().replace(".000Z", "Z");
}

function json(status: number, body: object, cacheControl = "no-store"): Response {
  return respond(status, JSON.stringify(body), cacheControl);
}

function respond(status: number, body: string, cacheControl: string): Response {
  return new Response(body, { status, headers: headers(cacheControl) });
}

function headers(cacheControl: string): HeadersInit {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": cacheControl,
  };
}
