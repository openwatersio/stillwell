import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, it } from "node:test";
import {
  day,
  DAILY_FILE,
  DAILY_FILE_DAYS,
  expireDailyFiles,
  handleStore,
  insertPoll,
  lastCleanPass,
  lastPass,
  prune,
  read,
  remove,
  removeStations,
  reserveHour,
  stations,
  write,
  type Bucket,
  type LiveDb,
  type Statement,
} from "../workers/live/store.ts";
import { RECENT_DAYS, recentDayPath } from "../src/store/paths.ts";
import { liveStore } from "../src/realtime/live.ts";
import { sources } from "../src/sources/index.ts";
import { alert, STALE_MS } from "../workers/live/alert.ts";
import type { LiveCell } from "../workers/live/types.ts";

/** The D1 binding over SQLite with workers/live/schema.sql. */
function d1(): LiveDb & { db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("workers/live/schema.sql", "utf8"));
  const statement = (sql: string, values: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    all: async <T>() => ({
      results: db.prepare(sql).all(...(values as SQLInputValue[])) as T[],
    }),
    run: async () => db.prepare(sql).run(...(values as SQLInputValue[])),
  });
  return {
    db,
    prepare: (sql) => statement(sql),
    async batch(statements) {
      const out = [];
      for (const s of statements) out.push(await s.all());
      return out;
    },
  };
}

const DAY = 86_400_000;
/** A query's rows as plain objects, which node:sqlite returns without a prototype. */
const rowsOf = (db: { db: DatabaseSync }, sql: string) =>
  db.db
    .prepare(sql)
    .all()
    .map((r) => ({ ...r }));
const T = Date.UTC(2026, 10, 20);
const cell = (time: number, level: number, flag = 1): LiveCell => [
  1,
  time,
  level,
  flag,
  null,
  time,
];

