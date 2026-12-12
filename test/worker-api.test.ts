import assert from "node:assert/strict";
import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { DuckDBInstance } from "@duckdb/node-api";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { parquetMetadata } from "hyparquet";
import { Flag, type StoredStation } from "../src/schema.ts";
import { writeObservations, writeOffsets, writeStations } from "../src/store/parquet.ts";
import worker, { normalize, resetCatalog } from "../workers/api/index.ts";
import type { CatalogStation } from "../src/api/catalog.ts";
import { MAX_VALUES, TooManyValues } from "../src/api/levels.ts";
import { type Bucket, type D1, loadCatalog, r2File, storeData } from "../workers/api/store.ts";

const NOW = Date.parse("2026-11-13T12:03:30Z");
const PATH = "https://api.openwaters.io/water-levels/stations/coops/9447130/levels";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("normalize", () => {
  it("puts a range relative to now at the 7 days to now, rounded up to the step", () => {
    const { canonical, last } = normalize(new URLSearchParams("units=feet&step=1h"), NOW);
    assert.equal(
      canonical,
      "end=2026-11-13T13%3A00%3A00Z&start=2026-11-06T13%3A00%3A00Z&step=1h&units=feet",
    );
    assert.equal(last, "step=1h&units=feet");
  });

  it("rounds a start alone down to the step, and keys its last good copy by how far back it reaches", () => {
    const lone = normalize(new URLSearchParams("start=2026-11-09T12:03:29.5Z&end="), NOW);
    assert.equal(lone.canonical, "start=2026-11-09T12%3A00%3A00Z");
    assert.equal(lone.last, `ago=${96 * 3_600_000}`);
    // A later request, 96 hours back from a later now, finds the same copy.
    const later = normalize(new URLSearchParams("start=2026-11-09T12:05:01Z"), NOW + 90_000);
    assert.equal(later.last, lone.last);
    assert.equal(
      normalize(new URLSearchParams("start=2026-11-09T12:03:29Z&step=raw"), NOW).canonical,
      "start=2026-11-09T12%3A03%3A00Z&step=raw",
    );
    // At 1d, today's midnight is never in the future, and a start that rounding would push past the window stays.
    assert.equal(
      normalize(new URLSearchParams("start=2026-11-13T06:00:00Z&step=1d"), NOW).canonical,
      "start=2026-11-13T00%3A00%3A00Z&step=1d",
    );
    assert.equal(
      normalize(new URLSearchParams("start=2026-11-06T13:00:00Z&step=1d"), NOW).canonical,
      "start=2026-11-06T13%3A00%3A00Z&step=1d",
    );
  });

  it("rounds a given range inward to the step, and leaves alone what the server must judge", () => {
    const given = normalize(
      new URLSearchParams("start=2026-11-13T10:01:00Z&end=2026-11-13T11:59:00Z&step=15m"),
      NOW,
    );
    assert.equal(
      given.canonical,
      "end=2026-11-13T11%3A45%3A00Z&start=2026-11-13T10%3A15%3A00Z&step=15m",
    );
    for (const search of [
      "start=2026-11-13T10:01:00Z&end=2026-11-13T10:02:00Z", // no step time between
      "start=nope&end=2026-11-13T10:02:00Z",
      "step=5m",
      "foo=1&step=raw&start=2026-11-13T10:01:07Z&end=2026-11-13T10:02:00Z",
      "step=constructor", // not a step, though every object has one
      "start=2026-11-31T00:00:00Z&end=2026-12-02T00:00:00Z", // rolled into December, the server refuses it
    ]) {
      const kept = new URLSearchParams(search);
      kept.delete("foo");
      kept.sort();
      assert.equal(normalize(new URLSearchParams(search), NOW).canonical, kept.toString(), search);
    }
  });
});

function station(id: string, fields: Partial<StoredStation> = {}): StoredStation {
  const [source, sourceId] = id.split("/") as [string, string];
  return {
    id,
    source,
    source_id: sourceId,
    name: id,
    lat: 47.6,
    lon: -122.3,
    country_code: "US",
    kind: "coastal",
    interval_s: 360,
    datum: "STND",
    datums: { MLLW: 2 },
    datums_source: { MLLW: "source" },
    datums_epoch: {},
    datums_attribution: [],
    chart_datum: "MLLW",
    frame: "gauge",
    products: ["levels"],
    first: "2020-01-01T00:00:00Z",
    last: "2026-11-13T12:00:00Z",
    missing_years: [],
    license: "CC0-1.0",
    commercial_use: true,
    attribution: "NOAA",
    tide_station: null,
    same_as: [],
    preferred: id,
    errata: [],
    status: "active",
    live: true,
    min_interval_s: 360,
    source_qc_start: null,
    source_qc_start_inferred: false,
    tidal: true,
    tide_m: 1,
    source_url: null,
    epochs: [
      {
        id: 1,
        datum: "STND",
        since: null,
        until: "2026-11-01T00:00:00Z",
        seen: "2026-11-01T00:00:00Z",
        reference: null,
        reference_since: null,
        datums: {},
        to_current: 0.5,
        state: "closed",
      },
      {
        id: 2,
        datum: "STND",
        since: "2026-11-01T00:00:00Z",
        until: null,
        seen: "2026-11-13T00:00:00Z",
        reference: null,
        reference_since: null,
        datums: {},
        to_current: 0,
        state: "open",
      },
    ],
    ...fields,
  } as StoredStation;
}

