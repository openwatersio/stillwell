import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { sourceOf } from "../src/sources/index.ts";
import { tallying } from "../src/span.ts";

const ARCHIVE =
  "/Td6WFoAAATm1rRGAgAhARYAAAB0L+Wj4AHAAPRdABGIBwfx4BGH4LJrF52NyKxmzkTUfYMl+OyTlj4UR1VU9KxHM24YWJTQ99y0aQM3QEva5ziyhuDBg1NjuHdLrceI6f0gzZ+46ARg+G56wQWYoqWcS2lWKc/tg4WDTPYyYb4UOvvHzGGpsSbbbZXg6uWHqZrZxu1Ds0sncLtlzqaFxu8UxyZOjW4ggQ45akYbypXidZW5Tj972fSUCAhm2uASaOi/tOUE8ARaTPfe6mTy7LaAzE/HP791Qx639xot/Vy2ZY+UbIMvC3B5apORElZ+gJ83km9joTtvAYFsbC+PjNfOdDOWVMdvvAJjLb5uZZwKAAAA6Slno4+okwYAAZACwQMAAMSmRGixxGf7AgAAAAAEWVo=";
const STAGE_FILE = "Stage.Working@02ED101.20110101_corrected.csv.xz";
const UNIT_HEADER =
  " ID,Date,Parameter/Paramètre,Value/Valeur,Qualifier/Qualificatif,Symbol/Symbole,Approval/Approbation,Grade/Classification,Qualifiers/Qualificatifs";
const LIVE_HEADER =
  " ID,Date,Water Level / Niveau d'eau (m),Grade,Symbol / Symbole,QA/QC,Discharge / Débit (cms),Grade,Symbol / Symbole,QA/QC";

test("ECCC joins corrected and recent unit values and reads provincial live snapshots", async (t) => {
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

  setTransport(async (url, options) => {
    calls.push(url);
    if (url.includes("/hydrometric-stations/items"))
      return JSON.stringify({
        features: [
          feature("02ED101", "ASSUMED DATUM", 1),
          feature("02HM008", "INTERNATIONAL GREAT LAKES DATUM (1985)", 0),
        ],
        numberMatched: 2,
      });
    if (url.endsWith("/corrected/02/"))
      return [
        `<a href="${STAGE_FILE}">stage</a></td><td align="right">2026-05-11 19:27  </td>`,
        '<a href="Stage.Working@02ED101.20150501_corrected.csv.xz">older export</a></td><td align="right">2025-10-27 14:05  </td>',
        "</body></html>",
      ].join("\n");
    if (url.endsWith(STAGE_FILE)) {
      assert.equal(options.base64, true);
      return ARCHIVE;
    }
    if (url.includes("/real_time_data/csv/inline")) {
      const params = new URL(url).searchParams;
      assert.equal(params.get("stations[]"), "02ED101");
      assert.equal(params.get("parameters[]"), "46");
      return [
        UNIT_HEADER,
        "02ED101,2026-04-30T23:50:00Z,46,9.999,,,Provisional/Provisoire,10,",
        "02ED101,2026-04-30T23:50:00Z,46,9.999,,,Provisional/Provisoire,10,",
        "02ED101,2026-04-30T23:55:00Z,46,6.958,,,Approved/Approuvé,,",
        "02ED101,2026-04-30T23:55:00Z,46,999999,,,Approved/Approuvé,-2,",
        "02ED101,2026-04-30T23:56:00Z,46,9.998,,,Provisional/Provisoire,-2,",
        "02ED101,2026-04-30T23:57:00Z,46,9.997,,,Provisional/Provisoire,,",
        "02ED101,2026-04-30T23:58:00Z,46,9.996,,,Provisional/Provisoire,10,",
        "02ED101,2026-04-30T23:58:00Z,46,6.954,,,Approved/Approuvé,,",
        "02ED101,2026-04-30T23:58:00Z,46,6.953,,,Approved/Approuvé,,",
        "02ED101,2026-04-30T23:59:00Z,46,999999,,,Approved/Approuvé,-2,",
        "02ED101,2026-04-30T23:59:00Z,46,6.952,,,Provisional/Provisoire,10,",
        "02ED101,2026-05-01T00:00:00Z,46,6.958,,,Provisional/Provisoire,,",
        "02ED101,2026-05-01T00:05:00Z,46,6.957,,,Approved/Approuvé,,",
      ].join("\r\n");
    }
    if (url.endsWith("/ON/hourly/ON_hourly_hydrometric.csv")) {
      assert.equal(options.fresh, true);
      return [
        LIVE_HEADER,
        "02ED101,2026-11-30T19:00:00-05:00,6.958,,,1,2.5,,,1",
        "02ED101,2026-11-30T19:05:00-05:00,6.959,,,5,2.5,,,5",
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

  const withoutDatum = { ...station, reported_datum: null };
  await assert.rejects(
    eccc.observations!(withoutDatum, new Date("2026-04-30"), new Date("2026-05-01")),
    /no current catalog datum/,
  );

  const { result: history, dropped } = await tallying(() =>
    eccc.observations!(station, new Date("2026-04-30T23:50:00Z"), new Date("2026-05-01T00:05:00Z")),
  );
  assert.equal(dropped.count, 2);
  assert.deepEqual(
    history.map(({ time, level, flag }) => [new Date(time).toISOString(), level, flag]),
    [
      ["2026-04-30T23:50:00.000Z", 6.959, Flag.suspect],
      ["2026-04-30T23:55:00.000Z", 6.958, Flag.good],
      ["2026-04-30T23:56:00.000Z", 6.956, Flag.bad],
      ["2026-04-30T23:57:00.000Z", 6.955, Flag.preliminary],
      ["2026-04-30T23:58:00.000Z", 6.953, Flag.suspect],
      ["2026-04-30T23:59:00.000Z", 6.952, Flag.suspect],
      ["2026-05-01T00:00:00.000Z", 6.958, Flag.preliminary],
    ],
  );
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

  for (const [row, error] of [
    ["02ED101,2026-02-31T00:00:00Z,,,,,2.5,,,1", /Invalid ECCC stage timestamp/],
    ["02ED101,2026-12-01T00:00:00Z,0x10,,,1,2.5,,,1", /Invalid ECCC stage value/],
    ["02ED101,2026-12-01T00:00:00Z,6", /fields, expected/],
  ] as const) {
    setTransport(async () => `${LIVE_HEADER}\n${row}`);
    const bad = await eccc.recent!(
      [station],
      new Date("2026-12-01T00:00:00Z"),
      new Date("2026-12-01T00:20:00Z"),
    );
    assert.match((bad.get(station.id) as Error).message, error);
  }
});
