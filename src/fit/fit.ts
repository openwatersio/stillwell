import { createHash } from "node:crypto";
import { createTidePredictor, type HarmonicConstituent } from "@slackwater/engine";
import type { StoredStation } from "../schema.ts";
import type { Sample } from "../types.ts";
import { LINES } from "./names.ts";
import {
  othersOf,
  packageVersion,
  referenceRows,
  type Reference,
  type ReferenceScore,
} from "./references.ts";
import {
  comparable,
  FIT_OPTIONS,
  fitSamples,
  MIN_FIT_DAYS,
  SEASONAL_SIGNIFICANCE,
  tooShort,
} from "./window.ts";
import { residualCheck } from "./residual-check.ts";
import { NODE_CORRECTIONS, scoreHeldOut, tidalResiduals, type Under } from "./scores.ts";
import {
  Busy,
  emptyInputs,
  inputsDigest,
  ownFinalYears,
  readSeries,
  Unfit,
  type Inputs,
  type ReadContext,
} from "./series.ts";

/*
 * The method and its scoring follow slackwater-database's fits of the same
 * series (https://github.com/openwatersio/slackwater-database), MIT licensed,
 * copyright Open Water Software, LLC.
 */

/**
 * One station's harmonic fit: constants from up to 19 years of final values,
 * the one nearest each hour, scored on a year the fit didn't read. The method is the published
 * one: least squares with each constituent's nodal factors applied at each
 * sample's time (Foreman, Cherniawsky and Ballantyne 2009), robust weights
 * (Leffler and Jay 2009), the Rayleigh criterion and a signal-to-noise ratio
 * of 12 to choose among the catalog's lines (Foreman 1977; Codiga 2011;
 * docs/fits.md), and confidence intervals from the
 * residual spectrum (Pawlowicz, Beardsley and Lentz 2002).
 *
 * A fit is a measurement, published whatever its size: nothing here decides
 * whether a gauge has enough tide to predict. Its rows carry what a reader
 * needs to decide that.
 */

const HOUR_MS = 3_600_000;
/** The longest window a fit takes: one nodal cycle. */
export const MAX_FIT_YEARS = 19;
/** Version of the measured fit evidence published on a fit row. */
export const FIT_EVIDENCE_VERSION = 1;
export { comparable, FIT_OPTIONS, MIN_FIT_DAYS, NODE_CORRECTIONS, SEASONAL_SIGNIFICANCE };

/** The package that fitted and its version, as the fit's provenance. */
export const engineVersion = () => packageVersion("@slackwater/engine");