/** Hourly values from `from` to `to`, each at `level`. */
function hourly(from: string, to: string, level: number) {
  const rows = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += HOUR)
    rows.push({ time: t, level, flag: Flag.preliminary });
  return rows;
}

/** The R2 binding over a local directory, recording each key asked for. */
function bucket(dir: string, asked: string[], broken: { yes: boolean }): Bucket {
  return {
    async get(key, options) {
      asked.push(key);
      if (broken.yes) throw new Error("R2 is down");
      const file = await readFile(join(dir, key)).catch(() => null);
      if (!file) return null;
      // A version's ETag: its contents' length and first and last bytes are enough to tell the test's files apart.
      const etag = `${file.length}-${file[0]}-${file.at(-1)}-${(await stat(join(dir, key))).mtimeMs}`;
      if (options?.onlyIf && options.onlyIf.etagMatches !== etag)
        return { size: file.length, etag };
      const range = options?.range;
      const [start, end] = !range
        ? [0, file.length]
        : "suffix" in range
          ? [Math.max(0, file.length - range.suffix), file.length]
          : [range.offset, range.offset + range.length];
      return {
        size: file.length,
        etag,
        arrayBuffer: async () => file.buffer.slice(file.byteOffset + start, file.byteOffset + end),
      };
    },
  };
}

/** The D1 binding over SQLite with workers/live/schema.sql, which has the JSON functions D1 has. */
function d1(db: DatabaseSync, broken: { yes: boolean }): D1 {
  return {
    prepare: (sql) => ({
      bind: (...values) => ({
        async all<T>() {
          if (broken.yes) throw new Error("D1 is down");
          return { results: db.prepare(sql).all(...(values as never[])) as T[] };
        },
        async first<T>() {
          if (broken.yes) throw new Error("D1 is down");
          return (db.prepare(sql).get(...(values as never[])) ?? null) as T | null;
        },
      }),
    }),
  };
}