describe("the live store", () => {
  it("merges each write into its station-days, replacing values at the same time", async () => {
    const db = d1();
    await write(db, [
      ["ea/1", cell(T + 1000, 1)],
      ["ea/1", cell(T + 2000, 2)],
      ["ea/1", cell(T - 1000, 0.5)],
    ]);
    await write(db, [["ea/1", cell(T + 2000, 2.5)]]);
    const rows = rowsOf(db, "SELECT day, rows FROM live ORDER BY day") as {
      day: string;
      rows: string;
    }[];
    assert.deepEqual(
      rows.map((r) => [r.day, JSON.parse(r.rows).map((c: LiveCell) => c[2])]),
      [
        ["2026-11-19", [0.5]],
        ["2026-11-20", [1, 2.5]],
      ],
    );
    assert.deepEqual(await read(db, ["ea/1", "ea/2"], T), [
      ["ea/1", [cell(T + 1000, 1), cell(T + 2000, 2.5)]],
    ]);
  });

  it("removes values, and a station-day left with none", async () => {
    const db = d1();
    await write(db, [
      ["ea/1", cell(T + 1000, 1)],
      ["ea/1", cell(T - 1000, 0.5)],
      ["ea/2", cell(T + 1000, 3)],
    ]);
    await remove(db, [
      { station: "ea/1", time: T - 1000 },
      { station: "ea/2", time: T + 1000 },
    ]);
    assert.deepEqual(rowsOf(db, "SELECT station, day FROM live ORDER BY station, day"), [
      { station: "ea/1", day: "2026-11-20" },
    ]);
    await removeStations(db, ["ea/1"]);
    assert.deepEqual(rowsOf(db, "SELECT * FROM live"), []);
  });

  it("lists a source's stations, and pages through one day of them", async () => {
    const db = d1();
    await write(db, [
      ["ea/1", cell(T + 1000, 1)],
      ["ea/2", cell(T + 1000, 2)],
      ["ea/3", cell(T + 1000, 3)],
      ["ea/3", cell(T - 1000, 3)],
      ["eaa/1", cell(T + 1000, 9)],
    ]);
    assert.deepEqual((await stations(db, "ea")).sort(), ["ea/1", "ea/2", "ea/3"]);
    const first = await day(db, "ea", "2026-11-20", "", 2);
    assert.deepEqual(
      first.rows.map(([s]) => s),
      ["ea/1", "ea/2"],
    );
    const second = await day(db, "ea", "2026-11-20", first.next!, 2);
    assert.deepEqual(second, { rows: [["ea/3", [cell(T + 1000, 3)]]], next: null });
  });

  it("records passes, and prunes old days and passes", async () => {
    const db = d1();
    const pass = (finished: number) =>
      insertPoll(db, {
        source: "ea",
        started: finished - 1000,
        finished,
        intervals: [900],
        ok: true,
        stations: 1,
        updated: 1,
        values: 2,
        stale: ["ea/9"],
        failed: [],
        blocked: false,
        datum_changed: false,
      });
    assert.equal(await lastPass(db, "ea"), null);
    await pass(T);
    await pass(T - 40 * DAY);
    assert.equal(await lastPass(db, "ea"), T - 1000);
    assert.equal(await lastCleanPass(db, "ea"), T);
    assert.equal(await lastCleanPass(db, "dmi"), null);
    await insertPoll(db, {
      source: "dmi",
      started: T - 40 * DAY - 1000,
      finished: T - 40 * DAY,
      intervals: [],
      ok: false,
      stations: 1,
      updated: 0,
      values: 0,
      stale: [],
      failed: ["dmi/1: no answer"],
      blocked: false,
      datum_changed: false,
    });
    assert.equal(await lastCleanPass(db, "dmi"), null);
    await write(db, [
      ["ea/1", cell(T, 1)],
      ["ea/1", cell(T - 9 * DAY, 1)],
    ]);
    await prune(db, "2026-11-12", T - 30 * DAY);
    assert.deepEqual(rowsOf(db, "SELECT day FROM live"), [{ day: "2026-11-20" }]);
    assert.deepEqual(rowsOf(db, "SELECT stale, intervals FROM polls"), [
      { stale: '["ea/9"]', intervals: "[900]" },
    ]);
  });

  it("reserves an hour only once and never counts the reservation as a finished pass", async () => {
    const db = d1();
    const hour = DAY / 24;
    const grace = 120_000;
    assert.deepEqual(await Promise.all([reserveHour(db, "ea", T), reserveHour(db, "ea", T)]), [
      0,
      hour + grace,
    ]);
    assert.equal(await lastPass(db, "ea"), null);
    assert.equal(await lastCleanPass(db, "ea"), null);
    assert.equal(await reserveHour(db, "other", T), 0);
    // A successful reply can take up to two minutes to reach a child that dies unrecorded.
    assert.equal(await reserveHour(db, "ea", T + hour), grace);
    assert.equal(await reserveHour(db, "ea", T + hour + grace - 1), 1);
    assert.equal(await reserveHour(db, "ea", T + hour + grace), 0);
  });

  it("bootstraps old stores without losing an hour already recorded in polls", async () => {
    const db = d1();
    const hour = DAY / 24;
    const definition = () =>
      db.db
        .prepare("SELECT sql FROM sqlite_schema WHERE name = 'poll_reservations'")
        .get()
        ?.sql?.toString()
        .replace(/\s+/g, " ");
    const expected = definition();
    db.db.exec("DROP TABLE IF EXISTS poll_reservations");
    await insertPoll(db, {
      source: "ea",
      started: T,
      finished: T + 1000,
      intervals: [],
      ok: true,
      stations: 1,
      updated: 1,
      values: 1,
      stale: [],
      failed: [],
      blocked: false,
      datum_changed: false,
    });
    // Deployment can interrupt an unrecorded legacy pass while its predecessor
    // is already an hour old. Reserve a full hour from cutover just once.
    const upgrade = T + hour + 1000;
    const first = upgrade + hour + 120_000;
    assert.equal(await reserveHour(db, "ea", upgrade), hour + 120_000);
    assert.equal(definition(), expected);
    assert.equal(await lastPass(db, "ea"), T);
    assert.equal(await reserveHour(db, "ea", first - 1), 1);
    assert.equal(await reserveHour(db, "ea", first), 0);
    assert.equal(await reserveHour(db, "ea", first), hour + 120_000);
    // When the container clock trails D1, retain the safety margin.
    db.db.exec(`UPDATE polls SET started = ${first - 1}, finished = ${first + 2000}`);
    assert.equal(await reserveHour(db, "ea", first + hour), 120_000);
    db.db.exec(`UPDATE polls SET started = ${first + 1000}, finished = ${first + 2000}`);
    // The poller's clock can trail the Worker by less than the reply delay.
    assert.equal(await reserveHour(db, "ea", first + hour), 120_000);
    assert.equal(await reserveHour(db, "ea", first + hour + 120_000), 0);
    db.db.exec(`UPDATE polls SET started = ${T}, finished = ${T + 1000}`);
    db.db.exec("UPDATE polls SET source = 'blocked', blocked = 1, ok = 0");
    db.db.exec(`INSERT INTO poll_reservations VALUES ('blocked', ${T})`);
    assert.equal(await reserveHour(db, "blocked", T + hour), 120_000);
  });

  it("renews the quiet hour at startup even after an interrupted legacy pass", async (t) => {
    const env = { LIVE: d1(), STORE: bucket([]) };
    t.mock.timers.enable({ apis: ["Date"], now: T });
    t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) =>
      handleStore(new Request(url, init), env),
    );
    const live = liveStore("https://live.invalid");
    const hour = DAY / 24;
    await assert.rejects(live.reserveHour("refresh/cco", "start"), /400/);
    await assert.rejects(live.reserveHour("", "start"), /400/);
    assert.equal(await live.reserveHour("cco", "start"), hour + 120_000);
    t.mock.timers.setTime(T + 3 * hour);
    assert.equal(await live.reserveHour("cco", "start"), hour + 120_000);
    t.mock.timers.setTime(T + 4 * hour);
    assert.equal(await live.reserveHour("cco"), 120_000);
    t.mock.timers.setTime(T + 4 * hour + 120_000);
    assert.equal(await live.reserveHour("cco"), 0);
  });

  it("keeps a refresh cooldown across restarts without spending a poll reservation", async (t) => {
    const env = { LIVE: d1(), STORE: bucket([]) };
    env.LIVE.db.exec("DROP TABLE poll_reservations");
    t.mock.timers.enable({ apis: ["Date"], now: T });
    t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) =>
      handleStore(new Request(url, init), env),
    );
    const start = () => liveStore("https://live.invalid", "test");
    assert.equal(await start().reserveHour("ea", "refresh"), 0);
    t.mock.timers.setTime(T + 60_000);
    assert.equal(await start().reserveHour("ea", "refresh"), 3_540_000);
    assert.equal(await start().reserveHour("ea"), 0);
    assert.equal(await start().lastPass("ea"), null);
    assert.equal(await start().lastCleanPass("ea"), null);
    t.mock.timers.setTime(T + 3_600_000);
    assert.equal(await start().reserveHour("ea", "refresh"), 0);
  });

  it("refuses to reserve when the existing poll history cannot be read", async () => {
    const db = d1();
    db.db.exec("DROP TABLE polls");
    await assert.rejects(reserveHour(db, "ea", T), /no such table.*polls/);
  });

  it("refuses to reserve if an old store cannot create the table", async () => {
    const db = d1();
    db.db.exec("DROP TABLE poll_reservations; PRAGMA query_only = ON");
    await assert.rejects(reserveHour(db, "ea", T), /readonly/);
  });

  it("rejects even a granted reservation at the reply deadline", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: T });
    t.mock.method(globalThis, "fetch", async () => {
      t.mock.timers.setTime(T + 120_000);
      return Response.json({ wait: 0 });
    });
    await assert.rejects(liveStore("https://live.invalid").reserveHour("ea"), /arrived late/);
  });

  it("keeps a reservation after the worker's reply is lost", async (t) => {
    const env = { LIVE: d1(), STORE: bucket([]) };
    const store = liveStore("https://live.invalid", "test");
    let lost = true;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      const reply = await handleStore(new Request(url, init), env);
      if (lost) {
        lost = false;
        throw new Error("timeout");
      }
      return reply;
    });
    await assert.rejects(store.reserveHour("ea"), /timeout/);
    assert.ok((await store.reserveHour("ea")) > 0);
    assert.equal(await store.reserveHour("other"), 0);
    env.LIVE.db.exec("DROP TABLE polls");
    await assert.rejects(store.reserveHour("third"), /no such table.*polls/);
  });

  /** An R2 bucket holding `keys`, listing `page` keys at a time. */
  function bucket(keys: string[], page = 1000) {
    const held = new Set(keys);
    const store: Bucket & { held: Set<string> } = {
      held,
      put: async (key: string) => void held.add(key),
      delete: async (gone: string[]) => gone.forEach((k) => held.delete(k)),
      list: async ({ prefix = "", delimiter, cursor }) => {
        const under = [...held].filter((k) => k.startsWith(prefix)).sort();
        const folders = new Set<string>();
        const objects: { key: string }[] = [];
        for (const key of under) {
          const cut = delimiter ? key.indexOf(delimiter, prefix.length) : -1;
          if (cut >= 0) folders.add(key.slice(0, cut + 1));
          else objects.push({ key });
        }
        const start = Number(cursor ?? 0);
        const slice = objects.slice(start, start + page);
        const truncated = start + page < objects.length;
        return {
          objects: slice,
          delimitedPrefixes: start ? [] : [...folders],
          truncated,
          cursor: truncated ? String(start + page) : undefined,
        };
      },
    };
    return store;
  }

  it("puts only daily files inside the D1 window on R2", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: T });
    const env = { LIVE: d1(), STORE: bucket([]) };
    const send = (key: string) =>
      handleStore(new Request(`http://live/files/${key}`, { method: "PUT", body: "x" }), env);
    assert.equal((await send("ea/recent/2026-11-20.parquet")).status, 200);
    assert.equal((await send("ea/recent/2026-11-31.parquet")).status, 400);
    assert.equal((await send("ea/recent/2026-11-11.parquet")).status, 400);
    assert.equal((await send("ea/recent/2026-11-21.parquet")).status, 400);
    assert.equal((await send("marine-institute/recent/2026-11-20.parquet")).status, 200);
    assert.equal((await send("recent/ea/2026-11-20.parquet")).status, 400);
    assert.equal((await send("ea/1/levels/1/2026.parquet")).status, 400);
    assert.equal((await send("ea/recent/../../stations.parquet")).status, 400);
    assert.equal((await send(".state/recent/2026-11-20.parquet")).status, 400);
    assert.deepEqual([...env.STORE.held].sort(), [
      "ea/recent/2026-11-20.parquet",
      "marine-institute/recent/2026-11-20.parquet",
    ]);
  });

  it("deletes each source's daily files of days before the cutoff, and nothing else", async () => {
    const keep = [
      "stations.parquet",
      "ea/stations.parquet",
      "ea/recent/2026-11-04.parquet",
      "ea/x/levels/1/2020.parquet",
      ".state/migrations.json",
      "rws/recent/2026-12-01.parquet",
    ];
    const old = [
      "ea/recent/2026-11-03.parquet",
      "ea/recent/2026-10-01.parquet",
      "rws/recent/2026-11-01.parquet",
    ];
    const store = bucket([...keep, ...old], 1);
    const deleted = await expireDailyFiles(store, "2026-11-04");
    assert.deepEqual(deleted.sort(), old.sort());
    assert.deepEqual([...store.held].sort(), keep.sort());
  });

  it("keeps deleting the other sources' files when one source's listing fails, then fails", async () => {
    const store = bucket(["ea/recent/2026-01-01.parquet", "rws/recent/2026-01-01.parquet"]);
    const list = store.list;
    store.list = async (options) => {
      if (options.prefix === "ea/recent/") throw new Error("R2 is down");
      return list(options);
    };
    await assert.rejects(
      expireDailyFiles(store, "2026-11-04"),
      /deleted 1 daily files, then failed on ea\/: R2 is down/,
    );
    assert.deepEqual([...store.held], ["ea/recent/2026-01-01.parquet"]);
  });

  it("keeps the daily files as long as paths.ts says, at the key it builds for every source", () => {
    assert.equal(DAILY_FILE_DAYS, RECENT_DAYS);
    for (const source of Object.keys(sources)) {
      const key = recentDayPath("", source, "2026-11-20");
      assert.deepEqual(DAILY_FILE.exec(key)?.slice(1), [source, "2026-11-20"], key);
    }
  });
});

