// Imports only Node's async hooks, so adapters can use it without QC's harmonic dependencies.
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Levels no gauge can read in any datum the store holds, in meters: below the
 * Dead Sea's shore or above Everest. QARTOD's gross range test fails a value
 * outside the sensor's span whatever the window holds, which catches a year
 * that is all placeholder, such as USACE's 30,479.695 m (99,999 ft), where
 * the window's own median is the placeholder. A scan of every year file in
 * November 2026 found no real level above 1,817 m, at USGS's Lyman Lake.
 * The store leaves out a level outside it: every fetch of levels drops one,
 * and CO-OPS's fetch of high and low waters drops one,
 * as do backfill, compaction and requalify from the stored rows they write.
 * Each counts what it left out in a `Dropped`, and why, for its log and summary,
 * and backfill keeps its fetch's count by month in the source's inventory
 * (`SpanCounts` in src/store/years.ts), which publish turns into `out_of_span` findings.
 * A year that holds nothing else is written as rows flagged `bad`, not as an empty year.
 */
export const SPAN_M = [-500, 9000] as const;

/** A level in meters as text, such as −9,999 or 30,479.695, with a minus sign. */
export const meters = (level: number) => level.toLocaleString("en-US").replace("-", "−");

/** `SPAN_M` as text: −500 to 9,000 m. */
export const SPAN_TEXT = `${meters(SPAN_M[0])} to ${meters(SPAN_M[1])} m`;

/** Whether month `m` (0 for January) of `year` reaches into `window`, `[from, to)` in milliseconds. */
export const reaches = (year: number, m: number, window: readonly [number, number]) =>
  Date.UTC(year, m, 1) < window[1] && Date.UTC(year, m + 1, 1) > window[0];

/**
 * A year file's counts of levels outside the span by month, as its inventory
 * row keeps them (`SpanCounts` in src/store/years.ts), with `window`, its
 * epoch's own span, or null for a file of an epoch whose files count nowhere
 * for now: a held one, or one the station doesn't list. `rejected` marks a
 * rejected epoch's file: readers still serve its levels where the epoch that
 * took it back has none at that time, and no fetch writes it again, since its
 * times are fetched into that epoch. Both lists are null where no fetch has
 * counted the file.
 */
export interface SpanFile {
  year: number;
  window: [number, number] | null;
  rejected?: boolean;
  below_span: (number | null)[] | null;
  above_span: (number | null)[] | null;
}

/**
 * Whether a station's source sent a level outside the span in `span`, as its
 * year files' counts say. True where a month that reaches into both a file's
 * window and `span` counts one. False where every such month of every such
 * file is counted with none and its year has ended by `now`, or where the
 * station has no file in `span`, as once its years there are deleted: a month
 * no fetch counted, or counted only in part (null), may hold one, and the
 * present year's months may still get one until it ends. Null, undecided,
 * otherwise: where any such month is null or in a year not yet over, where a
 * file of a year in `span` has no window (a held epoch's, or one the station
 * doesn't list), or where its files aren't given (`files` undefined), as for
 * a station whose files are being written or whose inventory wasn't read. A
 * rejected epoch's file decides by what it counts: one counted takes the
 * station, and a month it never counted leaves nothing open, since no fetch
 * will count it; the epoch that took those times back has files of its own.
 */
export function sentOutsideSpan(
  files: SpanFile[] | undefined,
  span: readonly [number, number],
  now = Date.now(),
): boolean | null {
  if (!files) return null;
  let open = false;
  for (const f of files) {
    if (!f.window) {
      if (Date.UTC(f.year, 0, 1) < span[1] && Date.UTC(f.year + 1, 0, 1) > span[0]) open = true;
      continue;
    }
    const months = monthsIn(f, span);
    if (!months.length) continue;
    const sides = (m: number) => [f.below_span?.[m], f.above_span?.[m]];
    if (months.some((m) => sides(m).some((n) => (n ?? 0) > 0))) return true;
    if (f.rejected) continue;
    if (Date.UTC(f.year + 1, 0, 1) > now || months.some((m) => sides(m).some((n) => n == null)))
      open = true;
  }
  return open ? null : false;
}

/** The months (0 for January) of a file's year that reach into both its window and `span`. */
export function monthsIn(f: SpanFile, span: readonly [number, number]): number[] {
  if (!f.window) return [];
  const window = [Math.max(f.window[0], span[0]), Math.min(f.window[1], span[1])] as const;
  // An epoch that ends before the span starts, both inside one month, shares no time with it.
  if (window[0] >= window[1]) return [];
  return [...Array(12).keys()].filter((m) => reaches(f.year, m, window));
}

/**
 * Whether a fetch has counted any month of `files` that reaches into both its file's window and `span`,
 * leaving out a rejected epoch's, which no fetch writes again.
 */
export const countedIn = (files: SpanFile[], span: readonly [number, number]): boolean =>
  files.some((f) => !f.rejected && monthsIn(f, span).some((m) => f.below_span?.[m] != null));

/** Whether a level is finite and within `SPAN_M`; NaN fails both comparisons. */
export const possible = (level: number) => level >= SPAN_M[0] && level <= SPAN_M[1];

