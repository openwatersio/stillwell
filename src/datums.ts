import { urlSafe } from "./store/paths.ts";
import { ID_KM } from "./same-as.ts";
import { isDropped } from "./sources/gesla/dropped.ts";
import type { Epoch, StoredStation } from "./schema.ts";
import { distanceKm as km, reportedKm } from "./stats.ts";
import { sources } from "./sources/index.ts";

/**
 * Offsets to MSL, LAT and chart datum for each station, and its link to
 * slackwater-database, worked out as `stations.parquet` is built. Each offset says
 * where it came from (`datums_source`):
 *
 * - **slackwater-database**: the station's own record in slackwater-database, joined by
 *   provider ID within `ID_KM`, when the record's datums are in the same zero
 *   as the station's levels (`zeroOf`). Its MSL, LAT and chart datum replace
 *   the source's.
 * - **source**: what the source itself gives.
 * - **computed**: carried from another series of the same gauge (`same_as`)
 *   through a reference both give an offset to (`REFERENCES`), such as BSH's
 *   SKN to a PEGELONLINE gauge through NHN, or else through the offset
 *   measured between the two series' levels (`src/links.ts`).
 *
 * `chart_datum` names the datum the station's waters are charted to:
 * slackwater-database's choice for its record, else the one the source's
 * agency charts to, else a linked series'. A surface fixed for a stretch of
 * coast is named only where it stands no more than `CHART_ABOVE_M` above the
 * LAT of the station's own fit (`FitLat`).
 *
 * Offsets describe the current epoch, as `datums` always has; older epochs
 * reach them through `to_current` (`offsetRows`).
 */

/** The part of a slackwater-database station this needs. */
export interface TideStation {
  id: string;
  source: { id: string };
  latitude: number;
  longitude: number;
  datums: Record<string, number>;
  /** Whether the record's terms allow commercial use. */
  license: { commercial_use: boolean };
  /** The credit slackwater-database asks for wherever the record's values are shown. */
  attribution: string;
  datum_frame?: "gauge" | "constituent";
  chart_datum?: string;
  epoch?: Period;
  datum_epoch?: Period;
  /**
   * For a record slackwater-database keeps only as another's duplicate or
   * superseded copy, the accepted station that replaces it, or null when it
   * doesn't name one. Absent for an accepted record.
   */
  redundant?: string | null;
}

/** A datum's reduction period, as whole days. */
export interface Period {
  start: string;
  end: string;
}

export type DatumSource = "source" | "slackwater-database" | "computed";

/** Where a station's chart-datum offset came from: slackwater-database's record of this series, the source, or none. */
export type Frame = "gauge" | "source" | "unknown";

/** The store source whose station IDs each slackwater-database source's records carry. */
const JOINS: Record<string, string> = {
  noaa: "coops",
  ticon: "gesla",
  kartverket: "kartverket",
  jma: "jma",
};

/**
 * The store series a slackwater-database record carries the ID of: the series
 * its source's own station ID names, such as CO-OPS's for a NOAA record and
 * the GESLA file's for a TICON record. Undefined for a source whose IDs name
 * no series in the store.
 */
export function seriesOf(record: { id: string; source: { id: string } }): string | undefined {
  const source = JOINS[record.id.split("/")[0]!];
  return source && `${source}/${urlSafe(record.source.id)}`;
}

/** The datums slackwater-database gives a station, besides its chart datum. */
const FROM_TIDE = ["MSL", "LAT"];

/**
 * References an offset can be carried through between two series of a gauge:
 * national height systems, and Admiralty Chart Datum, which is fixed per UK
 * port. NAVD88 counts only with its realization. Tidal datums such as MSL
 * never count, since each tidal epoch moves them.
 */
const REFERENCES = ["NAP", "NHN", "NN", "HN", "NGVD29", "RH2000", "AOD", "ACD"];
const isReference = (key: string) => REFERENCES.includes(key) || /^NAVD88\(.+\)$/.test(key);

/**
 * What a GESLA record's `datum_information` says its zero is, where that's a
 * reference, so a record slackwater-database matched can carry its datums to the
 * originator's series.
 */
