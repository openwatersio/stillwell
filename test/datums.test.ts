import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import type { Migration } from "../src/jobs/migrations.ts";
import migration from "../src/migrations/20261202-datums-from-fits.ts";
import { writeOffsets, writeStationList, writeStations } from "../src/store/parquet.ts";
import { stationListPath, stationsPath } from "../src/store/paths.ts";
import {
  offsetRows,
  tideStations,
  withDatums,
  type BuiltStation,
  type FitLat,
  type TideStation,
} from "../src/datums.ts";
import type { StationFit } from "../src/fit/datums.ts";
import type { Epoch, StoredStation } from "../src/schema.ts";

/** One open epoch in `datum`. */
const open = (datum: string, fields: Partial<Epoch> = {}): Epoch => ({
  id: 1,
  datum,
  since: null,
  until: null,
  seen: null,
  reference: null,
  reference_since: null,
  datums: {},
  to_current: 0,
  state: "open",
  ...fields,
});

/** A station at `source/id`, with one open epoch in its datum unless `epochs` says otherwise. */
const station = (id: string, fields: Partial<StoredStation> = {}): StoredStation => {
  const [source, source_id] = id.split("/") as [string, string];
  const datum = fields.datum ?? "ZERO";
  return {
    id,
    source,
    source_id,
    name: "",
    lat: 0,
    lon: 0,
    country_code: null,
    kind: null,
    interval_s: 3600,
    datum,
    datums: {},
    products: ["levels"],
    first: null,
    last: null,
    license: "CC0-1.0",
    commercial_use: true,
    attribution: "",
    tide_station: null,
    same_as: [],
    status: "active",
    live: true,
    min_interval_s: null,
    source_url: null,
    epochs: [open(datum)],
    ...fields,
  };
};

const tide = (id: string, fields: Partial<TideStation> = {}): TideStation => ({
  id,
  source: { id: id.slice(id.indexOf("/") + 1) },
  latitude: 0,
  longitude: 0,
  attribution: `credit for ${id}`,
  ...fields,
});

const PERIOD = { start: "2006-01-01", end: "2024-12-31" };

/**
 * What a station's fit gives it (`stationFit`): `heights` above its zero as
 * one set reduced over 2006 to 2024, or constants and no set where there are
 * none.
 */
const fitted = (
  id: string,
  heights: Record<string, number> | null = null,
): [string, StationFit] => [
  id,
  {
    constants: true,
    set: heights && {
      heights,
      periods: Object.fromEntries(Object.keys(heights).map((k) => [k, PERIOD])),
    },
    unused: null,
  },
];
const fits = (...rows: [string, StationFit][]) => new Map(rows);
const NONE = new Map<string, number>();

/** A level in a station's datum, referred to another of its datums. */
const convert = (s: StoredStation, level: number, datum: string) => level + s.datums[datum]!;

const FOOT = 0.3048;

const round4 = (m: number) => Math.round(m * 1e4) / 1e4;

const byId = (stations: StoredStation[], id: string) => stations.find((s) => s.id === id)!;

