import { chartDatum } from "./chart-datum/index.ts";
import { FROM_LAST_YEAR_M, MOVED_M, type StationFit } from "./fit/datums.ts";
import { urlSafe } from "./store/paths.ts";
import { ID_KM } from "./same-as.ts";
import { isDropped } from "./sources/gesla/dropped.ts";
import type { Epoch, StoredStation } from "./schema.ts";
import { distanceKm as km, reportedKm } from "./stats.ts";
import { sources } from "./sources/index.ts";

/**
 * Each station's `datums` as `stations.parquet` publishes them, worked out as
 * the file is built. They hold three things, and `datums_source` says where
 * each offset came from:
 *
 * - **One set of tidal datums** (`TIDAL_DATUMS`), taken whole from one place,
 *   so no agency's value sits beside a fit's, nor one station's beside
 *   another's:
 *   1. the station's own harmonic fit (`fit`), where `stationFit` in
 *      `src/fit/datums.ts` gives it a set;
 *   2. otherwise the tidal datums its source gives (`source`), as CO-OPS gives
 *      its own for a station too short to fit;
 *   3. otherwise the set of a linked series of the gauge, reduced within
 *      `TIDAL_KM`
 *      (`computed`), moved through a reference both give an offset to
 *      (`REFERENCES`) or the offset measured between their levels
 *      (`src/links.ts`).
 * - **Height systems and fixed surfaces**, every other name the source gives,
 *   such as NAVD88, NHN or SKN (`source`), beside whichever set the station
 *   has. A chart datum fixed for a stretch of coast (`FIXED_CHARTS`) is
 *   carried from a linked series (`computed`).
 * - **The chart datum** (`chart_datum`), the plain name of the datum the
 *   station's waters are charted to, with its offset under that name in
 *   `datums`: the datum the source's agency charts to (`chart_datum` in its
 *   metadata), the station's own or one carried from a linked series within
 *   `TIDAL_KM`, and otherwise the datum charts use in the station's country or
 *   sea (`src/chart-datum`), where the station has an offset to it. Where it
 *   is a tidal datum and the station's set is its fit's, the offset is the
 *   fit's, as every tidal datum's is. A surface fixed for a stretch of coast
 *   is named only where it stands no more than `CHART_ABOVE_M` above the LAT
 *   of the station's own fit (`FitLat`); its offset stays in `datums` either
 *   way.
 *
 * The store's own values are what `datums` gives. The chart datum as the
 * agency publishes it for the station is beside them, in
 * `official_chart_datum_offset_m`, null where no agency publishes one.
 *
 * Offsets describe the current epoch, as `datums` always has; older epochs
 * reach them through `to_current` (`offsetRows`).
 *
 * It also gives each station its `tide_station`, the slackwater-database
 * record of the same series, joined by provider ID within `ID_KM`. No datum
 * comes from that record.
 */

