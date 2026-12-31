import {
  createTidePredictor,
  fit as engineFit,
  selectConstituents,
  type FitOptions,
  type FittedConstituent,
} from "@slackwater/engine";
import type { Sample } from "../types.ts";
import { CANDIDATES, type Candidate } from "./candidates.ts";
import { inferred, LINES, named } from "./names.ts";
import {
  harmonicSamples,
  NODE_CORRECTIONS,
  SEASONAL,
  yearlyScatter,
  type YearlyScatter,
} from "./scores.ts";
import { Unfit } from "./series.ts";

const DAY_MS = 86_400_000;
/** The shortest window a fit takes: under half a year the record can't separate P1 from K1 or K2 from S2. */
export const MIN_FIT_DAYS = 183;
/**
 * How many standard errors of the yearly mean Sa's or Ssa's amplitude must
 * reach to be kept. Weather, steric change and river flow set their size, not
 * the record's resolution, so the test is whether the mean over the years is
 * significant (Parker 2007, §3.7.2), near the 95% level.
 */
export const SEASONAL_SIGNIFICANCE = 2;
/**
 * The least signal-to-noise ratio a constituent is kept at. Selection's ratio
 * is a line's amplitude squared over the variance of its amplitude, which for
 * a line with nothing in it exceeds 2 in 37% of fits of white noise, and the
 * residual's noise runs above the estimate near the large lines. Of lines
 * fitted where no tide is expected, 2 kept 43 to 58%, 7.7 (t_tide's cut on
 * this ratio) 8 to 17%, and 12 3 to 10%, at no cost to predictions of later
 * years (docs/fits.md).
 */
export const MIN_SNR = 12;
/**
 * The largest correlation selection leaves between two constituents'
 * coefficients at the record's own sample times, which the Rayleigh test, on
 * the record's span, can't see past a gap. It is Stillwell's own choice, from
 * the comparison of limits in docs/fits.md, and not a limit on quality: robust
 * weights and the seasonal lines join after selection, so a fit can end over it.
 * Its row publishes what it ends with and names the pair. A fit that ends over
 * it and drops a seasonal line is solved again without that line.
 */
export const MAX_PAIR_CORRELATION = 0.8;
/**
 * The most each fit keeps of its design rows between passes, in bytes: all of
 * a short record's, and most of a 19-year record's under the rule, so the
 * engine doesn't build them again on each pass. The rows are held outside the
 * heap, so a worker's memory counts them on their own
 * (`workers.ts`); docs/contributing/ingest.md has the measured times and peak.
 */
export const ROW_CACHE_BYTES = 512 * 2 ** 20;
/** What the fit of the kept constituents, and each year's fit, is run with. */
export const FIT_OPTIONS: FitOptions = {
  robust: true,
  nodeCorrections: NODE_CORRECTIONS,
  rowCacheBytes: ROW_CACHE_BYTES,
};

/** What selection decided for one candidate of a fit. */
export interface Verdict {
  name: string;
  kept: boolean;
  /** Why it wasn't kept, as a candidate row's `reason`. */
  reason: string | null;
  /** The constituent a `rayleigh` or `correlation` candidate couldn't be separated from. */
  conflict: string | null;
  /** The signal-to-noise ratio selection measured in its plain fit; null for Sa and Ssa, which selection leaves out. */
  snr: number | null;
}

/** A fit of given samples: the kept constants with their intervals, and every candidate's verdict. */
export interface WindowFit {
  /** Values fitted: one for each hour that has one within half an hour. */
  hours: number;
  /** The mean level of the constants kept: Sa's or Ssa's average over the record is in it where they were dropped. */
  z0: number;
  rms: number;
  /** What the solve the constants come from estimated: the mean level, and two coefficients a constituent. */
  parameters: number;
  constituents: FittedConstituent[];
  /** Every constituent the fit held, kept or not: `constituents` and Sa or Ssa where their yearly spread dropped them. */
  fitted: FittedConstituent[];
  /** A verdict for every line the fit publishes, in their order: `LINES`, or the list a caller gave. */
  verdicts: Verdict[];
  /** The constituents held at what M2 and N2 imply, which are among `constituents` and `fitted`. */
  inferred: string[];
  /** The fits of each calendar year by itself: the scatter of the major constituents and the spread of Sa and Ssa. */
  yearly: YearlyScatter;
  /**
   * The engine's diagnostics of the solve the constants come from. It holds none of the inferred
   * constituents, and a dropped Sa or Ssa unless the rest were fitted again without it.
   */
  conditionNumber: number;
  maxCoefficientCorrelation: {
    correlation: number;
    constituents: [string, string];
  } | null;
}

/** Whether `samples` are too few to fit: the span and the count both, so a few values far apart aren't a record. */
export function tooShort(samples: readonly Sample[]): boolean {
  const days = samples.length ? (samples.at(-1)!.time - samples[0]!.time) / DAY_MS : 0;
  return days < MIN_FIT_DAYS || samples.length < (MIN_FIT_DAYS * 24) / 2;
}