// Operator values are the operators' own APIs and tables, read 2026-11-12.
describe("withDatums against operators' published levels", () => {
  it("gives CO-OPS Seattle its fit's set, with NOAA's chart datum beside it as CO-OPS gives it", () => {
    const seattle = station("coops/9447130", {
      datum: "STND",
      datums: { MSL: -4.443, MLLW: -2.419, NAVD88: -3.134 },
      datums_period: { start: "1983-01-01", end: "2001-12-31" },
    } as Partial<StoredStation>);
    const record = tide("noaa/9447130", { epoch: { start: "1983-01-01", end: "2001-12-31" } });
    const fit = fitted("coops/9447130", { MSL: 4.5, MLLW: 2.47, LAT: 1.2 });
    const { stations, report } = withDatums([seattle], [record], NONE, fits(fit));
    const s = stations[0]!;
    assert.equal(s.chart_datum, "MLLW");
    // CO-OPS water_level for 2026-11-01 00:00 UTC: 4.994 STND, 2.574 MLLW on its 1983-2001 epoch.
    assert.ok(Math.abs(4.994 + s.official_chart_datum_offset_m! - 2.574) <= 0.0015);
    // The set is the fit's, whole: none of NOAA's 1983-2001 values sits in it.
    assert.deepEqual(s.datums, { NAVD88: -3.134, MSL: -4.5, MLLW: -2.47, LAT: -1.2 });
    assert.deepEqual(s.datums_source, { NAVD88: "source", MSL: "fit", MLLW: "fit", LAT: "fit" });
    assert.deepEqual(s.datums_epoch, { MSL: PERIOD, MLLW: PERIOD, LAT: PERIOD });
    // The translation from the fit's MLLW to NOAA's.
    assert.equal(round4(s.official_chart_datum_offset_m! - s.datums.MLLW!), 0.051);
    // The chart datum's offset in `datums` is the fit's, of the years the fit read.
    assert.equal(s.frame, "gauge");
    assert.equal(s.tide_station, "noaa/9447130");
    assert.deepEqual(s.datums_attribution, []);
    assert.deepEqual(report, {
      joined: 1,
      fromFit: 1,
      computed: 0,
      far: [],

      unused: {},
      apart: [],
      offLevels: [],
      above: [],
    });
  });

  it("gives an unfitted CO-OPS gauge NOAA's set, whose MLLW is its chart datum and the official one", () => {
    const s = station("coops/1", {
      datum: "STND",
      datums: { MSL: -2, MLLW: -1, LAT: -0.8, NAVD88: -1.5 },
      datums_period: { start: "2021-01-01", end: "2021-03-31" },
    } as Partial<StoredStation>);
    const [out] = withDatums([s], []).stations;
    assert.equal(out!.chart_datum, "MLLW");
    assert.equal(out!.datums.MLLW, -1);
    assert.equal(out!.official_chart_datum_offset_m, -1);
    assert.equal(out!.datums_source!.MSL, "source");
    assert.deepEqual(out!.datums_epoch!.MSL, { start: "2021-01-01", end: "2021-03-31" });
    assert.equal(out!.frame, "source");
  });

  it("gives no official chart datum where no agency publishes one", () => {
    const s = station("gesla/x-1-gbr-y", { country_code: "GB" });
    const fit = fitted("gesla/x-1-gbr-y", { MSL: 3, LAT: 0.5 });
    const [out] = withDatums([s], [], NONE, fits(fit)).stations;
    assert.equal(out!.chart_datum, "LAT");
    assert.equal(out!.datums.LAT, -0.5);
    assert.equal(out!.official_chart_datum_offset_m, null);
  });

  it("keeps a source's lone chart datum out of the way of a linked set, and as the official one", () => {
    const mi = station("marine-institute/x", {
      datum: "ODM",
      datums: { LAT: 2.1 },
      same_as: ["gesla/x-1-irl-mi"],
    });
    const alone = withDatums([mi], []).stations[0]!;
    assert.deepEqual(alone.datums, { LAT: 2.1 });
    assert.equal(alone.chart_datum, "LAT");
    assert.equal(alone.official_chart_datum_offset_m, 2.1);
    const gesla = station("gesla/x-1-irl-mi", { same_as: ["marine-institute/x"] });
    const shifts = new Map([["marine-institute/x gesla/x-1-irl-mi", 3]]);
    const out = withDatums(
      [mi, gesla],
      [],
      shifts,
      fits(fitted("gesla/x-1-irl-mi", { MSL: 3.1, LAT: 0.95 })),
    ).stations;
    assert.deepEqual(byId(out, "marine-institute/x").datums, { LAT: 2.05, MSL: -0.1 });
    assert.equal(byId(out, "marine-institute/x").datums_source!.LAT, "computed");
    assert.equal(byId(out, "marine-institute/x").official_chart_datum_offset_m, 2.1);
    // A linked set with no LAT leaves the chart datum its agency's offset, the only one there is.
    const short = withDatums(
      [mi, gesla],
      [],
      shifts,
      fits(fitted("gesla/x-1-irl-mi", { MSL: 3.1, MHW: 4 })),
    ).stations;
    assert.deepEqual(byId(short, "marine-institute/x").datums, { MSL: -0.1, MHW: -1, LAT: 2.1 });
    assert.equal(byId(short, "marine-institute/x").datums_source!.LAT, "source");
  });

  it("gives a fitted Marine Institute gauge its fit's LAT, with the Institute's as the official one", () => {
    const s = station("marine-institute/x", { datum: "ODM", datums: { LAT: 2.1 } });
    const fit = fitted("marine-institute/x", { MSL: 0.1, LAT: -2.05 });
    const [out] = withDatums([s], [], NONE, fits(fit)).stations;
    assert.equal(out!.chart_datum, "LAT");
    assert.deepEqual(out!.datums, { MSL: -0.1, LAT: 2.05 });
    assert.equal(out!.official_chart_datum_offset_m, 2.1);
  });

  it("carries a CO-OPS set to a linked station only where every epoch in its period converts", () => {
    const coopsStation = station("coops/1", {
      datum: "STND",
      datums: { NGVD29: -1, MSL: -2 },
      datums_period: { start: "1983-01-01", end: "2001-12-31" },
      same_as: ["cdec/X"],
    } as Partial<StoredStation>);
    const linked = (epochs: Epoch[]) =>
      station("cdec/X", { datum: "NGVD29", same_as: ["coops/1"], epochs });
    const msl = (e: Epoch[]) =>
      byId(withDatums([coopsStation, linked(e)], []).stations, "cdec/X").datums.MSL;
    assert.equal(msl([open("NGVD29")]), -1);
    const split = [
      open("GZ", { until: "2006-01-01T00:00:00.000Z", to_current: null, state: "closed" }),
      open("NGVD29", { id: 2, since: "2006-01-01T00:00:00.000Z" }),
    ];
    assert.equal(msl(split), undefined);
  });

  it("converts a USGS gage height to NAVD88 as USGS does", () => {
    const creek = station("usgs/01396660", { datum: "GAGE", datums: { NAVD88: 85.152 } });
    const [s] = withDatums([creek], []).stations;
    // USGS at 2026-11-01 00:00 UTC: gage height 0.21 ft, elevation 279.58 ft above NAVD88.
    assert.ok(Math.abs(convert(s!, 0.21 * FOOT, "NAVD88") - 279.58 * FOOT) <= 0.003);
    assert.equal(s!.datums_source!.NAVD88, "source");
    assert.equal(s!.chart_datum, null);
    assert.equal(s!.frame, "unknown");
  });

  it("converts a USACE stage to NAVD88 as the New Orleans District does", () => {
    const orleans = station("usace/MVN.New_Orleans", {
      datum: "GZ",
      datums: { NAVD88: -0.293, LWRP: -0.475 },
    });
    const [s] = withDatums([orleans], []).stations;
    // CWMS at 2026-11-01 00:00 UTC: `rev` 2.98 ft, `rev-NAVD88` 2.02 ft.
    assert.ok(Math.abs(convert(s!, 2.98 * FOOT, "NAVD88") - 2.02 * FOOT) <= 0.003);
  });

  it("converts Kartverket Bergen from chart datum as Kartverket does", () => {
    const bergen = station("kartverket/BGO", {
      datum: "CD",
      datums: { NN2000: -1.022, MSL: -0.952 },
    });
    const [s] = withDatums([bergen], [tide("kartverket/BGO")]).stations;
    // Kartverket's observation at 2026-11-01 00:00 UTC: 113.1 cm above CD, 17.9 cm above MSL.
    assert.ok(Math.abs(convert(s!, 1.131, "MSL") - 0.179) <= 0.0005);
    // Already in chart datum, which keeps its name.
    assert.equal(s!.chart_datum, "CD");
    assert.equal(s!.tide_station, "kartverket/BGO");
    // With its fit, the height systems stay Kartverket's and the set is the fit's.
    const fit = fitted("kartverket/BGO", { MSL: 0.97, LAT: 0.02 });
    const [fittedBergen] = withDatums([bergen], [], NONE, fits(fit)).stations;
    // Chart datum is the zero of its levels, so `datums` holds it at zero, as Kartverket has it.
    assert.deepEqual(fittedBergen!.datums, { NN2000: -1.022, MSL: -0.97, LAT: -0.02, CD: 0 });
    assert.equal(fittedBergen!.chart_datum, "CD");
    assert.equal(fittedBergen!.official_chart_datum_offset_m, 0);
  });

  it("gives a PEGELONLINE gauge BSH's SKN through NHN", () => {
    // BSH: Cuxhaven Steubenhöft's PNP is 5.03 m below NHN, SKN 3.02 m above PNP.
    const bsh = station("bsh/506P", {
      datum: "PNP",
      datums: { NHN: -5.03, SKN: -3.02 },
      same_as: ["pegelonline/5990020"],
    });
    // PEGELONLINE gives the same gauge's zero as NHN −5.033 m.
    const wsv = station("pegelonline/5990020", {
      datum: "PNP",
      datums: { NHN: -5.033 },
      same_as: ["bsh/506P"],
    });
    const s = byId(withDatums([bsh, wsv], []).stations, "pegelonline/5990020");
    assert.ok(Math.abs(convert(s, 8, "SKN") - (8 - 3.02)) <= 0.005);
    assert.equal(s.datums_source!.SKN, "computed");
    assert.equal(s.chart_datum, "SKN");
    assert.equal(s.frame, "source");
  });

  it("gives an EA gauge chart datum and a whole set through BODC's record and GESLA's fit of it", () => {
    // NTSLF: Aberdeen's Admiralty Chart Datum is 2.25 m below ODN.
    const ea = station("ea/E70739", {
      datum: "AOD",
      same_as: ["bodc/abe", "gesla/aberdeen-abe-gbr-bodc"],
    });
    const bodc = station("bodc/abe", {
      datum: "CD",
      datums: { AOD: -2.25 },
      same_as: ["ea/E70739", "gesla/aberdeen-abe-gbr-bodc"],
    });
    const gesla = station("gesla/aberdeen-abe-gbr-bodc", {
      same_as: ["ea/E70739", "bodc/abe"],
      attribution: "GESLA's credit",
      datum_information: "Admiralty Chart Datum (ACD)",
    } as Partial<StoredStation>);
    // GESLA's file is in the gauge's chart datum, and its fit's datums are heights above it.
    const fit = fitted("gesla/aberdeen-abe-gbr-bodc", { MSL: 2.608, MHW: 3.8, LAT: 0.062 });
    const out = withDatums(
      [ea, bodc, gesla],
      [tide("ticon/aberdeen-abe-gbr-bodc")],
      NONE,
      fits(fit),
    ).stations;
    const s = byId(out, "ea/E70739");
    // 1 m above ODN is 3.25 m above chart datum, and MSL is 2.608 m above chart datum.
    assert.ok(Math.abs(convert(s, 1, "MSL") - (3.25 - 2.608)) <= 0.0005);
    assert.ok(Math.abs(convert(s, 1, "LAT") - (3.25 - 0.062)) <= 0.0005);
    assert.ok(Math.abs(convert(s, 1, "MHW") - (3.25 - 3.8)) <= 0.0005);
    assert.deepEqual(
      [s.datums_source!.MSL, s.datums_source!.MHW, s.datums_source!.LAT],
      ["computed", "computed", "computed"],
    );
    assert.deepEqual(s.datums_epoch!.MSL, PERIOD);
    assert.equal(s.tide_station, "ticon/aberdeen-abe-gbr-bodc");
    // Its chart datum is BODC's own, Admiralty Chart Datum: 1 m above ODN is 3.25 m above it.
    assert.equal(s.chart_datum, "CD");
    assert.ok(Math.abs(convert(s, 1, "CD") - 3.25) <= 0.0005);
    assert.ok(s.datums_attribution!.includes("GESLA's credit"));
    assert.equal(s.frame, "source");
    // GESLA's copy has the agency's chart datum too, carried from BODC, not the country rule's LAT.
    const copy = byId(out, "gesla/aberdeen-abe-gbr-bodc");
    assert.equal(copy.chart_datum, "CD");
    assert.equal(copy.datums.CD, 0);
    assert.equal(copy.datums_source!.MSL, "fit");
    assert.equal(copy.frame, "source");
  });

  it("gives a CCO gauge its own chart datum, the Admiralty one", () => {
    const cco = station("cco/54", { datum: "CD" });
    const s = byId(withDatums([cco], []).stations, "cco/54");
    assert.equal(s.chart_datum, "CD");
  });
});

