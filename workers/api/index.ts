// Serves `levels` and the station list for the api.openwaters.io gateway, bound
// to it as WATER_LEVELS: answers from Cloudflare's cache when it can, otherwise
// reads D1 and the store's files on R2 itself, and when those don't answer
// serves the last good copy of levels, marked stale (README.md).

import { CATALOG_MAX_AGE_MS, type Catalog, type CatalogStation } from "../../src/api/catalog.ts";
import { stationsPath } from "../../src/store/paths.ts";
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
}

const MINUTE = 60_000;
const PARAMS = ["datum", "end", "include", "includeBad", "official", "start", "step", "units"];
const LEVELS = /^\/water-levels\/stations\/([^/]+\/[^/]+)\/levels$/;
const STATIONS = "/water-levels/stations";
/** How long the last good copy of a range is kept for when the levels can't be read. */
const LAST_GOOD_S = 86_400;
/** When a cached copy expires, in epoch milliseconds, stored with it. */
const EXPIRES = "X-Levels-Expires";
// Change this when a deploy alone can change conversions for the same station row.
const CONVERSION = "1/";
/** How often an isolate reads the station list again, and how soon after a failed read. */
const RELOAD_MS = 10 * MINUTE;
const RETRY_MS = 30_000;
// Bound each caller's wait separately from the shared reload.
const READ_MS = 3000;
const DRAIN_MS = 10_000;

// A failed D1 lookup can finish the handler while its year read continues.
// A slow D1 lookup can also keep a completed range alive.
const ranges = new Set<Promise<void>>();
async function track<T>(work: Promise<T>): Promise<T> {
  const done = Promise.withResolvers<void>();
  ranges.add(done.promise);
  try {
    return await work;
  } finally {
    ranges.delete(done.promise);
    done.resolve();
  }
}

// A cold cache lookup and a conditional GET can finish in either order.
// Remember a change even when the new list never finishes downloading.
let observed: { etag?: string | null } = {};
function observe(start: typeof observed, etag: string | null) {
  if (observed.etag === etag) return observed;
  // Don't inherit a successful renewal's ten-minute wait when a late
  // reply retires the list. A failed read keeps its shorter retry delay.
  if (stations.catalog && !stations.loading && stations.next > Date.now() + RETRY_MS)
    stations.next = 0;
  stations.catalog = null;
  // Concurrent replies with different ETags can't establish their order.
  // Invalidate both and require another read before answering.
  if (observed !== start) {
    observed = {};
    if (!stations.loading) stations.next = 0;
    return null;
  }
  observed = { etag };
  return observed;
}

