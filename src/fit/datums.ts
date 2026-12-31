import { createHash } from "node:crypto";
import {
  computeDatums,
  computeDatumsFromObservations,
  type Sample as DatumSample,
} from "@slackwater/datums";
import type { HarmonicConstituent } from "@slackwater/engine";
import type { Period } from "../datums.ts";
import { currentEpoch } from "../epochs.ts";
import type { Epoch, StoredStation } from "../schema.ts";
import { FILES } from "../store/files.ts";
import { exists, readRows, writeTable } from "../store/parquet.ts";
import { fitDatumsPath } from "../store/paths.ts";
import type { Fit } from "./fit.ts";
import { packageVersion } from "./references.ts";
import { NODE_CORRECTIONS } from "./scores.ts";
import { LINES } from "./names.ts";
import { emptyInputs, readSeries, type Inputs, type ReadContext } from "./series.ts";

/**
 * Tidal datums from a station's own fit, by `@slackwater/datums`: the observed
 * datums reduced from its measured levels over the longest run of whole years
 * of complete months, the latest on a tie, that it has within the fit's window
 * and held-out year, and the
 * datums of a 19-year synthesis of the fit's constants, HAT and LAT among
 * them, over the epoch the package pins. A row of `<source>/datums.parquet`
 * belongs to one fit, joined on `id`, `version` and `fitted`.
 */

const YEAR_MS = (y: number) => Date.UTC(y, 0, 1);

/**
 * The closest two values the observed reduction reads, in ms. NOAA tabulates
 * high and low waters from 6-minute values, and the package reads a tide's
 * height from a cubic over 2.5 to 6.5 hours of a series finer than 15 minutes,
 * so a 1-minute series thinned to every 5 minutes gives the same tides, and 19
 * years of it fits a fit's worker, where the whole series wouldn't. It is
 * 4½ minutes, so a 5-minute series whose stamps are each within 15 seconds of
 * their mark is read whole.
 */
export const DATUM_SPACING_MS = 270_000;
const iso = (t: number | Date) => new Date(t).toISOString();

/**
 * This step's method, counted up whenever a change here could change a
 * station's datums, so every stored row comes due under the new one. The
 * package's version is in the digest itself, and needs no count.
 */
export const DATUMS_METHOD = 1;

/** The package that reduces the datums and its version, as their provenance. */
export const datumsVersion = () => packageVersion("@slackwater/datums");

/** A row of `<source>/datums.parquet`. */
export interface FitDatums {
  id: string;
  /** The `version` and `fitted` of the fit the datums come from. */
  version: string;
  fitted: string;
  /** When the datums were reduced. */
  reduced: string;
  /** Why the station has no observed datums; null where it has them. */
  reason: string | null;
  /** The zero the datums are heights above: the station's current datum, in its current epoch. */
  datum: string;
  epoch: number;
  /** The observed reduction's window, `since` to before `until`. */
  since: string | null;
  until: string | null;
  months: number | null;
  observed_hours: number | null;
  inferred_hours: number | null;
  /** Heights of the observed datums above `datum`, in meters, by name. */
  observed: Record<string, number> | null;
  /** The synthesis's window, the package's pinned epoch; null without predicted datums. */
  predicted_since: string | null;
  predicted_until: string | null;
  /**
   * Heights of the datums of the fit's constants above `datum`, in meters, by
   * name; null where the fit kept no daily or faster constituent.
   */
  predicted: Record<string, number> | null;
  /** Whether `predicted` holds a prediction basis, and its mean-level gap from observed datums. */
  has_predicted_datums?: boolean;
  predicted_msl_minus_observed_msl_m?: number | null;
  /** Kept constituents the package's engine doesn't define, left out of both. */
  ignored: string[];
  package: string;
  /** `datumsDigest` when the datums were reduced: they are due again when it changes. */
  digest: string;
}

/**
 * A digest of what a station's datums depend on besides its fit, which the
 * row's `version` and `fitted` name: the package's version and this step's
 * method.
 */
