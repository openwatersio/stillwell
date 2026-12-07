import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { DatumChanged } from "../src/epochs.ts";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { COVERAGE_MIGRATION } from "../src/sources/eccc-wateroffice/coverage.ts";
import { sourceOf } from "../src/sources/index.ts";

const LIVE_HEADER =
  " ID,Date,Water Level / Niveau d'eau (m),Grade,Symbol / Symbole,QA/QC,Discharge / Débit (cms),Grade,Symbol / Symbole,QA/QC";

test("ECCC publishes live Datamart stages", async (t) => {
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
  assert.equal(eccc.pollOnly!(station), true);
  assert.equal(station.commercial_use, true);
  assert.equal(station.license, eccc.metadata.license.id);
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

test("Alliston Wateroffice backfill preserves quality and stops at the Datamart handoff", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-07T16:00:00Z"));
  t.after(() => setTransport(fetchText));
  const eccc = sourceOf("eccc-wateroffice");
  const calls: string[] = [];
  let datum = "ASSUMED DATUM";
  let fortErieDatum = "INTERNATIONAL GREAT LAKES DATUM (1955)";
  const catalog = () =>
    JSON.stringify({
      features: [
        ["02ED101", "NOTTAWASAGA RIVER NEAR ALLISTON", datum, "ON"],
        ["02ED003", "NOTTAWASAGA RIVER NEAR BAXTER", "ASSUMED DATUM", "ON"],
        ["02HA013", "NIAGARA RIVER AT FORT ERIE", fortErieDatum, "ON"],
        [
          "05TF004",
          "RAT LAKE NEAR NOTIGI CONTROL STRUCTURE",
          "CHURCHILL RIVER DATUM (MANITOBA HYDRO)",
          "MB",
        ],
      ].map(([id, name, reference, province]) => ({
        geometry: { type: "Point", coordinates: [-79.89, 44.11] },
        properties: {
          STATION_NUMBER: id,
          STATION_NAME: name,
          PROV_TERR_STATE_LOC: province,
          VERTICAL_DATUM: reference,
          STATUS_EN: "Active",
          REAL_TIME: 1,
        },
      })),
      numberMatched: 4,
    });
  setTransport(async (url) => {
    calls.push(url);
    if (url.includes("/hydrometric-stations/items")) return catalog();
    const request = new URL(url);
    assert.equal(request.pathname, "/services/real_time_data/csv/inline");
    assert.equal(request.searchParams.get("stations[]"), "02ED101");
    assert.equal(request.searchParams.get("parameters[]"), "46");
    assert.equal(request.searchParams.get("end_date"), "2026-12-07 03:40:00");
    return [
      "\uFEFF ID,Date,Parameter/Paramètre,Value/Valeur,Qualifier/Qualificatif,Symbol/Symbole,Approval/Approbation,Grade/Classification,Qualifiers/Qualificatifs",
      "02ED101,2026-12-07T03:20:00Z,46,6.9,,,Final/Finales,,",
      "02ED101,2026-12-07T03:25:00Z,46,6.91,,,Provisional/Provisoire,,",
      "02ED101,2026-12-07T03:30:00Z,46,6.92,,,Final/Finales,10,",
      "02ED101,2026-12-07T03:35:00Z,46,6.93,,,Final/Finales,-2,",
      "02ED101,2026-12-07T03:40:00Z,46,6.94,,,Provisional/Provisoire,,",
    ].join("\n");
  });
  assert.ok(eccc.observations);
  const history = await eccc.stations();
  assert.deepEqual(history.map(({ source_id, datum }) => [source_id, datum]).sort(), [
    ["02ED003", "GAGE"],
    ["02ED101", "GAGE"],
    ["02HA013", "INTERNATIONAL GREAT LAKES DATUM (1955)"],
    ["05TF004", "CHURCHILL RIVER DATUM (MANITOBA HYDRO)"],
  ]);
  const listed = history.find(({ source_id }) => source_id === "02ED101");
  assert.ok(listed?.datum);
  assert.equal(listed.id, "eccc-wateroffice/02ED101");
  assert.deepEqual(listed.same_as, ["eccc/02ED101"]);
  assert.equal(listed.license, eccc.metadata.license.id);
  assert.equal(listed.commercial_use, false);
  assert.equal(listed.live, false);
  assert.match(listed.attribution, /Environment Canada \(Wateroffice\)/);
  const station = { ...listed, datum: listed.datum };
  const start = new Date("2026-12-07T03:20Z");
  const end = new Date("2026-12-08");
  const rows = await eccc.observations(station, start, end);
  assert.deepEqual(
    rows.map(({ level, flag }) => [level, flag]),
    [
      [6.9, Flag.good],
      [6.91, Flag.preliminary],
      [6.92, Flag.suspect],
      [6.93, Flag.bad],
    ],
  );
  await assert.rejects(
    eccc.observations({ ...station, source_id: "02HM008" }, start, end),
    /not configured/,
  );
  await assert.rejects(eccc.observations({ ...station, datum: "IGLD" }, start, end), /GAGE/);
  datum = "INTERNATIONAL GREAT LAKES DATUM (1985)";
  await assert.rejects(eccc.observations(station, start, end), /verified GAGE datum/);
  assert.equal(calls.filter((url) => url.includes("/services/")).length, 1);
  datum = "ASSUMED DATUM";

  const recorded = await readFile(
    new URL("./fixtures/eccc-alliston-wateroffice.csv", import.meta.url),
    "utf8",
  );
  setTransport(async (url) => (url.includes("/hydrometric-stations/items") ? catalog() : recorded));
  assert.deepEqual(await eccc.observations(station, start, end), [
    { time: Date.parse("2026-12-07T03:35:00Z"), level: 6.841, flag: Flag.preliminary },
  ]);
  setTransport(async (url) =>
    url.includes("/hydrometric-stations/items")
      ? catalog()
      : recorded + "02ED101,2026-12-07T03:35:00Z,46,6.842,,,Final/Finales,,\n",
  );
  await assert.rejects(eccc.observations(station, start, end), /Conflicting.*2026-12-07T03:35/);

  const fortErie = history.find(({ source_id }) => source_id === "02HA013")!;
  const ratLake = history.find(({ source_id }) => source_id === "05TF004")!;
  setTransport(async (url) => {
    if (url.includes("/hydrometric-stations/items")) return catalog();
    assert.equal(new URL(url).searchParams.get("stations[]"), "05TF004");
    return recorded.replaceAll("02ED101", "05TF004").replaceAll("6.841", "258.149");
  });
  fortErieDatum = "INTERNATIONAL GREAT LAKES DATUM (1985)";
  const warnings = t.mock.method(console, "warn", () => {});
  assert.deepEqual((await eccc.stations()).map(({ source_id }) => source_id).sort(), [
    "02ED003",
    "02ED101",
    "05TF004",
  ]);
  assert.match(String(warnings.mock.calls[0]?.arguments[0]), /02HA013.*1955.*reported IGLD/);
  await assert.rejects(
    eccc.observations({ ...fortErie, datum: fortErie.datum! }, start, end),
    /verified INTERNATIONAL GREAT LAKES DATUM \(1955\)/,
  );
  assert.deepEqual(await eccc.observations({ ...ratLake, datum: ratLake.datum! }, start, end), [
    { time: Date.parse("2026-12-07T03:35:00Z"), level: 258.149, flag: Flag.preliminary },
  ]);

  const ratLakeStation = { ...ratLake, datum: ratLake.datum! };
  const midnight = new Date("2026-12-07T00:00Z");
  const previousMigration = process.env.STILLWELL_MIGRATION;
  t.after(() => {
    if (previousMigration === undefined) delete process.env.STILLWELL_MIGRATION;
    else process.env.STILLWELL_MIGRATION = previousMigration;
  });
  delete process.env.STILLWELL_MIGRATION;
  assert.equal((await eccc.observations(ratLakeStation, midnight, end)).length, 1);
  process.env.STILLWELL_MIGRATION = COVERAGE_MIGRATION;
  await assert.rejects(
    eccc.observations(ratLakeStation, midnight, end),
    /Too few Wateroffice readings for 05TF004/,
  );
});