/** This isolate's station list, when its read began, and when to read it again. */
const stations: {
  catalog: VersionedCatalog | null;
  read: number;
  next: number;
  loading: Promise<void> | null;
  buffering: boolean;
} = {
  catalog: null,
  read: 0,
  next: 0,
  loading: null,
  buffering: false,
};

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD")
      return json(405, { message: "Only GET is served" });
    const url = new URL(request.url);
    const list = url.pathname === STATIONS;
    const match = LEVELS.exec(url.pathname);
    if (!list && !match) return json(404, { message: "Not found" });
    let id: string | undefined;
    if (match) {
      try {
        id = decodeURIComponent(match[1]!);
      } catch {
        return json(404, { message: "Unknown station" });
      }
    }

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
    const path = url.origin + url.pathname;
    // A key shared with the previous Worker could serve its answer after rollback.
    // Separate publications also keep a late write from evicting a newer answer.
    const keyFor = (etag: string) =>
      new Request(`${path}?${canonical}&catalog=${encodeURIComponent(CONVERSION + etag)}`);

    // A cold hit only needs the current ETag. A shared cache entry cannot tell
    // us which list is current because isolates can finish writes out of order.
    if (env.STORE.head && (!stations.catalog || Date.now() - stations.read >= CATALOG_MAX_AGE_MS)) {
      const start = observed;
      const checked = Date.now();
      // Even after this caller gives up, a late deletion must invalidate
      // other requests that are still waiting on the cache.
      const metadata = env.STORE.head(stationsPath("")).then(
        (object) => observe(start, object?.etag ?? null),
        () => null,
      );
      const version = await within(metadata, 500).catch(() => {
        ctx.waitUntil(metadata);
        return null;
      });
      if (version?.etag && version === observed) {
        const hit = await cached(cache, keyFor(version.etag));
        if (hit && observed === version && Date.now() - checked < CATALOG_MAX_AGE_MS)
          return hit.response;
        discard(hit?.response);
      }
    }
    // A warm hit starts a due reload too. Pin the request to a single catalogue.
    const catalog = await catalogFor(env, ctx);
    if (!catalog)
      return json(503, {
        message: list
          ? "The station list is unavailable; try again shortly"
          : "Levels are unavailable; try again shortly",
      });
    const replaced = () => expired(catalog);
    const retry = () => json(503, { message: "The station list changed. Try again shortly" });
    const key = keyFor(catalog.etag);
    const hit = await cached(cache, key);
    if (replaced()) {
      discard(hit?.response);
      return retry();
    }
    if (hit) return hit.response;

    // A daily publish can update unrelated stations or the list's first and
    // last dates without invalidating a station's last good answer.
    const station = id && catalog.get(id);
    const lastKey =
      station && station.commercial_use && station.levels
        ? new Request(
            `${path}?${lastParams}&last-good=${encodeURIComponent(await stationVersion(station))}`,
          )
        : undefined;
    const answer = await track(ask(`${url.pathname}?${canonical}`, env, catalog));
    if (replaced()) return retry();
    if (answer) {
      const reply = respond(answer.status, answer.body, answer.cacheControl);
      if (answer.status === 200) {
        const kept = reply.clone();
        const maxAge = Number(/max-age=(\d+)/.exec(answer.cacheControl)?.[1] ?? 0);
        kept.headers.set(EXPIRES, String(Date.now() + maxAge * 1000));
        ctx.waitUntil(cache.put(key, kept));
        if (lastKey) {
          const last = respond(200, answer.body, `public, max-age=${LAST_GOOD_S}`);
          last.headers.set(EXPIRES, String(Date.now() + LAST_GOOD_S * 1000));
          ctx.waitUntil(cache.put(lastKey, last));
        }
      }
      return reply;
    }

    if (list) return json(503, { message: "The station list is unavailable; try again shortly" });
    const last = lastKey && (await cached(cache, lastKey));
    if (replaced()) {
      discard(last?.response);
      return retry();
    }
    const kept = last && ((await track(last.response.json()).catch(() => null)) as object | null);
    if (replaced()) return retry();
    const remaining = last ? last.expires - Date.now() : 0;
    if (!kept || remaining <= 0)
      return json(503, { message: "Levels are unavailable; try again shortly" });
    return json(
      200,
      { ...kept, status: "stale" },
      `public, max-age=${Math.min(60, Math.floor(remaining / 1000))}`,
    );
  },
};

function expired(catalog: Catalog) {
  return stations.catalog !== catalog || Date.now() - stations.read >= CATALOG_MAX_AGE_MS;
}

function discard(hit?: Response) {
  if (hit?.body && !hit.body.locked) void hit.body.cancel().catch(() => {});
}

/** A failed cache lookup is a miss. The store may still be able to answer. */
async function cached(cache: Cache, key: Request) {
  try {
    const hit = await cache.match(key);
    // The zone's Browser Cache TTL can raise max-age to 4 hours. Respect the original expiry.
    if (!hit) return;
    const expires = Number(hit.headers.get(EXPIRES));
    const left = Math.ceil((expires - Date.now()) / 1000);
    if (left > 0)
      return {
        expires,
        response: new Response(hit.body, { headers: headers(`public, max-age=${left}`) }),
      };
    discard(hit);
  } catch (error) {
    console.error(`levels cache read failed: ${(error as Error).message}`);
  }
  return undefined;
}

