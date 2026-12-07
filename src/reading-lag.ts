/**
 * The per-reading clock test behind `matches`: for a pair whose hourly levels
 * agree only once one's times move by whole hours (`shiftedByData`), month by
 * month and slot by slot of the hour, the lag at which most of the two
 * records' own readings hold the same value, the share equal there, and the
 * share equal at the same times. A relay that passes another agency's readings
 * on at other times than the agency gives them holds most of the same values
 * at one lag in each slot, while two gauges a river's travel time apart hold
 * few equal readings at any lag but where the water is still, which shows as
 * many equal at the same times too. `confirmsMonth` in `src/matches.ts` judges
 * each month.
 *
 * A relay can give each slot of its hour a lag of its own: one that keeps a
 * gauge's :30 and :45 readings of each hour and stamps them :30 and :00 two
 * hours early is 120 minutes off at :30 and 105 at :00, so one lag for the
 * month finds about half its readings equal.
 */

const MINUTE_MS = 60_000;
/** The furthest lag tried either way, in minutes. */
export const MAX_LAG_MIN = 180;
/** Meters: two readings this close, once the lag's median difference is removed, hold the same value. */
export const EQUAL_M = 0.002;
/** Readings both records hold at a lag, in a month's slot, for it to count. */
export const MIN_READINGS = 200;
/**
 * At most this many of a month's readings choose its lag, spread evenly over it, so a
 * 1-minute record isn't compared whole at every lag; the shares at the lag chosen and at
 * the same times are taken from every reading.
 */
export const SAMPLE = 2000;
/**
 * Minutes: the finest step of `a` whose hour is split in slots, each with a lag of its own;
 * a finer record's hour is one slot.
 */
export const MIN_SLOT_MIN = 15;

/** A record's readings in time order: times in epoch milliseconds, levels in meters. */
export interface Readings {
  times: Float64Array;
  levels: Float64Array;
}

/** A slot of the hour and its lag. */
export interface SlotLag {
  /** The slot's first minute of the hour in `a`'s times; 0 where the hour is one slot. */
  slot_min: number;
  /** The lag, in minutes to add to `b`'s times, at which the most of the slot's readings are equal. */
  lag_min: number;
}

