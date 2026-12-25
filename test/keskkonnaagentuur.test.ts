import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { yearsToFetch } from "../src/backfill.ts";
import { Flag } from "../src/schema.ts";
import * as estonia from "../src/sources/keskkonnaagentuur/index.ts";
import { planFor } from "../src/sources/schedule.ts";
import { writeObservations } from "../src/store/parquet.ts";
import { seriesDir, seriesPath } from "../src/store/paths.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/keskkonnaagentuur-${name}.json`, import.meta.url), "utf8");

type Row = Record<string, string | number | null>;
const rowsOf = (name: string) => JSON.parse(fixture(name)) as Row[];

const requested: URL[] = [];
const realFetch = globalThis.fetch;

/**
 * Answers a query from `rows` as the service does: its station, time and value filters, its order, its limit,
 * the most rows it sends (`most`), and the total where it's asked to count.
 */
function serve(rows: Row[], most = 20_000): void {
  requested.length = 0;
  globalThis.fetch = (async (address: string, init?: RequestInit) => {
    const url = new URL(address);
    requested.push(url);
    const query = url.searchParams;
    const codes = query.get("jaam_kood")?.match(/\d+/g);
    const times = query.getAll("timeline_ts_utc");
    const from = times.find((t) => t.startsWith("gte."))?.slice(4) ?? "";
    const to = times.find((t) => t.startsWith("lt."))?.slice(3) ?? "9";
    const found = rows.filter(
      (r) =>
        (!codes || codes.includes(String(r.jaam_kood))) &&
        String(r.timeline_ts_utc) >= from &&
        String(r.timeline_ts_utc) < to &&
        (query.get("vaartus") !== "not.is.null" || r.vaartus !== null),
    );
    if (query.get("order")?.startsWith("timeline_ts_utc.desc"))
      found.sort((a, b) => (String(a.timeline_ts_utc) < String(b.timeline_ts_utc) ? 1 : -1));
    const sent = found.slice(0, Math.min(most, Number(query.get("limit") ?? most)));
    const counted = new Headers(init?.headers).get("prefer") === "count=exact";
    const range = sent.length ? `0-${sent.length - 1}` : "*";
    return new Response(JSON.stringify(sent), {
      headers: { "content-range": `${range}/${counted ? found.length : "*"}` },
    });
  }) as typeof fetch;
}

afterEach(() => (globalThis.fetch = realFetch));
estonia.pacing.requestMs = 0;

const at = (iso: string) => new Date(iso);
/** `rows` moved to the same hours of yesterday. */
const yesterday = (rows: Row[]): Row[] => {
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 11);
  return rows.map((r) => ({ ...r, timeline_ts_utc: day + String(r.timeline_ts_utc).slice(11) }));
};
const changed = (name: string, change: (row: Row) => Row): Row[] =>
  rowsOf(name).map((r, i) => (i === 1 ? change(r) : r));