const GESLA_ZEROS: [RegExp, string][] = [
  [/^Normal Amsterdam Level$/, "NAP"],
  [/^RH 2000\b/, "RH2000"],
  [/^Admiralty Chart Datum\b/, "ACD"],
];

/** Datums a tidal epoch moves, which a source's `datums_period` dates. */
const TIDAL_DATUMS = ["MHHW", "MHW", "DTL", "MTL", "MSL", "MLW", "MLLW", "LAT", "HAT"];

/** The span a station's source says it reduced the station's tidal datums over, kept in its list as `datums_period`. */
const periodOf = (s: StoredStation) => (s as { datums_period?: Period | null }).datums_period;

/** Keys carried between a gauge's series, besides each series' chart datum. */
export const CARRIED = ["MSL", "LAT", "SKN"];

/** Chart datums fixed for a whole stretch of coast or river, which carry between series of a gauge however far apart. */
export const FIXED_CHARTS = ["SKN", "CD"];

/**
 * The most a chart datum fixed for a stretch of coast (`FIXED_CHARTS`) may
 * stand above the LAT of a station's own fit and still be named its
 * `chart_datum`, in meters. The IHO resolves that LAT, "or a datum as closely
 * equivalent to this level as is practical", be adopted as chart datum (M-3,
 * Resolution 3/1919, para. 6). Where an agency states that its chart datum is
 * LAT, the fits place it there: at the 20 Kartverket gauges whose CD Kartverket
 * gives as LAT and the 17 PEGELONLINE gauges on the North Sea coast, where
 * BSH's SKN is LAT (BSH, Neues Seekartennull), the surface stands a median
 * 1 mm below the fit's LAT, 31 of the 37 within 4 cm and all within 16 cm. Up
 * the estuaries the surfaces stand higher: up to 0.42 m above the fit's LAT at
 * the Second Severn Crossing (CD), with the Hamburg harbor gauges at 0.40 and
 * 0.42 m (SKN). The next above are on tributaries and behind storm surge
 * barriers off the main estuaries, from 0.50 m at Niederblockland on the Wümme
 * to nearly 2 m behind the Pinnau and Krückau barriers. The limit sits midway
 * across that gap, since two fits of one gauge differ by up to 6 cm there (the
 * Second Severn Crossing's three series read 0.36 to 0.42 m). One below LAT
 * only understates depths, and is kept at any distance. The offset stays in
 * `datums` either way, and is carried from the station to each series linked
 * to it.
 */
export const CHART_ABOVE_M = 0.46;

/**
 * A station's LAT from its own current fit (`src/fit/datum-checks.ts`), as
 * an offset in the sense of `datums`, and the fit's held-out RMS. A fit whose
 * held-out RMS exceeds `CHART_ABOVE_M` can't place LAT within it, so it
 * doesn't test a surface: the fits that fail are ones that explain little of
 * the tide, such as a gauge whose fit reads its record wrongly. A station
 * without a fit that tests can't be tested: it keeps the name its own source
 * gives, and takes none from a linked series that may not hold it.
 */
export interface FitLat {
  lat_m: number;
  rms_m: number | null;
}

/** The LAT that tests a station's fixed chart surfaces, from `lats`; undefined where its fit can't test. */
const testingLat = (lats: ReadonlyMap<string, FitLat>, id: string): number | undefined => {
  const fit = lats.get(id);
  return fit && fit.rms_m !== null && fit.rms_m <= CHART_ABOVE_M ? fit.lat_m : undefined;
};

/** Tidal datums such as MSL and LAT carry only between series of a gauge this close, in km. */
export const TIDAL_KM = 1;

/** Where slackwater-database's value and the source's differ by more than this, publish reports it. */
const DISAGREE_M = 0.05;

/**
 * The most an epoch a reduction period overlaps may convert by, so datums
 * reduced partly from values in its reference stay within this of the current
 * one's: RWS's revision of NAP in 2005 moved most Dutch gauges by a few
 * centimeters at most.
 */