describe("withDatums with a station's own fit", () => {
  const gesla = (fields: Partial<StoredStation> = {}) =>
    station("gesla/amaliahaven-amlahvn-nld-rws", { country_code: "NL", ...fields });
  const SET = { MSL: 0.028, MHW: 0.9, MLLW: -0.9, LAT: -1.207 };
  const fit = (heights: Record<string, number> | null = SET) =>
    fitted("gesla/amaliahaven-amlahvn-nld-rws", heights);
  const datums = (s: StoredStation, row: [string, StationFit]) =>
    withDatums([s], [], NONE, fits(row)).stations[0]!;

  it("takes the whole set as offsets from the zero of its levels", () => {
    const s = datums(gesla(), fit());
    assert.deepEqual(s.datums, { MSL: -0.028, MHW: -0.9, MLLW: 0.9, LAT: 1.207 });
    assert.deepEqual(s.datums_source, { MSL: "fit", MHW: "fit", MLLW: "fit", LAT: "fit" });
    assert.equal(s.chart_datum, "LAT");
    assert.equal(s.frame, "gauge");
    assert.deepEqual(s.datums_epoch!.LAT, PERIOD);
  });

  it("takes nothing from a fit that gives no set, and counts why", () => {
    const row: [string, StationFit] = [
      "gesla/amaliahaven-amlahvn-nld-rws",
      { constants: true, set: null, unused: "neither tidal nor on the coast" },
    ];
    const { stations, report } = withDatums([gesla()], [], NONE, fits(row));
    assert.deepEqual(stations[0]!.datums, {});
    assert.equal(stations[0]!.chart_datum, null);
    assert.deepEqual(report.unused, { "neither tidal nor on the coast": 1 });
    assert.equal(report.fromFit, 0);
  });

  it("never sets a source's tidal datum beside a fit's", () => {
    // NOAA's 1983-2001 MSL and MLLW with a LAT from recent years would put LAT above MLLW.
    const s = station("coops/1", {
      datum: "STND",
      country_code: "US",
      datums: { MSL: -1, MLLW: -0.2, DTL: -1.1 },
    });
    const row = fitted("coops/1", { MSL: 1.2, MLLW: 0.4, LAT: 0.25 });
    const { stations, report } = withDatums([s], [], NONE, fits(row));
    const out = stations[0]!;
    assert.deepEqual(out.datums, { MSL: -1.2, MLLW: -0.4, LAT: -0.25 });
    assert.equal(out.official_chart_datum_offset_m, -0.2);
    assert.ok(out.datums.LAT! >= out.datums.MLLW!);
    assert.equal(report.fromFit, 1);
  });

  it("gives no offset to the datum the levels are already in", () => {
    const s = datums(
      gesla({ datum: "MSL", epochs: [open("MSL")] }),
      fit({ MSL: 0.03, LAT: -1.207 }),
    );
    assert.deepEqual(s.datums, { LAT: 1.207 });
  });

  it("takes its country's chart datum from the set, and LAT where its country has none", () => {
    const us = datums(gesla({ country_code: "US" }), fit());
    assert.equal(us.chart_datum, "MLLW");
    assert.equal(us.datums.MLLW, 0.9);
    assert.equal(us.frame, "gauge");
    assert.equal(datums(gesla({ country_code: "NL" }), fit()).chart_datum, "LAT");
    // No fit, so no offset to any chart datum.
    assert.equal(withDatums([gesla({ country_code: "US" })], []).stations[0]!.chart_datum, null);
  });

  it("has no chart datum where its set lacks its country's, in place of another", () => {
    // Canada charts to LLWLT. The set has LAT, which its waters aren't charted to.
    assert.equal(datums(gesla({ country_code: "CA" }), fit()).chart_datum, null);
  });

  it("takes the country's height system in the Baltic's seas, never a fitted mean", () => {
    // SMHI's levels are in RH 2000, which Swedish charts are drawn on.
    const smhi = station("smhi/2507", {
      datum: "RH2000",
      country_code: "SE",
      lat: 59.32,
      lon: 18.08,
      epochs: [open("RH2000")],
    });
    const out = withDatums([smhi], [], NONE, fits(fitted("smhi/2507", { MSL: 0.12, LAT: -0.1 })));
    assert.equal(out.stations[0]!.chart_datum, "RH2000");
    // The zero of its levels is in `datums` at zero, and no agency publishes it as a chart datum.
    assert.equal(out.stations[0]!.datums.RH2000, 0);
    assert.equal(out.stations[0]!.official_chart_datum_offset_m, null);
    assert.equal(out.stations[0]!.datums.MSL, -0.12);
    // GESLA's copy says its zero is RH 2000 only in a note, and still has an offset to its chart datum.
    const copy = station("gesla/stockholm-2507-swe-smhi", {
      country_code: "SE",
      lat: 59.32,
      lon: 18.08,
      datum_information: "RH 2000 (Swedish national height system)",
    } as Partial<StoredStation>);
    const [noted] = withDatums([copy], []).stations;
    assert.equal(noted!.chart_datum, "RH2000");
    assert.equal(noted!.datums.RH2000, 0);
    assert.equal(noted!.datums_source!.RH2000, "source");
    // German Baltic gauges have NHN from PEGELONLINE; the North Sea's take LAT.
    const kiel = gesla({ country_code: "DE", lat: 54.32, lon: 10.14, datums: { NHN: -5 } });
    assert.equal(datums(kiel, fit()).chart_datum, "NHN");
    assert.equal(datums(kiel, fit()).frame, "source");
    // No tie to the height system: no chart datum, though the set has MSL and LAT.
    const untied = gesla({ country_code: "DE", lat: 54.32, lon: 10.14 });
    assert.equal(datums(untied, fit()).chart_datum, null);
    const cuxhaven = gesla({ country_code: "DE", lat: 53.87, lon: 8.72 });
    assert.equal(datums(cuxhaven, fit()).chart_datum, "LAT");
  });

  it("takes the country its linked series agree on where its source gives none", () => {
    const cmems = station("cmems/x", { same_as: ["usgs/1", "gesla/x-1-usa-noaa"] });
    const linked = (id: string, country_code: string) =>
      station(id, { country_code, same_as: ["cmems/x"], lat: 40, lon: -74 });
    const row = fitted("cmems/x", { MSL: 1, MLLW: 0.4, LAT: 0.1 });
    const chart = (...others: StoredStation[]) =>
      byId(withDatums([cmems, ...others], [], NONE, fits(row)).stations, "cmems/x").chart_datum;
    assert.equal(chart(linked("usgs/1", "US"), linked("gesla/x-1-usa-noaa", "US")), "MLLW");
    // A country's rule applies to no station whose country isn't known.
    assert.equal(chart(linked("usgs/1", "US"), linked("gesla/x-1-usa-noaa", "CA")), null);
    assert.equal(chart(), null);
  });

  it("falls back from a source's chart datum the station lacks to its country's", () => {
    // A PEGELONLINE gauge with no SKN of its own or carried, and a fit.
    const wsv = station("pegelonline/1", {
      datum: "PNP",
      country_code: "DE",
      lat: 53.87,
      lon: 8.72,
    });
    const row = fitted("pegelonline/1", { MSL: 5, LAT: 3 });
    const [s] = withDatums([wsv], [], NONE, fits(row)).stations;
    assert.equal(s!.chart_datum, "LAT");
    assert.equal(s!.frame, "gauge");
  });

  it("calls no frame the gauge's without constants of its own", () => {
    // Kartverket's levels are in its chart datum, but a gauge with no fit has no constants on it.
    const bare = station("kartverket/X", { datum: "CD" });
    assert.equal(withDatums([bare], []).stations[0]!.frame, "source");
    const stale: [string, StationFit] = [
      "kartverket/X",
      { constants: false, set: null, unused: null },
    ];
    assert.equal(withDatums([bare], [], NONE, fits(stale)).stations[0]!.frame, "source");
    assert.equal(
      withDatums([bare], [], NONE, fits(fitted("kartverket/X"))).stations[0]!.frame,
      "gauge",
    );
    // A set carried from a linked series is no constants either.
    const a = station("uhslc/1", { country_code: "GB", same_as: ["gesla/a-1-x-y"] });
    const b = station("gesla/a-1-x-y", { country_code: "GB", same_as: ["uhslc/1"] });
    const out = withDatums(
      [a, b],
      [],
      new Map([
        ["uhslc/1 gesla/a-1-x-y", 0.5],
        ["gesla/a-1-x-y uhslc/1", -0.5],
      ]),
      fits(fitted("gesla/a-1-x-y", { MSL: 1, LAT: 0.2 })),
    ).stations;
    assert.equal(byId(out, "uhslc/1").chart_datum, "LAT");
    assert.equal(byId(out, "uhslc/1").frame, "source");
    assert.equal(byId(out, "gesla/a-1-x-y").frame, "gauge");
  });
});