/**
 * Distinct out-of-span values a `Dropped` names, the first it sees, so a stream of
 * junk can't grow it without bound. A fill value is one of a few, so it's among them.
 */
const NAMED_VALUES = 50;

/**
 * Levels left out for being outside `SPAN_M`, and why: how many, on which
 * side, and the values that account for them, such as a fill value's −9,999.
 * Every writer that leaves a level out counts it here, so a source whose
 * values all turn to fill reads as bad values in the run's log, not as a
 * station that went quiet.
 */
export class Dropped {
  count = 0;
  below = 0;
  above = 0;
  /** Not a number, which fails both sides of the span. */
  nan = 0;
  /** Each of the first `NAMED_VALUES` distinct values and how often it came; the rest count in `count` only. */
  values = new Map<number, number>();

  add(level: number, times = 1): void {
    this.count += times;
    if (Number.isNaN(level)) this.nan += times;
    else if (level < SPAN_M[0]) this.below += times;
    else this.above += times;
    if (this.values.has(level) || this.values.size < NAMED_VALUES)
      this.values.set(level, (this.values.get(level) ?? 0) + times);
  }

  merge(other: Dropped): this {
    this.count += other.count;
    this.below += other.below;
    this.above += other.above;
    this.nan += other.nan;
    for (const [level, times] of other.values)
      if (this.values.has(level) || this.values.size < NAMED_VALUES)
        this.values.set(level, (this.values.get(level) ?? 0) + times);
    return this;
  }

  /** The counts as JSON, since a `Map` has no JSON form. */
  toJSON() {
    return {
      count: this.count,
      below: this.below,
      above: this.above,
      nan: this.nan,
      values: Object.fromEntries(this.values),
    };
  }

  /** `1,234 levels outside −500 to 9,000 m (−9,999 ×1,200, 30,479.695 ×34)`, or "" when none. */
  describe(): string {
    if (!this.count) return "";
    const top = [...this.values]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([level, times]) => `${meters(level)} ×${times.toLocaleString("en-US")}`);
    const sides = [
      this.below && `${this.below.toLocaleString("en-US")} below`,
      this.above && `${this.above.toLocaleString("en-US")} above`,
      this.nan && `${this.nan.toLocaleString("en-US")} not a number`,
    ].filter(Boolean);
    return `${this.count.toLocaleString("en-US")} ${this.count === 1 ? "level" : "levels"} outside ${SPAN_TEXT} (${sides.join(", ")}; ${top.join(", ")})`;
  }
}

/** The drops a `tallying` call is collecting, and the dropped rows when it asked for them. */
export interface DroppedRow {
  time: number;
  level: number;
  /** The source's own flag for the level, where the dropper knows it. */
  flag?: number;
}

interface Ledger {
  dropped: Dropped;
  rows?: DroppedRow[];
}

const ledgers = new AsyncLocalStorage<Ledger>();

/**
 * Runs `work` and returns what it dropped: every call to `inSpan` or
 * `leaveOut` inside it, down its awaits, lands here. `keepRows` also collects
 * the dropped rows' times and levels (as given to `inSpan`), for the caller
 * that counts them by month and writes a year of nothing else. A level that
 * isn't a number has no side of the span, so it's counted and not collected.
 */
export async function tallying<T>(
  work: () => Promise<T>,
  keepRows = false,
): Promise<{ result: T; dropped: Dropped; rows: DroppedRow[] }> {
  const ledger: Ledger = { dropped: new Dropped(), ...(keepRows && { rows: [] }) };
  const result = await ledgers.run(ledger, work);
  return { result, dropped: ledger.dropped, rows: ledger.rows ?? [] };
}

/**
 * `possible(level)`, counting a level outside the span in the running
 * `tallying`, if any. `time` goes with it for the rows a caller may keep.
 */
export function inSpan(level: number, time?: number, flag?: number): boolean {
  if (possible(level)) return true;
  const ledger = ledgers.getStore();
  if (ledger) {
    ledger.dropped.add(level);
    if (ledger.rows && time !== undefined && !Number.isNaN(level))
      ledger.rows.push({ time, level, ...(flag !== undefined && { flag }) });
  }
  return false;
}

/** Whether a level outside the span can be a stored one: only a number the file's FLOAT holds. */
export const storable = (level: number) => Number.isFinite(Math.fround(level));

/** The rows of `rows` within the span, the others counted as `inSpan` counts them. */
export function leaveOut<
  T extends { time: number; level: number; flag?: number; source_flag?: number },
>(rows: T[]): T[] {
  return rows.filter((r) => inSpan(r.level, r.time, r.source_flag ?? r.flag));
}

/** What a sweep (`Source.recent`) left out for each station, by the map it returned. */
export const sweepDrops = new WeakMap<object, Map<string, Dropped>>();

/** The rows of `rows` within the span; each other is added to `dropped`, for the stored rows a writer rewrites. */
export function leaveOutInto<T extends { level: number }>(rows: T[], dropped: Dropped): T[] {
  return rows.filter((r) => {
    if (possible(r.level)) return true;
    dropped.add(r.level);
    return false;
  });
}