/**
 * The candidates as the engine's selection takes them: each name with its
 * Rayleigh comparison. A comparison the sampling can't resolve is never in
 * the fit, and the engine would test against it all the same, so a candidate
 * whose comparison is at or above the Nyquist frequency of the median step
 * between `times` goes without one, and is tested against every candidate
 * kept before it.
 */
export function comparable(
  candidates: readonly Candidate[],
  times: readonly number[],
): { name: string; comparison?: string }[] {
  const steps = times
    .slice(1)
    .map((time, i) => time - times[i]!)
    .filter((step) => step > 0)
    .sort((a, b) => a - b);
  const middle = steps.length >> 1;
  const median =
    steps.length % 2 ? steps[middle]! : (steps[middle - 1]! + steps[middle]!) / 2 || Infinity;
  // Degrees an hour: half a cycle a step.
  const nyquist = (180 * 3_600_000) / median;
  const speed = new Map(LINES.map((c) => [c.name, c.speed]));
  return candidates.map(({ name, comparison }) => ({
    name,
    comparison: comparison && speed.get(comparison)! < nyquist ? comparison : undefined,
  }));
}

/** What a caller may fix of a fit, where it isn't the store's own. */
export interface FitChoices {
  /**
   * The candidates to start from, in order, in place of the catalog's lines
   * under the naming rules. They are fitted as given: no line is renamed or
   * inferred. Each is tested against its comparison, and one without a
   * comparison against every candidate kept before it.
   */
  list?: readonly Candidate[];
  /** The least ratio a constituent is kept at, in place of `MIN_SNR`. */
  minSnr?: number;
}

/**
 * Fit `samples`, a station's levels sorted by time, one for each hour as `readSeries` reads them: every line of
 * the catalog the record separates, under the naming rules (`named`), the
 * Rayleigh, correlation and SNR selection in a plain fit, robust weights for
 * the constituents kept, and Sa and Ssa judged by their yearly spread, with a
 * second fit where one is dropped that the record can't separate. A record
 * too short to tell 2N2 from 2MK2 has L2 and 2N2 taken from its M2 and N2 and
 * their levels removed before the rest is fitted.
 * It is the fit `fitStation` makes of the 19 years before its held-out year,
 * and fits whatever window a caller read, such as the years an agency
 * analyzed, so the two are one method. The samples needn't be contiguous.
 * The verdicts are in the order of `LINES`, or of the list a caller gave.
 * Throws `Unfit` for a record too short to fit.
 */
