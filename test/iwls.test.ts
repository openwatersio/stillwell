import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { sources } from "../src/sources/index.ts";
import { sourcesFor } from "../src/sources/jobs.ts";
import { FILES } from "../src/store/files.ts";
import {
  dropTimes,
  readMetadata,
  StationRows,
  writeObservations,
  writeTable,
} from "../src/store/parquet.ts";
import { constituentsPath, fitsPath, seriesPath } from "../src/store/paths.ts";
import { mergeFetched } from "../src/store/merge.ts";

test("IWLS ingests only CHS observed series under public research terms", async (t) => {
  t.after(() => setTransport(fetchText));
  const source = sources.iwls;
  assert.ok(source?.observations);
  assert.equal(source.metadata.license.commercial_use, false);
  assert.equal(source.metadata.license.redistribution, true);
  assert.match(source.metadata.terms ?? "", /His Majesty the King in Right of Canada/);
  assert.ok(sourcesFor("lists").includes("iwls"));
  assert.deepEqual(await source.schedule?.refetch?.(new Date("2027-01-09Z")), [
    ["all", "2026-11-01", "2027-01-01", "--refetch", "--existing-only"],
    ["preliminary", "2024-01-01", "2026-11-01", "--shard", "1/3"],
  ]);

  const stationId = "5cebf1df3d0f4a073c4bbd1e";
  const seriesId = "5cebf1df3d0f4a073c4bbd19";
  const station = {
    id: stationId,
    code: "07120",
    officialName: "Victoria Harbour",
    latitude: 48.424363,
    longitude: -123.370828,
    operating: true,
    provinceCode: "BC",
    timeSeries: [{ id: seriesId, code: "wlo", owner: "CHS-SHC" }],
  };
  let chartDatum = true;
  let blankReading: null | undefined | number = 1.1;
  const windows: [string | null, string | null][] = [];
  setTransport(async (url) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/stations")) {
      return JSON.stringify([
        station,
        {
          ...station,
          code: "07121",
          timeSeries: [{ id: seriesId, code: "wlp", owner: "CHS-SHC" }],
        },
        { ...station, code: "07122", timeSeries: [{ id: seriesId, code: "wlo", owner: "OTHER" }] },
      ]);
    }
    if (pathname.endsWith("/metadata")) {
      return JSON.stringify({
        ...station,
        isTidal: true,
        datums: [{ code: "CGVD2013", offset: -1.71 }],
      });
    }
    if (pathname === "/en/stations/07120")
      return chartDatum
        ? "<p>The information contained in this product is established under the CD datum.</p>"
        : "<p>Please try again later.</p>";
    if (pathname.endsWith("/holdings"))
      return JSON.stringify([
        {
          timeSeriesId: seriesId,
          dataHoldings: [{ dateStart: "2020-01-01T00:00:00Z", dateEnd: "2020-02-20T12:00:00Z" }],
        },
      ]);
    assert.ok(pathname.endsWith("/data"));
    assert.equal(searchParams.get("time-series-code"), "wlo");
    assert.equal(searchParams.get("resolution"), "SIXTY_MINUTES");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    windows.push([from, to]);
    return JSON.stringify([
      {
        eventDate: from,
        value: from === "2020-01-01T00:00:00.000Z" ? blankReading : 1.1,
        timeSeriesId: seriesId,
        qcFlagCode: "1",
        reviewed: true,
      },
      {
        eventDate: new Date(Date.parse(from!) + 3600000).toISOString(),
        value: 1.2,
        timeSeriesId: seriesId,
        qcFlagCode: "1",
        reviewed: false,
      },
      {
        eventDate: new Date(Date.parse(from!) + 7200000).toISOString(),
        value: 1.3,
        timeSeriesId: seriesId,
        qcFlagCode: "3",
        reviewed: true,
      },
      {
        eventDate: new Date(Date.parse(from!) + 10800000).toISOString(),
        value: 1.4,
        timeSeriesId: seriesId,
        qcFlagCode: "unrecognized",
        reviewed: true,
      },
      { eventDate: to, value: 1.3, timeSeriesId: seriesId, qcFlagCode: "3", reviewed: true },
    ]);
  });

  const listed = await source.stations();
  assert.deepEqual(
    listed.map((s) => s.id),
    ["iwls/07120"],
  );
  assert.equal(listed[0]!.datum, "CD");
  assert.equal(listed[0]!.datums.CGVD2013, -1.71);
  const fetchStation = { ...listed[0]!, datum: listed[0]!.datum! };
  const rows = await source.observations(
    fetchStation,
    new Date("2019-12-01Z"),
    new Date("2020-02-01Z"),
  );
  assert.deepEqual(windows, [
    ["2020-01-01T00:00:00.000Z", "2020-01-31T00:00:00.000Z"],
    ["2020-01-31T00:00:00.000Z", "2020-02-01T00:00:00.000Z"],
  ]);
  assert.equal(rows.length, 8);
  assert.deepEqual(
    rows.map((row) => row.flag),
    [
      Flag.good,
      Flag.preliminary,
      Flag.suspect,
      Flag.bad,
      Flag.good,
      Flag.preliminary,
      Flag.suspect,
      Flag.bad,
    ],
  );
  const janFirst = Date.parse("2020-01-01Z");
  const janLast = Date.parse("2020-01-31Z");
  const merged = mergeFetched(
    [{ time: janFirst, level: 1.0, flag: Flag.good }],
    [{ time: janLast, level: 1.1, flag: Flag.good }],
    janFirst,
    Date.parse("2020-02-01Z"),
    undefined,
    source.keepsStored,
  );
  assert.deepEqual(
    merged.map(({ time }) => time),
    [janFirst, janLast],
  );
  const changed = { ...listed[0]!, series_id: "5cebf1df3d0f4a073c4bbd18" };
  assert.match(source.seriesChanged?.(fetchStation, changed) ?? "", /series/);
  assert.equal(source.seriesChanged?.(fetchStation, { ...listed[0]!, datums: {} }), null);
  assert.match(
    source.seriesChanged?.(fetchStation, { ...listed[0]!, datums: { CGVD2013: -1.91 } }) ?? "",
    /CGVD2013/,
  );
  await assert.rejects(
    source.observations(
      { ...fetchStation, ...changed, datum: fetchStation.datum },
      new Date("2020-01-01Z"),
      new Date("2020-02-01Z"),
    ),
    /missing.*observed series/i,
  );
  const warn = t.mock.method(console, "warn", () => {});
  blankReading = null;
  const afterNull = await source.observations(
    fetchStation,
    new Date("2020-01-01Z"),
    new Date("2020-02-01Z"),
  );
  assert.deepEqual(afterNull, rows.slice(1));
  assert.deepEqual(
    mergeFetched(
      [rows[0]!],
      afterNull,
      janFirst,
      Date.parse("2020-02-01Z"),
      undefined,
      source.keepsStored,
    ),
    rows,
  );
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0]!.arguments[0]), /iwls\/07120.*2020-01-01T00:00:00/i);
  blankReading = undefined;
  await assert.rejects(
    source.observations(fetchStation, new Date("2020-01-01Z"), new Date("2020-02-01Z")),
    /invalid IWLS level/i,
  );
  chartDatum = false;
  await assert.rejects(
    source.observations(
      { ...fetchStation, ...changed, datum: fetchStation.datum },
      new Date("2020-01-01Z"),
      new Date("2020-02-01Z"),
    ),
    /unverified.*datum/i,
  );
  await assert.rejects(() => source.stations([fetchStation]), /unverified.*datum/i);
});