/** A row of `<source>/fits.parquet`. */
export interface Fit {
  id: string;
  /** When the fit ran. */
  fitted: string;
  /** Why the station has no constants; null where it has. */
  reason: string | null;
  /** A digest of the fit's window and constants; null without constants. */
  version: string | null;
  /** The fit's window, `since` to before `until`. */
  since: string | null;
  until: string | null;
  /** Values fitted: one for each hour that has one within half an hour. */
  hours: number | null;
  /** Version and measured evidence about the fit's observation window and design. */
  evidence_version?: number;
  calendar_hours?: number | null;
  coverage_fraction?: number | null;
  months_observed?: number | null;
  longest_run_hours?: number | null;
  largest_gap_hours?: number | null;
  condition_number?: number | null;
  max_pair_correlation?: number | null;
  max_pair_correlation_between?: string[] | null;
  observations_per_parameter?: number | null;
  fitted_score_hours?: number | null;
  fitted_variance_explained?: number | null;
  observed_tidal_sd_m?: number | null;
  largest_amplitude_m?: number | null;
  largest_amplitude_constituent?: string | null;
  /** Expected kept prediction basis in `constituents.parquet`. */
  constituents_count?: number | null;
  constituents_digest?: string | null;
  /** Expected exact candidate diagnostics in `constituents.parquet`. */
  candidates_count?: number | null;
  candidates_digest?: string | null;
  /** The window's mean level, in the station's current datum: what a prediction from the constants is added to. */
  z0_m: number | null;
  /** RMS residual of the fit over its window, under the fit's robust weights. */
  rms_m: number | null;
  /** Tidal-band RMS of observed minus predicted over the window, after a Godin filter: `held_out_rms_m`'s measure, on the years the fit read. */
  fitted_rms_m: number | null;
  /** Lines that stand over the continuum in the spectrum of the window's tidal-band residual, and what they amount to together (`residualCheck`). */
  residual_lines: number | null;
  residual_lines_rms_m: number | null;
  /** Calendar years of the window fitted on their own for the yearly scatter. */
  years: number | null;
  node_corrections: string | null;
  engine: string;
  /** The year the fit is scored on, which it didn't read. */
  held_out: number | null;
  held_out_hours: number | null;
  /** Tidal-band RMS of observed minus predicted over the held-out year, after a Godin filter. */
  held_out_rms_m: number | null;
  /** `held_out_rms_m` over `fitted_rms_m`: well above one where the tide has changed since the fitted years. */
  held_out_ratio: number | null;
  /** One minus the residual's variance over the observed levels', both after the Godin filter. */
  variance_explained: number | null;
  d1_rms_m: number | null;
  d2_rms_m: number | null;
  d4_rms_m: number | null;
  d6_rms_m: number | null;
  turns: number | null;
  turns_missed: number | null;
  turn_time_mean_min: number | null;
  turn_time_rms_min: number | null;
  turn_height_mean_m: number | null;
  turn_height_rms_m: number | null;
  /** Mean high water minus mean low water of the fit's prediction over the held-out year. */
  mean_range_m: number | null;
  settled_before: string | null;
  source_qc_start: string | null;
  /** The year files, epochs and errata the fit read, as JSON (`Inputs`). */
  inputs: string;
}

/** A row of `<source>/constituents.parquet`: one candidate of one fit. */
export interface FittedCandidate {
  id: string;
  /** The `version` of the fit the row belongs to. */
  version: string;
  /** The `fitted` instant of the fit the row belongs to. Null only in old files. */
  fitted?: string | null;
  name: string;
  /** Place in the list of candidates, from 1. */
  rank: number;
  doodson: number[];
  speed: number;
  kept: boolean;
  /** Whether its constants are what the fit's M2 and N2 imply, not fitted to the levels: L2 and 2N2 of a record too short to separate them from their neighbors. */
  inferred: boolean;
  /** Why it wasn't kept: `rayleigh`, `correlation`, `snr`, `nyquist`, `unknown`, `rankDeficient`, `seasonal`, or `named` for a line fitted under the name in `conflict`. */
  reason: string | null;
  /** The constituent a `rayleigh` or `correlation` candidate couldn't be separated from, or the name a `named` line is fitted under. */
  conflict: string | null;
  amplitude_m: number | null;
  /** Greenwich phase lag in degrees, in UTC. */
  phase_deg: number | null;
  /** Half-widths of the 95% intervals. */
  amplitude_ci_m: number | null;
  phase_ci_deg: number | null;
  snr: number | null;
  /** Between the yearly fits: standard deviation of amplitude and circular standard deviation of phase. */
  yearly_amplitude_sd_m: number | null;
  yearly_phase_sd_deg: number | null;
  /** For Sa and Ssa: the standard error of the mean of the yearly fits. */
  yearly_se_m: number | null;
}

export interface FitContext extends Omit<ReadContext, "inputs"> {
  /** The source's last whole year of final values (`finalYear`), after which a station's fit holds out only years in which its own values are final (`ownFinalYears`). */
  finalYear: number;
  engine: string;
  /** slackwater-database's records of the gauge, scored on the held-out year beside the fit; none where not given. */
  references?: Reference[];
}

const year = (y: number) => ({ start: Date.UTC(y, 0, 1), end: Date.UTC(y + 1, 0, 1) });
const iso = (t: number) => new Date(t).toISOString();

