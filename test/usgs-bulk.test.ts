import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { fetchText, PastDeadline, setDeadline, setTransport } from "../src/http.ts";
import { Flag, type Station } from "../src/schema.ts";
import { sources } from "../src/sources/index.ts";
import { pacing } from "../src/sources/usgs/index.ts";
import { readParquetBytes } from "../src/store/parquet.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SERIES = "48bb7a60b9d143b78740055f5691ba94";
const now = Date.now();
const start = Math.floor(now / DAY) * DAY - 2 * DAY;

const station = {
  id: "usgs/09471550",
  source: "usgs",
  source_id: "09471550",
  datum: "GAGE",
  time_series_id: SERIES,
  parameter_code: "00065",
  statistic_id: "00011",
  series_begin: "2007-10-01T07:00:00+00:00",
  series_end: null,
} as unknown as Station;

interface Row {
  time: number;
  value: string | null;
  approval_status?: string;
  qualifier?: (string | null)[] | null;
  last_modified?: number;
  time_series_id?: string;
  monitoring_location_id?: string;
  parameter_code?: string;
  statistic_id?: string;
  unit_of_measure?: string;
}

const iso = (time: number) => new Date(time).toISOString().replace(".000Z", "+00:00");

/** Rows as USGS's files hold them: its columns, its types and its order. */
async function parquet(rows: Row[]): Promise<Buffer> {
  const path = join(mkdtempSync(join(tmpdir(), "usgs-bulk-")), "hot.parquet");
  const db = await (await DuckDBInstance.create(":memory:")).connect();
  const text = (v: string | null | undefined) =>
    v == null ? "NULL" : `'${v.replaceAll("'", "''")}'`;
  const values = rows.map(
    (r, i) =>
      `(${i}, ${text(r.time_series_id ?? SERIES)}, ${text(r.monitoring_location_id ?? "USGS-09471550")}, ${text(r.parameter_code ?? "00065")}, ${text(r.statistic_id ?? "00011")}, ${text(iso(r.time))}::TIMESTAMPTZ, ${text(r.value)}::VARCHAR, ${text(r.unit_of_measure ?? "ft")}, ${text(r.approval_status ?? "Provisional")}, ${r.qualifier ? `[${r.qualifier.map(text).join(", ")}]` : "NULL"}::VARCHAR[], ${text(iso(r.last_modified ?? now - HOUR))}::TIMESTAMPTZ, 'UNKWN')`,
  );
  await db.run(
    `COPY (SELECT * EXCLUDE (i) FROM (VALUES ${values.join(", ")}) t(i, time_series_id, monitoring_location_id, parameter_code, statistic_id, time, value, unit_of_measure, approval_status, qualifier, last_modified, method_category) ORDER BY i) TO '${path}' (FORMAT parquet, COMPRESSION zstd)`,
  );
  return readFileSync(path);
}

/** The same rows as a page of the API. */
const page = (rows: Row[]) =>
  JSON.stringify({
    type: "FeatureCollection",
    numberReturned: rows.length,
    features: rows.map((r) => ({
      type: "Feature",
      properties: {
        time: iso(r.time),
        value: r.value,
        approval_status: r.approval_status ?? "Provisional",
        qualifier: r.qualifier ?? null,
      },
      geometry: null,
    })),
  });

const source = sources.usgs!;
const serve = (bytes: Buffer) => setTransport(async () => bytes.toString("base64"));
const span = [new Date(start), new Date(start + DAY)] as const;