describe("withDatums with slackwater-database's records", () => {
  it("names the record of a station's series and takes no datum from it", () => {
    const gesla = station("gesla/a-1-x-uhslc_fd");
    const [s] = withDatums([gesla], [tide("ticon/a-1-x-uhslc_fd")]).stations;
    assert.equal(s!.tide_station, "ticon/a-1-x-uhslc_fd");
    assert.deepEqual(s!.datums, {});
    assert.equal(s!.frame, "unknown");
  });

  it("drops a join to a record more than 10 km away, or with no position", () => {
    const gesla = station("gesla/port_stanley-290a-gbr-uhslc_rq", { lat: -51.69, lon: -57.865 });
    const far = tide("ticon/port_stanley-290a-gbr-uhslc_rq", {
      latitude: -52.7,
      longitude: -57.867,
    });
    const { stations, report } = withDatums([gesla], [far]);
    assert.equal(stations[0]!.tide_station, null);
    assert.equal(report.far.length, 1);
    assert.equal(report.joined, 0);
    const nowhere = tide("ticon/a-1-x-uhslc_fd", { latitude: NaN });
    assert.equal(withDatums([station("gesla/a-1-x-uhslc_fd")], [nowhere]).report.far.length, 1);
  });

  it("reports no distance for a join from a station without a position", () => {
    // A list read back from the store gives a missing position as null, which arithmetic reads as 0.
    const gesla = station("gesla/a-1-x-uhslc_fd", {
      lat: null as unknown as number,
      lon: null as unknown as number,
    });
    const record = tide("ticon/a-1-x-uhslc_fd", { latitude: 50, longitude: 3 });
    const { report } = withDatums([gesla], [record]);
    assert.deepEqual(
      report.far.map((f) => [f.station, f.record, Number.isNaN(f.km)]),
      [["gesla/a-1-x-uhslc_fd", "ticon/a-1-x-uhslc_fd", true]],
    );
    // Near 0°N 0°E, where a missing position read as 0 would pass for close.
    const origin = tide("ticon/a-1-x-uhslc_fd", { latitude: 0.01, longitude: 0.01 });
    const near = withDatums([gesla], [origin]);
    assert.equal(near.report.far.length, 1);
    assert.equal(near.stations[0]!.tide_station, null);
  });

  it("links a duplicate record's series to the station that replaces it", () => {
    const gesla = station("gesla/a-1-x-uhslc_rq", { same_as: ["uhslc/1"] });
    const uhslc = station("uhslc/1", { same_as: ["gesla/a-1-x-uhslc_rq"] });
    const record = tide("ticon/a-1-x-uhslc_rq", { redundant: "ticon/a-1-x-uhslc_fd" });
    const out = withDatums([gesla, uhslc], [record]).stations;
    assert.equal(byId(out, "gesla/a-1-x-uhslc_rq").tide_station, "ticon/a-1-x-uhslc_fd");
    assert.equal(byId(out, "uhslc/1").tide_station, "ticon/a-1-x-uhslc_fd");
  });

  it("names an accepted record before a copy, then the later reduction, whichever comes first", () => {
    const coops = station("coops/1", { datum: "STND" });
    // Records with one provider ID, so each joins the same station.
    const record = (id: string, end: string, fields: Partial<TideStation> = {}) =>
      tide(id, { source: { id: "1" }, datum_epoch: { start: "2000-01-01", end }, ...fields });
    const [older, newer] = [record("noaa/a", "2010-12-31"), record("noaa/b", "2020-12-31")];
    const copy = record("noaa/c", "2025-12-31", { redundant: null });
    for (const order of [
      [older, newer, copy],
      [copy, newer, older],
    ])
      assert.equal(withDatums([coops], order).stations[0]!.tide_station, "noaa/b");
  });

  it("joins nothing to a GESLA file whose values are another gauge's", () => {
    const gesla = station("gesla/uddevalla-2541-swe-smhi");
    const [s] = withDatums([gesla], [tide("ticon/uddevalla-2541-swe-smhi")]).stations;
    assert.equal(s!.tide_station, null);
  });
});

