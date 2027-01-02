/**
 * The per-reading clock test behind `matches`: for a pair whose hourly levels
 * agree only once one's times move by whole hours (`shiftedByData`), or a
 * linked pair of which one copies the other (`linkedCopy`), month by
 * month and slot by slot of the coarser record's hour, the lag at which most
 * of the two records' own readings hold the same value, the share equal there,
 * and the share equal at the same times. A relay that passes another agency's
 * readings on at other times than the agency gives them holds most of the same
 * values at one lag in each slot, while two gauges a river's travel time apart
 * hold few equal readings at any lag but where the water is still, which shows
 * as many equal at the same times too. `confirmsMonth` in `src/matches.ts`
 * judges each month.
 *
 * A relay can give each slot of its hour a lag of its own: one that keeps a
 * gauge's :30 and :45 readings of each hour and stamps them :30 and :00 two
 * hours early is 120 minutes off at :30 and 105 at :00, so one lag for the
 * month finds about half its readings equal.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
/** The furthest lag tried either way, in minutes. */
export const MAX_LAG_MIN = 180;
/** Meters: two readings this close, once the lag's median difference is removed, hold the same value. */
export const EQUAL_M = 0.002;
/** Readings both records hold at a lag, in a month's slot, for it to count, and in a month for its shares. */
export const MIN_READINGS = 200;
/**
 * At most this many of a slot's readings in a month, one from each equal stretch of them, choose
 * the lags compared whole, so a 1-minute record isn't compared whole at every lag. The shares at
 * the lag chosen and at the same times are taken from every reading.
 */
export const SAMPLE = 2000;
/** How many of the lags with the highest shares on the sample are compared on every reading. */
const COMPARED = 3;
const GOLDEN = (1 + Math.sqrt(5)) / 2;
/**
 * The place in its stride of the sample's `o`th reading, as a share of the stride: the fraction of
 * `o`² times the golden ratio, which spreads like random draws but is the same on every run.
 */
const placeOf = (o: number) => {
  const turns = o * o * GOLDEN;
  return turns - Math.floor(turns);
};
/**
 * Minutes: the finest step of the coarser record whose hour is split in slots, each with a lag of
 * its own. A finer record's hour is one slot.
 */
export const MIN_SLOT_MIN = 15;
/** The share of a record's readings a minute of the hour needs to count as one it stamps, so a stray reading adds no lag to try. */
const STAMPED_SHARE = 0.01;

/** A record's readings in time order: times in epoch milliseconds, levels in meters. */
export interface Readings {
  times: Float64Array;
  levels: Float64Array;
}

/** A slot of the coarser record's hour and its lag. */
export interface SlotLag {
  /** The minute of the hour the coarser record stamps the slot's readings at, the most common one in the months that give it its lag. */
  slot_min: number;
  /** The lag, in minutes to add to `b`'s times, at which the most of the slot's readings are equal. */
  lag_min: number;
}

/** A slot of one month, whose lag is null where no lag shares `MIN_READINGS` of its readings. */
export interface MonthSlot {
  /** The minute of the hour the slot's part of the hour begins at, which keeps a slot one across months. */
  bin: number;
  /** The minute the coarser record stamps the most of the slot's readings at that month. */
  slot_min: number;
  /** How many of the slot's readings that month are stamped at `slot_min`. */
  count: number;
  lag_min: number | null;
  /**
   * Of the slot's readings with a counterpart at its lag, the share equal there, so a slot whose
   * readings match at no lag doesn't pass on the others' evidence. Null with `lag_min`.
   */
  share: number | null;
  /**
   * Of the slot's readings with a counterpart both at its lag and at the same time, how many,
   * and the shares equal at each, which the month's shares pool. Null with `lag_min`, or where
   * none has both.
   */
  paired: { n: number; share: number; share_zero: number } | null;
}

/** One month's result. */
export interface MonthLag {
  /** The month of the coarser record's readings, as UTC year × 12 + month (0 for January). */
  month: number;
  /** Each slot the coarser record stamps readings in that month, by slot. */
  lags: MonthSlot[];
  /**
   * Of the coarser record's readings that month that have a counterpart in the other record both
   * at their slot's lag and at the same time, the share equal at their slot's lag. Null where a
   * slot has no lag or under `MIN_READINGS` readings have both, as the month isn't measured.
   */
  share: number | null;
  /** Of the same readings, the share equal at the same times, null with `share`. */
  share_zero: number | null;
}

/** A pair's months, and which of the two is the coarser record, whose slots and minutes they give. */
export interface ReadingLag {
  by: "a" | "b";
  months: MonthLag[];
}

/** Whether a month was measured: every slot has a lag, and enough readings have both counterparts. */
export const measured = (m: MonthLag) => m.share !== null && m.share_zero !== null;

/** The most common step between consecutive readings, in whole minutes, at least 1. */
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
 * each of its readings in an hour has a slot of its own, and otherwise 60, one slot.
 */
