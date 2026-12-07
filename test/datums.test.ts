import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { writeOffsets, writeStations } from "../src/store/parquet.ts";
import {
  offsetRows,
  tideStations,
  withDatums,
  type BuiltStation,
  type FitLat,
  type TideStation,
} from "../src/datums.ts";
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
  datums: {},
  license: { commercial_use: true },
  attribution: `credit for ${id}`,
  ...fields,
});

/** A level in a station's datum, referred to another of its datums. */
const convert = (s: StoredStation, level: number, datum: string) => level + s.datums[datum]!;

const FOOT = 0.3048;

const round4 = (m: number) => Math.round(m * 1e4) / 1e4;

const byId = (stations: StoredStation[], id: string) => stations.find((s) => s.id === id)!;

// Operator values are the operators' own APIs and tables, read 2026-11-12.
describe("withDatums against operators' published levels", () => {
  it("converts CO-OPS Seattle from STND as CO-OPS does", () => {
    const seattle = station("coops/9447130", {
      datum: "STND",
      datums: { MSL: -4.443, MLLW: -2.419, NAVD88: -3.134 },
    });
    const record = tide("noaa/9447130", {
      datums: { STND: 0, MSL: 4.443, MLLW: 2.419, LAT: 1.1089039 },
      chart_datum: "MLLW",
      epoch: { start: "1983-01-01", end: "2001-12-31" },
    });
    const [s] = withDatums([seattle], [record]).stations;
    // CO-OPS water_level for 2026-11-01 00:00 UTC: 4.994 STND, 2.574 MLLW, 0.551 MSL.
    assert.ok(Math.abs(convert(s!, 4.994, "MLLW") - 2.574) <= 0.0015);
    assert.ok(Math.abs(convert(s!, 4.994, "MSL") - 0.551) <= 0.0015);
    assert.equal(s!.chart_datum, "MLLW");
    assert.equal(s!.frame, "gauge");
    assert.equal(s!.tide_station, "noaa/9447130");
    assert.deepEqual(s!.datums_source, {
      MSL: "slackwater-database",
      MLLW: "slackwater-database",
      LAT: "slackwater-database",
      NAVD88: "source",
    });
    assert.deepEqual(s!.datums_epoch!.MSL, { start: "1983-01-01", end: "2001-12-31" });
  });

  it("carries no CO-OPS tidal datum to a linked station with an epoch in its period that doesn't convert", () => {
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

  it("dates a source's own tidal datums by the period it reduced them over", () => {
    const s = station("coops/9414290", {
      datum: "STND",
      datums: { MSL: -2.7, MHHW: -3.5, NAVD88: -2.6 },
      datums_period: { start: "1983-01-01", end: "2001-12-31" },
    } as Partial<StoredStation>);
    const [out] = withDatums([s], []).stations;
    assert.deepEqual(out!.datums_epoch, {
      MSL: { start: "1983-01-01", end: "2001-12-31" },
      MHHW: { start: "1983-01-01", end: "2001-12-31" },
    });
    // NOAA's record gives the same values, dated by the national tidal epoch: they keep CO-OPS's span.
    const record = tide("noaa/9414290", {
      datums: { STND: 0, MSL: 2.7 },
      epoch: { start: "1983-01-01", end: "2001-12-31" },
      datum_epoch: { start: "1983-01-01", end: "2001-12-31" },
    });
    const short = {
      ...s,
      datums_period: { start: "2010-07-01", end: "2011-06-30" },
    } as StoredStation;
    const [joined] = withDatums([short], [record]).stations;
    assert.equal(joined!.datums_source!.MSL, "slackwater-database");
    assert.deepEqual(joined!.datums_epoch!.MSL, { start: "2010-07-01", end: "2011-06-30" });
    // A record with no period of its own, at a station with none, leaves the value undated.
    const undated = tide("noaa/9414290", { datums: { STND: 0, MSL: 2.7 } });
    const bare = station("coops/9414290", { datum: "STND", datums: { MSL: -2.7 } });
    assert.equal(withDatums([bare], [undated]).stations[0]!.datums_epoch!.MSL, undefined);
  });

  it("converts Kartverket Bergen from chart datum as Kartverket does", () => {
    const bergen = station("kartverket/BGO", {
      datum: "CD",
      datums: { NN2000: -1.022, MSL: -0.952 },
    });
    const record = tide("kartverket/BGO", {
      datums: { CD: 0, LAT: 0, MSL: 0.952, NN2000: 1.022 },
      chart_datum: "CD",
    });
    const [s] = withDatums([bergen], [record]).stations;
    // Kartverket's observation at 2026-11-01 00:00 UTC: 113.1 cm above CD, 17.9 cm above MSL.
    assert.ok(Math.abs(convert(s!, 1.131, "MSL") - 0.179) <= 0.0005);
    // Already in chart datum, and slackwater-database's record is the same series.
    assert.equal(s!.chart_datum, "CD");
    assert.equal(s!.frame, "gauge");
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

  it("gives an EA gauge chart datum, MSL and LAT through BODC's record of it", () => {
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
      datum_information: "Admiralty Chart Datum (ACD)",
    } as Partial<StoredStation>);
    const record = tide("ticon/aberdeen-abe-gbr-bodc", {
      datums: { MSL: 2.608, LAT: 0.062 },
      datum_frame: "gauge",
      chart_datum: "LAT",
      datum_epoch: { start: "2007-11-01", end: "2008-10-31" },
    });
    const out = withDatums([ea, bodc, gesla], [record]).stations;
    const s = byId(out, "ea/E70739");
    // 1 m above ODN is 3.25 m above chart datum, and MSL is 2.608 m above chart datum.
    assert.ok(Math.abs(convert(s, 1, "MSL") - (3.25 - 2.608)) <= 0.0005);
    assert.ok(Math.abs(convert(s, 1, "LAT") - (3.25 - 0.062)) <= 0.0005);
    assert.equal(s.datums_source!.MSL, "computed");
    assert.deepEqual(s.datums_epoch!.MSL, { start: "2007-11-01", end: "2008-10-31" });
    assert.equal(s.tide_station, "ticon/aberdeen-abe-gbr-bodc");
    // Its chart datum is BODC's own, Admiralty Chart Datum: 1 m above ODN is 3.25 m above it.
    assert.equal(s.chart_datum, "CD");
    assert.ok(Math.abs(convert(s, 1, "CD") - 3.25) <= 0.0005);
    assert.deepEqual(s.datums_attribution, ["credit for ticon/aberdeen-abe-gbr-bodc"]);
    assert.equal(s.frame, "source");
    assert.equal(byId(out, "gesla/aberdeen-abe-gbr-bodc").frame, "gauge");
  });

  it("gives a CCO gauge its own chart datum, the Admiralty one", () => {
    const cco = station("cco/54", { datum: "CD" });
    const s = byId(withDatums([cco], []).stations, "cco/54");
    assert.equal(s.chart_datum, "CD");
  });
});

describe("withDatums", () => {
  // A TICON record in its GESLA file's gauge zero gives that GESLA series its datums.
  const amaliahaven = (epochs?: Epoch[], period = { start: "2014-01-01", end: "2014-12-31" }) => {
    const gesla = station("gesla/amaliahaven-amlahvn-nld-rws", epochs ? { epochs } : {});
    const record = tide("ticon/amaliahaven-amlahvn-nld-rws", {
      datums: { MSL: 0.028, LAT: -1.207 },
      datum_frame: "gauge",
      chart_datum: "LAT",
      datum_epoch: period,
    });
    return withDatums([gesla], [record]).stations[0]!;
  };
  const closed = open("ZERO", {
    until: "2005-01-01T00:00:00.000Z",
    to_current: null,
    state: "closed",
  });
  const reopened = open("ZERO", { id: 2, since: "2005-01-01T00:00:00.000Z" });

  it("takes a TICON record's datums in its GESLA file's gauge zero", () => {
    const s = amaliahaven();
    assert.deepEqual(s.datums, { MSL: -0.028, LAT: 1.207 });
    assert.equal(s.chart_datum, "LAT");
    assert.equal(s.frame, "gauge");
  });

  it("uses datums reduced after an epoch that doesn't convert", () => {
    assert.equal(amaliahaven([closed, reopened]).datums.MSL, -0.028);
  });

  it("leaves out datums reduced over an epoch that doesn't convert", () => {
    const s = amaliahaven([closed, reopened], { start: "2000-09-01", end: "2018-08-31" });
    assert.deepEqual(s.datums, {});
    assert.equal(s.frame, "unknown");
  });

  it("drops a join to a record more than 10 km away", () => {
    const gesla = station("gesla/port_stanley-290a-gbr-uhslc_rq", { lat: -51.69, lon: -57.865 });
    const record = tide("ticon/port_stanley-290a-gbr-uhslc_rq", {
      latitude: -52.7,
      longitude: -57.867,
      datums: { MSL: 1 },
      datum_frame: "gauge",
    });
    const { stations, report } = withDatums([gesla], [record]);
    assert.equal(stations[0]!.tide_station, null);
    assert.deepEqual(stations[0]!.datums, {});
    assert.equal(report.far.length, 1);
  });

  it("reports no distance for a join from a station without a position", () => {
    // A list read back from the store gives a missing position as null, which arithmetic reads as 0.
    const gesla = station("gesla/a-1-x-uhslc_fd", {
      lat: null as unknown as number,
      lon: null as unknown as number,
    });
    const record = tide("ticon/a-1-x-uhslc_fd", { latitude: 50, longitude: 3, datums: { MSL: 1 } });
    const { report } = withDatums([gesla], [record]);
    assert.deepEqual(
      report.far.map((f) => [f.station, f.record, Number.isNaN(f.km)]),
      [["gesla/a-1-x-uhslc_fd", "ticon/a-1-x-uhslc_fd", true]],
    );
    // Near 0°N 0°E, where a missing position read as 0 would pass for close.
    const origin = tide("ticon/a-1-x-uhslc_fd", {
      latitude: 0.01,
      longitude: 0.01,
      datums: { MSL: 1 },
    });
    const near = withDatums([gesla], [origin]);
    assert.equal(near.report.far.length, 1);
    assert.deepEqual(near.stations[0]!.datums, {});
  });

  it("leaves a record in the constituent frame out", () => {
    const gesla = station("gesla/a-1-x-uhslc_fd");
    const record = tide("ticon/a-1-x-uhslc_fd", { datums: { MSL: 0 }, datum_frame: "constituent" });
    const [s] = withDatums([gesla], [record]).stations;
    assert.deepEqual(s!.datums, {});
    // Still the gauge's slackwater-database station.
    assert.equal(s!.tide_station, "ticon/a-1-x-uhslc_fd");
  });

  it("links a duplicate record's series to the station that replaces it", () => {
    const gesla = station("gesla/a-1-x-uhslc_rq", { same_as: ["uhslc/1"] });
    const uhslc = station("uhslc/1", { same_as: ["gesla/a-1-x-uhslc_rq"] });
    const record = tide("ticon/a-1-x-uhslc_rq", {
      datums: { MSL: 1, LAT: 0 },
      datum_frame: "gauge",
      chart_datum: "LAT",
      redundant: "ticon/a-1-x-uhslc_fd",
    });
    const out = withDatums([gesla, uhslc], [record]).stations;
    const s = byId(out, "gesla/a-1-x-uhslc_rq");
    assert.equal(s.tide_station, "ticon/a-1-x-uhslc_fd");
    assert.equal(s.datums.MSL, -1);
    // Its datums are another record's than the one predicting for it.
    assert.equal(s.frame, "source");
    assert.equal(byId(out, "uhslc/1").tide_station, "ticon/a-1-x-uhslc_fd");
  });

  it("reports where slackwater-database and the source disagree", () => {
    const s = station("coops/1", { datum: "STND", datums: { MSL: -1 } });
    const record = tide("noaa/1", { datums: { STND: 0, MSL: 1.2 } });
    assert.deepEqual(withDatums([s], [record]).report.disagree, [
      { station: "coops/1", datum: "MSL", source_m: -1, record: "noaa/1", record_m: -1.2 },
    ]);
  });
});

describe("withDatums with terms, epochs and frames", () => {
  it("gives an EA gauge BODC's chart datum with no slackwater-database record", () => {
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

  it("keeps a record that bars commercial use from a station that allows it", () => {
    const gesla = station("gesla/a-1-x-cmems");
    const record = tide("ticon/a-1-x-cmems", {
      datums: { MSL: 1 },
      datum_frame: "gauge",
      license: { commercial_use: false },
    });
    assert.deepEqual(withDatums([gesla], [record]).stations[0]!.datums, {});
    const restricted = station("gesla/a-1-x-cmems", { commercial_use: false });
    assert.deepEqual(withDatums([restricted], [record]).stations[0]!.datums, { MSL: -1 });
  });

  it("carries nothing from a series that bars commercial use to one that allows it", () => {
    const rws = station("rws/x", { datum: "NAP", same_as: ["gesla/x-1-nld-cmems"] });
    const gesla = station("gesla/x-1-nld-cmems", {
      commercial_use: false,
      same_as: ["rws/x"],
      datum_information: "Normal Amsterdam Level",
    } as Partial<StoredStation>);
    const record = tide("ticon/x-1-nld-cmems", {
      datums: { MSL: 0.1 },
      datum_frame: "gauge",
      license: { commercial_use: false },
    });
    const out = withDatums([rws, gesla], [record]).stations;
    assert.deepEqual(byId(out, "gesla/x-1-nld-cmems").datums, { MSL: -0.1 });
    assert.deepEqual(byId(out, "rws/x").datums, {});
  });

  it("carries nothing reduced over an epoch of the receiving series that doesn't convert", () => {
    const rws = station("rws/x", {
      datum: "NAP",
      same_as: ["gesla/x-1-nld-rws_hist"],
      epochs: [
        open("NAP", { until: "2005-01-01T00:00:00.000Z", to_current: null, state: "closed" }),
        open("NAP", { id: 2, since: "2005-01-01T00:00:00.000Z" }),
      ],
    });
    const gesla = station("gesla/x-1-nld-rws_hist", {
      same_as: ["rws/x"],
      datum_information: "Normal Amsterdam Level",
    } as Partial<StoredStation>);
    const record = tide("ticon/x-1-nld-rws_hist", {
      datums: { MSL: 0.1 },
      datum_frame: "gauge",
      datum_epoch: { start: "2000-01-01", end: "2018-12-31" },
    });
    const out = withDatums([rws, gesla], [record]).stations;
    assert.deepEqual(byId(out, "gesla/x-1-nld-rws_hist").datums, { MSL: -0.1 });
    assert.deepEqual(byId(out, "rws/x").datums, {});
  });

  it("leaves out datums reduced over an epoch that converts by more than 5 cm, or overlaps the period's first day", () => {
    const epochs = (to_current: number, until: string) => [
      open("ZERO", { until, to_current, state: "closed" }),
      open("ZERO", { id: 2, since: until }),
    ];
    const record = tide("ticon/x-1-y-uhslc_fd", {
      datums: { MSL: 2 },
      datum_frame: "gauge",
      datum_epoch: { start: "2000-01-01", end: "2001-12-31" },
    });
    const msl = (e: Epoch[]) =>
      withDatums([station("gesla/x-1-y-uhslc_fd", { epochs: e })], [record]).stations[0]!.datums
        .MSL;
    assert.equal(msl(epochs(0.03, "2010-01-01T00:00:00.000Z")), -2);
    // 5 cm exactly, though the float from a difference of offsets is a hair over.
    assert.equal(msl(epochs(0.1 - 0.05 + 1e-15, "2010-01-01T00:00:00.000Z")), -2);
    assert.equal(msl(epochs(1, "2010-01-01T00:00:00.000Z")), undefined);
    // An epoch that ends as the period starts doesn't overlap it; one that ends in its first day does.
    assert.equal(msl(epochs(1, "2000-01-01T00:00:00.000Z")), -2);
    assert.equal(msl(epochs(1, "2000-01-01T06:00:00.000Z")), undefined);
    // A period's last date is a whole day, so an epoch that starts during it overlaps it.
    const later = (since: string) => [
      open("ZERO", { until: since, state: "closed" }),
      open("ZERO", {
        id: 2,
        since,
        until: "2010-01-01T00:00:00.000Z",
        to_current: null,
        state: "closed",
      }),
      open("ZERO", { id: 3, since: "2010-01-01T00:00:00.000Z" }),
    ];
    assert.equal(msl(later("2001-12-31T06:00:00.000Z")), undefined);
    assert.equal(msl(later("2002-01-01T00:00:00.000Z")), -2);
  });

  it("calls a station's frame its source's when its record's datums were left out", () => {
    const bergen = station("kartverket/BGO", {
      datum: "CD",
      datums: { MSL: -0.952 },
      epochs: [
        open("CD", { until: "2010-01-01T00:00:00.000Z", to_current: null, state: "closed" }),
        open("CD", { id: 2, since: "2010-01-01T00:00:00.000Z" }),
      ],
    });
    const record = tide("kartverket/BGO", {
      datums: { CD: 0, MSL: 0.952 },
      chart_datum: "CD",
      epoch: { start: "2006-01-01", end: "2020-12-31" },
    });
    const [s] = withDatums([bergen], [record]).stations;
    assert.equal(s!.chart_datum, "CD");
    assert.equal(s!.frame, "source");
    assert.equal(s!.datums_source!.MSL, "source");
  });

  it("leaves a record in the constituent frame out whatever its source", () => {
    const s = station("coops/1", { datum: "STND" });
    const record = tide("noaa/1", { datums: { STND: 0, MSL: 0 }, datum_frame: "constituent" });
    assert.deepEqual(withDatums([s], [record]).stations[0]!.datums, {});
  });
});

describe("withDatums with two records for a station", () => {
  // Two records with one provider ID, so both join the same station.
  const record = (id: string, msl: number, end: string, start = "2000-01-01") =>
    tide(id, {
      source: { id: "1" },
      datums: { STND: 0, MSL: msl },
      datum_epoch: { start, end },
    });

  it("takes the record whose datums it can use, whichever comes first", () => {
    const coops = station("coops/1", {
      datum: "STND",
      epochs: [
        open("STND", { until: "2005-01-01T00:00:00.000Z", to_current: null, state: "closed" }),
        open("STND", { id: 2, since: "2005-01-01T00:00:00.000Z" }),
      ],
    });
    const hist = record("noaa/a", 0.02, "2018-08-31", "2000-09-01");
    const recent = record("noaa/b", 0.03, "2025-12-31", "2023-01-01");
    for (const order of [
      [hist, recent],
      [recent, hist],
    ]) {
      const [s] = withDatums([coops], order).stations;
      assert.equal(s!.datums.MSL, -0.03);
      assert.equal(s!.tide_station, "noaa/b");
    }
  });

  it("breaks a tie between usable records by the later reduction", () => {
    const coops = station("coops/1", { datum: "STND" });
    const older = record("noaa/a", 0.1, "2010-12-31");
    const newer = record("noaa/b", 0.2, "2020-12-31");
    for (const order of [
      [older, newer],
      [newer, older],
    ])
      assert.equal(withDatums([coops], order).stations[0]!.datums.MSL, -0.2);
  });

  it("credits every record whose values a station holds", () => {
    const a = station("gesla/a-1-x-uhslc_fd", { same_as: ["gesla/b-2-x-bodc"] });
    const b = station("gesla/b-2-x-bodc", {
      same_as: ["gesla/a-1-x-uhslc_fd"],
      datum_information: "Admiralty Chart Datum",
    } as Partial<StoredStation>);
    const ea = station("ea/1", { datum: "CD", same_as: ["gesla/b-2-x-bodc"] });
    const records = [
      tide("ticon/a-1-x-uhslc_fd", { datums: { MSL: 1 }, datum_frame: "gauge" }),
      tide("ticon/b-2-x-bodc", { datums: { MSL: 2, LAT: 0.1 }, datum_frame: "gauge" }),
    ];
    const out = withDatums([a, b, { ...ea, same_as: ["gesla/b-2-x-bodc"] }], records).stations;
    assert.deepEqual(byId(out, "ea/1").datums_attribution, ["credit for ticon/b-2-x-bodc"]);
    assert.deepEqual(byId(out, "gesla/a-1-x-uhslc_fd").datums_attribution, [
      "credit for ticon/a-1-x-uhslc_fd",
    ]);
  });
});

describe("withDatums with a record that gives no reduction period", () => {
  const record = tide("ticon/k13a-k13-nld-rws", { datums: { MSL: 0.1 }, datum_frame: "gauge" });
  const gesla = station("gesla/k13a-k13-nld-rws");

  it("takes it only where every epoch converts", () => {
    const closed = open("ZERO", {
      until: "2005-01-01T00:00:00.000Z",
      to_current: null,
      state: "closed",
    });
    const later = open("ZERO", { id: 2, since: "2005-01-01T00:00:00.000Z" });
    assert.equal(withDatums([gesla], [record]).stations[0]!.datums.MSL, -0.1);
    const split = { ...gesla, epochs: [closed, later] };
    assert.deepEqual(withDatums([split], [record]).stations[0]!.datums, {});
  });
});

describe("withDatums across a distance", () => {
  it("carries SKN along a link of any length, but MSL only within 1 km", () => {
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

  /**
   * A gauge's three series: its agency's, which gives SKN `skn` m above the zero and has no
   * levels to fit, another's, whose fit puts LAT `lat` m above the zero, and GESLA's copy, whose
   * TICON record gives LAT 3.2 m above it.
   */
  const group = (skn: number, lat: number | undefined, rms_m: number | null = 0.15) => {
    const at = { lat: 53.7, lon: 9.5 };
    const ids = ["bsh/1", "gesla/a-1-deu-wsv", "pegelonline/1"];
    const others = (id: string) => ids.filter((other) => other !== id);
    return withDatums(
      [
        station("bsh/1", {
          ...at,
          datum: "PNP",
          datums: { NHN: -5.03, SKN: -skn },
          same_as: others("bsh/1"),
        }),
        station("gesla/a-1-deu-wsv", {
          ...at,
          datum_information: "Pegelnullpunkt",
          same_as: others("gesla/a-1-deu-wsv"),
        } as Partial<StoredStation>),
        station("pegelonline/1", {
          ...at,
          datum: "PNP",
          datums: { NHN: -5.03 },
          same_as: others("pegelonline/1"),
        }),
      ],
      [
        tide("ticon/a-1-deu-wsv", {
          ...{ latitude: at.lat, longitude: at.lon },
          datums: { MSL: 5.3, LAT: 3.2 },
          datum_frame: "gauge",
          chart_datum: "LAT",
        }),
      ],
      // GESLA's file is in the gauge zero, which the two measured series share.
      new Map([
        ["bsh/1 gesla/a-1-deu-wsv", 0],
        ["pegelonline/1 gesla/a-1-deu-wsv", 0],
      ]),
      new Map(lat === undefined ? [] : [["pegelonline/1", fit(lat, rms_m)]]),
    );
  };

  it("doesn't name SKN the chart datum where it stands over 0.46 m above its fit's LAT, and keeps its offset", () => {
    // SKN 5.03 m above the gauge zero, where the fit's lowest tide is 3.2 m above it.
    const { stations, report } = group(5.03, 3.2);
    const s = byId(stations, "pegelonline/1");
    assert.notEqual(s.chart_datum, "SKN");
    assert.equal(s.datums.SKN, -5.03);
    assert.equal(s.datums_source!.SKN, "computed");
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
  });

  it("names SKN where it stands within 0.46 m above its fit's LAT, or any distance below it", () => {
    for (const lat of [4.9, 4.57, 5.6]) {
      const { stations, report } = group(5.03, lat);
      assert.equal(byId(stations, "pegelonline/1").chart_datum, "SKN", String(lat));
      assert.deepEqual(report.above, []);
    }
  });

  it("tests against the fit's LAT, not the LAT in datums", () => {
    // The LAT carried from the TICON record stands 1.83 m below SKN; the fit's, 0.13 m.
    const { stations } = group(5.03, 4.9);
    const s = byId(stations, "pegelonline/1");
    assert.equal(s.datums.LAT, -3.2);
    assert.equal(s.chart_datum, "SKN");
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

  it("names a fixed surface carried from a linked series at a station with no fit that tests", () => {
    // The agency's series names SKN untested; the other has no fit, so takes the name with the offset.
    const at = { lat: 53.7, lon: 9.5 };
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

  it("names a linked series' chart datum, carried with its offset, at a station that refuses its own", () => {
    // SKN reaches the PEGELONLINE series 1.83 m above its fit's LAT, and CO-OPS's MLLW comes with its name.
    const at = { lat: 53.7, lon: 9.5 };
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
      new Map([["pegelonline/1", fit(3.2)]]),
    );
    const s = byId(stations, "pegelonline/1");
    assert.deepEqual([s.datums.SKN, s.datums.MLLW, s.chart_datum], [-5.03, -3.3, "MLLW"]);
    assert.deepEqual(
      report.above.map((a) => [a.station, a.datum]),
      [["pegelonline/1", "SKN"]],
    );
  });

  it("leaves the station without a chart datum where no linked series names another", () => {
    const bsh = station("bsh/1", { datum: "PNP", datums: { NHN: -5.03, SKN: -5.03 } });
    const [s] = withDatums([bsh], [], new Map(), new Map([["bsh/1", fit(3.2)]])).stations;
    assert.equal(s!.chart_datum, null);
    assert.equal(s!.frame, "unknown");
    assert.equal(s!.datums.SKN, -5.03);
  });

  it("carries a surface a linked series may not name, and no name with it", () => {
    // BODC's levels are in chart datum, which stands 0.6 m above the LAT of the gauge's fit.
    const at = { lat: 57.144, lon: -2.08 };
    const bodc = station("bodc/abe", {
      ...at,
      datum: "CD",
      datums: { AOD: -2.25 },
      same_as: ["ea/E70739"],
    });
    const ea = station("ea/E70739", { ...at, datum: "AOD", same_as: ["bodc/abe"] });
    const { stations } = withDatums([bodc, ea], [], new Map(), new Map([["bodc/abe", fit(-0.6)]]));
    const s = byId(stations, "ea/E70739");
    assert.equal(s.datums.CD, 2.25);
    assert.equal(s.chart_datum, null);
    assert.equal(byId(stations, "bodc/abe").chart_datum, null);
  });

  it("measures a station whose zero is the surface itself, and keeps its row in the offsets", () => {
    const own = station("bsh/1", { datum: "SKN", datums: { MSL: 2 } });
    const refused = withDatums([own], [], new Map(), new Map([["bsh/1", fit(-0.6)]]));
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
    const under = withDatums([own], [], new Map(), new Map([["bsh/1", fit(-0.46)]]));
    assert.equal(under.stations[0]!.chart_datum, "SKN");
  });

  it("tests the offset a station ends with, where a later pass carries it another", () => {
    // EA takes CD from BODC through PEGELONLINE, 1 m above its fit's LAT, and Kartverket's SKN
    // can't reach it, from a record reduced in a span EA's unconverted epoch can't use. Once
    // Kartverket's SKN is refused, Kartverket names its own CD, 0.2 m above LAT, which reaches EA.
    const ids = ["bodc/a", "ea/a", "kartverket/a", "pegelonline/a"];
    const others = (id: string) => ids.filter((other) => other !== id);
    const shifts = new Map<string, number>();
    for (const [a, b, m] of [
      ["pegelonline/a", "bodc/a", -1],
      ["ea/a", "pegelonline/a", 0],
      ["ea/a", "kartverket/a", 0],
    ] as const) {
      shifts.set(`${a} ${b}`, m);
      shifts.set(`${b} ${a}`, -m);
    }
    const { stations, report } = withDatums(
      [
        station("bodc/a", { datum: "CD", same_as: others("bodc/a") }),
        station("ea/a", {
          datum: "AOD",
          same_as: others("ea/a"),
          epochs: [open("AOD", { to_current: null })],
        }),
        station("kartverket/a", { datums: { CD: -0.2 }, same_as: others("kartverket/a") }),
        station("pegelonline/a", { datum: "PNP", same_as: others("pegelonline/a") }),
      ],
      [
        tide("kartverket/a", {
          datums: { ZERO: 0, SKN: 2 },
          chart_datum: "SKN",
          datum_epoch: { start: "2000-01-01", end: "2010-12-31" },
        }),
      ],
      shifts,
      new Map([
        ["ea/a", fit(0, 0.1)],
        ["kartverket/a", fit(0, 0.1)],
      ]),
    );
    const ea = byId(stations, "ea/a") as BuiltStation;
    assert.deepEqual([ea.datums.CD, ea.chart_datum, ea.chart_refused], [-0.2, "CD", undefined]);
    assert.deepEqual(
      report.above.map((a) => [a.station, a.datum, a.offset_m]),
      [["kartverket/a", "SKN", -2]],
    );
  });

  it("refuses a surface slackwater-database names, and names another fixed surface within the limit", () => {
    // The record names SKN, 1.83 m above the fit's LAT; the source's own CD stands 0.3 m above it.
    const s = station("kartverket/ABC", { datums: { CD: -3.5 } });
    const record = tide("kartverket/ABC", {
      datums: { ZERO: 0, SKN: 5.03 },
      chart_datum: "SKN",
    });
    const { stations, report } = withDatums(
      [s],
      [record],
      new Map(),
      new Map([["kartverket/ABC", fit(3.2, 0.05)]]),
    );
    assert.equal(stations[0]!.chart_datum, "CD");
    assert.equal(stations[0]!.datums.SKN, -5.03);
    assert.deepEqual(report.above, [
      {
        station: "kartverket/ABC",
        datum: "SKN",
        above_m: 1.83,
        offset_m: -5.03,
        lat_m: -3.2,
        rms_m: 0.05,
        source: "slackwater-database",
      },
    ]);
  });
});

describe("withDatums with records it can't trust", () => {
  it("joins nothing to a GESLA file whose values are another gauge's", () => {
    const gesla = station("gesla/uddevalla-2541-swe-smhi");
    const record = tide("ticon/uddevalla-2541-swe-smhi", {
      datums: { MSL: 0.1 },
      datum_frame: "gauge",
    });
    const [s] = withDatums([gesla], [record]).stations;
    assert.deepEqual(s!.datums, {});
    assert.equal(s!.tide_station, null);
  });

  it("calls the frame unknown when the tide station's datums are in the constituent frame", () => {
    const coops = station("coops/1", { datum: "STND", datums: { MLLW: -1 } });
    const record = tide("noaa/1", { datums: { MSL: 0, MLLW: -1 }, datum_frame: "constituent" });
    const [s] = withDatums([coops], [record]).stations;
    assert.equal(s!.chart_datum, "MLLW");
    assert.equal(s!.frame, "unknown");
  });

  it("drops a join to a record with no position", () => {
    const gesla = station("gesla/a-1-x-uhslc_fd");
    const record = tide("ticon/a-1-x-uhslc_fd", {
      latitude: NaN,
      datums: { MSL: 1 },
      datum_frame: "gauge",
    });
    assert.equal(withDatums([gesla], [record]).report.far.length, 1);
  });
});

describe("the published files", () => {
  it("write and read back a station's datums and offsets", async () => {
    const dir = await mkdtemp(join(tmpdir(), "datums-"));
    try {
      const [s] = withDatums(
        [station("coops/9447130", { datum: "STND", datums: { NAVD88: -3.134 } })],
        [
          tide("noaa/9447130", {
            datums: { STND: 0, MSL: 4.443, MLLW: 2.419 },
            chart_datum: "MLLW",
            epoch: { start: "1983-01-01", end: "2001-12-31" },
          }),
        ],
      ).stations;
      await writeStations(join(dir, "stations.parquet"), [s!]);
      await writeOffsets(join(dir, "offsets.parquet"), offsetRows(s!));
      const db = await (await DuckDBInstance.create(":memory:")).connect();
      const [row] = (
        await db.runAndReadAll(
          `SELECT chart_datum, frame, datums_source['MSL'] AS msl_source, strftime(datums_epoch['MSL'].start, '%Y-%m-%d') AS msl_start, datums_attribution FROM '${join(dir, "stations.parquet")}'`,
        )
      ).getRowObjectsJson();
      assert.deepEqual(row, {
        chart_datum: "MLLW",
        frame: "gauge",
        msl_source: "slackwater-database",
        msl_start: "1983-01-01",
        datums_attribution: ["credit for noaa/9447130"],
      });
      const offsets = (
        await db.runAndReadAll(`SELECT datum, offset_m FROM '${join(dir, "offsets.parquet")}'`)
      ).getRowObjectsJson();
      assert.deepEqual(offsets, [
        { datum: "MLLW", offset_m: -2.419 },
        { datum: "MSL", offset_m: -4.443 },
        { datum: "NAVD88", offset_m: -3.134 },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("tideStations", () => {
  it("reads the installed slackwater-database, with its copies' originators", async () => {
    const all = await tideStations();
    const seattle = all.find((t) => t.id === "noaa/9447130")!;
    assert.equal(seattle.source.id, "9447130");
    assert.equal(seattle.datums.STND, 0);
    assert.equal(seattle.license.commercial_use, true);
    assert.ok(all.some((t) => typeof t.redundant === "string"));
    assert.ok(all.some((t) => t.redundant === null));
    // The shapes the joins rely on, so a database update that changes them fails here.
    const aberdeen = all.find((t) => t.id === "ticon/aberdeen-abe-gbr-bodc")!;
    assert.equal(aberdeen.source.id, "aberdeen-abe-gbr-bodc");
    assert.equal(aberdeen.datum_frame, "gauge");
    assert.equal(all.find((t) => t.id === "kartverket/BGO")!.datums.CD, 0);
    assert.ok(all.some((t) => t.id.startsWith("ticon/") && t.id.endsWith("-nld-rws")));
  });
});

describe("offsetRows", () => {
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