/** One month's result. */
export interface MonthLag {
  /** The month of the compared record's readings (`readingLag`), as UTC year × 12 + month (0 for January). */
  month: number;
  /** Each slot's lag, by slot, for the slots with `MIN_READINGS` readings shared at some lag. */
  lags: SlotLag[];
  /** The share of the compared record's readings in those slots (`readingLag`) equal to the other's at their slot's lag. */
  share: number;
  /** The share of the month's readings equal at the same times; null under `MIN_READINGS` shared there. */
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

/**
 * The minutes each slot of the hour spans for a record read every `step`
 * minutes: `step` where it's at least `MIN_SLOT_MIN` and divides the hour, so
 * each of its readings in an hour has a slot of its own; otherwise 60, one slot.
 */
export function slotMinutes(step: number): number {
  return step >= MIN_SLOT_MIN && step < 60 && 60 % step === 0 ? step : 60;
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
 * Of every `stride`th of `a`'s readings at `at`, indexes in time order, how
 * many `b` holds at the same time less `lag` minutes, and how many of those
 * it equals.
 */
function equalAt(
  a: Readings,
  at: ArrayLike<number>,
  b: Readings,
  lag: number,
  stride: number,
): { equal: number; n: number } {
  if (!at.length) return { equal: 0, n: 0 };
  const d: number[] = [];
  // Both in time order, so one pass finds every match.
  let j = lowerBound(b.times, a.times[at[0]!]! - lag * MINUTE_MS);
  for (let k = 0; k < at.length; k += stride) {
    const i = at[k]!;
    const t = a.times[i]! - lag * MINUTE_MS;
    while (j < b.times.length && b.times[j]! < t) j++;
    if (j < b.times.length && b.times[j] === t) d.push(a.levels[i]! - b.levels[j]!);
  }
  if (!d.length) return { equal: 0, n: 0 };
  // The median difference is a datum offset, which says nothing about a clock.
  d.sort((x, y) => x - y);
  const median = d[d.length >> 1]!;
  let equal = 0;
  for (const x of d) if (Math.abs(x - median) <= EQUAL_M) equal++;
  return { equal, n: d.length };
}

/**
 * The lag of `a`'s readings at `at`, in steps of `step` minutes up to
 * `MAX_LAG_MIN` either way, chosen on at most `SAMPLE` of them, with how many
 * `b` holds there and how many of those are equal; null where no lag shares
 * `MIN_READINGS` readings. A tie goes to the lag nearer zero, and between a
 * lag and its opposite to the negative one.
 */
function bestLag(a: Readings, at: ArrayLike<number>, b: Readings, step: number) {
  const stride = Math.max(1, Math.floor(at.length / SAMPLE));
  const sampled: { lag: number; share: number }[] = [];
  for (let n = 0; n * step <= MAX_LAG_MIN; n++)
    for (const lag of n ? [-n * step, n * step] : [0]) {
      const { equal, n: shared } = equalAt(a, at, b, lag, stride);
      if (shared && shared * stride >= MIN_READINGS) sampled.push({ lag, share: equal / shared });
    }
  // The sample only estimates how many readings a lag shares, so the best lag on it can fall
  // short on every reading, as where a record's gaps keep step with the sample. The next best is
  // tried then. The sort keeps the order of equal shares.
  sampled.sort((x, y) => y.share - x.share);
  for (const { lag } of sampled) {
    const found = equalAt(a, at, b, lag, 1);
    if (found.n >= MIN_READINGS) return { lag, ...found };
  }
  return null;
}

/**
 * One month's lag in each slot of `slot` minutes, from `a`'s readings `from`
 * to before `to`, and the shares; null where no slot has a lag.
 */
function monthLag(
  a: Readings,
  [from, to]: [number, number],
  b: Readings,
  step: number,
  slot: number,
): Omit<MonthLag, "month"> | null {
  const all = Int32Array.from({ length: to - from }, (_, k) => from + k);
  const slots = new Map<number, number[]>();
  if (slot < 60)
    for (let i = from; i < to; i++) {
      const s = Math.floor(new Date(a.times[i]!).getUTCMinutes() / slot) * slot;
      const at = slots.get(s);
      if (at) at.push(i);
      else slots.set(s, [i]);
    }
  const each: [number, ArrayLike<number>][] =
    slot < 60 ? [...slots].sort((x, y) => x[0] - y[0]) : [[0, all]];
  const lags: SlotLag[] = [];
  let [equal, shared] = [0, 0];
  for (const [slot_min, at] of each) {
    const best = bestLag(a, at, b, step);
    if (!best) continue;
    lags.push({ slot_min, lag_min: best.lag });
    equal += best.equal;
    shared += best.n;
  }
  if (!lags.length) return null;
  // With one slot and no lag, the same times are what was just measured.
  const zero =
    lags.length === 1 && each.length === 1 && lags[0]!.lag_min === 0
      ? { equal, n: shared }
      : equalAt(a, all, b, 0, 1);
  return {
    lags,
    share: equal / shared,
    share_zero: zero.n < MIN_READINGS ? null : zero.equal / zero.n,
  };
}

/** `monthLag` for each of `a`'s months, in order, leaving out a month without one. */
function byMonth(a: Readings, b: Readings, step: number, slot: number): MonthLag[] {
  const out: MonthLag[] = [];
  for (let from = 0; from < a.times.length;) {
    const d = new Date(a.times[from]!);
    const month = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const to = lowerBound(a.times, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const m = monthLag(a, [from, to], b, step, slot);
    if (m) out.push({ month, ...m });
    from = to;
  }
  return out;
}

/**
 * Month by month, and slot by slot of the hour, the lag in steps of the finer
 * record's own sampling step at which the most of the two records' readings
 * are equal, reading `b` at exactly each of `a`'s times less the lag, so a
 * positive lag is a late clock in `a`, as `lag_h` is in `matches.parquet`.
 * The slots are those of the coarser record (`slotMinutes` of its step), and
 * its readings and months are the ones compared: `a`'s, unless `b` is read
 * less often and its hour has slots, when each slot is given back by the
 * minute of `a`'s times its readings equal, so a relay that is `b` reads as one
 * that is `a`. A slot without `MIN_READINGS` shared at any lag is left out of
 * its month, and a month without a slot left is left out.
 */
export function readingLag(a: Readings, b: Readings): MonthLag[] {
  if (!a.times.length || !b.times.length) return [];
  const [stepA, stepB] = [stepOf(a.times), stepOf(b.times)];
  const step = Math.min(stepA, stepB);
  if (stepB > stepA && slotMinutes(stepB) < 60)
    // b's reading at minute s equals a's at s less its lag, so `a`'s lag is the opposite.
    return byMonth(b, a, step, slotMinutes(stepB)).map((m) => ({
      ...m,
      lags: m.lags
        .map((l) => ({
          slot_min: (((l.slot_min - l.lag_min) % 60) + 60) % 60,
          lag_min: -l.lag_min,
        }))
        .sort((x, y) => x.slot_min - y.slot_min),
    }));
  return byMonth(a, b, step, slotMinutes(stepA));
}