describe("the live alert", () => {
  const HOUR = 3_600_000;
  /** A pass of `source` that finished at `finished`. */
  const pass = (db: { db: DatabaseSync }, source: string, finished: number, ok: 0 | 1) =>
    db.db
      .prepare(`INSERT INTO polls VALUES (?, ?, ?, '[]', ?, 1, ?, 0, '[]', '[]', 0, 0)`)
      .run(source, finished - 60_000, finished, ok, ok);

  /** GitHub with `issues` open, refusing the calls `refuse` matches and never answering those `stall` matches. */
  function github(
    issues: { number: number; title: string; pull_request?: object }[],
    refuse = (_: string) => false,
    stall = (_: string) => false,
  ) {
    const calls: string[] = [];
    const fetcher = (async (url: string | URL | Request, init: RequestInit = {}) => {
      const path = String(url).replace("https://api.github.com/repos/openwatersio/stillwell/", "");
      const call = `${init.method ?? "GET"} ${path}`;
      calls.push(call);
      if (refuse(call)) return new Response("Resource not accessible", { status: 403 });
      if (stall(call))
        return new Promise<Response>((_, reject) =>
          init.signal?.addEventListener("abort", () => reject(init.signal!.reason)),
        );
      return Response.json(path.startsWith("issues?") ? issues : {});
    }) as typeof fetch;
    return { calls, fetcher };
  }

  it("opens an issue for a source with no clean pass and closes one for a source with a clean pass", async () => {
    const db = d1();
    pass(db, "ea", T - STALE_MS - HOUR, 1);
    pass(db, "ea", T - HOUR, 0);
    pass(db, "rws", T - HOUR, 1);
    const { calls, fetcher } = github([{ number: 7, title: "Live polling is failing for rws" }]);
    await alert(db, "token", T, fetcher);
    assert.deepEqual(calls.slice(1), ["POST issues", "PATCH issues/7"]);
  });

  it("handles every issue when a GitHub call for one fails, then throws the failure", async () => {
    const db = d1();
    for (const source of ["dmi", "ea", "rws"]) pass(db, source, T - HOUR, 1);
    const { calls, fetcher } = github(
      [
        { number: 1, title: "Live polling is failing for dmi" },
        { number: 2, title: "Live polling is failing for ea" },
        { number: 3, title: "Live polling is failing for rws" },
      ],
      (call) => call === "PATCH issues/1",
    );
    await assert.rejects(
      alert(db, "token", T, fetcher),
      /^Error: Live polling is failing for dmi: GitHub issues\/1: 403/,
    );
    assert.deepEqual(calls.slice(1), ["PATCH issues/1", "PATCH issues/2", "PATCH issues/3"]);
  });

  it("gives up on a GitHub call that doesn't answer and carries on", async () => {
    const db = d1();
    for (const source of ["dmi", "ea"]) pass(db, source, T - HOUR, 1);
    const { calls, fetcher } = github(
      [
        { number: 1, title: "Live polling is failing for dmi" },
        { number: 2, title: "Live polling is failing for ea" },
      ],
      undefined,
      (call) => call === "PATCH issues/1",
    );
    await assert.rejects(alert(db, "token", T, fetcher, 10), /failing for dmi: .*timeout/i);
    assert.deepEqual(calls.slice(1), ["PATCH issues/1", "PATCH issues/2"]);
  });

  it("closes every open issue with the title", async () => {
    const db = d1();
    pass(db, "rws", T - HOUR, 1);
    const { calls, fetcher } = github([
      { number: 3, title: "Live polling is failing for rws" },
      { number: 4, title: "Live polling is failing for rws" },
    ]);
    await alert(db, "token", T, fetcher);
    assert.deepEqual(calls.slice(1), ["PATCH issues/3", "PATCH issues/4"]);
  });

  it("takes no pull request with an alert's title for its issue", async () => {
    const db = d1();
    pass(db, "ea", T - HOUR, 0);
    pass(db, "rws", T - HOUR, 1);
    const { calls, fetcher } = github([
      { number: 5, title: "Live polling is failing for ea", pull_request: {} },
      { number: 6, title: "Live polling is failing for rws", pull_request: {} },
    ]);
    await alert(db, "token", T, fetcher);
    assert.deepEqual(calls.slice(1), ["POST issues"]);
  });
});