const MIXED_M = 0.05;

export interface DatumReport {
  /** Stations joined to a slackwater-database record, and those whose datums it gave. */
  joined: number;
  fromTide: number;
  computed: number;
  /** ID joins dropped as too far apart, or where the station or the record has no position (`km` NaN). */
  far: { station: string; record: string; km: number }[];
  /** Where slackwater-database and the source differ by more than `DISAGREE_M`: each one's offset to `datum`, in meters. */
  disagree: {
    station: string;
    datum: string;
    source_m: number;
    record: string;
    record_m: number;
  }[];
  /** Fixed chart surfaces not named a station's `chart_datum`, as more than `CHART_ABOVE_M` above its fit's LAT. */
  above: Above[];
}

/** A station as `withDatums` builds it. */
export type BuiltStation = StoredStation & {
  /**
   * The fixed chart surfaces it may not name, as more than `CHART_ABOVE_M`
   * above its fit's LAT, which publish still carries to its linked series as
   * offsets. Not in `stations.parquet`.
   */
  chart_refused?: string[];
};

/** A fixed chart surface not named a station's `chart_datum`. */
export interface Above {
  station: string;
  /** The surface, such as `SKN`. */
  datum: string;
  /** How far it stands above the LAT of the station's fit, in meters: `lat_m` less `offset_m`. */
  above_m: number;
  /** The surface's offset in `datums`, and the fit's LAT as one (`FitLat`). */
  offset_m: number;
  lat_m: number;
  /** The fit's held-out RMS. */
  rms_m: number;
  /** Where the offset came from, as `datums_source` gives it; `source` for the station's own zero. */
  source: DatumSource;
}

/**
 * Each station with its `tide_station`, its `datums` gaining MSL, LAT and
 * chart datum where they can be had, `datums_source`, `datums_epoch`,
 * `chart_datum` and `frame`. Stations must already be linked (`linkGauges`).
 * `shifts` are measured offsets between linked series (`linkShifts`), and
 * `lats` each station's LAT from its own fit, which tests a fixed chart
 * surface (`CHART_ABOVE_M`).
 */
export function withDatums(
  stations: StoredStation[],
  tide: TideStation[],
  shifts: Map<string, number> = new Map(),
  lats: ReadonlyMap<string, FitLat> = new Map(),
): { stations: BuiltStation[]; report: DatumReport } {
  // A fixed chart surface can be carried to a station after it is named, so the stations are
  // built again without each name found to stand too far above, until none does. A station gives
  // a linked series no name it doesn't hold, so a pass can find more. A refusal is of one offset to
  // one surface at one station: another fixed surface there can still be named, and so can the same
  // surface where a later pass gives it another offset. Refusals only accumulate, so the passes end.
  const above = new Map<string, Above>();
  for (;;) {
    const built = build(stations, tide, shifts, lats, above);
    const found = built.stations.flatMap((s): Above[] => {
      const [chart, lat] = [s.chart_datum, testingLat(lats, s.id)];
      if (!chart || !FIXED_CHARTS.includes(chart) || lat === undefined) return [];
      const offset = offsetsOf(s)[chart]!;
      const m = round(lat - offset);
      return m > CHART_ABOVE_M
        ? [
            {
              station: s.id,
              datum: chart,
              above_m: m,
              offset_m: offset,
              lat_m: lat,
              rms_m: lats.get(s.id)!.rms_m!,
              source: s.datums_source?.[chart] ?? "source",
            },
          ]
        : [];
    });
    if (!found.length) return built;
    for (const a of found) above.set(refusal(a.station, a.datum, a.offset_m), a);
  }
}

/** The key of a refusal in `withDatums`' `above`. */
const refusal = (station: string, datum: string, offset: number | undefined) =>
  `${station} ${datum} ${offset}`;

