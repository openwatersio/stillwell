/**
 * Zero steps: a gauge whose zero moves partway through a datum epoch, so
 * levels on two zeros sit under one datum label. Two rules find them, as the
 * fault-scan benchmark defines and measures them
 * (docs/qc/fault-scan-benchmark.md): `level_across_gap` (R13) and
 * `datum_jump` (R7a). With R7a at 0.5 m on every record, the benchmark found
 * all 11 of the zero steps it scored between them; here R7a is 0.75 m away
 * from a tide, as the benchmark recommends, where it found 7 of the 11 alone.
 * Each reads a station epoch's days, the daily median and mean of the values
 * QC passes, which the Monthly `steps` command keeps in `<source>/days.parquet`
 * (src/store/days.ts), so neither reads a level file. Neither changes a value:
 * a finding is for review, and an erratum or a datum epoch that starts or ends
 * at the step settles it (`settled`).
 */
import type { Erratum } from "./errata.ts";
import type { Epoch } from "./schema.ts";
import { median } from "./stats.ts";

export const DAY_MS = 86_400_000;

/** One UTC day of a station epoch's values that QC passes. */
export interface Day {
  /** Days since 1970-01-01. */
  day: number;
  /** The median of the day's values. */
  median: number;
  /** The mean of the day's values, or null where they span under 12 hours. */
  mean: number | null;
}

export const RULES = ["level_across_gap", "datum_jump"] as const;
export type StepRule = (typeof RULES)[number];

/** A zero step one rule found in a station epoch. */
export interface Step {
  rule: StepRule;
  /** The first UTC day on the new level, as days since 1970-01-01. */
  day: number;
  /** For `level_across_gap`, the last day before the gap; for `datum_jump`, the day before `day`. */
  before: number;
  /** The level after less the level before, in meters: the medians of the 30 days either side. */
  step_m: number;
  /** The rule's threshold, in meters. */
  threshold_m: number;
}

/** A break in a station epoch's days longer than this, in days, is a gap (R13). */
export const GAP_DAYS = 2;
/** Each side of a step is read over up to this many days (R7a and R13). */
export const SIDE_DAYS = 30;
/** A side of a gap needs at least this many days (R13). */
const SIDE_MIN = 5;
/** A move across a gap of more than this is a finding (R13). */
export const GAP_STEP_M = 0.5;
/** A datum jump of more than this is a finding at a station whose levels carry a tide (R7a). */
export const JUMP_TIDAL_M = 0.5;
/** A datum jump of more than this is a finding at a river or still water, where 0.5 m flags 19% of years (R7a). */
export const JUMP_M = 0.75;
/** The days at each end of a station epoch where a datum jump isn't looked for (R7a). */
const EDGE_DAYS = 5;

/**
 * How far either side of an erratum's span or an epoch's start a finding is
 * still settled by it, in days: the run the rule flags, the 60 days after a
 * gap for R13 and the 30-day windows for R7a, so a step at the edge of what
 * an erratum or epoch already covers doesn't come back.
 */
export const SETTLE_DAYS: Record<StepRule, number> = {
  level_across_gap: 60,
  datum_jump: SIDE_DAYS,
};

/**
 * R13, level across a gap: at each break of more than `GAP_DAYS` in the daily
 * medians, the median of up to `SIDE_DAYS` days after against up to as many
 * before; a move of more than `GAP_STEP_M` is a step. Either side may be the
 * wrong one. Each side stops at the next gap, so a step is found at the gap
 * it crosses and only there, where the benchmark's windows ran across later
 * gaps and flagged the 60 days after each. A run of fewer than 5 days between
 * two gaps, too short to be a side, is left out, so the gaps either side of
 * it are one. `days` are in order.
 */
export function levelAcrossGap(all: readonly Day[]): Step[] {
  // The runs between gaps.
  const runs: Day[][] = [];
  for (const d of all) {
    const run = runs.at(-1);
    if (run && d.day - run.at(-1)!.day <= GAP_DAYS) run.push(d);
    else runs.push([d]);
  }
  const sides = runs.filter((r) => r.length >= SIDE_MIN);
  const found: Step[] = [];
  for (let k = 1; k < sides.length; k++) {
    const [left, right] = [sides[k - 1]!, sides[k]!];
    const before = left.slice(-SIDE_DAYS).map((d) => d.median);
    const after = right.slice(0, SIDE_DAYS).map((d) => d.median);
    const step = median(after) - median(before);
    if (Math.abs(step) <= GAP_STEP_M) continue;
    found.push({
      rule: "level_across_gap",
      day: right[0]!.day,
      before: left.at(-1)!.day,
      step_m: step,
      threshold_m: GAP_STEP_M,
    });
  }
  return found;
}

/**
 * R7a, datum jumps: GESLA's `datumJumps` (src/sources/gesla/index.ts) with
 * threshold `threshold`, on the daily means of days whose values span 12
 * hours. A jump is where the median of the next `SIDE_DAYS` means differs from
 * the previous ones' by more than the threshold, at the day with the largest
 * day-to-day step within 3 days, which must be more than half the threshold.
 * The jumps cut the epoch into segments, and every segment whose median is
 * more than the threshold from the longest segment's is off its zero; each
 * jump into or out of such a segment is a step. Jumps within `SIDE_DAYS` of
 * the one before, as a flood's rise and fall cut, are one step, the largest,
 * where the benchmark flagged their segments' values as one run.
 */
