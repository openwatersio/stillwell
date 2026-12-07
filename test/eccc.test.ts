import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { DatumChanged } from "../src/epochs.ts";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { sourceOf } from "../src/sources/index.ts";

const LIVE_HEADER =
  " ID,Date,Water Level / Niveau d'eau (m),Grade,Symbol / Symbole,QA/QC,Discharge / Débit (cms),Grade,Symbol / Symbole,QA/QC";

test("ECCC publishes live Datamart stages and excludes historical feeds", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-04T12:00:00Z"));
  t.after(() => setTransport(fetchText));
  const calls: string[] = [];
  const feature = (id: string, datum: string, live: number) => ({
    geometry: { type: "Point", coordinates: [-79.89, 44.11] },
    properties: {
      STATION_NUMBER: id,
      CONTRIBUTOR_EN: "ONTARIO MINISTRY OF NATURAL RESOURCES",
      STATION_NAME:
        id === "02ED101" ? "NOTTAWASAGA RIVER NEAR ALLISTON" : "LAKE ONTARIO AT KINGSTON",
      PROV_TERR_STATE_LOC: "ON",
      VERTICAL_DATUM: datum,
      REAL_TIME: live,
      STATUS_EN: "Active",
    },
  });

  let currentDatum = "ASSUMED DATUM";
  const catalog = () =>
    JSON.stringify({
      features: [
        feature("02ED101", currentDatum, 1),
        feature("02HM008", "INTERNATIONAL GREAT LAKES DATUM (1985)", 0),
      ],
      numberMatched: 2,
    });
  setTransport(async (url, options) => {
    calls.push(url);
    if (url.includes("/hydrometric-stations/items")) {
      assert.equal(options.timeout, 45);
      return catalog();
    }
    if (url.endsWith("/ON/hourly/ON_hourly_hydrometric.csv")) {
      assert.equal(options.fresh, true);
      return [
        LIVE_HEADER,
        "02ED101,2026-11-30T19:00:00-05:00,6.958,,,1,2.5,,,1",
        "02ED101,2026-11-30T19:05:00-05:00,6.959,,,5,2.5,,,5",
        "02ED101,2026-11-30T19:05:00-05:00,99999,,,4,2.5,,,4",
        "02ED101,2026-11-30T19:10:00-05:00,,,,,2.5,,,1",
        '"02ED101",2026-11-30T19:15:00-05:00,6.96,,,4,2.5,,,4',
      ].join("\n");
    }
    throw new Error(`Unexpected request ${url}`);
  });

  const eccc = sourceOf("eccc");
  const listed = await eccc.stations();
  assert.deepEqual(
    listed.map(({ id }) => id),
    ["eccc/02ED101"],
  );
  const station = { ...listed[0]!, datum: listed[0]!.datum! };
  assert.equal(station.datum, "GAGE");
  assert.equal(station.kind, "river");
  assert.match(station.attribution, /ONTARIO MINISTRY OF NATURAL RESOURCES/);
  assert.equal(station.live, true);

  assert.equal(eccc.metadata.license.redistribution, true);
  assert.equal(eccc.observations, undefined);
  assert.equal(eccc.pollOnly!(station), true);
  const withoutDatum = { ...station, reported_datum: null };

  const live = await eccc.recent!(
    [station],
    new Date("2026-12-01T00:00:00Z"),
    new Date("2026-12-01T00:20:00Z"),
  );
  const rows = live.get(station.id);
  assert.ok(Array.isArray(rows));
  assert.deepEqual(
    rows.map(({ time, level, flag }) => [new Date(time).toISOString(), level, flag]),
    [
      ["2026-12-01T00:00:00.000Z", 6.958, Flag.preliminary],
      ["2026-12-01T00:05:00.000Z", 6.959, Flag.preliminary],
      ["2026-12-01T00:15:00.000Z", 6.96, Flag.good],
    ],
  );
  assert.equal(calls.filter((url) => url.endsWith("ON_hourly_hydrometric.csv")).length, 1);

  const missingDatum = await eccc.recent!([withoutDatum], new Date(0), new Date(1));
  assert.match((missingDatum.get(station.id) as Error).message, /no current catalog datum/);

  currentDatum = "INTERNATIONAL GREAT LAKES DATUM (1985)";
  const changed = await eccc.recent!([station], new Date(0), new Date(1));
  assert.ok(changed.get(station.id) instanceof DatumChanged);
  assert.equal(calls.filter((url) => url.endsWith("ON_hourly_hydrometric.csv")).length, 1);
  currentDatum = "ASSUMED DATUM";

  // MSC Datamart Alliston hourly CSV, © Environment and Climate Change Canada,
  // https://eccc-msc.github.io/open-data/licence/readme_en/
  const recorded = await readFile(
    new URL("./fixtures/eccc-alliston-datamart.csv", import.meta.url),
    "utf8",
  );
  setTransport(async (url) => (url.includes("/hydrometric-stations/items") ? catalog() : recorded));
  const sample = await eccc.recent!(
    [station],
    new Date("2026-12-05T05:00Z"),
    new Date("2026-12-05T05:15Z"),
  );
  const sampleRows = sample.get(station.id);
  assert.ok(Array.isArray(sampleRows));
  assert.deepEqual(
    sampleRows.map(({ level }) => level),
    [6.819, 6.82, 6.82],
  );

  for (const [row, error] of [
    ["02ED101,2026-02-31T00:00:00Z,,,,,2.5,,,1", /Invalid ECCC stage timestamp/],
    ["02ED101,2026-12-01T00:00:00Z,0x10,,,1,2.5,,,1", /Invalid ECCC stage value/],
    ["02ED101,2026-12-01T00:00:00Z,6", /fields, expected/],
  ] as const) {
    setTransport(async (url) =>
      url.includes("/hydrometric-stations/items") ? catalog() : `${LIVE_HEADER}\n${row}`,
    );
    const bad = await eccc.recent!(
      [station],
      new Date("2026-12-01T00:00:00Z"),
      new Date("2026-12-01T00:20:00Z"),
    );
    assert.match((bad.get(station.id) as Error).message, error);
  }
});