/** `withDatums` with no surface in `above` named `chart_datum` at its station at that offset. */
function build(
  stations: StoredStation[],
  tide: TideStation[],
  shifts: Map<string, number>,
  lats: ReadonlyMap<string, FitLat>,
  above: ReadonlyMap<string, Above>,
): { stations: BuiltStation[]; report: DatumReport } {
  const report: DatumReport = {
    joined: 0,
    fromTide: 0,
    computed: 0,
    far: [],
    disagree: [],
    above: [],
  };
  /** Whether `key` may be named the station's chart datum, at the offset the station has to it. */
  const nameable = (s: StoredStation, key: string) =>
    !above.has(refusal(s.id, key, offsetsOf(s)[key]));
  /** The surfaces a station may not name, which it still carries to linked series as offsets. */
  const refusedAt = (s: StoredStation) => FIXED_CHARTS.filter((key) => !nameable(s, key));
  const byId = new Map(stations.map((s) => [s.id, s]));
  const records = new Map<string, { record: TideStation; zero: number | undefined }>();
  for (const t of tide) {
    if (dropped(t.id)) continue;
    const prefix = t.id.split("/")[0]!;
    const join = (station: StoredStation | undefined, zero: number | undefined) => {
      if (!station) return;
      const distance = reportedKm(station, { lat: t.latitude, lon: t.longitude });
      // A position that isn't a number can't vouch for an ID.
      if (!(distance <= ID_KM))
        report.far.push({ station: station.id, record: t.id, km: distance });
      else {
        const joined = {
          record: t,
          zero:
            t.datum_frame !== "constituent" &&
            allowed(t, station) &&
            // A record that doesn't say when it was reduced could span any epoch.
            usable(station, t.datum_epoch ?? t.epoch ?? ALL_TIME)
              ? zero
              : undefined,
        };
        // A record whose datums can be used wins, then an accepted one over a copy,
        // then the later reduction, then the lower ID, so the database's order doesn't matter.
        const rank = (j: typeof joined) => [
          j.zero !== undefined ? 1 : 0,
          j.record.redundant === undefined ? 1 : 0,
          Date.parse((j.record.datum_epoch ?? j.record.epoch)?.end ?? "") || 0,
        ];
        const had = records.get(station.id);
        const order = had && compare(rank(joined), rank(had));
        if (!had || order! > 0 || (order === 0 && t.id < had.record.id))
          records.set(station.id, joined);
      }
    };
    const own = byId.get(seriesOf(t) ?? "");
    if (own) join(own, zeroOf(own, t));
  }
  report.joined = records.size;
  const constituent = new Set(tide.filter((t) => t.datum_frame === "constituent").map((t) => t.id));

  const out = new Map<string, BuiltStation>();
  for (const s of stations) {
    const { record, zero } = records.get(s.id) ?? {};
    const datums_source: Record<string, DatumSource> = Object.fromEntries(
      Object.keys(s.datums).map((k) => [k, "source"]),
    );
    const station: BuiltStation = {
      ...s,
      datums: { ...s.datums },
      datums_source,
      // The span a source says it reduced its tidal datums over, as CO-OPS does.
      datums_epoch: Object.fromEntries(
        Object.keys(s.datums)
          .filter((k) => TIDAL_DATUMS.includes(k) && periodOf(s))
          .map((k) => [k, periodOf(s)!]),
      ),
      tide_station:
        s.tide_station ?? (record?.redundant === undefined ? record?.id : record.redundant) ?? null,
      datums_attribution: [],
      chart_datum: null,
      frame: "unknown",
    };
    if (record && zero !== undefined) {
      const chart = record.chart_datum;
      let gave = false;
      for (const key of [...FROM_TIDE, ...(chart ? [chart] : [])]) {
        const height = record.datums[key];
        if (height === undefined || key === s.datum) continue;
        const offset = round(zero - height);
        const had = s.datums[key];
        if (had !== undefined && Math.abs(had - offset) > DISAGREE_M)
          report.disagree.push({
            station: s.id,
            datum: key,
            source_m: had,
            record: record.id,
            record_m: offset,
          });
        station.datums[key] = offset;
        datums_source[key] = "slackwater-database";
        gave = true;
        // The span the source reduced its own values over wins: NOAA's records give the national tidal epoch for CO-OPS's.
        const period = periodOf(s) ?? record.datum_epoch ?? record.epoch;
        if (period) station.datums_epoch![key] = period;
        else delete station.datums_epoch![key];
        if (!station.datums_attribution!.includes(record.attribution))
          station.datums_attribution!.push(record.attribution);
      }
      if (
        chart &&
        nameable(station, chart) &&
        (chart === s.datum || station.datums[chart] !== undefined)
      )
        station.chart_datum = chart;
      if (gave) report.fromTide++;
    }
    // Otherwise the source's own chart datum, before any is carried in.
    const fallback = sources[s.source]?.metadata.chart_datum;
    if (
      !station.chart_datum &&
      fallback &&
      nameable(station, fallback) &&
      fallback in offsetsOf(station)
    )
      station.chart_datum = fallback;
    out.set(s.id, station);
  }

  // Carry offsets across each gauge's series until nothing more can be carried.
  const ordered = [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (let changed = true; changed;) {
    changed = false;
    for (const s of ordered) {
      for (const otherId of s.same_as) {
        const other = out.get(otherId);
        // Nothing from a series whose terms bar commercial use reaches one that allows it.
        if (!other || (s.commercial_use && !other.commercial_use)) continue;
        const via = sharedReference(s, other);
        const shift = via
          ? offsetsOf(s)[via]! - offsetsOf(other)[via]!
          : shifts.get(`${s.id} ${other.id}`);
        if (shift === undefined) continue;
        const keys = [
          ...CARRIED,
          ...(other.chart_datum ? [other.chart_datum] : []),
          // A surface the linked series may not name is still carried, as an offset.
          ...refusedAt(other),
        ];
        const near = km(s, other) <= TIDAL_KM;
        for (const key of keys) {
          // A tidal datum is the gauge's own; only a fixed chart datum holds along an estuary.
          if (!near && !FIXED_CHARTS.includes(key)) continue;
          const there = offsetsOf(other)[key];
          const period = other.datums_epoch?.[key];
          if (there === undefined || key in offsetsOf(s) || !usable(s, period)) continue;
          s.datums[key] = round(shift + there);
          s.datums_source![key] = "computed";
          if (period) s.datums_epoch![key] = period;
          // The linked station's offsets are used, so its credit goes with them.
          for (const credit of [other.attribution, ...other.datums_attribution!])
            if (credit && !s.datums_attribution!.includes(credit))
              s.datums_attribution!.push(credit);
          if (key === other.chart_datum && !s.chart_datum && nameable(s, key)) s.chart_datum = key;
          changed = true;
        }
      }
    }
  }

  // A fixed surface the source charts to that was carried in without a name is named where the
  // station's own fit can test it, which the next pass does; a station whose fit can't takes none.
  for (const s of ordered) {
    const own = sources[s.source]?.metadata.chart_datum;
    if (
      !s.chart_datum &&
      own &&
      FIXED_CHARTS.includes(own) &&
      own in offsetsOf(s) &&
      testingLat(lats, s.id) !== undefined &&
      nameable(s, own)
    )
      s.chart_datum = own;
  }

  // The refusals that hold are of the offsets the stations end with.
  for (const s of ordered) {
    const refused = refusedAt(s);
    if (!refused.length) continue;
    s.chart_refused = refused;
    for (const key of refused) report.above.push(above.get(refusal(s.id, key, offsetsOf(s)[key]))!);
  }
  report.above.sort((a, b) => a.station.localeCompare(b.station) || a.datum.localeCompare(b.datum));

  for (const s of ordered) {
    if (!s.tide_station) s.tide_station = tideStationOf(s, out);
    if (Object.values(s.datums_source!).includes("computed")) report.computed++;
    const joined = records.get(s.id);
    // Predictions from datums in the constituent frame (MSL = 0) can't be compared with levels in absolute terms.
    s.frame = constituent.has(s.tide_station ?? "")
      ? "unknown"
      : frameOf(s, joined?.zero !== undefined && joined.record.id === s.tide_station);
  }
  return { stations: stations.map((s) => out.get(s.id)!), report };
}

/**
 * The height of the station's zero in a slackwater-database record's datums, or
 * undefined when the record is in another zero: a record that names the
 * station's datum (NOAA's STND, Kartverket's CD), or a TICON record in its
 * GESLA file's gauge zero, which is the GESLA station's.
 */
function zeroOf(station: StoredStation, record: TideStation): number | undefined {
  if (record.datums[station.datum] !== undefined) return record.datums[station.datum];
  if (record.id.startsWith("ticon/") && record.datum_frame === "gauge") return 0;
  return undefined;
}

/**
 * Whether datums reduced over `period` apply to the station's current epoch:
 * every epoch the period overlaps converts to the current one, by no more
 * than `MIXED_M`. The period's dates are whole days, so it ends a day after
 * its last.
 */
function usable(station: StoredStation, period: Period | undefined): boolean {
  if (!period) return true;
  const [start, end] = [Date.parse(period.start), Date.parse(period.end) + DAY_MS];
  return station.epochs.every(
    (e) =>
      (e.to_current !== null && round(Math.abs(e.to_current)) <= MIXED_M) ||
      (e.since !== null && Date.parse(e.since) >= end) ||
      (e.until !== null && Date.parse(e.until) <= start),
  );
}

/** Whether a record's terms cover the station's: a record that bars commercial use serves only a station that does too. */
const allowed = (record: TideStation, station: StoredStation) =>
  record.license.commercial_use || !station.commercial_use;

/** A station's offsets with its own datum and any name it has for a reference. */
function offsetsOf(s: StoredStation): Record<string, number> {
  const offsets: Record<string, number> = { ...s.datums, [s.datum]: 0 };
  for (const [name, reference] of Object.entries(sources[s.source]?.metadata.datum_aliases ?? {}))
    if (offsets[name] !== undefined) offsets[reference] ??= offsets[name];
  const note = (s as { datum_information?: string }).datum_information;
  const zero = note && GESLA_ZEROS.find(([pattern]) => pattern.test(note))?.[1];
  if (s.source === "gesla" && zero) offsets[zero] = 0;
  return offsets;
}

/**
 * How far apart two series place one gauge zero, in meters: where both name
 * the same zero, which isn't itself a reference, and each source gives that
 * zero's height in a reference they share. One gauge has one zero, so two
 * series of it give the same height; undefined where the two can't be compared.
 */
export function zeroGap(
  a: Pick<StoredStation, "datum" | "datums">,
  b: Pick<StoredStation, "datum" | "datums">,
): number | undefined {
  const [x, y] = [a.datums ?? {}, b.datums ?? {}];
  if (a.datum !== b.datum || isReference(a.datum)) return undefined;
  const via = Object.keys(x).find((k) => isReference(k) && y[k] !== undefined);
  return via === undefined ? undefined : round(Math.abs(x[via]! - y[via]!));
}

/** The first reference both stations give an offset to, in `REFERENCES` order. */
export function sharedReference(a: StoredStation, b: StoredStation): string | undefined {
  const [x, y] = [offsetsOf(a), offsetsOf(b)];
  const keys = [...REFERENCES, ...Object.keys(x).filter((k) => k.startsWith("NAVD88("))];
  return keys.find((k) => isReference(k) && x[k] !== undefined && y[k] !== undefined);
}

/** A linked series' slackwater-database station: the preferred series' first, then by ID. */
function tideStationOf(s: StoredStation, all: Map<string, StoredStation>): string | null {
  const group = [s.preferred, ...[...s.same_as].sort()].filter((id) => id && id !== s.id);
  for (const id of group) {
    const linked = all.get(id!)?.tide_station;
    if (linked) return linked;
  }
  return null;
}

/** `own` is whether the station's slackwater-database record is the one its `tide_station` predicts from. */
function frameOf(s: StoredStation, own: boolean): Frame {
  const chart = s.chart_datum;
  if (!chart) return "unknown";
  if (!own) return "source";
  return chart === s.datum || s.datums_source?.[chart] === "slackwater-database"
    ? "gauge"
    : "source";
}

/** One row of `offsets.parquet`. */
export interface OffsetRow {
  station: string;
  epoch: number;
  datum: string;
  offset_m: number;
}

/**
 * Meters to add to a level in each epoch to refer it to each named datum. An
 * epoch that converts to the current one reaches every current offset through
 * its `to_current`; one that doesn't has only its frozen offsets. A station's
 * own label (RWS's offshore `MSL`, `NAP`, `STND`) isn't the datum of that name,
 * so it gets a row only where it is the station's chart datum or a fixed chart
 * surface (`FIXED_CHARTS`), as Kartverket's `CD` is, and only in an epoch that
 * converts. A reader takes a level in its own epoch's reference through
 * `to_current`. `datums` never holds a station's
 * own label, so every other row is a real conversion.
 */
export function offsetRows(s: StoredStation): OffsetRow[] {
  // A zero named for a fixed chart surface is that surface, whether or not it is named the chart datum.
  const current =
    s.datum === s.chart_datum || FIXED_CHARTS.includes(s.datum)
      ? { ...s.datums, [s.datum]: 0 }
      : s.datums;
  // A rejected epoch's levels read as the epoch before it, so frozen offsets are that one's too.
  const frozen = (e: Epoch) =>
    e.state === "rejected"
      ? (s.epochs.filter((b) => b.id < e.id && b.state !== "held" && b.state !== "rejected").at(-1)
          ?.datums ?? e.datums)
      : e.datums;
  return s.epochs.flatMap((e: Epoch) =>
    Object.entries(
      e.to_current === null
        ? frozen(e)
        : Object.fromEntries(
            Object.entries(current).map(([k, v]) => [k, round(e.to_current! + v)]),
          ),
    ).map(([datum, offset_m]) => ({ station: s.id, epoch: e.id, datum, offset_m })),
  );
}

const DAY_MS = 86_400_000;
const ALL_TIME: Period = { start: "0000-01-01", end: "9999-12-30" };

/** Compares two lists of numbers, first difference first. */
const compare = (a: number[], b: number[]) => a.map((x, i) => x - b[i]!).find((d) => d !== 0) ?? 0;

/** A TICON record of a GESLA file whose values are another gauge's. */
export const dropped = (id: string | undefined) =>
  !!id?.startsWith("ticon/") && isDropped(id.slice(6));
const round = (m: number) => Math.round(m * 1e4) / 1e4 + 0; // + 0 turns -0 into 0

/**
 * Rejections that leave a record's datums sound: another record of the same
 * gauge was kept instead. Its datums are still in its own zero, the GESLA
 * file's, so they serve that file's series.
 */
const REDUNDANT = ["duplicate", "superseded"];

/**
 * Whether a record's quality evaluation leaves it sound: the database accepts
 * it, or rejects it only because it kept another record of the same gauge.
 * One rejected for its constants, clock, datum or range isn't.
 */
export const sound = (quality: { accepted: boolean; reason?: string } | undefined): boolean =>
  !quality || quality.accepted || REDUNDANT.includes(quality.reason ?? "");

/**
 * Reference stations in the installed `@slackwater/database` that it accepts,
 * or keeps only as another's duplicate, with the accepted station that
 * replaces each of those.
 */
export async function tideStations(): Promise<TideStation[]> {
  const { loadStations } = await import("@slackwater/database");
  const db = await loadStations();
  const accepted = (id: string | undefined): string | undefined => {
    for (let i = 0; id && !dropped(id) && i < 10; i++) {
      const q = db.qualityMap.get(id);
      if (!q || q.accepted) return id;
      id = q.redundant;
    }
    return undefined;
  };
  return db.all.flatMap((s) => {
    const q = db.qualityMap.get(s.id);
    if (s.type !== "reference" || dropped(s.id)) return [];
    if (!q || q.accepted) return [s as TideStation];
    if (!sound(q)) return [];
    return [{ ...(s as TideStation), redundant: accepted(q.redundant) ?? null }];
  });
}