describe("keskkonnaagentuur", () => {
  it("reads centimeters above the gauge zero as meters in EH2000, at the middle of each hour", async () => {
    serve(rowsOf("kunda-new-year"));
    const got = await estonia.levels(
      "26045",
      at("2024-12-31T18:00:00Z"),
      at("2024-12-31T20:00:00Z"),
    );
    assert.deepEqual(got, [
      { time: Date.parse("2024-12-31T18:30:00Z"), level: 0.62, flag: Flag.good },
      { time: Date.parse("2024-12-31T19:30:00Z"), level: 0.612, flag: Flag.good },
    ]);
  });

  it("keeps the values whose half hours the window holds", async () => {
    serve(rowsOf("kunda-new-year"));
    const got = await estonia.levels(
      "26045",
      at("2024-12-31T19:30:00Z"),
      at("2024-12-31T20:30:00Z"),
    );
    assert.deepEqual(
      got.map((o) => new Date(o.time).toISOString()),
      ["2024-12-31T19:30:00.000Z"],
    );
  });

  it("flags values of a year the agency hasn't replaced preliminary, and good once it has", async () => {
    const read = () =>
      estonia.levels("26045", at("2024-12-31T22:00:00Z"), at("2025-01-01T02:00:00Z"));
    serve(rowsOf("kunda-new-year"));
    assert.deepEqual(
      (await read()).map((o) => o.flag),
      [Flag.good, Flag.good, Flag.preliminary, Flag.preliminary],
    );
    const { through } = estonia.checked;
    estonia.checked.through = 2025;
    try {
      assert.ok((await read()).every((o) => o.flag === Flag.good));
    } finally {
      estonia.checked.through = through;
    }
  });

  it("reads UTC through the end of summer time, and refuses a local time that isn't Estonia's", () => {
    const rows = estonia.parse(rowsOf("kunda-dst"), "26045");
    assert.equal(rows.length, 10);
    assert.ok(rows.every((r, i) => i === 0 || r.time - rows[i - 1]!.time === 3_600_000));
    const shifted = changed("kunda-dst", (r) => ({
      ...r,
      timeline_ts_local: String(r.timeline_ts_utc),
    }));
    assert.throws(() => estonia.parse(shifted, "26045"), /isn't Estonia's local time/);
  });

  it("leaves out an hour with no value", async () => {
    const window = [at("2014-07-26T00:00:00Z"), at("2014-07-28T12:00:00Z")] as const;
    const nulls = rowsOf("ruhnu-null");
    assert.ok(nulls.every((r) => r.vaartus === null));
    const last = { ...nulls.at(-1)!, vaartus: 512.3 };
    serve([...nulls.slice(0, -1), last]);
    assert.deepEqual(
      (await estonia.levels("26227", ...window)).map((o) => o.level),
      [0.123],
    );
    // Another station's value shows the service was up.
    serve([...nulls, { ...last, jaam_kood: 26045 }]);
    assert.deepEqual(await estonia.levels("26227", ...window), []);
  });

  it("marks the hours inside a long straight line interpolated, and not its ends", async () => {
    serve(rowsOf("parnu-fill"));
    const got = await estonia.levels(
      "41803",
      at("2012-02-21T00:00:00Z"),
      at("2012-02-25T00:00:00Z"),
    );
    const filled = got.filter((o) => o.flag === Flag.interpolated);
    assert.equal(new Date(filled[0]!.time).toISOString(), "2012-02-22T12:30:00.000Z");
    assert.equal(new Date(filled.at(-1)!.time).toISOString(), "2012-02-23T12:30:00.000Z");
    assert.equal(filled.length, 25);
  });

  it("marks a straight line the same whichever window reads it", async () => {
    serve(rowsOf("parnu-fill"));
    const got = await estonia.levels(
      "41803",
      at("2012-02-22T20:00:00Z"),
      at("2012-02-22T23:00:00Z"),
    );
    assert.deepEqual(
      got.map((o) => o.flag),
      [Flag.interpolated, Flag.interpolated, Flag.interpolated],
    );
  });

  it("refuses levels or a station list the service cut", async () => {
    const window = [at("2024-12-31T00:00:00Z"), at("2025-01-02T00:00:00Z")] as const;
    const rows = rowsOf("kunda-new-year");
    serve(rows, rows.length);
    assert.ok((await estonia.levels("26045", ...window)).length);
    serve(rows, rows.length - 1);
    await assert.rejects(estonia.levels("26045", ...window), /isn't whole/);
    serve(yesterday(rowsOf("stations")), 5);
    await assert.rejects(estonia.stations(), /isn't whole/);
  });

  it("flags a straight line from ten hours inside it and a centimeter's rise", async () => {
    const start = Date.parse("2024-01-10T00:00:00Z");
    const line = (inside: number, rise: number) =>
      Array.from({ length: inside + 2 }, (_, i): Row => {
        const time = start + i * 3_600_000;
        return {
          ...rowsOf("kunda-new-year")[0]!,
          timeline_ts_utc: new Date(time).toISOString().slice(0, 19),
          timeline_ts_local: new Date(time + 2 * 3_600_000).toISOString().slice(0, 19),
          vaartus: Math.round((500 + (rise * i) / (inside + 1)) * 100) / 100,
        };
      });
    const filled = async (rows: Row[]) => {
      serve(rows);
      const got = await estonia.levels("26045", new Date(start), new Date(start + 86_400_000));
      return got.filter((o) => o.flag === Flag.interpolated).length;
    };
    assert.equal(await filled(line(10, 1)), 10);
    assert.equal(await filled(line(9, 1)), 0);
    assert.equal(await filled(line(10, 0.99)), 0);
  });

  it("leaves a straight line in a year not yet replaced preliminary", async () => {
    serve(rowsOf("parnu-fill"));
    const { through } = estonia.checked;
    estonia.checked.through = 2011;
    try {
      const got = await estonia.levels(
        "41803",
        at("2012-02-22T20:00:00Z"),
        at("2012-02-22T23:00:00Z"),
      );
      assert.deepEqual(
        got.map((o) => o.flag),
        [Flag.preliminary, Flag.preliminary, Flag.preliminary],
      );
    } finally {
      estonia.checked.through = through;
    }
  });

  it("refuses rows of another station, series or shape, and a repeated or off-hour time", () => {
    const refuses = (change: (row: Row) => Row, why: RegExp) =>
      assert.throws(() => estonia.parse(changed("kunda-dst", change), "26045"), why);
    refuses((r) => ({ ...r, jaam_kood: 26115 }), /another station or series/);
    refuses((r) => ({ ...r, aegrida_nimi: "WL max" }), /another station or series/);
    refuses((r) => ({ ...r, vaartus: "5" }), /can't read/);
    refuses((r) => ({ ...r, timeline_ts_utc: "2024-10-26T21:10:00" }), /can't read/);
    refuses(() => rowsOf("kunda-dst")[0]!, /out of order/);
  });

  it("asks a year at a time, well inside the service's row limit", async () => {
    const row = rowsOf("kunda-new-year")[0]!;
    const winter = ["2023", "2024", "2025"].map((year) => ({
      ...row,
      timeline_ts_utc: `${year}-01-10T10:00:00`,
      timeline_ts_local: `${year}-01-10T12:00:00`,
    }));
    serve(winter);
    const got = await estonia.levels(
      "26045",
      at("2023-01-01T00:00:00Z"),
      at("2025-07-01T00:00:00Z"),
    );
    assert.equal(got.length, 3);
    assert.equal(requested.length, 3);
  });

  it("takes no values as none only where the service holds other coastal values", async () => {
    serve(rowsOf("kunda-new-year"));
    const window = [at("2024-12-31T00:00:00Z"), at("2025-01-02T00:00:00Z")] as const;
    assert.deepEqual(await estonia.levels("26115", ...window), []);
    serve([]);
    await assert.rejects(estonia.levels("26115", ...window), /no coastal levels at all/);
    // Values arrive a day late, so the newest days are empty at every station.
    const now = Date.now();
    assert.deepEqual(await estonia.levels("26115", new Date(now - 3_600_000), new Date(now)), []);
  });

  it("judges an empty answer on the values inside the window", async () => {
    const window = [at("2025-01-01T12:00:00Z"), at("2025-01-02T00:00:00Z")] as const;
    // The station's values the day before are only the window's context.
    const rows = rowsOf("kunda-new-year").filter((r) => String(r.timeline_ts_utc) < "2025");
    assert.ok(rows.length);
    serve(rows);
    await assert.rejects(estonia.levels("26045", ...window), /no coastal levels at all/);
    // Hours listed with no value anywhere are an outage too.
    const nulls = rowsOf("ruhnu-null").map((r) => ({ ...r, vaartus: null }));
    serve(nulls);
    await assert.rejects(
      estonia.levels("26227", at("2014-07-26T00:00:00Z"), at("2014-07-28T12:00:00Z")),
      /no coastal levels at all/,
    );
  });

  it("asks nothing of a year that hasn't begun", async () => {
    serve([]);
    const next = new Date().getUTCFullYear() + 1;
    assert.deepEqual(
      await estonia.levels(
        "26045",
        new Date(Date.UTC(next, 0, 1)),
        new Date(Date.UTC(next + 1, 0, 1)),
      ),
      [],
    );
    assert.equal(requested.length, 0);
  });

  it("asks nothing of the years before the record", async () => {
    serve([]);
    assert.deepEqual(
      await estonia.levels("26045", at("2005-01-01T00:00:00Z"), at("2012-01-01T00:00:00Z")),
      [],
    );
    assert.equal(requested.length, 0);
  });

  it("lists every coastal station once, linked to Copernicus's relay of the same gauge", async () => {
    serve(yesterday(rowsOf("stations")));
    const stations = await estonia.stations();
    assert.equal(stations.length, 15);
    const virtsu = stations.find((s) => s.source_id === "26128")!;
    assert.deepEqual(
      [virtsu.id, virtsu.name, virtsu.lat, virtsu.lon, virtsu.datum, virtsu.status],
      ["keskkonnaagentuur/26128", "Virtsu", 58.574836, 23.510173, "EH2000", "active"],
    );
    // Copernicus's Virtsu is another agency's gauge at the same harbor.
    assert.deepEqual(virtsu.same_as, ["cmems/Virtsu2"]);
    assert.ok(stations.every((s) => s.same_as.length === 1 && !s.live && s.interval_s === 3600));
  });

  it("keeps a quiet station from its last value, inactive, and fails when one is gone", async () => {
    const rows = yesterday(rowsOf("stations")).map((r): Row =>
      r.jaam_kood === 86120 ? { ...r, timeline_ts_utc: "2020-03-01T10:00:00" } : r,
    );
    serve(rows);
    const stations = await estonia.stations();
    assert.equal(stations.length, 15);
    assert.equal(stations.find((s) => s.source_id === "86120")!.status, "inactive");
    serve(rows.filter((r) => r.jaam_kood !== 86120));
    await assert.rejects(estonia.stations(), /no levels for station 86120/);
  });

  it("takes a station's status from its last value, not from hours listed with none", async () => {
    const rows = yesterday(rowsOf("stations")).flatMap((r): Row[] =>
      r.jaam_kood === 86120
        ? [
            { ...r, vaartus: 520, timeline_ts_utc: "2020-03-01T10:00:00" },
            { ...r, vaartus: null },
          ]
        : [r],
    );
    serve(rows);
    const stations = await estonia.stations();
    assert.equal(stations.find((s) => s.source_id === "86120")!.status, "inactive");
  });

  it("refuses a station's row of another station or an impossible day", async () => {
    const rows = yesterday(rowsOf("stations"));
    const answer = (sent: Row[]) => {
      globalThis.fetch = (async () =>
        new Response(JSON.stringify(sent), {
          headers: { "content-range": `0-${sent.length - 1}/${sent.length}` },
        })) as typeof fetch;
    };
    // Every query answers with the same rows, so the one for Mõntu alone gets another station's.
    answer(rows.filter((r) => r.jaam_kood !== 86120));
    await assert.rejects(estonia.stations(), /describes station 86120 as/);
    answer([...rows, { ...rows[0]!, jaam_kood: 99999 }]);
    await assert.rejects(estonia.stations(), /describes station 99999 as/);
    answer(rows.map((r, i) => (i ? r : { ...r, timeline_ts_utc: "2026-11-31T00:00:00" })));
    await assert.rejects(estonia.stations(), /describes station \d+ as/);
  });

  it("gives each station's share of telemetry values, and fails with none to judge", async () => {
    const row = rowsOf("kunda-new-year")[0]!;
    const hours = (code: number, count: number, cm: (i: number) => number | null): Row[] =>
      Array.from({ length: count }, (_, i) => ({
        ...row,
        jaam_kood: code,
        timeline_ts_utc: new Date(Date.UTC(2025, 0, 1) + i * 3_600_000).toISOString().slice(0, 19),
        vaartus: cm(i),
      }));
    serve([
      ...hours(26045, 100, (i) => (i % 10 ? 500.12 : 500.1)),
      ...hours(26115, 100, () => 500.1),
      // Too few to judge.
      ...hours(26120, 5, () => 500.1),
    ]);
    assert.deepEqual(
      [...(await estonia.telemetryShares(2025))],
      [
        ["26045", 0.9],
        ["26115", 0],
      ],
    );
    serve(hours(26045, 100, () => null));
    await assert.rejects(estonia.telemetryShares(2025), /no station has enough values/);
    serve([]);
    await assert.rejects(estonia.telemetryShares(2025), /no station has enough values/);
  });

  it("reads quiet stations too in the monthly refetch", async () => {
    assert.deepEqual(await planFor("refetch", estonia.source, at("2027-01-09T00:00:00Z")), [
      ["all", "2026-11-01", "2027-02-01", "--with-inactive"],
      ["all", "2024", "2025", "--refetch", "--with-inactive"],
      ["preliminary", "2024", "2027-02-01"],
    ]);
  });

  it("reads the newest checked year again although the store holds it whole and final", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-estonia-"));
    try {
      const months = [...Array(12).keys()].map((m) => ({
        time: Date.UTC(2024, m, 28, 12),
        level: 1,
        flag: Flag.good,
      }));
      await writeObservations(
        seriesPath(root, "levels", "keskkonnaagentuur", "26045", 2024),
        months,
        "EH2000",
      );
      const now = at("2027-01-09T00:00:00Z");
      const plan = await planFor("refetch", estonia.source, now);
      const run = plan.find(([who, start]) => who === "all" && start === "2024")!;
      const years = await yearsToFetch(
        seriesDir(root, "levels", "keskkonnaagentuur", "26045"),
        at(`${run[1]}-01-01T00:00:00Z`),
        at(`${run[2]}-01-01T00:00:00Z`),
        run.includes("--refetch") ? "none" : "complete",
        now.getTime(),
      );
      assert.equal(years.fetch.length, 1);
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});