export function fitSamples(samples: readonly Sample[], choices: FitChoices = {}): WindowFit {
  if (tooShort(samples)) throw new Unfit(`under ${MIN_FIT_DAYS} days of values`);
  const minSnr = choices.minSnr ?? MIN_SNR;
  const spanHours = (samples.at(-1)!.time - samples[0]!.time) / 3_600_000;
  const rules = choices.list ? undefined : named(spanHours);
  const published = choices.list ?? LINES;
  const times = samples.map((s) => s.time);

  // Sa and Ssa leave the selection and are judged by their yearly spread. Selection tests each
  // candidate in a plain fit; the robust weights enter with the fit of those it keeps.
  const seasonal: readonly string[] = SEASONAL;
  const select = (list: readonly Candidate[], from: readonly Sample[]) =>
    selectConstituents(harmonicSamples(from), {
      candidates: comparable(
        list.filter((c) => !seasonal.includes(c.name)),
        times,
      ),
      nodeCorrections: NODE_CORRECTIONS,
      minSnr,
      maxCoefficientCorrelation: MAX_PAIR_CORRELATION,
      rowCacheBytes: ROW_CACHE_BYTES,
    });

  // The inferred lines come from the standard candidates' own M2 and N2, and their levels leave
  // the record before the rest is fitted. A record that keeps no M2 or N2 has none to infer from.
  let held: { name: string; amplitude: number; phase: number }[] = [];
  let work = samples;
  if (rules?.inferred.length) {
    const first = select(CANDIDATES, samples).fit.constituents;
    const [m2, n2] = ["M2", "N2"].map((name) => first.find((c) => c.name === name));
    if (m2 && n2) {
      held = rules.inferred.map((name) => ({ name, ...inferred(name, m2, n2) }));
      const predictor = createTidePredictor(held, {
        offset: false,
        nodeCorrections: NODE_CORRECTIONS,
      });
      work = samples.map((s) => ({
        ...s,
        level: s.level - predictor.getWaterLevelAtTime({ time: new Date(s.time) }).level,
      }));
    }
  }

  // A line the record can't separate from Sa or Ssa would stand in for it once they join the fit.
  const speeds = new Map(LINES.map((c) => [c.name, c.speed]));
  const besideSeasonal = (c: Candidate) =>
    seasonal.find(
      (name) => name !== c.name && (Math.abs(c.speed - speeds.get(name)!) * spanHours) / 360 < 1,
    );
  const offered = rules?.candidates ?? published;
  const crowded = new Map(
    offered.flatMap((c) => {
      const beside = seasonal.includes(c.name) ? undefined : besideSeasonal(c);
      return beside ? [[c.name, beside] as const] : [];
    }),
  );
  const { selection } = select(
    offered.filter((c) => !crowded.has(c.name)),
    work,
  );
  const chosen = selection.filter((s) => s.kept).map((s) => s.name);
  const solve = (list: readonly string[]) =>
    engineFit(harmonicSamples(work), [...list], {
      ...FIT_OPTIONS,
      confidence: true,
      dropDependent: true,
    });
  const fitted = solve([...chosen, ...SEASONAL]);
  // Largest first, so a pair a year can't separate keeps its larger member.
  const yearly = yearlyScatter(
    work,
    [...fitted.constituents]
      .filter((c) => !seasonal.includes(c.name))
      .sort((a, b) => b.amplitude - a.amplitude)
      .map((c) => c.name),
    { ...FIT_OPTIONS, seasonal: true },
  );
  const seasonalKept = (name: string, amplitude: number) => {
    const spread = yearly.seasonal?.[name];
    return !!spread && amplitude >= SEASONAL_SIGNIFICANCE * spread.se;
  };
  // Where the record samples too few months to separate Sa from Ssa, the two, the mean level and
  // the slow lines beside them can be meters high and cancel, so the rest make no sense once one
  // is dropped: they are fitted again without it, and the other is judged again. Elsewhere the
  // constants stand, and that isn't worth a second fit of a long record.
  let solved = fitted;
  const dropped: FittedConstituent[] = [];
  let left: FittedConstituent[];
  for (;;) {
    left = solved.constituents.filter(
      (c) => seasonal.includes(c.name) && !seasonalKept(c.name, c.amplitude),
    );
    dropped.push(...left);
    const staying = solved.constituents.filter((c) => !left.includes(c)).map((c) => c.name);
    const correlation = solved.maxCoefficientCorrelation?.correlation ?? 0;
    if (!left.length || !staying.length || correlation <= MAX_PAIR_CORRELATION) break;
    solved = solve(staying);
  }
  let z0 = solved.offset;
  // A term dropped from the last solve leaves its average over the record in the mean level.
  if (left.length) {
    const predictor = createTidePredictor(left, {
      offset: false,
      nodeCorrections: NODE_CORRECTIONS,
    });
    const sum = work.reduce(
      (total, s) => total + predictor.getWaterLevelAtTime({ time: new Date(s.time) }).level,
      0,
    );
    z0 += sum / work.length;
  }
  const kept = [...solved.constituents.filter((c) => !left.includes(c)), ...held];
  // Constants that aren't numbers predict nothing, and would read as missing in a file.
  if (kept.some((c) => !Number.isFinite(c.amplitude) || !Number.isFinite(c.phase)))
    throw new Error("the fit gave a constant that isn't a number");

  const verdicts = new Map(selection.map((s) => [s.name, s]));
  const names = new Set(kept.map((c) => c.name));
  const fittedNames = new Set(fitted.constituents.map((c) => c.name));
  const inferredNames = new Set(held.map((c) => c.name));
  // A short record with no M2 or N2 infers nothing. Its L2 stands as 2MN2, the same line, and its
  // 2N2 as 2MK2, a line beside it the record can't separate it from.
  const uninferred = !!rules?.inferred.length && !held.length;
  const replaced = (name: string) =>
    rules?.renamed.get(name) ?? (uninferred && name === "L2" ? "2MN2" : undefined);
  const none = { conflict: null, snr: null };
  return {
    hours: samples.length,
    z0,
    rms: solved.rms,
    parameters: 1 + 2 * solved.constituents.length,
    constituents: kept,
    fitted: [...kept, ...dropped],
    yearly,
    inferred: [...inferredNames],
    conditionNumber: solved.conditionNumber,
    maxCoefficientCorrelation: solved.maxCoefficientCorrelation ?? null,
    verdicts: published.map(({ name }): Verdict => {
      if (inferredNames.has(name)) return { name, kept: true, reason: null, ...none };
      const other = replaced(name);
      if (other !== undefined)
        return { name, kept: false, reason: "named", conflict: other, snr: null };
      const beside = uninferred && name === "2N2" ? "2MK2" : crowded.get(name);
      if (beside !== undefined)
        return { name, kept: false, reason: "rayleigh", conflict: beside, snr: null };
      const verdict = verdicts.get(name);
      const isKept = names.has(name);
      return {
        name,
        kept: isKept,
        reason: isKept
          ? null
          : seasonal.includes(name)
            ? fittedNames.has(name)
              ? "seasonal"
              : "rankDeficient"
            : (verdict?.reason ?? "rankDeficient"),
        conflict: verdict?.conflict ?? null,
        snr: verdict?.snr ?? null,
      };
    }),
  };
}