export function slotMinutes(step: number): number {
  return step >= MIN_SLOT_MIN && step < 60 && 60 % step === 0 ? step : 60;
}

/** A time's minute of the hour. */
const minuteOf = (t: number) => Math.floor((((t % HOUR_MS) + HOUR_MS) % HOUR_MS) / MINUTE_MS);

/** The minutes of the hour a record stamps, each holding `STAMPED_SHARE` of its readings. */
function stampedMinutes(r: Readings): Set<number> {
  const counts = new Array<number>(60).fill(0);
  for (const t of r.times) counts[minuteOf(t)]!++;
  return new Set(counts.flatMap((n, m) => (n && n >= STAMPED_SHARE * r.times.length ? [m] : [])));
}

/**
 * The lags, in minutes, up to `MAX_LAG_MIN` either way, that move a reading at
 * one of `minutes` onto one the other record stamps at, nearer zero first, and
 * of a lag and its opposite the negative one first.
 */
function lagsFor(minutes: Set<number>, stamped: Set<number>): number[] {
  const out: number[] = [];
  for (let n = 0; n <= MAX_LAG_MIN; n++)
    for (const lag of n ? [-n, n] : [0])
      for (const minute of minutes)
        if (stamped.has((((minute - lag) % 60) + 60) % 60)) {
          out.push(lag);
          break;
        }
  return out;
}