test("IWLS downloads retain the CHS licence and notice when rewritten", async () => {
  const root = await mkdtemp(join(tmpdir(), "stillwell-iwls-test-"));
  const path = seriesPath(root, "levels", "iwls", "07120", 2026, 1);
  const time = Date.UTC(2026, 0, 1);
  const source = sources.iwls!;
  await writeObservations(
    path,
    [
      { time, level: 1.2, flag: Flag.good },
      { time: time + 3600000, level: 1.3, flag: Flag.good },
    ],
    "CD",
  );
  const expected = {
    license: source.metadata.license.url,
    commercial_use: "false",
    attribution: source.metadata.attribution,
    notice: source.metadata.terms,
  };
  assert.deepEqual(await readMetadata(path), expected);
  assert.equal(await dropTimes(path, [time]), 1);
  assert.deepEqual(await readMetadata(path), expected);
  const fits = fitsPath(root, "iwls");
  await writeTable(fits, [], FILES.fits);
  assert.deepEqual(await readMetadata(fits), expected);
  const constituents = constituentsPath(root, "iwls");
  await using rows = await StationRows.open(constituents, FILES.constituents, ["iwls/a"]);
  const m2 = { version: "v", name: "M2", rank: 1, doodson: [2, 0, 0, 0, 0, 0, 0], speed: 28.98 };
  await rows.put(new Map([["iwls/a", [{ id: "iwls/a", ...m2, kept: true, inferred: false }]]]));
  await rows.write();
  assert.deepEqual(await readMetadata(constituents), expected);
});