const noFit = (id: string, context: FitContext, inputs: Inputs, reason: string): Fit => ({
  id,
  fitted: context.now.toISOString(),
  reason,
  version: null,
  since: null,
  until: null,
  hours: null,
  evidence_version: FIT_EVIDENCE_VERSION,
  calendar_hours: null,
  coverage_fraction: null,
  months_observed: null,
  longest_run_hours: null,
  largest_gap_hours: null,
  condition_number: null,
  max_pair_correlation: null,
  max_pair_correlation_between: null,
  observations_per_parameter: null,
  fitted_score_hours: null,
  fitted_variance_explained: null,
  observed_tidal_sd_m: null,
  largest_amplitude_m: null,
  largest_amplitude_constituent: null,
  constituents_count: null,
  constituents_digest: null,
  candidates_count: null,
  candidates_digest: null,
  z0_m: null,
  rms_m: null,
  fitted_rms_m: null,
  residual_lines: null,
  residual_lines_rms_m: null,
  years: null,
  node_corrections: null,
  engine: context.engine,
  held_out: null,
  held_out_hours: null,
  held_out_rms_m: null,
  held_out_ratio: null,
  variance_explained: null,
  d1_rms_m: null,
  d2_rms_m: null,
  d4_rms_m: null,
  d6_rms_m: null,
  turns: null,
  turns_missed: null,
  turn_time_mean_min: null,
  turn_time_rms_min: null,
  turn_height_mean_m: null,
  turn_height_rms_m: null,
  mean_range_m: null,
  settled_before: inputs.settled_before,
  source_qc_start: inputs.source_qc_start,
  inputs: JSON.stringify(inputs),
});

/** Mean high water minus mean low water of the curve `constituents` predict from `start` to `end`. */
export function meanRange(
  constituents: HarmonicConstituent[],
  start: number,
  end: number,
): number | null {
  const extremes = createTidePredictor(constituents, {
    offset: false,
    nodeCorrections: NODE_CORRECTIONS,
  }).getExtremesPrediction({
    start: new Date(start),
    end: new Date(end),
  });
  const mean = (high: boolean) => {
    const levels = extremes.filter((e) => e.high === high).map((e) => e.level);
    return levels.length ? levels.reduce((s, x) => s + x, 0) / levels.length : null;
  };
  const [high, low] = [mean(true), mean(false)];
  return high === null || low === null ? null : high - low;
}

/** A number that couldn't be computed, such as a mean over no turns or an interval from an empty spectrum, is null in the file. */
const finite = (x: number | null) => (x !== null && Number.isFinite(x) ? x : null);

const variance = (xs: number[]) => {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length;
};

/** Coverage of represented UTC hours over the full `[start, end)` fit window. */
export function coverageEvidence(samples: readonly Sample[], start: number, end: number) {
  const first = Math.ceil(start / HOUR_MS);
  const after = Math.ceil(end / HOUR_MS);
  const observed = [
    ...new Set(
      samples
        .map((s) => Math.round(s.time / HOUR_MS))
        .filter((hour) => hour >= first && hour < after),
    ),
  ].sort((a, b) => a - b);
  const calendarHours = Math.max(0, after - first);
  let longestRunHours = observed.length ? 1 : 0;
  let run = longestRunHours;
  let largestGapHours = observed.length
    ? Math.max(observed[0]! - first, after - observed.at(-1)! - 1)
    : calendarHours;
  for (let i = 1; i < observed.length; i++) {
    const gap = observed[i]! - observed[i - 1]! - 1;
    largestGapHours = Math.max(largestGapHours, gap);
    run = gap === 0 ? run + 1 : 1;
    longestRunHours = Math.max(longestRunHours, run);
  }
  return {
    calendarHours,
    coverageFraction: calendarHours ? observed.length / calendarHours : null,
    monthsObserved: new Set(
      samples.map((s) => {
        const d = new Date(s.time);
        return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
      }),
    ).size,
    longestRunHours,
    largestGapHours,
  };
}

const zero = (value: number | null) => (value === 0 ? 0 : value);

/** Digest of the kept prediction basis, not of candidates the fit left out. */
export const constituentsDigest = (rows: readonly FittedCandidate[]) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        rows
          .filter((r) => r.kept)
          .sort((a, b) => a.rank - b.rank)
          .map((r) => [
            r.id,
            r.version,
            r.fitted,
            r.name,
            r.rank,
            r.inferred,
            zero(r.amplitude_m),
            zero(r.phase_deg),
          ]),
      ),
    )
    .digest("hex");