describe("withDatums with terms and epochs", () => {
  it("gives an EA gauge BODC's chart datum, with BODC's credit", () => {
    const ea = station("ea/E70739", { datum: "AOD", same_as: ["bodc/abe"] });
    const bodc = station("bodc/abe", {
      datum: "CD",
      datums: { AOD: -2.25 },
      same_as: ["ea/E70739"],
      attribution: "British Oceanographic Data Centre",
    });
    const s = byId(withDatums([ea, bodc], []).stations, "ea/E70739");
    assert.deepEqual(s.datums, { CD: 2.25 });
    assert.equal(s.chart_datum, "CD");
    // BODC's offsets are used, so its credit goes with them.
    assert.deepEqual(s.datums_attribution, ["British Oceanographic Data Centre"]);
  });

  /** A Dutch gauge and GESLA's copy of it, both on NAP, with the copy's fit. */
  const pair = (rws: Partial<StoredStation>, copy: Partial<StoredStation>) => {
    const a = station("rws/x", {
      datum: "NAP",
      country_code: "NL",
      same_as: ["gesla/x-1-nld-rws"],
      ...rws,
    });
    const b = station("gesla/x-1-nld-rws", {
      same_as: ["rws/x"],
      datum_information: "Normal Amsterdam Level",
      ...copy,
    } as Partial<StoredStation>);
    const fit = fitted("gesla/x-1-nld-rws", { MSL: 2, MHW: 3, LAT: 0.5 });
    return withDatums([a, b], [], NONE, fits(fit)).stations;
  };

  it("carries a fit's set whole to a linked series on the same reference", () => {
    const out = pair({}, {});
    assert.equal(byId(out, "gesla/x-1-nld-rws").datums.MSL, -2);
    assert.deepEqual(byId(out, "rws/x").datums, { MSL: -2, MHW: -3, LAT: -0.5 });
    assert.equal(byId(out, "rws/x").datums_source!.MHW, "computed");
    // The chart datum is chosen after the carry, among what the station then has.
    assert.equal(byId(out, "rws/x").chart_datum, "LAT");
  });

  it("carries no set to a series whose last year of levels stands over the limit from its mean sea level", () => {
    const [a, b] = [
      station("rws/x", { datum: "NAP", country_code: "NL", same_as: ["gesla/x-1-nld-rws"] }),
      station("gesla/x-1-nld-rws", {
        same_as: ["rws/x"],
        datum_information: "Normal Amsterdam Level",
      } as Partial<StoredStation>),
    ];
    const fit = fits(fitted("gesla/x-1-nld-rws", { MSL: 2, MHW: 3, LAT: 0.5 }));
    const built = (level: number) =>
      withDatums([a, b], [], NONE, fit, undefined, new Map([["rws/x", level]]));
    // The set's mean sea level is 2 m above the gauge's zero, and its levels stand at 1.49 m.
    const far = built(1.49);
    assert.deepEqual(byId(far.stations, "rws/x").datums, {});
    assert.deepEqual(far.report.offLevels, ["rws/x"]);
    // The copy keeps its own fit's set, which `stationFit` tests against the copy's levels.
    assert.equal(byId(far.stations, "gesla/x-1-nld-rws").datums.MSL, -2);
    // At the limit the set is carried.
    const near = built(1.5);
    assert.deepEqual(byId(near.stations, "rws/x").datums, { MSL: -2, MHW: -3, LAT: -0.5 });
    assert.deepEqual(near.report.offLevels, []);
  });

  it("carries no agency's tidal chart datum to a series whose levels refuse its set", () => {
    const coops = station("coops/1", {
      datums: { MSL: -2, MLLW: -1 },
      same_as: ["gesla/h-1-usa-noaa"],
    });
    const copy = station("gesla/h-1-usa-noaa", { same_as: ["coops/1"] });
    const shifts = new Map([["gesla/h-1-usa-noaa coops/1", 0]]);
    const built = (level: number) =>
      byId(
        withDatums([coops, copy], [], shifts, undefined, undefined, new Map([[copy.id, level]]))
          .stations,
        copy.id,
      );
    const far = built(1.4);
    assert.deepEqual(far.datums, {});
    assert.equal(far.chart_datum, null);
    assert.equal(far.official_chart_datum_offset_m, null);
    const near = built(1.6);
    assert.equal(near.chart_datum, "MLLW");
    assert.equal(near.datums.MLLW, -1);
  });

  it("tests an agency's tidal chart datum that came through a series with no mean sea level", () => {
    const ids = ["coops/1", "gesla/h-1-usa-noaa", "uhslc/9"];
    const linked = (id: string) => ids.filter((other) => other !== id);
    const coops = station("coops/1", { datums: { MSL: -2, MLLW: -1 }, same_as: linked("coops/1") });
    // Its own source gives a set without a mean sea level, so it takes none and passes the chart datum on.
    const between = station("uhslc/9", {
      datums: { MHW: -3, MLW: -1 },
      same_as: linked("uhslc/9"),
    });
    const copy = station("gesla/h-1-usa-noaa", { same_as: linked("gesla/h-1-usa-noaa") });
    const shifts = new Map(
      ids.flatMap((a) => linked(a).map((b): [string, number] => [`${a} ${b}`, 0])),
    );
    const { stations, report } = withDatums(
      [coops, between, copy],
      [],
      shifts,
      undefined,
      undefined,
      new Map([[copy.id, 1.4]]),
    );
    assert.equal(byId(stations, "uhslc/9").chart_datum, "MLLW");
    assert.equal(byId(stations, copy.id).official_chart_datum_offset_m, null);
    assert.notEqual(byId(stations, copy.id).chart_datum, "MLLW");
    assert.deepEqual(report.offLevels, [copy.id]);
  });

  it("carries no part of a set to a series that has one", () => {
    // The source gives only MSL; the linked fit's LAT and MHW stay out of its set.
    const out = pair({ datums: { MSL: -1.9 } }, {});
    assert.deepEqual(byId(out, "rws/x").datums, { MSL: -1.9 });
    assert.deepEqual(byId(out, "rws/x").datums_source, { MSL: "source" });
  });

  it("takes a fit's set before a source's, whichever series comes first", () => {
    const s = station("uhslc/1", { same_as: ["coops/1", "gesla/z-1-x-y"] });
    const coops = station("coops/1", { datums: { MSL: -1, NAVD88: -1.5 }, same_as: ["uhslc/1"] });
    const gesla = station("gesla/z-1-x-y", { same_as: ["uhslc/1"] });
    const shifts = new Map([
      ["uhslc/1 coops/1", 0],
      ["uhslc/1 gesla/z-1-x-y", 0],
    ]);
    const out = withDatums(
      [s, coops, gesla],
      [],
      shifts,
      fits(fitted("gesla/z-1-x-y", { MSL: 1.1, LAT: 0.3 })),
    ).stations;
    assert.deepEqual(byId(out, "uhslc/1").datums, { MSL: -1.1, LAT: -0.3 });
  });

  it("carries no agency's tidal chart datum to a linked series further than a tidal datum holds", () => {
    const coops = station("coops/1", {
      datum: "STND",
      datums: { MSL: -2, MLLW: -1 },
      same_as: ["gesla/h-1-usa-noaa"],
    });
    // About 2 km north.
    const gesla = station("gesla/h-1-usa-noaa", {
      country_code: "US",
      lat: 0.018,
      same_as: ["coops/1"],
    });
    const shifts = new Map([["gesla/h-1-usa-noaa coops/1", 1]]);
    const row = fitted("gesla/h-1-usa-noaa", { MSL: 1.05, MLLW: 0.04 });
    const s = byId(
      withDatums([coops, gesla], [], shifts, fits(row)).stations,
      "gesla/h-1-usa-noaa",
    );
    // Its chart datum is its country's, from its own fit, and no agency's reaches it.
    assert.equal(s.chart_datum, "MLLW");
    assert.equal(s.datums.MLLW, -0.04);
    assert.equal(s.official_chart_datum_offset_m, null);
    assert.deepEqual(s.datums_attribution, []);
  });

  it("carries a set and an agency's chart datum no further than a tidal datum holds from where it was reduced", () => {
    // Three series of a gauge in a row along the equator, each about 0.8 km from the next.
    const a = station("coops/1", {
      datum: "STND",
      datums: { MSL: -1, MLLW: -2 },
      same_as: ["gesla/b-1-usa-noaa"],
    });
    const b = station("gesla/b-1-usa-noaa", { lon: 0.007, same_as: ["coops/1", "uhslc/1"] });
    const c = station("uhslc/1", { lon: 0.014, same_as: ["gesla/b-1-usa-noaa"] });
    const shifts = new Map([
      ["gesla/b-1-usa-noaa coops/1", 0],
      ["uhslc/1 gesla/b-1-usa-noaa", 0],
    ]);
    const out = withDatums([a, b, c], [], shifts).stations;
    assert.deepEqual(byId(out, "gesla/b-1-usa-noaa").datums, { MSL: -1, MLLW: -2 });
    assert.equal(byId(out, "gesla/b-1-usa-noaa").official_chart_datum_offset_m, -2);
    // The third is 1.6 km from the gauge the datums were reduced at, though 0.8 km from the second.
    assert.deepEqual(byId(out, "uhslc/1").datums, {});
    assert.equal(byId(out, "uhslc/1").official_chart_datum_offset_m, null);
  });

  it("carries an agency's chart datum that isn't fixed for a coast no further than 1 km from its station", () => {
    const refmar = station("refmar/1", { datum: "ZI", datums: { ZH: 2 }, same_as: ["gesla/b"] });
    const b = station("gesla/b", { lon: 0.007, same_as: ["refmar/1", "uhslc/1"] });
    const c = station("uhslc/1", { lon: 0.014, same_as: ["gesla/b"] });
    const shifts = new Map([
      ["gesla/b refmar/1", 0],
      ["uhslc/1 gesla/b", 0],
    ]);
    const out = withDatums([refmar, b, c], [], shifts).stations;
    assert.equal(byId(out, "gesla/b").chart_datum, "ZH");
    assert.equal(byId(out, "gesla/b").official_chart_datum_offset_m, 2);
    assert.equal(byId(out, "uhslc/1").chart_datum, null);
    assert.deepEqual(byId(out, "uhslc/1").datums, {});
  });

  it("gives no set that stands over half a meter from the agency's chart datum carried to the station", () => {
    const coops = station("coops/1", {
      datum: "STND",
      datums: { MSL: -2, MLLW: -1 },
      same_as: ["gesla/h-1-usa-noaa", "uhslc/9"],
    });
    const gesla = station("gesla/h-1-usa-noaa", { same_as: ["coops/1", "uhslc/9"] });
    const third = station("uhslc/9", { same_as: ["coops/1", "gesla/h-1-usa-noaa"] });
    // The copy's fit puts MLLW 0.7 m from NOAA's on the same zero.
    const row = fitted("gesla/h-1-usa-noaa", { MSL: 2.7, MLLW: 1.7 });
    const shifts = new Map([
      ["gesla/h-1-usa-noaa coops/1", 0],
      ["uhslc/9 coops/1", 0],
      ["uhslc/9 gesla/h-1-usa-noaa", 0],
    ]);
    const { stations, report } = withDatums([coops, gesla, third], [], shifts, fits(row));
    // It takes NOAA's set in place of its fit's, and so does the series that would have taken the fit's.
    assert.deepEqual(byId(stations, "gesla/h-1-usa-noaa").datums, { MSL: -2, MLLW: -1 });
    assert.equal(byId(stations, "gesla/h-1-usa-noaa").datums_source!.MLLW, "computed");
    assert.deepEqual(byId(stations, "uhslc/9").datums, { MSL: -2, MLLW: -1 });
    // The third series took the copy's set in the first pass, so it is named too.
    assert.deepEqual(report.apart, ["gesla/h-1-usa-noaa", "uhslc/9"]);
    assert.equal(report.fromFit, 0);
  });

  it("carries a gauge's own set to its copy where the gauge's fit was refused at both", () => {
    const coops = station("coops/1", {
      datum: "STND",
      datums: { MSL: -2, MLLW: -1 },
      same_as: ["gesla/h-1-usa-noaa"],
    });
    const gesla = station("gesla/h-1-usa-noaa", { same_as: ["coops/1"] });
    // The gauge's fit puts MLLW 0.7 m from NOAA's, and the copy takes it in the first pass.
    const row = fitted("coops/1", { MSL: 2.7, MLLW: 1.7 });
    const shifts = new Map([["gesla/h-1-usa-noaa coops/1", 0]]);
    const { stations, report } = withDatums([coops, gesla], [], shifts, fits(row));
    assert.deepEqual(byId(stations, "coops/1").datums, { MSL: -2, MLLW: -1 });
    assert.deepEqual(byId(stations, "gesla/h-1-usa-noaa").datums, { MSL: -2, MLLW: -1 });
    assert.deepEqual(report.apart, ["coops/1", "gesla/h-1-usa-noaa"]);
  });

  it("carries a fit's set to a linked series its agency's chart datum can't reach", () => {
    const coops = station("coops/1", {
      datum: "STND",
      datums: { MSL: -2, MLLW: -1 },
      datums_period: { start: "1983-01-01", end: "2001-12-31" },
      same_as: ["cdec/X"],
    } as Partial<StoredStation>);
    // Its levels before 2004 are on a zero that doesn't convert, so nothing reduced over them applies.
    const linked = station("cdec/X", {
      datum: "NGVD29",
      same_as: ["coops/1"],
      epochs: [
        open("GZ", { until: "2004-01-01T00:00:00.000Z", to_current: null, state: "closed" }),
        open("NGVD29", { id: 2, since: "2004-01-01T00:00:00.000Z" }),
      ],
    });
    const shifts = new Map([["cdec/X coops/1", 1]]);
    const row = fitted("coops/1", { MSL: 2.1, MLLW: 1.05 });
    const s = byId(withDatums([coops, linked], [], shifts, fits(row)).stations, "cdec/X");
    // The fit read 2006 on, so its set applies; NOAA's MLLW of 1983 to 2001 doesn't.
    assert.deepEqual(s.datums, { MSL: -1.1, MLLW: -0.05 });
    assert.equal(s.official_chart_datum_offset_m, null);
  });

  it("carries an agency's chart datum to a linked series that has a set of its own", () => {
    const coops = station("coops/1", {
      datum: "STND",
      datums: { MSL: -2, MLLW: -1 },
      same_as: ["gesla/h-1-usa-noaa"],
      attribution: "NOAA",
    });
    const gesla = station("gesla/h-1-usa-noaa", { country_code: "US", same_as: ["coops/1"] });
    const shifts = new Map([["gesla/h-1-usa-noaa coops/1", 1]]);
    const row = fitted("gesla/h-1-usa-noaa", { MSL: 1.05, MLLW: 0.04 });
    const s = byId(
      withDatums([coops, gesla], [], shifts, fits(row)).stations,
      "gesla/h-1-usa-noaa",
    );
    // Its set stays its fit's, and NOAA's MLLW reaches it as the official chart datum.
    assert.deepEqual(s.datums, { MSL: -1.05, MLLW: -0.04 });
    assert.equal(s.chart_datum, "MLLW");
    assert.equal(s.official_chart_datum_offset_m, 0);
    assert.equal(s.frame, "gauge");
    assert.deepEqual(s.datums_attribution, ["NOAA"]);
  });

  it("carries nothing from a series that bars commercial use to one that allows it", () => {
    const out = pair({}, { commercial_use: false });
    assert.equal(byId(out, "gesla/x-1-nld-rws").datums.MSL, -2);
    assert.deepEqual(byId(out, "rws/x").datums, {});
  });

  it("carries nothing reduced over an epoch of the receiving series that doesn't convert, or that converts by more than 5 cm", () => {
    const epochs = (to_current: number | null, until: string) => [
      open("NAP", { until, to_current, state: "closed" }),
      open("NAP", { id: 2, since: until }),
    ];
    // The set is reduced over 2006 to 2024.
    const msl = (e: Epoch[]) => byId(pair({ epochs: e }, {}), "rws/x").datums.MSL;
    assert.equal(msl(epochs(0.03, "2010-01-01T00:00:00.000Z")), -2);
    // 5 cm exactly, though the float from a difference of offsets is a hair over.
    assert.equal(msl(epochs(0.1 - 0.05 + 1e-15, "2010-01-01T00:00:00.000Z")), -2);
    assert.equal(msl(epochs(1, "2010-01-01T00:00:00.000Z")), undefined);
    assert.equal(msl(epochs(null, "2010-01-01T00:00:00.000Z")), undefined);
    // An epoch that ends as the period starts doesn't overlap it; one that ends in its first day does.
    assert.equal(msl(epochs(1, "2006-01-01T00:00:00.000Z")), -2);
    assert.equal(msl(epochs(1, "2006-01-01T06:00:00.000Z")), undefined);
    // The period's last day is whole, so an epoch that starts during it overlaps it.
    const later = (since: string) => [
      open("NAP", { until: since, state: "closed" }),
      open("NAP", {
        id: 2,
        since,
        until: "2030-01-01T00:00:00.000Z",
        to_current: null,
        state: "closed",
      }),
      open("NAP", { id: 3, since: "2030-01-01T00:00:00.000Z" }),
    ];
    assert.equal(msl(later("2024-12-31T06:00:00.000Z")), undefined);
    assert.equal(msl(later("2025-01-01T00:00:00.000Z")), -2);
  });

  it("credits every series whose offsets a station holds, and none for its own fit", () => {
    const a = station("gesla/a-1-x-uhslc_fd", {
      same_as: ["gesla/b-2-x-bodc"],
      attribution: "credit for a",
    });
    const b = station("gesla/b-2-x-bodc", {
      same_as: ["gesla/a-1-x-uhslc_fd"],
      attribution: "credit for b",
      datum_information: "Admiralty Chart Datum",
    } as Partial<StoredStation>);
    const ea = station("ea/1", { datum: "CD", same_as: ["gesla/b-2-x-bodc"] });
    const out = withDatums(
      [a, b, ea],
      [],
      NONE,
      fits(
        fitted("gesla/a-1-x-uhslc_fd", { MSL: 1 }),
        fitted("gesla/b-2-x-bodc", { MSL: 2, LAT: 0.1 }),
      ),
    ).stations;
    assert.deepEqual(byId(out, "ea/1").datums_attribution, ["credit for b"]);
    assert.deepEqual(byId(out, "gesla/a-1-x-uhslc_fd").datums_attribution, []);
  });
});