/** The minutes of the hour `r` stamps its readings at `at` at, each holding `STAMPED_SHARE` of them. */
function minutesAt(r: Readings, at: number[]): Set<number> {
  const counts = new Array<number>(60).fill(0);
  for (const i of at) counts[minuteOf(r.times[i]!)]!++;
  return new Set(counts.flatMap((n, m) => (n && n >= STAMPED_SHARE * at.length ? [m] : [])));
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
 * For one in each `stride` of `a`'s readings at `at`, indexes in time order,
 * the difference from `b`'s reading at its time less `lag` minutes, NaN where
 * `b` has none there. Its place in the stride varies (`placeOf`), since one
 * taken every `stride`th finds none of a lag's counterparts where `b`'s gaps
 * recur at the same step.
 */
function diffsAt(
  a: Readings,
  at: ArrayLike<number>,
  b: Readings,
  lag: number,
  stride = 1,
): Float64Array {
  const out = new Float64Array(Math.ceil(at.length / stride)).fill(NaN);
  if (!at.length) return out;
  // Both in time order, so one pass finds every match.
  let j = lowerBound(b.times, a.times[at[0]!]! - lag * MINUTE_MS);
  for (let o = 0; o < out.length; o++) {
    const k = o * stride + Math.floor(placeOf(o) * stride);
    // The last stride can end before its place.
    if (k >= at.length) break;
    const i = at[k]!;
    const t = a.times[i]! - lag * MINUTE_MS;
    while (j < b.times.length && b.times[j]! < t) j++;
    if (j < b.times.length && b.times[j] === t) out[o] = a.levels[i]! - b.levels[j]!;
  }
  return out;
}

/** Of differences, those that aren't NaN: how many, and how many are within `EQUAL_M` of their median. */
function equalOf(d: ArrayLike<number>): { equal: number; n: number } {
  const x = Array.from(d).filter((v) => !Number.isNaN(v));
  if (!x.length) return { equal: 0, n: 0 };
  // The median difference is a datum offset, which says nothing about a clock.
  x.sort((p, q) => p - q);
  const median = x[x.length >> 1]!;
  let equal = 0;
  for (const v of x) if (Math.abs(v - median) <= EQUAL_M) equal++;
  return { equal, n: x.length };
}

/**
 * The lag among `lags` at which the most of `a`'s readings at `at` that `b`
 * holds a counterpart for are equal, of the `COMPARED` best on at most
 * `SAMPLE` of them, or null where none gives `MIN_READINGS` counterparts. A
 * tie goes to the one better on the sample, then to the one first in `lags`.
 * Where `b` holds few counterparts, the sample holds too few to judge by, so
 * it can miss a lag with little over `MIN_READINGS` or choose a worse one.
 */
function bestLag(a: Readings, at: ArrayLike<number>, b: Readings, lags: number[]): number | null {
  const stride = Math.max(1, Math.ceil(at.length / SAMPLE));
  const sampled: { lag: number; share: number }[] = [];
  for (const lag of lags) {
    const { equal, n } = equalOf(diffsAt(a, at, b, lag, stride));
    if (n && n * stride >= MIN_READINGS / 2) sampled.push({ lag, share: equal / n });
  }
  // The sample only estimates a lag's readings and its share, so a lag it gives half the readings
  // a lag needs stays in, and the best few with enough are compared on every reading. The sort
  // keeps the order of equal shares.
  sampled.sort((x, y) => y.share - x.share);
  let best: { lag: number; share: number } | null = null;
  let compared = 0;
  for (const { lag } of sampled) {
    const { equal, n } = equalOf(diffsAt(a, at, b, lag));
    if (n < MIN_READINGS) continue;
    if (!best || equal / n > best.share) best = { lag, share: equal / n };
    if (++compared === COMPARED) break;
  }
  return best && best.lag;
}

/**
 * One month of the coarser record `c`, its readings `from` to before `to`:
 * each slot's lag against `f`, tried at the minutes the slot's readings that
 * month are stamped at, and its own share there, and where every slot has a
 * lag, the shares over the readings with a counterpart both at their slot's
 * lag and at the same time.
 */
function monthLag(
  c: Readings,
  [from, to]: [number, number],
  f: Readings,
  slot: number,
  stamped: Set<number>,
): Omit<MonthLag, "month"> {
  const bins = new Map<number, number[]>();
  for (let i = from; i < to; i++) {
    const bin = slot < 60 ? Math.floor(minuteOf(c.times[i]!) / slot) * slot : 0;
    const at = bins.get(bin);
    if (at) at.push(i);
    else bins.set(bin, [i]);
  }
  const slots = [...bins]
    .map(([bin, at]) => {
      const lag = bestLag(c, at, f, lagsFor(minutesAt(c, at), stamped));
      const own = lag === null ? null : equalOf(diffsAt(c, at, f, lag));
      const counts = new Array<number>(60).fill(0);
      for (const i of at) counts[minuteOf(c.times[i]!)]!++;
      const count = Math.max(...counts);
      return {
        bin,
        slot_min: counts.indexOf(count),
        count,
        at,
        lag,
        share: own && own.equal / own.n,
      };
    })
    .sort((x, y) => x.bin - y.bin);
  const lags: MonthSlot[] = slots.map(({ bin, slot_min, count, lag, share }) => ({
    bin,
    slot_min,
    count,
    lag_min: lag,
    share,
    paired: null,
  }));
  if (slots.some((s) => s.lag === null)) return { lags, share: null, share_zero: null };
  let [equal, n] = [0, 0];
  const zero: number[] = [];
  slots.forEach((s, i) => {
    const [atLag, atZero] = [diffsAt(c, s.at, f, s.lag!), diffsAt(c, s.at, f, 0)];
    // Only readings with both counterparts, so both shares count the same readings.
    const both = atLag.map((v, k) => (Number.isNaN(atZero[k]!) ? NaN : v));
    const r = equalOf(both);
    const own: number[] = [];
    both.forEach((v, k) => {
      if (!Number.isNaN(v)) own.push(atZero[k]!);
    });
    if (r.n)
      lags[i]!.paired = { n: r.n, share: r.equal / r.n, share_zero: equalOf(own).equal / r.n };
    equal += r.equal;
    n += r.n;
    zero.push(...own);
  });
  if (n < MIN_READINGS) return { lags, share: null, share_zero: null };
  return { lags, share: equal / n, share_zero: equalOf(zero).equal / n };
}

/**
 * `monthLag` for each month the coarser record `c` has readings in, in order,
 * its hour in slots of `slot` minutes, each named by the minute `c` stamps
 * most in it that month.
 */
function byMonth(c: Readings, f: Readings, slot: number): MonthLag[] {
  const stamped = stampedMinutes(f);
  const out: MonthLag[] = [];
  for (let from = 0; from < c.times.length;) {
    const d = new Date(c.times[from]!);
    const month = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const to = lowerBound(c.times, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    out.push({ month, ...monthLag(c, [from, to], f, slot, stamped) });
    from = to;
  }
  return out;
}

/**
 * Month by month, and slot by slot of the coarser record's hour, the lag at
 * which the most of the two records' readings are equal, reading the other
 * at exactly each of its times less the lag, so a positive lag is a late
 * clock in `a`, as `lag_h` is in `matches.parquet`. The coarser record, the
 * one with the longer step, `a` where they're the same, gives the slots
 * (`slotMinutes` of its step), each named by the minute it stamps most there that month, and
 * the months, and the lags tried are those that move its readings onto
 * minutes the other stamps. Whichever is coarser, a lag is the one to add to
 * `b`'s times. A month with a slot that no lag shares `MIN_READINGS` readings
 * in is given with that slot's lag null and isn't measured.
 */
export function readingLag(a: Readings, b: Readings): ReadingLag {
  if (!a.times.length || !b.times.length) return { by: "a", months: [] };
  const [stepA, stepB] = [stepOf(a.times), stepOf(b.times)];
  if (stepB <= stepA) return { by: "a", months: byMonth(a, b, slotMinutes(stepA)) };
  // b's reading at a time equals a's at that time less its lag, so the lag to add to b's times is the opposite.
  const months = byMonth(b, a, slotMinutes(stepB));
  return {
    by: "b",
    months: months.map((m) => ({
      ...m,
      lags: m.lags.map((l) => ({
        ...l,
        lag_min: l.lag_min === null ? null : 0 - l.lag_min,
      })),
    })),
  };
}