/** Only the list uses first and last, which can change on every compaction. */
async function stationVersion({ first, last, ...fields }: CatalogStation): Promise<string> {
  const row = JSON.stringify(fields, (_, value) =>
    value instanceof Map ? [...value].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) : value,
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(row));
  return CONVERSION + btoa(String.fromCharCode(...new Uint8Array(digest)));
}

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
  let active = true;
  function check() {
    if (!active || expired(catalog)) throw new Error("range no longer active");
  }
  try {
    check();
    const data = storeData(env.LIVE, env.STORE, Date.now, check);
    const handle = apiHandler({
      data: {
        readLevels: (...args) => track(data.readLevels(...args)),
        newest: (...args) => track(data.newest(...args)),
        lastPass: (...args) => track(data.lastPass(...args)),
      },
      catalog: () => catalog,
    });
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
  } finally {
    // A failed D1 lookup can leave the parallel year read awaiting R2.
    active = false;
  }
}

/**
 * Read from R2 on a miss in a cold isolate, then every 10 minutes.
 * A failed check with no evidence of a replacement keeps the list for
 * up to `CATALOG_MAX_AGE_MS` from its
 * last successful read. Later, `misplaced` can drop rows from files that
 * only an older list reads.
 */
async function catalogFor(env: Env, ctx: Context): Promise<VersionedCatalog | null> {
  const now = Date.now();
  if (now >= stations.next && !stations.buffering) {
    const controller = new AbortController();
    let version = observed;
    const reload = async () => {
      const read = Date.now();
      const catalog = await loadCatalog(env.STORE, stations.catalog, {
        signal: controller.signal,
        observed(etag) {
          const current = observe(version, etag);
          if (!current) throw new Error("station list changed during reload");
          version = current;
        },
        async body(readBody) {
          stations.buffering = true;
          try {
            // The old list is already retired. Give its readers time to
            // release their buffers, but don't let a lost request block reloads.
            if (ranges.size) {
              const pending = Promise.all(ranges);
              ranges.clear();
              await within(pending, DRAIN_MS).catch(() => {});
              this.check();
            }
            return await readBody();
          } finally {
            stations.buffering = false;
          }
        },
        check() {
          if (
            version !== observed ||
            stations.loading !== loading ||
            Date.now() >= now + RETRY_MS - READ_MS
          )
            throw new Error("station list reload expired");
        },
      });
      return { catalog, read };
    };
    // An abandoned GET must not strand every later caller.
    stations.next = now + RETRY_MS;
    const loading = within(reload(), RETRY_MS - READ_MS)
      .then(
        ({ catalog, read }) => {
          if (stations.loading !== loading || version !== observed) return;
          Object.assign(stations, { catalog, read, next: Date.now() + RELOAD_MS });
        },
        (error: Error) => {
          // Once waitUntil ends, the runtime can discard a late deletion.
          // Invalidate pending hits as well as the list until a fresh check.
          if (stations.loading === loading && error instanceof ReadTimeout) {
            stations.catalog = null;
            observed = {};
          }
          console.error(`station list not read: ${error.message}`);
        },
      )
      .finally(() => {
        controller.abort();
        if (stations.loading === loading) stations.loading = null;
      });
    stations.loading = loading;
    ctx.waitUntil(loading);
  }
  // Keep a slow load alive for later requests. Only this caller's wait is short.
  if (stations.loading) {
    try {
      await within(stations.loading, READ_MS);
    } catch {
      // Starting a new range here could fill memory while the next list decodes.
      return null;
    }
  }
  return stations.catalog && Date.now() - stations.read < CATALOG_MAX_AGE_MS
    ? stations.catalog
    : null;
}

class ReadTimeout extends Error {}
async function within<T>(read: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ReadTimeout("station list timed out")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Forgets this isolate's station list, for tests. */
export function resetCatalog(): void {
  ranges.clear();
  observed = {};
  Object.assign(stations, { catalog: null, read: 0, next: 0, loading: null, buffering: false });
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