describe("the Worker", () => {
  let store: string;
  let db: DatabaseSync;
  let cache: Map<string, Response>;
  const cachedAnswers = () => [...cache.keys()].filter((key) => !key.endsWith("?catalog-version"));
  let waits: Promise<unknown>[];
  let asked: string[];
  const r2Down = { yes: false };
  const d1Down = { yes: false };
  let env: { LIVE: D1; STORE: Bucket };
  const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) };
  const get = async (url: string) => {
    const response = await worker.fetch(new Request(url), env, ctx);
    await Promise.all(waits);
    return response;
  };
  const levels = async (search: string) => {
    const response = await get(`${PATH}?${search}`);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as {
      status: string;
      as_of: string | null;
      updated: string | null;
      levels: { time: string; level: number }[];
    };
  };
  const writeList = (stations: StoredStation[]) =>
    writeStations(join(store, "stations.parquet"), stations);

  before(async () => {
    store = await mkdtemp(join(tmpdir(), "worker-api-"));
    await writeList([
      station("coops/9447130"),
      station("coops/1", { products: [] }),
      station("smhi/2130", { commercial_use: false }),
    ]);
    await writeOffsets(join(store, "offsets.parquet"), [
      { station: "coops/9447130", epoch: 1, datum: "MLLW", offset_m: 2.5 },
      { station: "coops/9447130", epoch: 2, datum: "MLLW", offset_m: 2 },
    ]);
    const obs = join(store, "coops/9447130/levels");
    await writeObservations(
      join(obs, "1/2025.parquet"),
      hourly("2025-06-01", "2025-06-03", 1),
      "STND",
    );
    // Epoch 1 until November, at 0.25 m, then epoch 2 to now at 1 m.
    await writeObservations(
      join(obs, "1/2026.parquet"),
      hourly("2026-10-25", "2026-10-31T23:00:00Z", 0.25),
      "STND",
    );
    await writeObservations(
      join(obs, "2/2026.parquet"),
      hourly("2026-11-01", "2026-11-13T12:00:00Z", 1),
      "STND",
    );
  });
  after(() => rm(store, { recursive: true }));

  beforeEach(async () => {
    cache = new Map();
    waits = [];
    asked = [];
    r2Down.yes = d1Down.yes = false;
    resetCatalog();
    mock.timers.enable({ apis: ["Date"], now: NOW });
    (globalThis as Record<string, unknown>).caches = {
      default: {
        match: async (key: Request) => cache.get(key.url)?.clone(),
        put: async (key: Request, response: Response) => void cache.set(key.url, response),
        delete: async (key: Request) => cache.delete(key.url),
      },
    };
    // D1 holds the 8 days from November 6, at 2 m, but for November 8, and a bad value at 12:00 today.
    db = new DatabaseSync(":memory:");
    db.exec(await readFile(new URL("../workers/live/schema.sql", import.meta.url), "utf8"));
    const insert = db.prepare("INSERT INTO live (station, day, rows) VALUES (?, ?, ?)");
    for (let day = Date.parse("2026-11-06"); day <= Date.parse("2026-11-13"); day += DAY) {
      if (day === Date.parse("2026-11-08")) continue;
      const rows = hourly(new Date(day).toISOString(), new Date(day + 23 * HOUR).toISOString(), 2)
        .filter((r) => r.time <= Date.parse("2026-11-13T12:00:00Z"))
        .map((r) => [
          2,
          r.time,
          r.level,
          r.time === Date.parse("2026-11-13T12:00:00Z") ? Flag.bad : r.flag,
          null,
          r.time + 60_000,
        ]);
      insert.run("coops/9447130", new Date(day).toISOString().slice(0, 10), JSON.stringify(rows));
    }
    const poll = db.prepare(
      `INSERT INTO polls VALUES ('coops', ?, ?, ?, ?, 1, 1, 1, 0, '[]', 0, 0)`,
    );
    poll.run(NOW - 5 * 60_000, NOW - 4 * 60_000, "[360]", 1);
    poll.run(NOW - 3 * 60_000, NOW - 2 * 60_000, "[60]", 1); // another group's
    poll.run(NOW - 2 * 60_000, NOW - 60_000, "[360]", 0); // failed
    env = { LIVE: d1(db, d1Down), STORE: bucket(store, asked, r2Down) };
  });
  afterEach(() => {
    mock.restoreAll();
    mock.timers.reset();
  });

  it("serves the last 8 days from D1, and a day it doesn't hold from the year files", async () => {
    const body = await levels(
      "start=2026-11-07T22:00:00Z&end=2026-11-09T01:00:00Z&step=1h&datum=station",
    );
    assert.deepEqual(
      body.levels.map((l) => [l.time.slice(5, 13), l.level]),
      [
        ["11-07T22", 2],
        ["11-07T23", 2],
        ...Array.from({ length: 24 }, (_, h) => [`11-08T${String(h).padStart(2, "0")}`, 1]),
        ["11-09T00", 2],
        ["11-09T01", 2],
      ],
    );
    // Only the year file of the epoch and year it needs.
    assert.deepEqual(
      asked.filter((k) => k.startsWith("coops/9447130/levels/")),
      ["coops/9447130/levels/2/2026.parquet"],
    );
    // The newest value that isn't bad, and the last clean pass for the station's group.
    assert.equal(body.as_of, "2026-11-13T11:00:00Z");
    assert.equal(body.updated, "2026-11-13T11:59:30Z");
    assert.equal(body.status, "reporting");
  });

  it("takes the hours before a partial D1 day's first value from the year files", async () => {
    // The poller started at 18:00 on November 10, so D1 holds only that day's last hours.
    const day = Date.parse("2026-11-10");
    const rows = hourly("2026-11-10T18:00:00Z", "2026-11-10T23:00:00Z", 2).map((r) => [
      2,
      r.time,
      r.level,
      r.flag,
      null,
      null,
    ]);
    db.prepare("UPDATE live SET rows = ? WHERE station = 'coops/9447130' AND day = ?").run(
      JSON.stringify(rows),
      new Date(day).toISOString().slice(0, 10),
    );
    const body = await levels(
      "start=2026-11-10T16:00:00Z&end=2026-11-10T19:00:00Z&step=1h&datum=station",
    );
    assert.deepEqual(
      body.levels.map((l) => [l.time.slice(11, 13), l.level]),
      [
        ["16", 1],
        ["17", 1],
        ["18", 2],
        ["19", 2],
      ],
    );
  });

  it("reads a range across epochs from each epoch's file, and converts each", async () => {
    const range = "start=2026-10-31T22:00:00Z&end=2026-11-01T01:00:00Z&step=1h";
    // Epoch 1's 0.25 m is 0.75 m in epoch 2.
    assert.deepEqual(
      (await levels(`${range}&datum=station`)).levels.map((l) => l.level),
      [0.75, 0.75, 1, 1],
    );
    // Both epochs convert to MLLW, through epoch 1's shift to epoch 2.
    assert.deepEqual(
      (await levels(range)).levels.map((l) => l.level),
      [2.75, 2.75, 3, 3],
    );
    assert.deepEqual(
      [...new Set(asked.filter((k) => k.startsWith("coops/9447130/levels/")))].sort(),
      ["coops/9447130/levels/1/2026.parquet", "coops/9447130/levels/2/2026.parquet"],
    );
  });

  it("serves both datums from one publish through an interruption and rollback", async (t) => {
    const id = "coops/9447130";
    const saved = await Promise.all(
      ["stations", "offsets"].map(async (name) => {
        const path = join(store, name + ".parquet");
        return { path, bytes: await readFile(path) };
      }),
    );
    t.after(async () => {
      for (const { path, bytes } of saved) await writeFile(path, bytes);
    });
    const range = "start=2025-06-01&end=2025-06-02&step=1h";
    const pair = async () => {
      const read = async (datum: string) =>
        (await levels(range + "&datum=" + datum)).levels[0]!.level;
      return [await read("station"), await read("MLLW")];
    };
    assert.deepEqual(await pair(), [1.5, 3.5]);
    await writeOffsets(join(store, "offsets.parquet"), [
      { station: id, epoch: 1, datum: "MLLW", offset_m: 3.5 },
      { station: id, epoch: 2, datum: "MLLW", offset_m: 2 },
    ]);
    // Publish stops here. Both a warm reload and a fresh isolate see the previous conversions.
    mock.timers.setTime(NOW + 11 * 60_000);
    await get(PATH);
    assert.deepEqual(await pair(), [1.5, 3.5]);
    resetCatalog();
    cache.clear();
    assert.deepEqual(await pair(), [1.5, 3.5]);
    const changed = station(id);
    changed.epochs[0]!.to_current = 1.5;
    await writeList([changed]);
    resetCatalog();
    // Neither a cached historical response nor its last-good copy belongs to the new list.
    d1Down.yes = true;
    assert.equal((await get(PATH + "?" + range + "&datum=MLLW")).status, 503);
    d1Down.yes = false;
    assert.deepEqual(await pair(), [2.5, 4.5]);
    await writeFile(saved[0]!.path, saved[0]!.bytes);
    mock.timers.setTime(NOW + 22 * 60_000);
    await get(PATH);
    assert.deepEqual(await pair(), [1.5, 3.5]);
    await writeList([station(id, { commercial_use: false })]);
    resetCatalog();
    assert.equal((await get(PATH + "?" + range + "&datum=MLLW")).status, 451);
    assert.equal((await get(PATH + "?" + range + "&datum=station")).status, 451);
    await writeList([station("coops/1")]);
    resetCatalog();
    assert.equal((await get(PATH + "?" + range + "&datum=MLLW")).status, 404);
  });

  it("checks all cached datums against one recent catalogue version on a cold R2 outage", async (t) => {
    const file = join(store, "stations.parquet");
    const saved = await readFile(file);
    t.after(() => writeFile(file, saved));
    const query = "start=2025-06-01&end=2025-06-02&step=1h&datum=";
    assert.equal((await levels(query + "station")).levels[0]!.level, 1.5);
    const changed = station("coops/9447130");
    changed.epochs[0]!.to_current = 1.5;
    await writeList([changed]);
    resetCatalog();
    assert.equal((await levels(query + "MLLW")).levels[0]!.level, 4.5);

    r2Down.yes = true;
    resetCatalog();
    assert.equal((await get(PATH + "?" + query + "station")).status, 503);
    assert.equal((await levels(query + "MLLW")).levels[0]!.level, 4.5);
    // A historical range can outlive the separate record of the last good version.
    mock.timers.setTime(NOW + 31 * 60_000);
    assert.equal((await get(PATH + "?" + query + "MLLW")).status, 503);
  });

  it("ignores cached levels written before the Worker checked the catalogue version", async () => {
    const { canonical, last } = normalize(new URLSearchParams(), NOW);
    for (const key of [canonical, last + "&last-good"]) {
      cache.set(
        PATH + "?" + key,
        Response.json(
          { levels: [{ level: 9 }] },
          {
            headers: { "X-Levels-Expires": String(NOW + DAY) },
          },
        ),
      );
    }
    d1Down.yes = true;
    assert.equal((await get(PATH)).status, 503);
  });

  it("serves any range from the year files, reading nothing of D1", async () => {
    const queries = mock.method(env.LIVE, "prepare");
    const body = await levels(
      "start=2025-06-01T00:00:00Z&end=2025-06-02T00:00:00Z&step=raw&datum=station",
    );
    assert.equal(body.levels.length, 25);
    // The station's list has epoch 1 through 2025, so only its file for 2025 is read.
    assert.deepEqual(
      asked.filter((k) => k.startsWith("coops/9447130/levels/")),
      ["coops/9447130/levels/1/2025.parquet"],
    );
    // Only as_of and updated ask D1.
    assert.equal(queries.mock.callCount(), 2);
    // A range that ended over 7 days ago is cached for a day.
    const response = await get(
      `${PATH}?start=2025-06-01T00:00:00Z&end=2025-06-02T00:00:00Z&step=1h`,
    );
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=86400");
  });

  it("refuses a range too long for its step", async () => {
    assert.equal((await get(`${PATH}?start=2026-01-01&end=2026-03-01&step=raw`)).status, 400);
    assert.equal((await get(`${PATH}?start=2025-01-01&end=2026-03-01&step=1h`)).status, 400);
    assert.deepEqual(cachedAnswers(), []);
  });

  it("reads once, then answers from the cache", async () => {
    await levels("step=1h");
    const reads = asked.length;
    await levels("step=1h");
    assert.equal(asked.length, reads);
  });

  it("gives a cached copy only the time it has left, whatever the cache says", async () => {
    assert.equal((await get(PATH)).headers.get("Cache-Control"), "public, max-age=300");
    // Cloudflare's zone settings rewrite a cached response's Cache-Control.
    for (const [url, kept] of cache) {
      const rewritten = new Response(kept.body, kept);
      rewritten.headers.set("Cache-Control", "public, max-age=14400");
      cache.set(url, rewritten);
    }
    mock.timers.setTime(NOW + 100_000);
    const hit = await get(PATH);
    assert.equal(hit.headers.get("Cache-Control"), "public, max-age=200");
    assert.equal(hit.headers.get("X-Levels-Expires"), null);
    // Past its expiry, the copy is a miss, though the cache still holds it.
    mock.timers.setTime(NOW + 301_000);
    d1Down.yes = true;
    assert.equal(((await (await get(PATH)).json()) as { status: string }).status, "stale");
  });

  it("reads again when a cached copy has no expiry", async () => {
    await get(PATH);
    const [url] = cachedAnswers().filter((k) => !k.includes("last-good"));
    cache.set(url!, Response.json({ status: "reporting", levels: [] })); // cached before expiries were kept
    d1Down.yes = true;
    assert.equal(((await (await get(PATH)).json()) as { status: string }).status, "stale");
  });

  it("serves the last good copy as stale when D1 or R2 fails, and 503 without one", async () => {
    const fresh = await levels("");
    d1Down.yes = true;
    mock.timers.setTime(NOW + 10 * 60_000); // a new step, so a new key
    const stale = await levels("");
    assert.equal(stale.status, "stale");
    assert.deepEqual(stale.levels, fresh.levels);
    assert.equal((await get(`${PATH}?step=1h`)).status, 503);
    d1Down.yes = false;
    r2Down.yes = true;
    // The station list in memory serves on; the year file can't be read.
    assert.equal(
      (await get(`${PATH}?start=2025-06-01T00:00:00Z&end=2025-06-02T00:00:00Z`)).status,
      503,
    );
  });

  it("serves Slackwater's start-only request its last good copy, though its start moved", async () => {
    await get(`${PATH}?start=2026-11-09T12:03:29.512Z`);
    d1Down.yes = true;
    // Four minutes on, in the next step, so not the cached copy.
    mock.timers.setTime(NOW + 4 * 60_000);
    const stale = await get(`${PATH}?start=2026-11-09T12:07:31.020Z`);
    assert.equal(stale.status, 200);
    assert.equal(((await stale.json()) as { status: string }).status, "stale");
  });

  it("reads the station list again after 10 minutes, and never serves an older copy of a station since withheld", async () => {
    await levels("");
    await writeList([station("coops/1", { products: [] })]);
    try {
      mock.timers.setTime(NOW + 11 * 60_000);
      // The list is read again in the background, so this request has the old one.
      assert.equal((await get(PATH)).status, 200);
      mock.timers.setTime(NOW + 18 * 60_000); // past the cached copy's 5 minutes
      assert.equal((await get(PATH)).status, 404);
      // With no list to answer from, there's no copy to fall back on.
      resetCatalog();
      r2Down.yes = true;
      mock.timers.setTime(NOW + 24 * 60_000);
      assert.equal((await get(PATH)).status, 503);
    } finally {
      await writeList([
        station("coops/9447130"),
        station("coops/1", { products: [] }),
        station("smhi/2130", { commercial_use: false }),
      ]);
    }
  });

  it("keeps the station list it has when a read fails, and serves the last good copy with none", async () => {
    const range = "start=2026-11-12T00:00:00Z&end=2026-11-13T12:00:00Z"; // all in D1
    await levels(range);
    r2Down.yes = true;
    mock.timers.setTime(NOW + 11 * 60_000);
    // The new read fails, and the list in memory still serves the range from D1.
    assert.equal((await levels(range)).status, "reporting");
    resetCatalog();
    mock.timers.setTime(NOW + 17 * 60_000);
    assert.equal((await levels(range)).status, "stale");
  });

  it("stops answering from a station list whose reads have failed for 30 minutes", async () => {
    const range = "start=2026-11-12T00:00:00Z&end=2026-11-13T12:00:00Z"; // all in D1
    await levels(range);
    r2Down.yes = true;
    mock.timers.setTime(NOW + 29 * 60_000);
    assert.equal((await levels(range)).status, "reporting");
    // Past that copy's 5 minutes. `misplaced` may have dropped rows that only a list from before a publish reads,
    // so the last good copy serves.
    mock.timers.setTime(NOW + 35 * 60_000);
    assert.equal((await levels(range)).status, "stale");
    // A list read again answers again.
    r2Down.yes = false;
    mock.timers.setTime(NOW + 41 * 60_000);
    assert.equal((await levels(range)).status, "reporting");
  });

  it("passes the handler's 4xx through and serves nothing but levels and the station list", async () => {
    assert.equal((await get(`${PATH}?step=5m`)).status, 400);
    // `official` reaches the handler: this station has no chart datum of its agency's, and a
    // value that isn't true or false is refused.
    assert.equal((await get(`${PATH}?official=true`)).status, 400);
    assert.equal((await get(`${PATH}?official=maybe`)).status, 400);
    assert.deepEqual(cachedAnswers(), []);
    assert.equal((await get(PATH.replace("coops/9447130", "coops/1"))).status, 404);
    assert.equal((await get(PATH.replace("coops/9447130", "smhi/2130"))).status, 451);
    assert.equal((await get("https://api.openwaters.io/water-levels/sources")).status, 404);
    assert.equal((await get("https://api.openwaters.io/water-levels/stations/")).status, 404);
    const post = await worker.fetch(new Request(PATH, { method: "POST" }), env, ctx);
    assert.equal(post.status, 405);
    assert.equal((await get(`${PATH}?official=false`)).status, 200);
  });

  describe("the stations route", () => {
    const STATIONS = "https://api.openwaters.io/water-levels/stations";
    const listed = async (search: string) => {
      const response = await get(`${STATIONS}?${search}`);
      assert.equal(response.status, 200, await response.clone().text());
      return ((await response.json()) as { stations: { id: string }[] }).stations.map((s) => s.id);
    };
    const reads = () => asked.filter((key) => key === "stations.parquet").length;

    it("lists the stations levels serves, from the station list", async () => {
      const response = await get(`${STATIONS}?source=coops`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("Cache-Control"), "public, max-age=300");
      assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
      const body = (await response.json()) as {
        stations: Record<string, unknown>[];
        attribution: string[];
        notice: string;
      };
      assert.deepEqual(body.attribution, ["NOAA"]);
      assert.equal(body.notice, "Preliminary observations. Not for navigation.");
      assert.deepEqual(body.stations, [
        {
          id: "coops/9447130",
          source: "coops",
          name: "coops/9447130",
          latitude: 47.6,
          longitude: -122.3,
          country_code: "US",
          kind: "coastal",
          status: "active",
          live: true,
          interval_s: 360,
          first: "2020-01-01T00:00:00Z",
          last: "2026-11-13T12:00:00Z",
          tide_station: null,
        },
      ]);
      assert.deepEqual(await listed("status=all&maxResults=100"), ["coops/9447130"]);
    });

    it("answers requests that differ only in order, or in spelling out a default, from one copy", async () => {
      assert.deepEqual(await listed("source=coops&kind=coastal"), ["coops/9447130"]);
      // The station list is gone, so only the cache can answer.
      r2Down.yes = true;
      resetCatalog();
      const again = await get(
        `${STATIONS}?kind=coastal&status=active&source=coops&maxResults=10&live=false&query=`,
      );
      assert.equal(again.status, 200);
      assert.equal(again.headers.get("Cache-Control"), "public, max-age=300");
      // A cold isolate checks the catalogue version before using a cached answer.
      assert.equal(reads(), 2);
    });

    it("gives a cached copy only the time it has left, and reads again past its expiry", async () => {
      await listed("source=coops");
      mock.timers.setTime(NOW + 100_000);
      const hit = await get(`${STATIONS}?source=coops`);
      assert.equal(hit.headers.get("Cache-Control"), "public, max-age=200");
      mock.timers.setTime(NOW + 301_000);
      await writeList([station("coops/9447130"), station("coops/2")]);
      resetCatalog();
      try {
        assert.deepEqual(await listed("source=coops"), ["coops/2", "coops/9447130"]);
      } finally {
        await writeList([
          station("coops/9447130"),
          station("coops/1", { products: [] }),
          station("smhi/2130", { commercial_use: false }),
        ]);
      }
    });

    it("answers a 400 itself, uncached, and never from another request's copy", async () => {
      await listed("");
      await listed("source=coops");
      const size = cache.size;
      // The station list is gone, so a 400 owes nothing to it.
      r2Down.yes = true;
      resetCatalog();
      for (const search of [
        "query=seattle",
        "bbox=1,2,3,4",
        "kind=ocean",
        "maxResults=0",
        "tideStation=noaa/9447130",
        "foo=",
        "source=coops&source=",
        "source=&source=coops",
        "source=&source=",
      ]) {
        const response = await get(`${STATIONS}?${search}`);
        assert.equal(response.status, 400, search);
        assert.equal(response.headers.get("Cache-Control"), "no-store");
        const body = (await response.json()) as { message: string; errors: { path: string }[] };
        assert.equal(body.message.length > 0, true);
        assert.equal(body.errors.length, 1, search);
      }
      assert.equal(cache.size, size);
      assert.equal(reads(), 1);
    });

    it("is a 503 when the station list can't be read, never an older copy that may name a station since withheld", async () => {
      await listed("source=coops");
      const kept = cachedAnswers();
      assert.deepEqual(kept, [`${STATIONS}?source=coops`]);
      r2Down.yes = true;
      resetCatalog();
      // Within the copy's 5 minutes it still answers; past them, nothing does.
      assert.equal((await get(`${STATIONS}?source=coops`)).status, 200);
      mock.timers.setTime(NOW + 301_000);
      const none = await get(`${STATIONS}?source=coops`);
      assert.equal(none.status, 503);
      assert.equal(none.headers.get("Cache-Control"), "no-store");
      assert.match(((await none.json()) as { message: string }).message, /station list/);
      assert.deepEqual(cachedAnswers(), kept);
    });

    it("refuses anything but GET and HEAD", async () => {
      const head = await worker.fetch(new Request(STATIONS, { method: "HEAD" }), env, ctx);
      assert.equal(head.status, 200);
      const post = await worker.fetch(new Request(STATIONS, { method: "POST" }), env, ctx);
      assert.equal(post.status, 405);
    });
  });
});