/** Digest of every candidate's diagnostics, kept or not. */
export const candidatesDigest = (rows: readonly FittedCandidate[]) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        [...rows]
          .sort((a, b) => a.rank - b.rank)
          .map((r) => [
            r.id,
            r.version,
            r.fitted,
            r.name,
            r.rank,
            r.doodson.map(zero),
            zero(r.speed),
            r.kept,
            r.inferred,
            r.reason,
            r.conflict,
            zero(r.amplitude_m),
            zero(r.phase_deg),
            zero(r.amplitude_ci_m),
            zero(r.phase_ci_deg),
            zero(r.snr),
            zero(r.yearly_amplitude_sd_m),
            zero(r.yearly_phase_sd_deg),
            zero(r.yearly_se_m),
          ]),
      ),
    )
    .digest("hex");

/** Whether rows contain the complete prediction basis and candidate diagnostics named by a fit. */
export function constituentInventoryMatches(
  fit: Pick<
    Fit,
    | "id"
    | "version"
    | "fitted"
    | "constituents_count"
    | "constituents_digest"
    | "candidates_count"
    | "candidates_digest"
  >,
  rows: readonly FittedCandidate[],
): boolean {
  return (
    fit.version !== null &&
    fit.constituents_count != null &&
    fit.constituents_digest != null &&
    rows.filter((r) => r.kept).length === fit.constituents_count &&
    constituentsDigest(rows) === fit.constituents_digest &&
    fit.candidates_count === rows.length &&
    fit.candidates_digest != null &&
    candidatesDigest(rows) === fit.candidates_digest &&
    rows.every((r) => r.id === fit.id && r.version === fit.version && r.fitted === fit.fitted)
  );
}

/**
 * The share of the tidal band's variance the constants explain over
 * `observed`: one minus the residual's variance over the observed levels',
 * both after the Godin filter, with the constants predicted under `under`
 * (`tidalResiduals`). Null where no hour can be scored or the observed levels
 * don't vary.
 */
export function varianceExplained(
  constituents: HarmonicConstituent[],
  observed: readonly Sample[],
  under: Under = {},
): number | null {
  const residual = [...tidalResiduals(constituents, observed, under).values()];
  const levels = [...tidalResiduals([], observed).values()];
  if (!residual.length || !levels.length) return null;
  const total = variance(levels);
  return total > 0 ? 1 - variance(residual) / total : null;
}

/**
 * Fit one station. The held-out year is the latest in which half the station's hours can be
 * scored, among the years up to the source's last year of final values and the later ones in
 * which the station's own values are final (`ownFinalYears`):
 * an hour counts when it has a value and the 71 hours around it do too, gaps
 * of up to `MAX_GAP_HOURS` aside where no `GAP_SPAN_HOURS` among them lack more, as the Godin filter needs (`tidalResiduals`). The window is the 19 years before it, or as many as the
 * station has. Returns the fit's row, a row for every candidate and a row for
 * every record in the context's `references`; a station that can't be fitted
 * gets a row that says why and neither. Throws `Busy` while the station's
 * year files are being written.
 */