describe("withDatums across a distance", () => {
  it("carries SKN along a link of any length, but a set only within 1 km", () => {
    // About 2.7 km apart, as BSH's and PEGELONLINE's Geesthacht are.
    const bsh = station("bsh/732D", {
      datum: "PNP",
      lat: 53.42333,
      lon: 10.33472,
      datums: { NHN: -5.02, SKN: -4.21, MSL: -6 },
      same_as: ["pegelonline/5930060"],
    });
    const wsv = station("pegelonline/5930060", {
      datum: "PNP",
      lat: 53.426505,
      lon: 10.374522,
      datums: { NHN: -0.024 },
      same_as: ["bsh/732D"],
    });
    const s = byId(withDatums([bsh, wsv], []).stations, "pegelonline/5930060");
    assert.equal(s.datums.SKN, round4(-0.024 + 5.02 - 4.21));
    assert.equal(s.datums.MSL, undefined);
  });
});

describe("withDatums with a fixed chart surface above low water", () => {
  /** A fit's LAT `lat` m above a station's zero, with a held-out RMS of `rms_m`. */
  const fit = (lat: number, rms_m: number | null = 0.15): FitLat => ({ lat_m: -lat, rms_m });
  const at = { lat: 53.7, lon: 9.5 };

  /**
   * A gauge's two series: its agency's, which gives SKN `skn` m above the zero and has no
   * levels to fit, and another's on the same zero, whose fit puts LAT `lat` m above it.
   */
  const group = (
    skn: number,
    lat: number | undefined,
    rms_m: number | null = 0.15,
    sets: Map<string, StationFit> = new Map(),
  ) =>
    withDatums(
      [
        station("bsh/1", {
          ...at,
          datum: "PNP",
          datums: { NHN: -5.03, SKN: -skn },
          same_as: ["pegelonline/1"],
        }),
        station("pegelonline/1", {
          ...at,
          datum: "PNP",
          datums: { NHN: -5.03 },
          same_as: ["bsh/1"],
        }),
      ],
      [],
      NONE,
      sets,
      new Map(lat === undefined ? [] : [["pegelonline/1", fit(lat, rms_m)]]),
    );

  it("doesn't name SKN the chart datum where it stands over 0.46 m above its fit's LAT, and keeps its offset", () => {
    // SKN 5.03 m above the gauge zero, where the fit's lowest tide is 3.2 m above it.
    const { stations, report } = group(5.03, 3.2);
    const s = byId(stations, "pegelonline/1") as BuiltStation;
    assert.equal(s.chart_datum, null);
    assert.equal(s.official_chart_datum_offset_m, null);
    assert.equal(s.datums.SKN, -5.03);
    assert.equal(s.datums_source!.SKN, "computed");
    assert.deepEqual(s.chart_refused, ["SKN"]);
    assert.deepEqual(report.above, [
      {
        station: "pegelonline/1",
        datum: "SKN",
        above_m: 1.83,
        offset_m: -5.03,
        lat_m: -3.2,
        rms_m: 0.15,
        source: "computed",
      },
    ]);
    // The agency's series has no fit, so it keeps the name its source gives.
    assert.equal(byId(stations, "bsh/1").chart_datum, "SKN");
    assert.equal(byId(stations, "bsh/1").official_chart_datum_offset_m, -5.03);
  });

  it("names SKN where it stands within 0.46 m above its fit's LAT, or any distance below it", () => {
    for (const lat of [4.9, 4.57, 5.6]) {
      const { stations, report } = group(5.03, lat);
      const s = byId(stations, "pegelonline/1");
      assert.equal(s.chart_datum, "SKN", String(lat));
      assert.equal(s.official_chart_datum_offset_m, -5.03);
      assert.deepEqual(report.above, []);
    }
  });

  it("tests against the LAT of the fit, whichever set of tidal datums the station has", () => {
    // The station's set puts LAT 1.83 m below SKN; the fit that tests, 0.13 m.
    const set = fits(fitted("pegelonline/1", { MSL: 5.3, LAT: 3.2 }));
    const named = byId(group(5.03, 4.9, 0.15, set).stations, "pegelonline/1");
    assert.deepEqual([named.datums.LAT, named.chart_datum], [-3.2, "SKN"]);
    // A fit that gives the station no set still tests.
    const refused = byId(group(5.03, 3.2).stations, "pegelonline/1");
    assert.deepEqual([refused.datums.LAT, refused.chart_datum], [undefined, null]);
  });

  it("doesn't test with no fit, or a fit whose held-out RMS exceeds the limit", () => {
    for (const [lat, rms] of [
      [undefined, 0.15],
      [3.2, 0.47],
      [3.2, null],
    ] as const) {
      const { stations, report } = group(5.03, lat, rms);
      assert.equal(byId(stations, "pegelonline/1").chart_datum, "SKN", `${lat} ${rms}`);
      assert.deepEqual(report.above, []);
    }
  });

  it("takes the datum charts use in the station's country in place of a surface it may not name", () => {
    const sets = fits(fitted("pegelonline/1", { MSL: 5.3, LAT: 3.2 }));
    const { stations } = withDatums(
      [
        station("pegelonline/1", {
          lat: 53.87,
          lon: 8.7,
          country_code: "DE",
          datum: "PNP",
          datums: { SKN: -5.03 },
        }),
      ],
      [],
      NONE,
      sets,
      new Map([["pegelonline/1", fit(3.2)]]),
    );
    const [s] = stations;
    assert.deepEqual([s!.chart_datum, s!.datums.LAT, s!.datums.SKN], ["LAT", -3.2, -5.03]);
    assert.equal(s!.official_chart_datum_offset_m, null);
  });

  it("gives no chart datum where the country's own is the surface the station may not name", () => {
    // Norway charts to Kartverket's CD, which this gauge's fit puts 0.6 m above LAT.
    const sets = fits(fitted("kartverket/ABC", { MSL: 1, LAT: -0.6 }));
    const { stations, report } = withDatums(
      [station("kartverket/ABC", { country_code: "NO", datum: "CD" })],
      [],
      NONE,
      sets,
      new Map([["kartverket/ABC", fit(-0.6)]]),
    );
    assert.equal(stations[0]!.chart_datum, null);
    assert.deepEqual(
      report.above.map((a) => [a.datum, a.offset_m, a.source]),
      [["CD", 0, "source"]],
    );
  });

  it("names a fixed surface carried from a linked series at a station with no fit that tests", () => {
    // The agency's series names SKN untested; the other has no fit, so takes the name with the offset.
    const { stations } = withDatums(
      [
        station("bsh/1", { ...at, datum: "PNP", datums: { SKN: -5.03 }, same_as: ["coops/1"] }),
        station("coops/1", { ...at, datum: "STND", same_as: ["bsh/1"] }),
      ],
      [],
      new Map([
        ["coops/1 bsh/1", 0],
        ["bsh/1 coops/1", 0],
      ]),
    );
    assert.deepEqual(
      [byId(stations, "coops/1").datums.SKN, byId(stations, "coops/1").chart_datum],
      [-5.03, "SKN"],
    );
  });

  it("names a linked series' chart datum at a station that may not name the first to reach it", () => {
    // SKN reaches the PEGELONLINE series 1.83 m above its fit's LAT, and CO-OPS's MLLW comes with its name.
    const ids = ["bsh/1", "coops/1", "pegelonline/1"];
    const others = (id: string) => ids.filter((other) => other !== id);
    const shifts = new Map(
      ids.flatMap((a) => others(a).map((b) => [`${a} ${b}`, 0] as [string, number])),
    );
    const { stations, report } = withDatums(
      [
        station("bsh/1", { ...at, datum: "PNP", datums: { SKN: -5.03 }, same_as: others("bsh/1") }),
        station("coops/1", {
          ...at,
          datum: "PNP",
          datums: { MLLW: -3.3 },
          same_as: others("coops/1"),
        }),
        station("pegelonline/1", { ...at, datum: "PNP", same_as: others("pegelonline/1") }),
      ],
      [],
      shifts,
      new Map(),
      new Map([["pegelonline/1", fit(3.2)]]),
    );
    const s = byId(stations, "pegelonline/1");
    assert.deepEqual([s.datums.SKN, s.datums.MLLW, s.chart_datum], [-5.03, -3.3, "MLLW"]);
    assert.equal(s.official_chart_datum_offset_m, -3.3);
    assert.deepEqual(
      report.above.map((a) => [a.station, a.datum]),
      [["pegelonline/1", "SKN"]],
    );
  });

  it("leaves the station without a chart datum where nothing else names one", () => {
    const bsh = station("bsh/1", { datum: "PNP", datums: { NHN: -5.03, SKN: -5.03 } });
    const [s] = withDatums([bsh], [], NONE, new Map(), new Map([["bsh/1", fit(3.2)]])).stations;
    assert.equal(s!.chart_datum, null);
    assert.equal(s!.official_chart_datum_offset_m, null);
    assert.equal(s!.frame, "unknown");
    assert.equal(s!.datums.SKN, -5.03);
  });

  it("carries a surface a linked series may not name, and no name with it", () => {
    // BODC's levels are in chart datum, which stands 0.6 m above the LAT of the gauge's fit.
    const spot = { lat: 57.144, lon: -2.08 };
    const bodc = station("bodc/abe", {
      ...spot,
      datum: "CD",
      datums: { AOD: -2.25 },
      same_as: ["ea/E70739"],
    });
    const ea = station("ea/E70739", { ...spot, datum: "AOD", same_as: ["bodc/abe"] });
    const { stations } = withDatums(
      [bodc, ea],
      [],
      NONE,
      new Map(),
      new Map([["bodc/abe", fit(-0.6)]]),
    );
    const s = byId(stations, "ea/E70739");
    assert.equal(s.datums.CD, 2.25);
    assert.equal(s.chart_datum, null);
    assert.equal(byId(stations, "bodc/abe").chart_datum, null);
  });

  it("names its source's surface, carried from a series refused it, where its own fit passes", () => {
    // BSH's series stands 1.83 m above its own fit's LAT; PEGELONLINE's, on the same zero, 0.13 m above its.
    const { stations, report } = withDatums(
      [
        station("bsh/1", {
          ...at,
          datum: "PNP",
          datums: { NHN: -5.03, SKN: -5.03 },
          same_as: ["pegelonline/1"],
        }),
        station("pegelonline/1", {
          ...at,
          datum: "PNP",
          datums: { NHN: -5.03 },
          same_as: ["bsh/1"],
        }),
      ],
      [],
      NONE,
      new Map(),
      new Map([
        ["bsh/1", fit(3.2)],
        ["pegelonline/1", fit(4.9)],
      ]),
    );
    const s = byId(stations, "pegelonline/1");
    assert.deepEqual([s.chart_datum, s.official_chart_datum_offset_m], ["SKN", -5.03]);
    assert.equal(byId(stations, "bsh/1").chart_datum, null);
    assert.deepEqual(
      report.above.map((a) => a.station),
      ["bsh/1"],
    );
  });

  it("measures a station whose zero is the surface itself, and keeps its row in the offsets", () => {
    const own = station("bsh/1", { datum: "SKN", datums: { MSL: 2 } });
    const refused = withDatums([own], [], NONE, new Map(), new Map([["bsh/1", fit(-0.6)]]));
    const [unnamed] = refused.stations;
    assert.equal(unnamed!.chart_datum, null);
    assert.deepEqual(
      refused.report.above.map((a) => [a.offset_m, a.source]),
      [[0, "source"]],
    );
    assert.deepEqual(
      offsetRows(unnamed!).map((r) => [r.datum, r.offset_m]),
      [
        ["MSL", 2],
        ["SKN", 0],
      ],
    );
    const under = withDatums([own], [], NONE, new Map(), new Map([["bsh/1", fit(-0.46)]]));
    assert.equal(under.stations[0]!.chart_datum, "SKN");
  });
});