export function datumJumps(all: readonly Day[], threshold: number): Step[] {
  const days = all.filter((d): d is Day & { mean: number } => d.mean !== null);
  const signed = (i: number, w: number) =>
    median(days.slice(i, i + w).map((d) => d.mean)) -
    median(days.slice(Math.max(0, i - w), i).map((d) => d.mean));
  const step = (i: number, w: number) => Math.abs(signed(i, w));
  const cuts: number[] = [];
  for (let i = EDGE_DAYS; i + EDGE_DAYS <= days.length; i++) {
    const daily = step(i, 1);
    if (daily <= threshold / 2 || step(i, SIDE_DAYS) <= threshold) continue;
    let peak = true;
    for (let j = Math.max(1, i - 3); j <= Math.min(days.length - 1, i + 3) && peak; j++)
      if (j !== i && step(j, 1) > daily) peak = false;
    if (peak) cuts.push(i);
  }
  if (!cuts.length) return [];
  const bounds = [0, ...cuts, days.length];
  const segments = bounds.slice(1).map((end, k) => {
    const start = bounds[k]!;
    return { days: end - start, median: median(days.slice(start, end).map((d) => d.mean)) };
  });
  const main = segments.reduce((a, b) => (b.days > a.days ? b : a));
  const off = segments.map((s) => Math.abs(s.median - main.median) > threshold);
  // Cut k lies between segments k and k + 1.
  const steps = cuts.filter((_, k) => off[k] || off[k + 1]);
  const runs: number[][] = [];
  for (const i of steps) {
    const run = runs.at(-1);
    if (run && days[i]!.day - days[run.at(-1)!]!.day <= SIDE_DAYS) run.push(i);
    else runs.push([i]);
  }
  return runs.map((run) => {
    const i = run.reduce((a, b) => (step(b, SIDE_DAYS) > step(a, SIDE_DAYS) ? b : a));
    return {
      rule: "datum_jump" as const,
      day: days[i]!.day,
      before: days[i - 1]!.day,
      step_m: signed(i, SIDE_DAYS),
      threshold_m: threshold,
    };
  });
}

/** R7a's threshold for a station, by whether its levels carry a tide; unknown counts as not. */
export const jumpThreshold = (tidal: boolean | null): number =>
  tidal === true ? JUMP_TIDAL_M : JUMP_M;

/** Both rules on a station epoch's days, in order of `day`. */
export function zeroSteps(days: readonly Day[], tidal: boolean | null): Step[] {
  return [...levelAcrossGap(days), ...datumJumps(days, jumpThreshold(tidal))].sort(
    (a, b) => a.day - b.day || a.rule.localeCompare(b.rule),
  );
}

/** What settles a finding: the erratum or the datum epoch that starts or ends at it. */
export type Settled = { erratum: string } | { epoch: number };

/**
 * What settles a step at `station`, or null where nothing does: an erratum
 * that names the station, or a datum epoch of it that isn't held or rejected,
 * one of whose ends lies within the rule's `SETTLE_DAYS` of the step, so the
 * step is the move into or out of what the erratum or epoch records. A gap
 * step is at either side of its gap, the day after `before` and `day`; a
 * datum jump at `day`. Each run of an erratum's `days` has ends of its own,
 * and an open end is none. An erratum for every station of a source settles
 * nothing, since its span says nothing of one station's level, nor does one
 * a rule gives stations to, such as for fill values, nor one that's open at
 * both ends; a step inside an erratum's span but far from its ends isn't the
 * move it records. An epoch's own start or end settles a step near it, since
 * a source dates a change of zero only as closely as it records it.
 */
export function settled(
  step: Pick<Step, "rule" | "day" | "before">,
  station: { id: string; epochs: readonly Epoch[] },
  errata: readonly Erratum[],
): Settled | null {
  const reach = SETTLE_DAYS[step.rule] * DAY_MS;
  // A gap step is near an end at either side of its gap, a datum jump at its day.
  const sides = step.rule === "level_across_gap" ? [step.before + 1, step.day] : [step.day];
  const near = (t: string | null) =>
    t !== null && sides.some((d) => Math.abs(Date.parse(t) - d * DAY_MS) <= reach);
  const day = (d: string | null) => (d === null ? null : `${d}T00:00:00Z`);
  for (const e of errata) {
    // An erratum a rule gives stations to, such as for fill values, isn't about one station's zero.
    if (e.rule || !e.stations?.includes(station.id)) continue;
    const runs: [string | null, string | null][] = e.days ?? [[e.since, e.until]];
    if (runs.some(([since, until]) => near(day(since)) || near(day(until))))
      return { erratum: e.id };
  }
  for (const epoch of station.epochs) {
    if (epoch.state === "held" || epoch.state === "rejected") continue;
    if (near(epoch.since) || near(epoch.until)) return { epoch: epoch.id };
  }
  return null;
}
