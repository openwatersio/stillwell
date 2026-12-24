import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import * as estonia from "../src/sources/keskkonnaagentuur/index.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/keskkonnaagentuur-${name}.json`, import.meta.url), "utf8");

type Row = Record<string, string | number | null>;
const rowsOf = (name: string) => JSON.parse(fixture(name)) as Row[];

const requested: URL[] = [];

/** Answers a query from `rows` as the service does: its station and time filters, its order and its limit. */
function serve(rows: Row[]): void {
  requested.length = 0;
  setTransport(async (address) => {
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
        String(r.timeline_ts_utc) < to,
    );
    if (query.get("order")?.startsWith("timeline_ts_utc.desc")) found.reverse();
    return JSON.stringify(found.slice(0, Number(query.get("limit") ?? 20_000)));
  });
}

afterEach(() => setTransport(fetchText));
estonia.pacing.requestMs = 0;

const at = (iso: string) => new Date(iso);
const changed = (name: string, change: (row: Row) => Row): string =>
  JSON.stringify(rowsOf(name).map((r, i) => (i === 1 ? change(r) : r)));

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
    const rows = estonia.parse(fixture("kunda-dst"), "26045");
    assert.equal(rows.length, 10);
    assert.ok(rows.every((r, i) => i === 0 || r.time - rows[i - 1]!.time === 3_600_000));
    const shifted = changed("kunda-dst", (r) => ({
      ...r,
      timeline_ts_local: String(r.timeline_ts_utc),
    }));
    assert.throws(() => estonia.parse(shifted, "26045"), /isn't Estonia's local time/);
  });

  it("leaves out an hour with no value", async () => {
    const rows = rowsOf("ruhnu-null");
    const empty = rows.filter((r) => r.vaartus === null).length;
    assert.ok(empty > 0);
    serve(rows);
    const got = await estonia.levels(
      "26227",
      at("2014-07-26T00:00:00Z"),
      at("2014-07-28T12:00:00Z"),
    );
    assert.equal(got.length, rows.length - empty);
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

  it("refuses a response cut at the service's row limit", () => {
    const row = rowsOf("kunda-dst")[0]!;
    const full = JSON.stringify(Array.from({ length: 20_000 }, () => row));
    assert.throws(() => estonia.parse(full, "26045"), /row limit/);
  });

  it("refuses rows of another station, series or shape, and a repeated or off-hour time", () => {
    const refuses = (change: (row: Row) => Row, why: RegExp) =>
      assert.throws(() => estonia.parse(changed("kunda-dst", change), "26045"), why);
    refuses((r) => ({ ...r, jaam_kood: 26115 }), /another station or series/);
    refuses((r) => ({ ...r, aegrida_nimi: "WL max" }), /another station or series/);
    refuses((r) => ({ ...r, vaartus: "5" }), /can't read/);
    refuses((r) => ({ ...r, timeline_ts_utc: "2024-10-26T21:10:00" }), /can't read/);
    refuses(() => rowsOf("kunda-dst")[0]!, /out of order/);
    assert.throws(() => estonia.parse('{"message":"x"}', "26045"), /isn't a list/);
  });

  it("asks a year at a time, so no answer reaches the row limit", async () => {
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

  it("asks nothing of the years before the record", async () => {
    serve([]);
    assert.deepEqual(
      await estonia.levels("26045", at("2005-01-01T00:00:00Z"), at("2012-01-01T00:00:00Z")),
      [],
    );
    assert.equal(requested.length, 0);
  });

  it("lists every coastal station once, linked to Copernicus's relay of the same gauge", async () => {
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 11);
    const recent = rowsOf("stations").map((r): Row => ({
      ...r,
      timeline_ts_utc: day + String(r.timeline_ts_utc).slice(11),
    }));
    serve(recent);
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
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 11);
    const rows = rowsOf("stations").map((r): Row => ({
      ...r,
      timeline_ts_utc:
        r.jaam_kood === 86120 ? "2020-03-01T10:00:00" : day + String(r.timeline_ts_utc).slice(11),
    }));
    serve(rows);
    const stations = await estonia.stations();
    assert.equal(stations.length, 15);
    assert.equal(stations.find((s) => s.source_id === "86120")!.status, "inactive");
    serve(rows.filter((r) => r.jaam_kood !== 86120));
    await assert.rejects(estonia.stations(), /no levels for station 86120/);
  });
});