describe("the published files", () => {
  it("write and read back a station's datums and offsets", async () => {
    const dir = await mkdtemp(join(tmpdir(), "datums-"));
    try {
      const [s] = withDatums(
        [
          station("coops/9447130", {
            datum: "STND",
            datums: { NAVD88: -3.134, MLLW: -2.419 },
          }),
        ],
        [tide("noaa/9447130")],
        NONE,
        fits(fitted("coops/9447130", { MSL: 4.5, MLLW: 2.47 })),
      ).stations;
      await writeStations(join(dir, "stations.parquet"), [s!]);
      await writeOffsets(join(dir, "offsets.parquet"), offsetRows(s!));
      const db = await (await DuckDBInstance.create(":memory:")).connect();
      const [row] = (
        await db.runAndReadAll(
          `SELECT chart_datum, official_chart_datum_offset_m, frame, datums_source['MSL'] AS msl_source, strftime(datums_epoch['MSL'].start, '%Y-%m-%d') AS msl_start, datums_attribution FROM '${join(dir, "stations.parquet")}'`,
        )
      ).getRowObjectsJson();
      assert.deepEqual(row, {
        chart_datum: "MLLW",
        official_chart_datum_offset_m: -2.419,
        frame: "gauge",
        msl_source: "fit",
        msl_start: "2006-01-01",
        datums_attribution: [],
      });
      const offsets = (
        await db.runAndReadAll(`SELECT datum, offset_m FROM '${join(dir, "offsets.parquet")}'`)
      ).getRowObjectsJson();
      assert.deepEqual(offsets, [
        { datum: "MLLW", offset_m: -2.47 },
        { datum: "MSL", offset_m: -4.5 },
        { datum: "NAVD88", offset_m: -3.134 },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the migration's check", () => {
  const MLLW = { datums: { MLLW: -2.419 } };
  const seattle = station("coops/9447130", {
    datum: "STND",
    kind: "coastal",
    datums: { MLLW: -2.419, NAVD88: -3.134 },
    epochs: [open("STND", MLLW)],
  });
  const smhi = station("smhi/2507", {
    datum: "RH2000",
    country_code: "SE",
    lat: 59.32,
    lon: 18.08,
    epochs: [open("RH2000")],
  });
  /** What a publish gives the two stations. */
  const built = () =>
    withDatums(
      [seattle, smhi],
      [tide("noaa/9447130")],
      NONE,
      fits(fitted("coops/9447130", { MSL: 4.5, MLLW: 2.47 })),
    ).stations;

  /** The check's error over a store holding `stations`, or null where it passes. */
  async function check(stations: StoredStation[], list = [seattle]): Promise<string | null> {
    const store = await mkdtemp(join(tmpdir(), "datums-check-"));
    try {
      await writeStations(stationsPath(store), stations);
      if (list.length) await writeStationList(stationListPath(store, "coops"), list);
      const step = (migration as Migration).steps.find((s) => "check" in s)!;
      await ("verify" in step ? step.verify(store) : undefined);
      return null;
    } catch (error) {
      return (error as Error).message;
    } finally {
      await rm(store, { recursive: true, force: true });
    }
  }
  /** The built stations with `fields` over the one at `id`. */
  const change = (id: string, fields: (s: StoredStation) => Partial<StoredStation>) =>
    built().map((s) => (s.id === id ? { ...s, ...fields(s) } : s));

  it("passes what a publish builds", async () => {
    assert.equal(await check(built()), null);
  });

  it("passes a CO-OPS station still published with an earlier epoch's MLLW", async () => {
    // The list has moved to a new value, which the station takes once its new epochs are written.
    const list = [{ ...seattle, epochs: [open("STND", { datums: { MLLW: -2.5 } })] }];
    assert.equal(await check(built(), list), null);
  });

  it("fails without a CO-OPS list", async () => {
    assert.match((await check(built(), []))!, /no stations.parquet or CO-OPS list/);
  });

  it("fails a chart datum with no offset in datums", async () => {
    const stations = change("smhi/2507", () => ({ datums: {} }));
    assert.match((await check(stations))!, /smhi\/2507: no offset to its chart datum RH2000/);
  });

  it("fails an official chart datum at a station with no chart datum", async () => {
    const stations = change("smhi/2507", () => ({
      chart_datum: null,
      official_chart_datum_offset_m: 0.1,
    }));
    assert.match((await check(stations))!, /an official chart datum with no chart datum/);
  });

  it("fails a datum named with an epoch or a source", async () => {
    const stations = change("coops/9447130", (s) => ({
      datums: { ...s.datums, "MLLW(1983-2001)": -2.419 },
    }));
    assert.match((await check(stations))!, /a datum named MLLW\(1983-2001\)/);
  });

  it("fails a tidal set from two places", async () => {
    const stations = change("coops/9447130", (s) => ({
      datums_source: { ...s.datums_source, MSL: "source" },
    }));
    assert.match(
      (await check(stations))!,
      /tidal datums from source, fit|tidal datums from fit, source/,
    );
  });

  it("fails an offset credited to slackwater-database", async () => {
    const stations = change("coops/9447130", (s) => ({
      datums_source: { ...s.datums_source, NAVD88: "slackwater-database" as never },
    }));
    assert.match((await check(stations))!, /an offset from slackwater-database/);
  });

  it("fails a fit's set at a station neither tidal nor on the coast", async () => {
    const stations = change("coops/9447130", () => ({ kind: "river" }));
    assert.match((await check(stations))!, /neither tidal nor on the coast/);
  });

  it("fails a CO-OPS station whose chart datum isn't MLLW", async () => {
    const stations = change("coops/9447130", (s) => ({
      chart_datum: "MSL",
      datums: { ...s.datums },
    }));
    assert.match((await check(stations))!, /chart datum MSL, not MLLW/);
  });

  it("fails a CO-OPS station whose official chart datum isn't CO-OPS's MLLW", async () => {
    const stations = change("coops/9447130", () => ({ official_chart_datum_offset_m: -2.47 }));
    assert.match((await check(stations))!, /official chart datum -2.47, not CO-OPS's -2.419/);
  });

  it("fails a store with no fitted set", async () => {
    const stations = withDatums([seattle, smhi], [tide("noaa/9447130")]).stations;
    assert.match((await check(stations))!, /no station takes its tidal datums from its fit/);
  });

  it("fails a store with no chart datum at the zero of its levels", async () => {
    const stations = built().filter((s) => s.id !== "smhi/2507");
    assert.match((await check(stations))!, /no station has the zero of its levels/);
  });
});

describe("tideStations", () => {
  it("reads the installed slackwater-database, with its copies' originators", async () => {
    const all = await tideStations();
    const seattle = all.find((t) => t.id === "noaa/9447130")!;
    assert.equal(seattle.source.id, "9447130");
    assert.ok(all.some((t) => typeof t.redundant === "string"));
    assert.ok(all.some((t) => t.redundant === null));
    // The shapes the joins rely on, so a database update that changes them fails here.
    const aberdeen = all.find((t) => t.id === "ticon/aberdeen-abe-gbr-bodc")!;
    assert.equal(aberdeen.source.id, "aberdeen-abe-gbr-bodc");
    assert.ok(all.some((t) => t.id.startsWith("ticon/") && t.id.endsWith("-nld-rws")));
  });
});

describe("offsetRows", () => {
  it("gives an epoch that doesn't convert no tidal datum of the source's beside a fit's under one name", () => {
    const coops = station("coops/1", {
      datum: "STND",
      datums: { MLLW: -1, MSL: -2, NAVD88: -1.5 },
      epochs: [
        open("STND", {
          until: "2010-01-01T00:00:00.000Z",
          datums: { MLLW: -3, MSL: -4, NAVD88: -3.5 },
          to_current: null,
          state: "closed",
        }),
        open("STND", { id: 2, since: "2010-01-01T00:00:00.000Z" }),
      ],
    });
    const old = (s: StoredStation) =>
      offsetRows(s)
        .filter((r) => r.epoch === 1)
        .map((r) => r.datum);
    // With the source's own set, the old epoch's frozen datums are the same reduction's.
    assert.deepEqual(old(withDatums([coops], []).stations[0]!), ["MLLW", "MSL", "NAVD88"]);
    // With a fit's set, `MLLW` is the fit's in the current epoch, so the source's frozen one has no row.
    const fit = fits(fitted("coops/1", { MSL: 2.1, MLLW: 1.1 }));
    assert.deepEqual(old(withDatums([coops], [], NONE, fit).stations[0]!), ["NAVD88"]);
  });

  it("gives no row for a station's own label unless it's the station's chart datum or a fixed chart surface", () => {
    // RWS's offshore platforms are measured from RWS's own MSL, with no surveyed offsets.
    const k13a = station("rws/k13a", { datum: "MSL" });
    const [platform] = withDatums([k13a], []).stations;
    assert.deepEqual(platform!.datums, {});
    assert.equal(platform!.chart_datum, null);
    assert.deepEqual(offsetRows(platform!), []);
    // Kartverket's chart datum is the named datum CD, so a level in it needs no conversion.
    const bergen = station("kartverket/BGO", { datum: "CD", datums: { MSL: -0.952 } });
    const [cd] = withDatums([bergen], []).stations;
    assert.deepEqual(offsetRows(cd!), [
      { station: "kartverket/BGO", epoch: 1, datum: "MSL", offset_m: -0.952 },
      { station: "kartverket/BGO", epoch: 1, datum: "CD", offset_m: 0 },
    ]);
  });

  it("gives a rejected epoch that doesn't convert the frozen offsets of the epoch before it", () => {
    const s = station("pegelonline/x", {
      datum: "PNP",
      datums: { NHN: -2 },
      epochs: [
        open("PNP", {
          datums: { NHN: -1 },
          until: "2010-01-01T00:00:00.000Z",
          to_current: null,
          state: "closed",
        }),
        open("PNP", {
          id: 2,
          datums: { NHN: -9 },
          since: "2010-01-01T00:00:00.000Z",
          until: "2020-01-01T00:00:00.000Z",
          to_current: null,
          state: "rejected",
        }),
        open("PNP", { id: 3, since: "2020-01-01T00:00:00.000Z" }),
      ],
    });
    assert.deepEqual(
      offsetRows(s).filter((r) => r.epoch === 2),
      [{ station: "pegelonline/x", epoch: 2, datum: "NHN", offset_m: -1 }],
    );
  });

  it("converts an epoch in another datum to every current one", () => {
    const s = station("coops/1", {
      datum: "MLLW",
      datums: { MSL: -1 },
      epochs: [
        open("STND", { until: "2010-01-01T00:00:00.000Z", to_current: -2, state: "closed" }),
        open("MLLW", { id: 2, since: "2010-01-01T00:00:00.000Z" }),
      ],
    });
    assert.deepEqual(
      offsetRows(s).filter((r) => r.epoch === 1),
      [{ station: "coops/1", epoch: 1, datum: "MSL", offset_m: -3 }],
    );
  });

  it("puts each epoch that converts in every current datum, and the rest in their frozen offsets", () => {
    const s = station("rws/x", {
      datum: "NAP",
      datums: { MSL: -0.1 },
      epochs: [
        open("NAP", {
          until: "2005-01-01T00:00:00.000Z",
          to_current: null,
          state: "closed",
          datums: { X: 1 },
        }),
        open("MSL", {
          id: 2,
          until: "2010-01-01T00:00:00.000Z",
          to_current: 0.25,
          state: "closed",
        }),
        open("NAP", { id: 3, since: "2010-01-01T00:00:00.000Z" }),
      ],
    });
    assert.deepEqual(offsetRows(s), [
      { station: "rws/x", epoch: 1, datum: "X", offset_m: 1 },
      { station: "rws/x", epoch: 2, datum: "MSL", offset_m: 0.15 },
      { station: "rws/x", epoch: 3, datum: "MSL", offset_m: -0.1 },
    ]);
  });
});