export async function fitStation(
  station: StoredStation,
  context: FitContext,
): Promise<{ fit: Fit; constituents: FittedCandidate[]; references: ReferenceScore[] }> {
  const inputs = { ...emptyInputs(), digest: inputsDigest(station, context) };
  const read = (period: { start: number; end: number }) =>
    readSeries(station, period, "final", { ...context, inputs });
  const none = (reason: string) => ({
    fit: noFit(station.id, context, inputs, reason),
    constituents: [],
    references: [],
  });
  try {
    const listed = [...context.years.values()]
      .filter((r) => r.id === station.id && r.year !== null)
      .map((r) => r.year!);
    if (!listed.length) return none("no year files");
    const first = Math.min(...listed);

    const window = (heldOut: number) => ({
      start: Math.max(year(first).start, year(heldOut - MAX_FIT_YEARS).start),
      end: year(heldOut).start,
    });
    let heldOut: number | undefined;
    let heldSamples: Sample[] = [];
    let samples: Sample[] = [];
    /** The latest year that could be scored and has too little before it to fit. */
    let short: number | undefined;
    const own = ownFinalYears(station, context);
    for (let y = Math.max(context.finalYear, ...own); y >= first; y--) {
      if (y > context.finalYear && !own.has(y)) continue;
      const span = year(y);
      const scored = await read(span);
      const hours = (span.end - span.start) / HOUR_MS;
      if (scored.length < hours / 2 || tidalResiduals([], scored).size < hours / 2) continue;
      const before = await read(window(y));
      if (tooShort(before)) {
        short ??= y;
        // A year of the station's own after the source's final year yields to an earlier one with
        // enough before it, so years the source hasn't checked between them cost no gauge its fit.
        if (y > context.finalYear) continue;
        break;
      }
      heldOut = y;
      heldSamples = scored;
      samples = before;
      break;
    }
    if (heldOut === undefined)
      return none(
        short === undefined
          ? "no year with half its hours final and scoreable"
          : `under ${MIN_FIT_DAYS} days of final values before ${short}`,
      );
    const { start, end } = window(heldOut);

    const fitted = fitSamples(samples);
    const { yearly } = fitted;
    const constants = fitted.constituents.map(({ name, amplitude, phase }) => ({
      name,
      amplitude,
      phase,
    }));

    const version = createHash("sha256")
      .update(JSON.stringify([start, end, NODE_CORRECTIONS, constants]))
      .digest("hex")
      .slice(0, 16);
    const byName = new Map(fitted.fitted.map((c) => [c.name, c]));
    const inferred = new Set(fitted.inferred);
    const fittedAt = context.now.toISOString();
    const rows: FittedCandidate[] = LINES.map((candidate, index) => {
      const c = byName.get(candidate.name);
      const verdict = fitted.verdicts[index]!;
      const scatter = yearly.constituents[candidate.name];
      return {
        id: station.id,
        version,
        fitted: fittedAt,
        name: candidate.name,
        rank: index + 1,
        doodson: candidate.doodson,
        speed: candidate.speed,
        kept: verdict.kept,
        inferred: inferred.has(candidate.name),
        reason: verdict.reason,
        conflict: verdict.conflict,
        amplitude_m: finite(c?.amplitude ?? null),
        phase_deg: finite(c?.phase ?? null),
        amplitude_ci_m: finite(c?.amplitudeInterval ?? null),
        phase_ci_deg: finite(c?.phaseInterval ?? null),
        snr: finite(c?.snr ?? verdict.snr),
        yearly_amplitude_sd_m: finite(scatter?.amplitude ?? null),
        yearly_phase_sd_deg: finite(scatter?.phase ?? null),
        yearly_se_m: finite(yearly.seasonal?.[candidate.name]?.se ?? null),
      };
    });

    const check = residualCheck(tidalResiduals(constants, samples));
    const coverage = coverageEvidence(samples, start, end);
    const fittedLevels = [...tidalResiduals([], samples).values()];
    const tidalSd = fittedLevels.length ? Math.sqrt(variance(fittedLevels)) : null;
    const largest = constants.reduce<(typeof constants)[number] | null>(
      (held, c) => (!held || c.amplitude > held.amplitude ? c : held),
      null,
    );
    const parameters = 1 + 2 * constants.filter((c) => !inferred.has(c.name)).length;
    const span = year(heldOut);
    const references = context.references ?? [];
    const { fit: score, others } = scoreHeldOut(
      heldSamples,
      constants,
      othersOf(references, heldOut),
    );
    return {
      fit: {
        id: station.id,
        fitted: context.now.toISOString(),
        reason: null,
        version,
        since: iso(start),
        until: iso(end),
        hours: samples.length,
        evidence_version: FIT_EVIDENCE_VERSION,
        calendar_hours: coverage.calendarHours,
        coverage_fraction: finite(coverage.coverageFraction),
        months_observed: coverage.monthsObserved,
        longest_run_hours: coverage.longestRunHours,
        largest_gap_hours: coverage.largestGapHours,
        condition_number: finite(fitted.conditionNumber),
        max_pair_correlation: finite(fitted.maxCoefficientCorrelation?.correlation ?? null),
        max_pair_correlation_between: fitted.maxCoefficientCorrelation?.constituents ?? null,
        observations_per_parameter: samples.length / parameters,
        fitted_score_hours: fittedLevels.length,
        fitted_variance_explained: finite(varianceExplained(constants, samples)),
        observed_tidal_sd_m: finite(tidalSd),
        largest_amplitude_m: finite(largest?.amplitude ?? null),
        largest_amplitude_constituent: largest?.name ?? null,
        constituents_count: rows.filter((r) => r.kept).length,
        constituents_digest: constituentsDigest(rows),
        candidates_count: rows.length,
        candidates_digest: candidatesDigest(rows),
        z0_m: finite(fitted.z0),
        rms_m: finite(fitted.rms),
        fitted_rms_m: finite(check.rms),
        residual_lines: finite(check.lines),
        residual_lines_rms_m: finite(check.linesRms),
        years: yearly.years,
        node_corrections: NODE_CORRECTIONS,
        engine: context.engine,
        held_out: heldOut,
        held_out_hours: score.hours,
        held_out_rms_m: finite(score.rms),
        held_out_ratio: finite(check.rms > 0 ? score.rms / check.rms : null),
        variance_explained: finite(varianceExplained(constants, heldSamples)),
        d1_rms_m: finite(score.bands.D1),
        d2_rms_m: finite(score.bands.D2),
        d4_rms_m: finite(score.bands.D4),
        d6_rms_m: finite(score.bands.D6),
        turns: score.turns.matched,
        turns_missed: score.turns.unmatched,
        turn_time_mean_min: finite(score.turns.timeMean),
        turn_time_rms_min: finite(score.turns.timeRms),
        turn_height_mean_m: finite(score.turns.heightMean),
        turn_height_rms_m: finite(score.turns.heightRms),
        mean_range_m: finite(meanRange(constants, span.start, span.end)),
        settled_before: inputs.settled_before,
        source_qc_start: inputs.source_qc_start,
        inputs: JSON.stringify(inputs),
      },
      constituents: rows,
      references: referenceRows(
        { id: station.id, version, fitted: context.now.toISOString(), held_out: heldOut },
        references,
        others,
        context.now,
      ),
    };
  } catch (error) {
    if (error instanceof Unfit && !(error instanceof Busy)) return none(error.message);
    throw error;
  }
}