/** The part of a slackwater-database station this needs. */
export interface TideStation {
  id: string;
  source: { id: string };
  latitude: number;
  longitude: number;
  /** The credit slackwater-database asks for wherever the record's values are shown. */
  attribution: string;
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

export type DatumSource = "source" | "fit" | "computed";

/**
 * `gauge` where the station has constants of its own and its chart datum is
 * the zero of its levels or a datum of its fit; `source` where the chart datum
 * is the source's or a linked series', or the station has no constants;
 * `unknown` with no chart datum.
 */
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

/**
 * Tidal datums: the names a reduction of levels or a prediction gives, which
 * move with the years they are reduced over and make up a station's set.
 * Every other name is a height system or a fixed surface.
 */
export const TIDAL_DATUMS = [
  "HAT",
  "HHWLT",
  "MHWS",
  "MHHW",
  "MHW",
  "DTL",
  "MTL",
  "MSL",
  "MLW",
  "MLLW",
  "MLWS",
  "NLLW",
  "ALLW",
  "TLT",
  "LLWLT",
  "LAT",
];
const isTidal = (key: string) => TIDAL_DATUMS.includes(key);

/** The span a station's source says it reduced the station's tidal datums over, kept in its list as `datums_period`. */
const periodOf = (s: StoredStation) => (s as { datums_period?: Period | null }).datums_period;

/**
 * Names that show a series has something to carry to another of its gauge,
 * besides its chart datum: a set of tidal datums, which holds MSL or LAT, or
 * SKN. `src/links.ts` measures a pair where one series has one of its own and
 * the other lacks it.
 */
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
 * gives, and takes none from a linked series that may not hold it. The fit
 * tests whether or not the station's set of tidal datums is its fit's
 * (`stationFit`).
 */
export interface FitLat {
  lat_m: number;
  rms_m: number | null;
}

/** The LAT that tests a station's fixed chart surfaces, from `lats`; undefined where its fit can't test. */
export const testingLat = (lats: ReadonlyMap<string, FitLat>, id: string): number | undefined => {
  const fit = lats.get(id);
  return fit && fit.rms_m !== null && fit.rms_m <= CHART_ABOVE_M ? fit.lat_m : undefined;
};

/** Tidal datums such as MSL and LAT carry only between series of a gauge this close, in km. */
export const TIDAL_KM = 1;

/**
 * The most an epoch a reduction period overlaps may convert by, so datums
 * reduced partly from values in its reference stay within this of the current
 * one's: RWS's revision of NAP in 2005 moved most Dutch gauges by a few
 * centimeters at most.
 */
const MIXED_M = 0.05;

/** Why a set, a station's fit's or a linked series', that stands further than `MOVED_M` from its agency's chart datum isn't taken. */
export const CHART_APART = "a set stands over half a meter from its agency's chart datum";

export interface DatumReport {
  /** Stations joined to a slackwater-database record. */
  joined: number;
  /** Stations whose set of tidal datums is their own fit's. */
  fromFit: number;
  /** Stations with an offset carried from a linked series. */
  computed: number;
  /** ID joins dropped as too far apart, or where the station or the record has no position (`km` NaN). */
  far: { station: string; record: string; km: number }[];
  /** Stations whose fit has constants and gives them no set, by the reason (`stationFit`). */
  unused: Record<string, number>;
  /** Stations refused a set, their fit's or a linked series', since it stands apart from their agency's chart datum. Each may hold another. */
  apart: string[];
  /** Stations refused a linked series' set or its agency's tidal chart datum, as the mean sea level it stands on is over `FROM_LAST_YEAR_M` from their last year of levels. Each may hold another. */
  offLevels: string[];
  /** Fixed chart surfaces not named a station's `chart_datum`, as more than `CHART_ABOVE_M` above its fit's LAT. */
  above: Above[];
}

/** A station as `withDatums` builds it. */
export type BuiltStation = StoredStation & {
  /**
   * The fixed chart surfaces it may not name, as more than `CHART_ABOVE_M`
   * above its fit's LAT, which stay in its `datums` as offsets and are carried
   * to its linked series. Not in `stations.parquet`.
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
 * Each station with its `tide_station`, its `datums`, `datums_source`,
 * `datums_epoch`, `datums_attribution`, `chart_datum` and `frame`. Stations
 * must already be linked (`linkGauges`). `shifts` are measured offsets between
 * linked series (`linkShifts`), `fits` what each fitted station's fit
 * gives it (`stationFit`), by station ID, and `lats` each station's LAT from
 * its own fit, which tests a fixed chart surface (`CHART_ABOVE_M`). `levels`
 * holds the middle level of each station's last year of levels, which a set
 * carried to the station must stand near, as its own fit's must (`stationFit`).
 */
export function withDatums(
  stations: StoredStation[],
  tide: TideStation[],
  shifts: Map<string, number> = new Map(),
  fits: ReadonlyMap<string, StationFit> = new Map(),
  lats: ReadonlyMap<string, FitLat> = new Map(),
  levels: ReadonlyMap<string, number> = new Map(),
): { stations: BuiltStation[]; report: DatumReport } {
  // A set can't be judged against an agency's chart datum until that has been carried to the
  // station, so the stations are built again without each set found to stand apart from one,
  // until none does. A station without its set gives none to another, so each pass can find more.
  const barred = new Set<string>();
  // A fixed chart surface can be carried to a station after it is named, so the same passes drop
  // each name found to stand too far above. A station gives a linked series no name it doesn't
  // hold, so a pass can find more. A refusal is of one offset to one surface at one station:
  // another fixed surface there can still be named, and so can the same surface where a later
  // pass gives it another offset. Both only accumulate, so the passes end.
  const above = new Map<string, Above>();
  for (;;) {
    const built = build(stations, tide, shifts, fits, barred, lats, above, levels);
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
    if (!built.apart.length && !found.length)
      return { stations: built.stations, report: built.report };
    for (const id of built.apart) barred.add(id);
    for (const a of found) above.set(refusal(a.station, a.datum, a.offset_m), a);
  }
}

/** The key of a refusal in `withDatums`' `above`. */
const refusal = (station: string, datum: string, offset: number | undefined) =>
  `${station} ${datum} ${offset}`;

/**
 * `withDatums` without the sets in `barred`, a station's ID for its own fit's
 * and its ID with another's and that one's kind of set, the fit's or its
 * source's, for the set reduced at that one, and the sets, as
 * `barred` names them, that stand apart from their station's agency's chart
 * datum: a set whose datum of the chart datum's name is further than `MOVED_M`
 * from the offset the agency publishes, as a copy of a gauge's levels can have
 * where the gauge's own fit was refused for it (`stationFit`). No surface in
 * `above` is named `chart_datum` at its station at that offset. No set is
 * carried to a station whose last year of levels (`levels`) its mean sea level
 * stands over `FROM_LAST_YEAR_M` from, nor is its agency's tidal chart datum.
 */
function build(
  stations: StoredStation[],
  tide: TideStation[],
  shifts: Map<string, number>,
  fits: ReadonlyMap<string, StationFit>,
  barred: ReadonlySet<string>,
  lats: ReadonlyMap<string, FitLat>,
  above: ReadonlyMap<string, Above>,
  levels: ReadonlyMap<string, number>,
): { stations: BuiltStation[]; report: DatumReport; apart: string[] } {
  const refused = [...new Set([...barred].map((key) => key.split(" ")[0]!))].sort();
  const report: DatumReport = {
    joined: 0,
    fromFit: 0,
    computed: 0,
    far: [],
    unused: refused.length ? { [CHART_APART]: refused.length } : {},
    apart: refused,
    offLevels: [],
    above: [],
  };
  /** Whether `key` may be named the station's chart datum, at the offset the station has to it. */
  const nameable = (s: StoredStation, key: string) =>
    !above.has(refusal(s.id, key, offsetsOf(s)[key]));
  /** The surfaces a station may not name, which it still carries to linked series as offsets. */
  const refusedAt = (s: StoredStation) => FIXED_CHARTS.filter((key) => !nameable(s, key));
  const byId = new Map(stations.map((s) => [s.id, s]));
  const records = new Map<string, TideStation>();
  for (const t of tide) {
    if (dropped(t.id)) continue;
    const station = byId.get(seriesOf(t) ?? "");
    if (!station) continue;
    const distance = reportedKm(station, { lat: t.latitude, lon: t.longitude });
    // A position that isn't a number can't vouch for an ID.
    if (!(distance <= ID_KM)) {
      report.far.push({ station: station.id, record: t.id, km: distance });
      continue;
    }
    // An accepted record wins over a copy, then the later reduction, then the lower ID, so the
    // database's order doesn't matter.
    const rank = (r: TideStation) => [
      r.redundant === undefined ? 1 : 0,
      Date.parse((r.datum_epoch ?? r.epoch)?.end ?? "") || 0,
    ];
    const had = records.get(station.id);
    const order = had && compare(rank(t), rank(had));
    if (!had || order! > 0 || (order === 0 && t.id < had.id)) records.set(station.id, t);
  }
  report.joined = records.size;

  const out = new Map<string, BuiltStation>();
  /** Where each station's set of tidal datums came from. A station with none isn't in it. */
  const sets = new Map<string, DatumSource>();
  /**
   * Each station's offset to the chart datum as an agency publishes it, its own source's or one
   * carried from a linked series, with the period the agency reduced it over where it is tidal.
   */
  type Official = {
    offset: number;
    period?: Period | null;
    own?: boolean;
    from: StoredStation;
    /** The mean sea level of the series it came from, as an offset at this station, where that series has one. */
    mean?: number;
  };
  const official = new Map<string, Official>();
  /** The station each set was reduced at: the station itself, or the one a carried set started from. */
  const origins = new Map<string, StoredStation>();
  /** The stations refused a linked series' set or tidal chart datum by their own levels. */
  const offLevels = new Set<string>();
  for (const s of stations) {
    const record = records.get(s.id);
    const station: BuiltStation = {
      ...s,
      datums: {},
      datums_source: {},
      datums_epoch: {},
      tide_station:
        s.tide_station ?? (record?.redundant === undefined ? record?.id : record.redundant) ?? null,
      datums_attribution: [],
      chart_datum: null,
      official_chart_datum_offset_m: null,
      frame: "unknown",
    };
    const put = (key: string, offset: number, from: DatumSource, period?: Period | null) => {
      station.datums[key] = offset;
      station.datums_source![key] = from;
      if (period) station.datums_epoch![key] = period;
    };
    for (const [key, offset] of Object.entries(s.datums))
      if (!isTidal(key)) put(key, offset, "source");
    const fit = fits.get(s.id);
    if (fit?.unused) report.unused[fit.unused] = (report.unused[fit.unused] ?? 0) + 1;
    const mine = barred.has(s.id) ? null : fit?.set;
    const declared = sources[s.source]?.metadata.chart_datum;
    const own = Object.entries(s.datums).filter(([key]) => isTidal(key));
    if (mine) {
      // Heights above the station's zero. The source says its zero is the datum of its own name,
      // so the set gives no other offset under that name.
      for (const [key, height] of Object.entries(mine.heights))
        if (key !== s.datum) put(key, round(-height), "fit", mine.periods[key]);
      sets.set(s.id, "fit");
      origins.set(s.id, station);
      report.fromFit++;
    } else if (own.length) {
      for (const [key, offset] of own) put(key, offset, "source", periodOf(s));
      // A source that gives only its agency's chart datum gives a reference, not a set, so a
      // linked series' set can still reach the station and take that name's place.
      if (!(own.length === 1 && own[0]![0] === declared)) {
        sets.set(s.id, "source");
        origins.set(s.id, station);
      }
    }
    // The datum the source's agency charts to, where the source gives the station's offset to
    // it. A tidal one stays in the set under its name, the fit's value where the set is the
    // fit's, and the agency's own offset is kept beside `datums`.
    const offset = declared === undefined || declared === s.datum ? 0 : s.datums[declared];
    if (declared !== undefined && offset !== undefined) {
      if (!isTidal(declared) && declared !== s.datum) put(declared, offset, "source");
    }
    // A surface refused at this offset keeps the offset and is not the station's chart datum.
    if (declared !== undefined && offset !== undefined && nameable(station, declared)) {
      station.chart_datum = declared;
      official.set(s.id, {
        offset,
        period: isTidal(declared) ? periodOf(s) : null,
        own: true,
        from: station,
        mean: offsetsOf(station).MSL,
      });
    }
    out.set(s.id, station);
  }

  // Carry across each gauge's series until nothing more can be carried. A round reads the sets
  // and the agencies' chart datums as the round before left them, so one reaches a third series
  // the same way in any order. A tidal datum holds within `TIDAL_KM` of the station it was
  // reduced at, however many series it passes through.
  const ordered = [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
  const rank = (from: DatumSource | undefined) =>
    from === undefined ? 3 : ["fit", "source", "computed"].indexOf(from);
  for (let changed = true; changed;) {
    changed = false;
    const had = new Map(sets);
    const published = new Map(official);
    for (const s of ordered) {
      // A series with a set of its own first, a fit's before a source's, and one with none last; then the preferred one.
      const linked = s.same_as
        .flatMap((id) => out.get(id) ?? [])
        .sort(
          (a, b) =>
            rank(had.get(a.id)) - rank(had.get(b.id)) ||
            Number(b.id === s.preferred) - Number(a.id === s.preferred) ||
            a.id.localeCompare(b.id),
        );
      for (const other of linked) {
        // Nothing from a series whose terms bar commercial use reaches one that allows it.
        if (s.commercial_use && !other.commercial_use) continue;
        const via = sharedReference(s, other);
        const shift = via
          ? offsetsOf(s)[via]! - offsetsOf(other)[via]!
          : shifts.get(`${s.id} ${other.id}`);
        if (shift === undefined) continue;
        // The linked station's offsets are used, so its credit goes with them: not the station's
        // own, which comes back where its offsets went to the linked one first.
        const credit = (from: StoredStation) => {
          for (const line of [from.attribution, ...from.datums_attribution!])
            if (line && line !== s.attribution && !s.datums_attribution!.includes(line))
              s.datums_attribution!.push(line);
        };
        const carry = (key: string) => {
          s.datums[key] = round(shift + offsetsOf(other)[key]!);
          s.datums_source![key] = "computed";
          const period = other.datums_epoch?.[key];
          if (period) s.datums_epoch![key] = period;
          else delete s.datums_epoch![key];
          credit(other);
          changed = true;
        };
        const usableFrom = (key: string) => usable(s, other.datums_epoch?.[key]);
        const near = km(s, other) <= TIDAL_KM;
        // A chart datum fixed for a stretch of coast holds along an estuary.
        for (const key of FIXED_CHARTS) {
          if (offsetsOf(other)[key] === undefined || key in offsetsOf(s) || !usableFrom(key))
            continue;
          carry(key);
        }
        /** The station's offset to a fixed surface of the linked series, carried where it has none and the surface reaches it. */
        const fixedSurface = (key: string, from: StoredStation) => {
          // A surface fixed for a stretch of coast reaches any series of the gauge, and another
          // only within `TIDAL_KM` of the station its agency gives it for.
          const reaches = FIXED_CHARTS.includes(key) || km(s, from) <= TIDAL_KM;
          if (reaches && !(key in offsetsOf(s)) && usableFrom(key)) carry(key);
          return reaches ? offsetsOf(s)[key] : undefined;
        };
        // An agency's chart datum reaches a series of its gauge, whichever set either series has:
        // a tidal one as its own offset beside `datums`, and a fixed surface as the one value the
        // station has for it.
        // A mean sea level as a height above the station's zero, which the station's own levels
        // test as they test its fit's: tidal datums a linked series reduced before the zero
        // moved, or ones the station's own fit was refused for, are no nearer for the carry. So
        // neither a set nor an agency's tidal chart datum reaches the station from a series whose
        // mean sea level stands apart from them: the linked series' for its set, and for a chart
        // datum the one of the series its agency gives it at, through however many series it
        // came. A series without a mean sea level, or a station without a last year of levels,
        // isn't tested.
        const level = levels.get(s.id);
        const far = (mean: number | undefined) =>
          mean !== undefined &&
          level !== undefined &&
          round(Math.abs(-(shift + mean) - level)) > FROM_LAST_YEAR_M;
        const off = far(offsetsOf(other).MSL);
        const theirs = published.get(other.id);
        const chart = other.chart_datum;
        if (chart && theirs && !official.has(s.id)) {
          const offset = isTidal(chart)
            ? km(s, theirs.from) <= TIDAL_KM && usable(s, theirs.period ?? undefined)
              ? round(shift + theirs.offset)
              : undefined
            : fixedSurface(chart, theirs.from);
          // A tidal chart datum that would reach the station is the one its levels refuse.
          if (offset !== undefined && nameable(s, chart) && isTidal(chart) && far(theirs.mean)) {
            offLevels.add(s.id);
          } else if (offset !== undefined && nameable(s, chart)) {
            official.set(s.id, {
              offset,
              period: theirs.period,
              from: theirs.from,
              mean: theirs.mean === undefined ? undefined : shift + theirs.mean,
            });
            s.chart_datum ??= chart;
            credit(other);
            changed = true;
          }
        }
        const origin = origins.get(other.id);
        if (sets.has(s.id) || !had.has(other.id) || !origin || km(s, origin) > TIDAL_KM) continue;
        if (barred.has(`${s.id} ${origin.id} ${sets.get(origin.id)}`)) continue;
        const set = Object.keys(other.datums).filter(isTidal);
        if (!set.every(usableFrom)) continue;
        if (off) {
          offLevels.add(s.id);
          continue;
        }
        // A lone chart datum the source gave under a tidal name gives way to the set, whole.
        for (const key of Object.keys(s.datums).filter(isTidal)) {
          delete s.datums[key];
          delete s.datums_source![key];
          delete s.datums_epoch![key];
        }
        // The source says its zero is the datum of its own name, as with a fit's set.
        for (const key of set) if (key !== s.datum) carry(key);
        sets.set(s.id, "computed");
        origins.set(s.id, origin);
        changed = true;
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
      s.datums[own] !== undefined &&
      testingLat(lats, s.id) !== undefined &&
      nameable(s, own)
    ) {
      s.chart_datum = own;
      official.set(s.id, { offset: s.datums[own]!, from: s });
    }
  }

  for (const s of ordered) {
    if (!s.tide_station) s.tide_station = tideStationOf(s, out);
    // Where no agency's surface reached the station, the datum charts use in its country or
    // sea, if the station has an offset to it and may name it.
    const offsets = offsetsOf(s);
    const refused = refusedAt(s);
    s.chart_datum ??= chartDatum(
      s.country_code ?? linkedCountry(s, byId),
      new Set(Object.keys(offsets).filter((key) => !refused.includes(key))),
      s.lat,
      s.lon,
    );
    // The refusals that hold are of the offsets the stations end with.
    if (refused.length) {
      s.chart_refused = refused;
      for (const key of refused) report.above.push(above.get(refusal(s.id, key, offsets[key]))!);
    }
    // `datums[chart_datum]` always has a value: zero where the chart datum is the zero of the
    // station's levels, a reference the source names only in a note, as a GESLA record says its
    // zero is RH 2000, and an agency's tidal chart datum at a station with no set to hold it.
    const chart = s.chart_datum;
    if (chart && s.datums[chart] === undefined) {
      const mine = official.get(s.id);
      const own = offsets[chart] !== undefined || mine!.own;
      s.datums[chart] = offsets[chart] ?? mine!.offset;
      s.datums_source![chart] = own ? "source" : "computed";
      if (offsets[chart] === undefined && mine!.period) s.datums_epoch![chart] = mine!.period;
    }
    s.official_chart_datum_offset_m = official.get(s.id)?.offset ?? null;
    if (Object.values(s.datums_source!).includes("computed")) report.computed++;
    s.frame = frameOf(s, fits.get(s.id)?.constants ?? false);
  }
  // A set whose datum of the chart datum's name stands apart from the agency's.
  const apart = ordered.flatMap((s) => {
    const [chart, theirs] = [s.chart_datum, official.get(s.id)];
    // Its own source's set is its agency's, and a zero named for the chart datum is in no set.
    if (!chart || !theirs || !isTidal(chart) || chart === s.datum) return [];
    if (!sets.has(s.id) || sets.get(s.id) === "source") return [];
    if (round(Math.abs(s.datums[chart]! - theirs.offset)) <= MOVED_M) return [];
    // Its own fit's set, or the one carried from the station it was reduced at.
    if (sets.get(s.id) === "fit") return [s.id];
    const origin = origins.get(s.id)!.id;
    return [`${s.id} ${origin} ${sets.get(origin)}`];
  });
  report.offLevels = [...offLevels].sort();
  report.above.sort((a, b) => a.station.localeCompare(b.station) || a.datum.localeCompare(b.datum));
  return { stations: stations.map((s) => out.get(s.id)!), report, apart };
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

/**
 * The country of a station whose source gives none, as CMEMS gives none: the
 * one its linked series are in, where they agree.
 */
function linkedCountry(s: StoredStation, all: Map<string, StoredStation>): string | null {
  const countries = new Set(s.same_as.flatMap((id) => all.get(id)?.country_code ?? []));
  return countries.size === 1 ? [...countries][0]! : null;
}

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

/** A station's `Frame`, given whether it has constants of its own. */
function frameOf(s: StoredStation, constants: boolean): Frame {
  const chart = s.chart_datum;
  if (!chart) return "unknown";
  if (!constants) return "source";
  // The zero of the levels, under the station's own name for it or one its source notes.
  const zero =
    chart === s.datum || (s.datums_source?.[chart] === "source" && s.datums[chart] === 0);
  return zero || s.datums_source?.[chart] === "fit" ? "gauge" : "source";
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
 * so `datums` holds it only where it is the station's chart datum, as
 * Kartverket's `CD` is, and it gets a row only there or where it is a fixed
 * chart surface (`FIXED_CHARTS`), and only in an epoch that converts. A
 * reader takes a level in its own epoch's reference through `to_current`.
 * Every other row is a real conversion. Where the station's
 * set of tidal datums isn't its source's, an epoch that doesn't convert has no
 * row for a tidal datum: its frozen one is the source's, and under one name it
 * would sit beside the current epoch's from another reduction.
 */
export function offsetRows(s: StoredStation): OffsetRow[] {
  // A zero named for a fixed chart surface is that surface, whether or not it is named the chart datum.
  const current = FIXED_CHARTS.includes(s.datum) ? { ...s.datums, [s.datum]: 0 } : s.datums;
  const set = TIDAL_DATUMS.map((k) => s.datums_source?.[k]).find((from) => from !== undefined);
  // A rejected epoch's levels read as the epoch before it, so frozen offsets are that one's too.
  const frozen = (e: Epoch) => {
    const datums =
      e.state === "rejected"
        ? (s.epochs
            .filter((b) => b.id < e.id && b.state !== "held" && b.state !== "rejected")
            .at(-1)?.datums ?? e.datums)
        : e.datums;
    return set === undefined || set === "source"
      ? datums
      : Object.fromEntries(Object.entries(datums).filter(([k]) => !isTidal(k)));
  };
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