describe("usgs's bulk file", () => {
  pacing.requestMs = 0;
  pacing.fileMs = 0;
  afterEach(() => {
    setTransport(fetchText);
    setDeadline(Infinity);
    pacing.fileMs = 0;
  });

  // Every shape the adapter converts: each flag, a null and an empty value, and a null in a list of qualifiers.
  const rows: Row[] = [
    { time: start - HOUR, value: "1.00" },
    { time: start, value: "3.28" },
    { time: start + HOUR, value: "3.281", approval_status: "Approved" },
    { time: start + 2 * HOUR, value: "-0.10", qualifier: ["ICE"] },
    {
      time: start + 3 * HOUR,
      value: "2.5",
      approval_status: "Approved",
      qualifier: ["ESTIMATED", null],
    },
    { time: start + 4 * HOUR, value: null, qualifier: ["EQUIP"] },
    { time: start + 5 * HOUR, value: "", qualifier: ["SEASONAL"] },
    { time: start + 6 * HOUR, value: "99999999" },
    { time: start + 7 * HOUR, value: "2.6", approval_status: "Approved", qualifier: ["REVISED"] },
    { time: start + 30 * HOUR, value: "9.99" },
  ];

  it("gives the levels the API gives for the same readings, through the registry's source", async () => {
    setTransport(async () => page(rows));
    const asked = await source.observations!(station, ...span);
    const urls: string[] = [];
    const bytes = await parquet(rows);
    setTransport(async (url) => {
      urls.push(url);
      return bytes.toString("base64");
    });
    const file = await source.bulk!(station, readParquetBytes);
    assert.deepEqual(await source.observations!(station, ...span, file), asked);
    assert.deepEqual(
      asked.map((r) => [(r.time - start) / HOUR, r.level, r.flag]),
      [
        [0, 0.9997, Flag.preliminary],
        [1, 1, Flag.good],
        [2, -0.0305, Flag.suspect],
        [3, 0.762, Flag.interpolated],
        [7, 0.7925, Flag.good],
      ],
    );
    // One file, and no request to the API.
    assert.deepEqual(urls, [
      "https://api.waterdata.usgs.gov/stac-files/continuous/USGS-09471550/USGS-09471550-hot.parquet",
    ]);
    assert.deepEqual([file.from, file.to], [start - HOUR, start + 30 * HOUR]);
    assert.equal(file.modified, now - HOUR);
  });

  it("reads the station's own series, and fails where the file has none of it", async () => {
    const other = { time_series_id: "267478b129f7447a9bb027b2c53b65c4" };
    serve(await parquet([...rows.map((r) => ({ ...r, ...other, value: "7" })), rows[1]!]));
    const file = await source.bulk!(station, readParquetBytes);
    assert.equal(file.rows.length, 1);
    serve(await parquet(rows.map((r) => ({ ...r, ...other }))));
    await assert.rejects(source.bulk!(station, readParquetBytes), /has no readings of series/);
  });

  it("fails where a row of the series is another quantity, rather than read on without it", async () => {
    for (const fields of [
      { monitoring_location_id: "USGS-99999999" },
      { parameter_code: "00060" },
      { statistic_id: "00003" },
      { unit_of_measure: "m" },
    ]) {
      serve(await parquet(rows.map((r, i) => (i === 2 ? { ...r, ...fields } : r))));
      await assert.rejects(source.bulk!(station, readParquetBytes), /has series .* as /);
    }
  });

  it("fails where two rows have one time, in either order, or one has none", async () => {
    const twice = { time: start, value: "9" };
    for (const all of [
      [...rows, twice],
      [twice, ...rows],
    ]) {
      serve(await parquet(all));
      await assert.rejects(source.bulk!(station, readParquetBytes), /two readings of series/);
    }
    const row = {
      time: null,
      last_modified: now,
      monitoring_location_id: "USGS-09471550",
      parameter_code: "00065",
      statistic_id: "00011",
      unit_of_measure: "ft",
    };
    await assert.rejects(
      source.bulk!(station, async () => [row]),
      /or one at none/,
    );
  });

  it("fails where the file was cut short or isn't Parquet", async () => {
    const bytes = await parquet(rows);
    for (const body of [
      bytes.subarray(0, bytes.length - 20),
      bytes.subarray(0, 40),
      Buffer.from("<html>Service Unavailable</html>"),
      Buffer.alloc(0),
    ]) {
      serve(body);
      await assert.rejects(source.bulk!(station, readParquetBytes));
    }
  });

  it("fails where nothing in the series was modified in three days, as in a file no longer rewritten", async () => {
    const aged = (ago: number) => parquet(rows.map((r) => ({ ...r, last_modified: now - ago })));
    serve(await aged(3 * DAY + HOUR));
    await assert.rejects(source.bulk!(station, readParquetBytes), /last changed series/);
    // A wrong date in the future would keep the file current for good.
    serve(await aged(-2 * HOUR));
    await assert.rejects(source.bulk!(station, readParquetBytes), /last changed series/);
    serve(await aged(3 * DAY - HOUR));
    await source.bulk!(station, readParquetBytes);
  });

  it("refuses a reading in another datum, as the API's is refused", async () => {
    const marked = [...rows, { time: start + 8 * HOUR, value: "1", qualifier: ["DIFFDATUM"] }];
    setTransport(async () => page(marked));
    await assert.rejects(source.observations!(station, ...span), /another datum \(DIFFDATUM\)/);
    serve(await parquet(marked));
    const file = await source.bulk!(station, readParquetBytes);
    await assert.rejects(
      source.observations!(station, ...span, file),
      /another datum \(DIFFDATUM\)/,
    );
  });

  it("starts files apart, and ends the run rather than wait past its deadline", async () => {
    pacing.fileMs = 40;
    // Rows given without parsing, which would hold up the timers.
    const read = async () => [
      {
        time: start,
        last_modified: now,
        monitoring_location_id: "USGS-09471550",
        parameter_code: "00065",
        statistic_id: "00011",
        unit_of_measure: "ft",
      },
    ];
    const times: number[] = [];
    setTransport(async (_, options) => {
      await options.pace?.();
      times.push(Date.now());
      return "";
    });
    await Promise.all([1, 2, 3].map(() => source.bulk!(station, read)));
    assert.ok(times[1]! - times[0]! >= 35 && times[2]! - times[1]! >= 35, times.join(" "));
    pacing.fileMs = 60_000;
    await source.bulk!(station, read);
    setDeadline(Date.now() + 1000);
    await assert.rejects(source.bulk!(station, read), PastDeadline);
  });
});