describe("the station list", () => {
  it("keeps a frozen height offset but drops a frozen tidal offset when the fit took over", async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "worker-frozen-"));
    t.after(() => rm(dir, { recursive: true }));
    const s = station("coops/9447130", { datums_source: { MLLW: "fit" } });
    s.epochs[0]!.to_current = null;
    s.epochs[0]!.datums = { MLLW: 2.1, NAVD88: -0.123456 };
    await writeStations(join(dir, "stations.parquet"), [s]);
    const catalog = await loadCatalog(bucket(dir, [], { yes: false }));
    assert.deepEqual(catalog.get(s.id)!.offsets.get(1), new Map([["NAVD88", -0.123456]]));
    assert.deepEqual(catalog.get(s.id)!.offsets.get(2), new Map([["MLLW", 2]]));
  });

  it("reads the station list and its offsets from the same object, including older files", async () => {
    const store = await mkdtemp(join(tmpdir(), "worker-catalog-"));
    try {
      await writeStations(join(store, "stations.parquet"), [
        station("coops/9447130", {
          min_interval_s: null,
          datums_attribution: ["Slackwater"],
          official_chart_datum_offset_m: -2.4,
          same_as: ["uhslc/057"],
        }),
      ]);
      await writeOffsets(join(store, "offsets.parquet"), [
        { station: "coops/9447130", epoch: 1, datum: "MLLW", offset_m: 2.5 },
        { station: "coops/9447130", epoch: 2, datum: "MLLW", offset_m: 2 },
      ]);
      const files = bucket(store, [], { yes: false });
      const catalog = await loadCatalog(files);
      assert.equal(await loadCatalog(files, catalog), catalog);
      const seattle = catalog.get("coops/9447130")!;
      assert.equal(seattle.levels, true);
      assert.equal(seattle.commercial_use, true);
      assert.equal(seattle.min_interval_s, null);
      assert.deepEqual(seattle.datums_attribution, ["Slackwater"]);
      assert.equal(seattle.epoch, 2);
      assert.deepEqual(
        [seattle.latitude, seattle.longitude, seattle.country_code, seattle.kind],
        [47.6, -122.3, "US", "coastal"],
      );
      assert.deepEqual([seattle.status, seattle.live], ["active", true]);
      assert.deepEqual(seattle.same_as, ["uhslc/057"]);
      assert.deepEqual(
        [seattle.first, seattle.last, seattle.preferred],
        ["2020-01-01T00:00:00Z", "2026-11-13T12:00:00Z", "coops/9447130"],
      );
      assert.deepEqual(
        [...seattle.epochs],
        [
          [1, { since: null, until: Date.parse("2026-11-01"), to_current: 0.5 }],
          [2, { since: Date.parse("2026-11-01"), until: null, to_current: 0 }],
        ],
      );
      assert.deepEqual(
        [...seattle.offsets].map(([e, m]) => [e, [...m]]),
        [
          [1, [["MLLW", 2.5]]],
          [2, [["MLLW", 2]]],
        ],
      );
      // A file from before the agency's chart datum had a column reads with none.
      assert.equal(seattle.official_chart_datum_offset_m, -2.4);
      const db = await (await DuckDBInstance.create(":memory:")).connect();
      await db.run(
        `COPY (SELECT * EXCLUDE (official_chart_datum_offset_m) FROM '${join(store, "stations.parquet")}') TO '${join(store, "earlier.parquet")}' (FORMAT parquet, COMPRESSION zstd)`,
      );
      await rename(join(store, "earlier.parquet"), join(store, "stations.parquet"));
      const earlier = await loadCatalog(bucket(store, [], { yes: false }));
      assert.equal(earlier.get("coops/9447130")!.official_chart_datum_offset_m, null);
      await rm(join(store, "offsets.parquet"));
      const alone = await loadCatalog(bucket(store, [], { yes: false }));
      assert.deepEqual(alone.get("coops/9447130")!.offsets, seattle.offsets);
    } finally {
      await rm(store, { recursive: true });
    }
  });
});