/** How far a score taken again may be from the fit's stored one: rounding, in another order of the same sums. */
const SAME_SCORE = 1e-9;

/**
 * Score a station's records against the fit it already has, without fitting
 * again: the held-out year is read as the fit read it and the fit's constants
 * are scored beside the records', as `fitStation` does. Throws where the
 * year no longer scores the fit as its row says, since the scores would then
 * be of other values than the fit's. Throws `Busy` while the station's year
 * files are being written.
 */
export async function scoreReferences(
  station: StoredStation,
  fit: Fit,
  constants: HarmonicConstituent[],
  context: FitContext,
): Promise<ReferenceScore[]> {
  const references = context.references ?? [];
  if (fit.version === null || fit.held_out === null || !references.length) return [];
  const samples = await readSeries(station, year(fit.held_out), "final", {
    ...context,
    inputs: emptyInputs(),
  });
  const { fit: score, others } = scoreHeldOut(
    samples,
    constants,
    othersOf(references, fit.held_out),
  );
  const stored = fit.held_out_rms_m;
  // A score that couldn't be computed is null in the row, and can't be computed now either.
  const same =
    stored === null
      ? !Number.isFinite(score.rms)
      : Math.abs(score.rms - stored) <= SAME_SCORE * Math.max(stored, 1e-3);
  if (score.hours !== fit.held_out_hours || !same)
    throw new Error(
      `${station.id}: ${fit.held_out} scores the fit ${score.rms} m over ${score.hours} hours, and its row says ${stored} m over ${fit.held_out_hours}`,
    );
  return referenceRows(
    { id: station.id, version: fit.version, fitted: fit.fitted, held_out: fit.held_out },
    references,
    others,
    context.now,
  );
}
