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
 * The largest coefficient correlation allowed between a candidate and the
 * line it is tested against. Foreman, Cherniawsky and Ballantyne (2009)
 * accepted correlations around 0.2 in their irregular analyses and rejected
 * a pair at 0.82. This is Stillwell's selection limit, not a consumer quality
 * limit: a fit row publishes the correlation it ends with.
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

/** Refuse an estimated basis whose strongest coefficient pair exceeds the selection limit. */
export function checkBasisCorrelation(
  worst: { correlation: number; constituents: [string, string] } | null | undefined,
): void {
  if (worst && worst.correlation > MAX_PAIR_CORRELATION)
    throw new Unfit(
      `final basis coefficient correlation ${worst.correlation} between ${worst.constituents.join(" and ")} exceeds ${MAX_PAIR_CORRELATION}`,
    );
}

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
  z0: number;
  rms: number;
  constituents: FittedConstituent[];
  /** Every constituent the fit held, kept or not: `constituents` and Sa or Ssa where their yearly spread dropped them. */
  fitted: FittedConstituent[];
  /** A verdict for every line the fit publishes, in their order: `LINES`, or the list a caller gave. */
  verdicts: Verdict[];
  /** The constituents held at what M2 and N2 imply, which are among `constituents` and `fitted`. */
  inferred: string[];
  /** The fits of each calendar year by itself: the scatter of the major constituents and the spread of Sa and Ssa. */
  yearly: YearlyScatter;
  /** Exact engine diagnostics for the final estimated coefficients, Sa and Ssa included where kept; inferred constants add no coefficients. */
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
 * Rayleigh and SNR selection in a plain fit, robust weights for the
 * constituents kept, and Sa and Ssa judged by their yearly spread. A record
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
  const fitted = engineFit(harmonicSamples(work), [...chosen, ...SEASONAL], {
    ...FIT_OPTIONS,
    confidence: true,
    dropDependent: true,
  });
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
  const retained = [
    ...fitted.constituents.filter(
      (c) => !seasonal.includes(c.name) || seasonalKept(c.name, c.amplitude),
    ),
    ...held,
  ];
  // Selection does not see Sa or Ssa. Refit the retained estimated basis so
  // its constants, offset, residual and diagnostics all describe one robust
  // solve, and refuse one that reintroduces a strongly correlated pair.
  // Inferred constants are fixed from M2 and N2 rather than estimated
  // coefficients; adding their design columns here would measure a fit the
  // method did not perform and make their deliberately close residual lines
  // look dependent.
  const inferredSet = new Set(held.map((c) => c.name));
  const estimated = retained.filter((c) => !inferredSet.has(c.name)).map((c) => c.name);
  const finalFit = engineFit(harmonicSamples(work), estimated, {
    ...FIT_OPTIONS,
    confidence: true,
    dropDependent: true,
  });
  if (
    finalFit.constituents.length !== estimated.length ||
    finalFit.constituents.some((c) => !estimated.includes(c.name))
  )
    throw new Unfit("the final basis is rank deficient");
  const kept = [...finalFit.constituents, ...held];
  // Constants that aren't numbers predict nothing, and would read as missing in a file.
  if (kept.some((c) => !Number.isFinite(c.amplitude) || !Number.isFinite(c.phase)))
    throw new Error("the fit gave a constant that isn't a number");
  const worst = finalFit.maxCoefficientCorrelation;
  checkBasisCorrelation(worst);

  const verdicts = new Map(selection.map((s) => [s.name, s]));
  const names = new Set(kept.map((c) => c.name));
  const fittedNames = new Set(fitted.constituents.map((c) => c.name));
  const inferredNames = inferredSet;
  // A short record with no M2 or N2 infers nothing. Its L2 stands as 2MN2, the same line, and its
  // 2N2 as 2MK2, a line beside it the record can't separate it from.
  const uninferred = !!rules?.inferred.length && !held.length;
  const replaced = (name: string) =>
    rules?.renamed.get(name) ?? (uninferred && name === "L2" ? "2MN2" : undefined);
  const none = { conflict: null, snr: null };
  return {
    hours: samples.length,
    z0: finalFit.offset,
    rms: finalFit.rms,
    constituents: kept,
    fitted: [...fitted.constituents, ...held],
    yearly,
    inferred: [...inferredNames],
    conditionNumber: finalFit.conditionNumber,
    maxCoefficientCorrelation: worst ?? null,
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