describe("year files on R2", () => {
  it("reads every range from the version the first read found, and fails when the file changes", async () => {
    const bytes = new Uint8Array(3 << 20).map((_, i) => i % 251);
    let etag = "v1";
    const fake: Bucket = {
      async get(_key, options) {
        if (options?.onlyIf && options.onlyIf.etagMatches !== etag)
          return { size: bytes.length, etag };
        const range = options?.range;
        const [start, end] =
          range && "suffix" in range
            ? [bytes.length - range.suffix, bytes.length]
            : [range!.offset, range!.offset + range!.length];
        return {
          size: bytes.length,
          etag,
          arrayBuffer: async () => bytes.slice(start, end).buffer,
        };
      },
    };
    const file = (await r2File(fake, "x/1/levels/1/2025.parquet"))!;
    assert.deepEqual(new Uint8Array(await file.slice(0, 3)), new Uint8Array([0, 1, 2]));
    etag = "v2";
    await assert.rejects(Promise.resolve(file.slice(0, 3)), /changed while it was read/);
  });
});

describe("a year file rewritten while it's read", () => {
  // 100 days of 1-minute values, which DuckDB writes in two row groups.
  const from = Date.parse("2025-01-01");
  const swapAt = from + 70 * DAY; // the range below spans the row groups' boundary, 85 days in
  const station = {
    id: "coops/9447130",
    source: "coops",
    epochs: new Map([[1, { since: null, until: null, to_current: 0 }]]),
  } as unknown as CatalogStation;
  const noD1: D1 = {
    prepare: () => ({
      bind: () => ({ all: async () => ({ results: [] }), first: async () => null }),
    }),
  };
  let versions: Buffer[];

  before(async () => {
    const dir = await mkdtemp(join(tmpdir(), "worker-rewrite-"));
    try {
      versions = [];
      // Each version holds its own level, so a value says which one it came from.
      for (const level of [1, 2]) {
        const rows = Array.from({ length: 100 * 1440 }, (_, i) => ({
          time: from + i * 60_000,
          level,
          flag: Flag.preliminary,
        }));
        await writeObservations(join(dir, `${level}.parquet`), rows, "STND");
        const file = await readFile(join(dir, `${level}.parquet`));
        // The tests rely on a rewrite coming after the first row group's values are taken.
        const bytes = new Uint8Array(file).buffer;
        assert.equal(parquetMetadata(bytes).row_groups.length, 2);
        versions.push(file);
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  /**
   * R2 holding one year file, whose first read of its end is short, so the
   * rest is read in ranges. `rewrite` says whether the file is replaced just
   * before a range is read, given how many ranges were read before it.
   */
  const rewritten = (rewrite: (ranges: number) => boolean) => {
    const seen = { version: 0, tails: 0, ranges: 0 };
    const store: Bucket = {
      async get(_key, options) {
        const range = options!.range!;
        if ("suffix" in range) seen.tails++;
        else if (rewrite(seen.ranges++)) seen.version++;
        const file = versions[seen.version % 2]!;
        const etag = `v${seen.version}`;
        if (options?.onlyIf && options.onlyIf.etagMatches !== etag)
          return { size: file.length, etag };
        const [start, end] =
          "suffix" in range
            ? [file.length - 4096, file.length]
            : [range.offset, range.offset + range.length];
        return {
          size: file.length,
          etag,
          arrayBuffer: async () => new Uint8Array(file.subarray(start, end)).buffer,
        };
      },
    };
    return { store, seen };
  };

  const read = (store: Bucket, step?: number, of = station) =>
    storeData(noD1, store, () => NOW).readLevels(
      of,
      swapAt,
      swapAt + 30 * DAY - 1,
      step ? { step, usable: () => true } : undefined,
    );

  /** How many ranges an undisturbed read takes. */
  const ranges = async () => {
    const { store, seen } = rewritten(() => false);
    await read(store);
    return seen.ranges;
  };

  const minutes = Array.from({ length: 30 * 1440 }, (_, i) => swapAt + i * 60_000);
  // The value nearest each hour, and the range's last minute for the hour after it.
  const hours = [...minutes.filter((t) => t % HOUR === 0), minutes.at(-1)!];
  for (const [name, step, times] of [
    ["every value", undefined, minutes],
    ["a value a step", HOUR, hours],
  ] as const)
    it(`is read again, giving ${name} once, all from the new version`, async () => {
      // Before the last range, when the first row group's values have been taken.
      const last = (await ranges()) - 1;
      const { store, seen } = rewritten((n) => n === last);
      const values = await read(store, step);
      assert.equal(seen.tails, 2);
      assert.deepEqual(
        values.map((v) => v.time),
        times,
      );
      assert.deepEqual([...new Set(values.map((v) => v.level))], [2]);
    });

  it("counts toward the limits only the reads that finish, and every file's", async (t) => {
    const limits = { ...MAX_VALUES };
    t.after(() => Object.assign(MAX_VALUES, limits));
    // Two epochs over the same time, so two files.
    const two = {
      ...station,
      epochs: new Map([1, 2].map((id) => [id, { since: null, until: null, to_current: 0 }])),
    };
    const once = rewritten(() => false).store;
    // The file's 144,000 values, once: a second count of them would pass the limit.
    MAX_VALUES.read = 150_000;
    const last = (await ranges()) - 1;
    const { store } = rewritten((n) => n === last);
    assert.equal((await read(store)).length, minutes.length);
    await assert.rejects(read(once, undefined, two), TooManyValues);

    Object.assign(MAX_VALUES, limits, { held: minutes.length * 1.5 });
    assert.equal((await read(once)).length, minutes.length);
    await assert.rejects(read(once, undefined, two), TooManyValues);
  });

  it("fails after three tries when it changes on each", async () => {
    const { store, seen } = rewritten(() => true);
    await assert.rejects(read(store), /changed while it was read/);
    assert.equal(seen.tails, 3);
  });

  it("isn't read again when it's gone, or R2 fails", async () => {
    for (const [fail, message] of [
      [async () => null, /is gone/],
      [async () => Promise.reject(new Error("R2 is down")), /R2 is down/],
    ] as const) {
      const { store, seen } = rewritten(() => false);
      const broken: Bucket = {
        get: (key, options) => (options?.onlyIf ? fail() : store.get(key, options)),
      };
      await assert.rejects(read(broken), message);
      assert.equal(seen.tails, 1);
    }
  });
});