export function datumsDigest(pkg: string): string {
  return createHash("sha256")
    .update(JSON.stringify({ pkg, method: DATUMS_METHOD }))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Whether a station's datums should be reduced again: its fit has constants
 * and its row is missing, from another fit, or under another digest.
 */
export function datumsDue(fit: Fit, row: FitDatums | undefined, pkg: string): boolean {
  if (fit.version === null) return false;
  return (
    !row ||
    row.version !== fit.version ||
    row.fitted !== fit.fitted ||
    row.digest !== datumsDigest(pkg)
  );
}

/**
 * A fit read before the station's epochs last changed, as one whose refit
 * failed: its `z0_m` is in the zero its levels were moved into then, and a
 * reduction now would read them into another. Its datums wait for a fit.
 */
export class Stale extends Error {}

const epochsOf = (
  epochs: readonly Pick<Epoch, "id" | "since" | "until" | "to_current" | "state">[],
) =>
  JSON.stringify(
    [...epochs]
      .sort((a, b) => a.id - b.id)
      .map(({ id, since, until, to_current, state }) => [id, since, until, to_current, state]),
  );

/** Whether a fit read the station's epochs as they are now. */
export function readCurrentEpochs(station: StoredStation, fit: Pick<Fit, "inputs">): boolean {
  try {
    return epochsOf((JSON.parse(fit.inputs) as Inputs).epochs) === epochsOf(station.epochs);
  } catch {
    return false;
  }
}

/** A set of tidal datums: heights above the zero of a station's levels, in meters, with the years each was reduced over. */
export interface DatumSet {
  heights: Record<string, number>;
  periods: Record<string, Period>;
}

/** What `stations.parquet` takes from a station's fit (`withDatums` in `src/datums.ts`). */
export interface StationFit {
  /** Whether the fit has constants that read the station's epochs as they are now, so they predict on the zero of its levels. */
  constants: boolean;
  /** Its datums, where they describe the station as it is now. */
  set: DatumSet | null;
  /** Why a fit with constants gives the station no set; null where it gives one, or has no constants and no row. */
  unused: string | null;
}

const DAY_MS = 86_400_000;
/** The datums an observed reduction defines, which a set takes from no prediction. */
const OBSERVED = ["MHHW", "MHW", "DTL", "MTL", "MSL", "MLW", "MLLW"];
/**
 * Datums that stand in this order, highest first, wherever the tide makes
 * them. The low-water datums built from amplitudes, such as NLLW and TLT, are
 * not among them: the weather in observed lows can put their mean below one.
 */
const ORDER = ["HAT", "MHHW", "MHW", "MSL", "MLW", "MLLW", "LAT"];
/**
 * The most the mean level of the years a fit read may stand from the observed
 * mean sea level, in meters. The two windows overlap or adjoin, and the sea's
 * mean moves by centimeters between them. Past this the levels of one window
 * are not those of the other, whether the gauge's zero moved with no datum
 * epoch to say so or a river's flow changed, and a set from either describes
 * only part of the record.
 */
export const MOVED_M = 0.5;

/**
 * The most a set's mean sea level may stand from the middle level of the
 * station's last year of levels (`level_m` in `<source>/analysis.parquet`),
 * in meters. The observed datums come from the longest run of whole years,
 * which can end years before the record does. Where the gauge's zero moved
 * since with no datum epoch to say so, the set describes the earlier zero:
 * `usgs/11336685` reads 1.08 m lower from 2023 than in the 2012 to 2014 its
 * set was reduced over. Of 889 stations with a set and a year of recent
 * levels, the two stand a median 4.5 cm apart and 11.5 cm at the 90th
 * percentile, and the 12 past this are gauges of the Sacramento-San Joaquin
 * Delta with steps of 0.9 to 3.4 m and two rivers whose set was reduced in a
 * year of high water. Between 0.3 m and this are tidal rivers, where the flow
 * moves a year's level, so a lower limit refuses more of them.
 */
export const FROM_LAST_YEAR_M = 0.5;

/** Why a set whose mean sea level stands further than `FROM_LAST_YEAR_M` from the station's last year of levels isn't taken. */
export const FROM_LAST_YEAR = `its mean sea level stands over ${FROM_LAST_YEAR_M} m from the station's last year of levels`;

/** Why a set that stands further than `MOVED_M` from its source's own datums isn't taken. */
export const APART = "its datums stand over half a meter from its source's own";
const round = (m: number) => Math.round(m * 1e4) / 1e4;
/** A window that ends before `until`, as whole days. */
const period = (since: string, until: string): Period => ({
  start: since.slice(0, 10),
  end: iso(Date.parse(until) - DAY_MS).slice(0, 10),
});

/**
 * A station's fit as publish reads it: whether it has constants, and its
 * datums as one set. The set is the observed datums with the datums only a
 * prediction defines, such as HAT and LAT. The prediction stands on the fit
 * window's mean level, so each of those is taken as its height above the
 * prediction's mean sea level and set on the observed one: the whole set
 * stands on one mean level and is dated by the observed window. A station has
 * the set only where:
 *
 * - the row belongs to the station's fit as it is now (`version` and `fitted`);
 * - the row has observed datums (`reason` null);
 * - the row and the fit read the station's epochs as they are now, in its
 *   current datum;
 * - its levels carry a tide or it is on the coast. A river's or a lake's
 *   series has highs and lows too, and a mean, but they are no tidal datums;
 * - the mean level of the years the fit read stands within `MOVED_M` of the
 *   observed mean sea level;
 * - its mean sea level stands within `FROM_LAST_YEAR_M` of `lastYear`, the
 *   middle level of the station's last year of levels, where that is known;
 * - no datum of it stands further than `MOVED_M` from the source's own of the
 *   same name, where the source gives one. Sea level moves an agency's datum
 *   by centimeters between its epoch and the fit's years, so past this the two
 *   are not on one zero, or the levels are not what the agency reduced;
 * - its datums stand in the order the tide gives them, HAT down to LAT. Where
 *   a river's flow or the weather makes the highs and lows, the mean of the
 *   lower lows can sit below LAT, and the set describes no tide.
 */
export function stationFit(
  station: StoredStation,
  fit: Fit | undefined,
  row: FitDatums | undefined,
  lastYear: number | null = null,
): StationFit {
  const constants = !!fit && fit.version !== null && readCurrentEpochs(station, fit);
  const none = (unused: string | null): StationFit => ({ constants, set: null, unused });
  if (!fit || fit.version === null)
    return none(row ? "reduced from another fit than the station has now" : null);
  if (station.tidal !== true && station.kind !== "coastal")
    return none("neither tidal nor on the coast");
  if (!row) return none("no datums reduced from its fit");
  if (row.version !== fit.version || row.fitted !== fit.fitted)
    return none("reduced from another fit than the station has now");
  if (row.reason !== null || !row.observed) return none("no observed datums");
  const current = station.epochs.filter((e) => e.state === "open").at(-1);
  if (!constants || row.datum !== station.datum || row.epoch !== current?.id)
    return none("reduced before the station's epochs changed");
  if (!row.since || !row.until) return none("reduced over no stated window");
  const years = period(row.since, row.until);
  const set: DatumSet = { heights: {}, periods: {} };
  for (const [name, height] of Object.entries(row.observed)) {
    set.heights[name] = height;
    set.periods[name] = years;
  }
  // The prediction stands on the fit window's mean level, and the set on the observed one.
  const [mean, predictedMean] = [row.observed.MSL, row.predicted?.MSL];
  if (mean !== undefined && predictedMean !== undefined)
    for (const [name, height] of Object.entries(row.predicted ?? {})) {
      // A datum the levels define is never the prediction's, even where the reduction lacks it.
      if (OBSERVED.includes(name) || name in set.heights) continue;
      set.heights[name] = round(mean + height - predictedMean);
      set.periods[name] = years;
    }
  // The fit's own mean level where the row has no prediction, as where no daily constituent was kept.
  const fitMean = predictedMean ?? fit.z0_m;
  if (mean !== undefined && fitMean !== null && round(Math.abs(mean - fitMean)) > MOVED_M)
    return none("its mean level moved between the years its fit read and its observed datums");
  if (
    mean !== undefined &&
    lastYear !== null &&
    round(Math.abs(mean - lastYear)) > FROM_LAST_YEAR_M
  )
    return none(FROM_LAST_YEAR);
  // The source's own datums of the same names, as offsets from the same zero.
  const apart = ORDER.some((name) => {
    const [own, theirs] = [set.heights[name], station.datums[name]];
    return (
      name !== station.datum &&
      own !== undefined &&
      theirs !== undefined &&
      round(Math.abs(own + theirs)) > MOVED_M
    );
  });
  if (apart) return none(APART);
  const ordered = ORDER.flatMap((name) => set.heights[name] ?? []);
  if (ordered.some((height, i) => i > 0 && height > ordered[i - 1]!))
    return none("its datums are out of order");
  return { constants, set, unused: null };
}

/** Each candidate's speed, in degrees an hour, by name. */
const SPEED = new Map(LINES.map((c) => [c.name, c.speed]));
/** Slower than any daily tide: ALP1, the slowest candidate in the diurnal band, is 12.38° an hour. */
const DAILY_SPEED = 10;

/**
 * Reduce one fitted station's datums. The observed reduction reads every
 * measured value, final or not, at every instant the year files hold, from the
 * start of the fit's window to the end of its held-out year: good and
 * preliminary values, never interpolated, suspect or bad ones, so the
 * package's own gap fill and its bounds apply. The fit's constants fill gaps
 * of up to 23 hours under the corrections they were fitted with. The
 * synthesis predicts the constants over the package's pinned epoch on top of
 * the fit's `z0_m`, where the fit kept a daily or faster constituent. Throws
 * `Busy` while the station's year files are being written, and `Stale` where
 * the fit read other epochs than the station has now.
 */
export async function reduceDatums(
  station: StoredStation,
  fit: Fit,
  constants: HarmonicConstituent[],
  context: Omit<ReadContext, "inputs">,
): Promise<FitDatums> {
  if (fit.version === null || fit.since === null || fit.held_out === null || fit.z0_m === null)
    throw new Error(`${station.id}: its fit has no constants to reduce datums from`);
  if (!readCurrentEpochs(station, fit))
    throw new Stale(`${station.id}: its epochs changed after its fit; it waits for a fit`);
  const pkg = datumsVersion();
  const options = { nodeCorrections: NODE_CORRECTIONS } as const;

  // Turns of an annual wave aren't tides, and constants with no turns at all make the package throw.
  const daily = constants.some((c) => c.amplitude > 0 && (SPEED.get(c.name) ?? 0) > DAILY_SPEED);
  const synthesis = daily
    ? computeDatums(constants, undefined, { ...options, offset: fit.z0_m })
    : null;
  const current = currentEpoch(station.epochs);
  const row: FitDatums = {
    id: station.id,
    version: fit.version,
    fitted: fit.fitted,
    reduced: context.now.toISOString(),
    reason: null,
    datum: current.datum,
    epoch: current.id,
    since: null,
    until: null,
    months: null,
    observed_hours: null,
    inferred_hours: null,
    observed: null,
    predicted_since: synthesis && iso(synthesis.start),
    predicted_until: synthesis && iso(synthesis.end),
    predicted: synthesis?.datums ?? null,
    has_predicted_datums: synthesis !== null,
    predicted_msl_minus_observed_msl_m: null,
    ignored: synthesis?.ignoredConstituents ?? [],
    package: pkg,
    digest: datumsDigest(pkg),
  };

  // Measured values never wait to settle, so the read throws only `Busy` and real faults.
  const samples: DatumSample[] = (
    await readSeries(
      station,
      { start: Date.parse(fit.since), end: YEAR_MS(fit.held_out + 1) },
      "measured",
      { ...context, inputs: emptyInputs() },
      DATUM_SPACING_MS,
    )
  ).map((s) => ({ time: new Date(s.time), level: s.level }));
  const observed = computeDatumsFromObservations(samples, constants, options);
  if (!observed)
    return {
      ...row,
      reason: "no whole year of complete months with a high and a low water",
    };
  return {
    ...row,
    since: iso(observed.start),
    until: iso(observed.end),
    months: observed.coverage.months,
    observed_hours: observed.coverage.observedHours,
    inferred_hours: observed.coverage.inferredHours,
    observed: observed.datums,
    predicted_msl_minus_observed_msl_m: mslDifference(row.predicted, observed.datums),
    ignored: [...new Set([...row.ignored, ...(observed.ignoredConstituents ?? [])])].sort(),
  };
}

const timestamp = (value: unknown) =>
  value === null || value === undefined
    ? null
    : new Date(Number((value as { micros: bigint }).micros / 1000n)).toISOString();
const number = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

/**
 * A MAP as DuckDB returns it, as an object; null stays null. An entry whose
 * value is null or not a finite number is left out, so a height nobody
 * reduced never reads as 0 (`Number(null)`).
 */
export function mapOf(value: unknown): Record<string, number> | null {
  if (value === null || value === undefined) return null;
  const { entries } = value as { entries: { key: unknown; value: unknown }[] };
  return Object.fromEntries(
    entries
      .filter((e) => e.value !== null && e.value !== undefined && Number.isFinite(Number(e.value)))
      .map((e) => [String(e.key), Number(e.value)]),
  );
}

/** Predicted MSL minus observed MSL; null without both. */
const mslDifference = (
  predicted: Record<string, number> | null,
  observed: Record<string, number> | null,
) =>
  predicted?.MSL === undefined || observed?.MSL === undefined ? null : predicted.MSL - observed.MSL;

/** A source's datum rows by station; none before its first run. */
export async function readFitDatums(
  store: string,
  source: string,
): Promise<Map<string, FitDatums>> {
  const path = fitDatumsPath(store, source);
  if (!(await exists(path))) return new Map();
  return new Map(
    (await readRows(path)).map((r) => {
      const observed = mapOf(r.observed);
      const predicted = mapOf(r.predicted);
      const row: FitDatums = {
        id: String(r.id),
        version: String(r.version),
        fitted: timestamp(r.fitted)!,
        reduced: timestamp(r.reduced)!,
        reason: text(r.reason),
        datum: String(r.datum),
        epoch: Number(r.epoch),
        since: timestamp(r.since),
        until: timestamp(r.until),
        months: number(r.months),
        observed_hours: number(r.observed_hours),
        inferred_hours: number(r.inferred_hours),
        observed,
        predicted_since: timestamp(r.predicted_since),
        predicted_until: timestamp(r.predicted_until),
        predicted,
        has_predicted_datums: predicted !== null,
        // From the maps, which a file without these columns has too.
        predicted_msl_minus_observed_msl_m: mslDifference(predicted, observed),
        // DuckDB returns a list as a value holding its items.
        ignored: (r.ignored as { items: unknown[] }).items.map(String),
        package: String(r.package),
        digest: String(r.digest),
      };
      return [row.id, row];
    }),
  );
}

/** The file, or none where a source has never had a row, as a source whose stations have no constants. */
export async function writeFitDatums(
  store: string,
  source: string,
  rows: FitDatums[],
): Promise<void> {
  const path = fitDatumsPath(store, source);
  if (rows.length || (await exists(path))) await writeTable(path, rows, FILES["fit-datums"]);
}
