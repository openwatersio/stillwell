/**
 * The per-reading clock test behind `matches`: for a pair whose hourly levels
 * agree only once one's times move by whole hours (`shiftedByData`), month by
 * month, the lag at which most of the two records' own readings hold the same
 * value, the share equal there, and the share equal at the same times. A relay
 * that passes another agency's readings on at other times than the agency
 * gives them holds most of the same values at one lag, while two gauges a
 * river's travel time apart hold few equal readings at any lag but where the
 * water is still, which shows as many equal at the same times too.
 * `confirmsMonth` in `src/matches.ts` judges each month.
 */

const MINUTE_MS = 60_000;
/** The furthest lag tried either way, in minutes. */
export const MAX_LAG_MIN = 180;
/** Meters: two readings this close, once the lag's median difference is removed, hold the same value. */
export const EQUAL_M = 0.002;
/** Readings both records hold at a lag, in a month, for it to count. */
export const MIN_READINGS = 200;
/**
 * At most this many of a month's readings choose its lag, spread evenly over it, so a
 * 1-minute record isn't compared whole at every lag; the shares at the lag chosen and at
 * the same times are taken from every reading.
 */
export const SAMPLE = 2000;

/** A record's readings in time order: times in epoch milliseconds, levels in meters. */
export interface Readings {
  times: Float64Array;
  levels: Float64Array;
}

/** One month's result. */
export interface MonthLag {
  /** The month, as UTC year × 12 + month (0 for January). */
  month: number;
  /** The lag, in minutes to add to `b`'s times, at which the most readings are equal. */
  lag_min: number;
  /** The share of `a`'s readings equal to `b`'s at that lag. */
  share: number;
  /** The share equal at the same times; null under `MIN_READINGS` shared there. */
  share_zero: number | null;
}

/** The most common step between consecutive readings, in whole minutes; at least 1. */
export function stepOf(times: Float64Array): number {
  const counts = new Map<number, number>();
  for (let i = 1; i < times.length; i++) {
    const step = Math.round((times[i]! - times[i - 1]!) / MINUTE_MS);
    if (step > 0) counts.set(step, (counts.get(step) ?? 0) + 1);
  }
  const [step] = [...counts].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0] ?? [1];
  return Math.max(1, step);
}

/** The first index of `times` at or after `t`. */
function lowerBound(times: Float64Array, t: number): number {
  let [lo, hi] = [0, times.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The share of every `stride`th of `a`'s readings from `from` to before `to`
 * that `b` holds at the same time less `lag` minutes and equals, and how many
 * it holds there.
 */
function shareAt(
  a: Readings,
  [from, to]: [number, number],
  b: Readings,
  lag: number,
  stride: number,
): { share: number; n: number } {
  const d: number[] = [];
  // Both in time order, so one pass finds every match.
  let j = lowerBound(b.times, a.times[from]! - lag * MINUTE_MS);
  for (let i = from; i < to; i += stride) {
    const t = a.times[i]! - lag * MINUTE_MS;
    while (j < b.times.length && b.times[j]! < t) j++;
    if (j < b.times.length && b.times[j] === t) d.push(a.levels[i]! - b.levels[j]!);
  }
  if (!d.length) return { share: 0, n: 0 };
  // The median difference is a datum offset, which says nothing about a clock.
  d.sort((x, y) => x - y);
  const median = d[d.length >> 1]!;
  let equal = 0;
  for (const x of d) if (Math.abs(x - median) <= EQUAL_M) equal++;
  return { share: equal / d.length, n: d.length };
}

/**
 * One month's lag, in steps of `step` minutes up to `MAX_LAG_MIN` either way,
 * chosen on at most `SAMPLE` of its readings; null where no lag shares
 * `MIN_READINGS` readings. A tie goes to the lag nearer zero, and between a
 * lag and its opposite to the negative one.
 */
function monthLag(a: Readings, span: [number, number], b: Readings, step: number) {
  const stride = Math.max(1, Math.floor((span[1] - span[0]) / SAMPLE));
  const sampled: { lag: number; share: number }[] = [];
  for (let n = 0; n * step <= MAX_LAG_MIN; n++)
    for (const lag of n ? [-n * step, n * step] : [0]) {
      const { share, n: shared } = shareAt(a, span, b, lag, stride);
      if (shared * stride >= MIN_READINGS) sampled.push({ lag, share });
    }
  // The sample only estimates how many readings a lag shares, so the best lag on it can fall
  // short on every reading, as where a record's gaps keep step with the sample. The next best is
  // tried then. The sort keeps the order of equal shares.
  sampled.sort((x, y) => y.share - x.share);
  for (const { lag } of sampled) {
    const at = shareAt(a, span, b, lag, 1);
    if (at.n < MIN_READINGS) continue;
    const zero = lag ? shareAt(a, span, b, 0, 1) : at;
    return {
      lag_min: lag,
      share: at.share,
      share_zero: zero.n < MIN_READINGS ? null : zero.share,
    };
  }
  return null;
}

/**
 * Month by month, by `a`'s months, the lag in steps of the finer record's own
 * sampling step at which the most of the two records' readings are equal,
 * reading `b` at exactly each of `a`'s times less the lag, so a positive lag
 * is a late clock in `a`, as `lag_h` is in `matches.parquet`. A month where
 * no lag shares `MIN_READINGS` readings is left out.
 */
export function readingLag(a: Readings, b: Readings): MonthLag[] {
  if (!a.times.length || !b.times.length) return [];
  const step = Math.min(stepOf(a.times), stepOf(b.times));
  const out: MonthLag[] = [];
  for (let from = 0; from < a.times.length;) {
    const d = new Date(a.times[from]!);
    const month = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const to = lowerBound(a.times, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const m = monthLag(a, [from, to], b, step);
    if (m) out.push({ month, ...m });
    from = to;
  }
  return out;
}
