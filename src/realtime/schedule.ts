import type { RunSummary } from "../store/recent.ts";
import { FOLD_DAYS, recentDays } from "../store/paths.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const EXPORT_OFFSET = 5 * MINUTE_MS;
const FOLD_OFFSET = 40 * MINUTE_MS;
/** A station that gives no `min_interval_s` is asked hourly, as the hourly workflow asked it. */
const DEFAULT_INTERVAL_S = 3600;
/** How long a source rests after its pass was blocked, rather than probe the block every pass. */
export const BLOCKED_MS = HOUR_MS;
/** How soon a pass that failed before the source's groups were known is tried again. */
export const RETRY_MS = 5 * MINUTE_MS;

/** What one pass reports to the scheduler. */
export interface PassResult {
  /** Whether the pass ran to the end; one that failed still reports what it could. */
  ok: boolean;
  summary: RunSummary | null;
  /** Each polled station's `min_interval_s` in the list the pass read, 0 for none. */
  intervals: number[];
  /** Whether the pass read the source's window from the live store, as of this pass. */
  seeded: boolean;
  /** When the pass began, if later than the scheduler asked for it, as after a wait for a slot. */
  started?: number;
}

/** A pass that ended without a result, with when it began. */
export class PassError extends Error {
  readonly started: number;
  constructor(message: string, started: number) {
    super(message);
    this.started = started;
  }
}

/** No pass began. The station groups are still due when the wait ends. */
class Deferred extends Error {
  readonly wait: number;
  constructor(message: string, wait: number) {
    super(message);
    this.wait = wait;
  }
}

/** Take the hour after getting a pass slot and before starting the child. */
export async function reserveHour(reserve: () => Promise<number>): Promise<void> {
  let wait;
  try {
    wait = await reserve();
    if (!Number.isSafeInteger(wait) || wait < 0) throw new Error("invalid reservation reply");
  } catch (error) {
    throw new Deferred(`can't reserve the hour: ${error}`, RETRY_MS);
  }
  if (wait > 0) throw new Deferred(`hour reserved, waiting ${Math.ceil(wait / 1000)}s`, wait);
}

/** At most `n` holders at once: `acquire` waits for a slot, and `release` hands it to the next in line. */
export function slots(n: number): { acquire(): Promise<void>; release(): void } {
  let busy = 0;
  const waiting: (() => void)[] = [];
  return {
    async acquire() {
      if (busy < n) busy++;
      else await new Promise<void>((go) => waiting.push(go));
    },
    release() {
      const next = waiting.shift();
      if (next) next();
      else busy--;
    },
  };
}

/**
 * Poll one source until `stopped`. Its stations are grouped by
 * `min_interval_s`, read again from each pass's list, and each pass fetches
 * the groups that are due (`null` for every station), one pass at a time, so
 * the source's pacing holds. The first pass fetches every station, and
 * passes seed until one has; a list with nothing to poll is read again hourly.
 * A pass that fails waits for its groups' intervals like one that succeeds,
 * so a failure never asks a source sooner; one before the groups are known is
 * tried again after `RETRY_MS`, and one the source blocked rests it for
 * `BLOCKED_MS`. Intervals count from when a pass began, and rests and
 * retries from when it ended.
 */
export async function schedule({
  pass,
  refresh,
  hourly = false,
  clock = Date.now,
  sleep,
  stopped,
  log = console.error,
}: {
  pass: (due: number[] | null, seeding: boolean) => Promise<PassResult>;
  /** Leave an hour after the last station request, even when the next pass runs faster. */
  hourly?: boolean;
  /** Next attempt time, or null to check the plan again in an hour. */
  refresh: () => Promise<number | null>;
  clock?: () => number;
  sleep: (ms: number) => Promise<void>;
  stopped: () => boolean;
  log?: (message: string) => void;
}): Promise<void> {
  // When each group last ran, by its interval in seconds (0 for none given).
  const ran = new Map<number, number>();
  // The source's groups, from its last pass; null until one has read its list.
  let intervals: number[] | null = null;
  let seeded = false;
  let notBefore = 0;
  let refreshAfter = -Infinity;
  while (!stopped()) {
    let now = clock();
    const due = intervals?.filter((i) => now - (ran.get(i) ?? 0) >= seconds(i) * 1000) ?? null;
    if (now >= notBefore && (!due || due.length)) {
      // A pass that waited for a slot counts from when it began.
      const began = (started: number | undefined) => {
        if (started !== undefined && started > now) now = started;
        for (const i of due ?? []) ran.set(i, now);
      };
      try {
        const result = await pass(due, !seeded);
        began(result.started);
        if (result.intervals.length) {
          // A first pass fetched every group; a group new to the list since is due at once.
          if (!due) for (const i of result.intervals) ran.set(i, now);
          intervals = result.intervals;
        } else if (result.ok) intervals = null;
        if (result.seeded) seeded = true;
        if (!result.ok && !intervals) notBefore = clock() + RETRY_MS;
        // A list with nothing to poll, such as a new source's, is read again hourly.
        if (result.ok && !result.intervals.length) notBefore = clock() + seconds(0) * 1000;
        if (hourly) notBefore = clock() + HOUR_MS;
        if (result.summary?.blocked) {
          log("blocked; resting for an hour");
          notBefore = clock() + BLOCKED_MS;
        }
        if (result.summary?.datumChanged && clock() >= refreshAfter) {
          // A timeout may mean GitHub started the refresh but lost its reply.
          refreshAfter = clock() + HOUR_MS;
          try {
            const until = await refresh();
            if (until !== null) refreshAfter = until;
          } catch (error) {
            log(`refresh: ${error instanceof Error ? error.message : error}`);
          }
        }
      } catch (error) {
        log(error instanceof Error ? error.message : String(error));
        if (error instanceof Deferred) notBefore = clock() + error.wait;
        else {
          began(error instanceof PassError ? error.started : undefined);
          if (hourly && error instanceof PassError) notBefore = clock() + HOUR_MS;
          else if (!intervals) notBefore = clock() + RETRY_MS;
        }
      }
    }
    const next = intervals
      ? Math.min(...intervals.map((i) => (ran.get(i) ?? 0) + seconds(i) * 1000))
      : notBefore;
    await sleep(Math.max(5000, Math.max(next, notBefore) - clock()));
  }
}

export function seconds(interval: number): number {
  return Math.max(60, interval || DEFAULT_INTERVAL_S);
}

/** The 00:05 retry gets a second pass before any routine files. */
export function exportWindow(now: number) {
  const since = now % (24 * HOUR_MS);
  return since < EXPORT_OFFSET ? "early" : since < FOLD_OFFSET ? "final" : "regular";
}

/** Delay until five past the hour. Catch up a missed 00:05 once while the final fold is still ahead. */
export function exportDelay(started: number, now: number): number {
  const midnight = now - (now % (24 * HOUR_MS));
  const scheduled = midnight + EXPORT_OFFSET;
  if (started < scheduled && now >= scheduled && now < midnight + FOLD_OFFSET) return 0;
  if (started < now && (now - EXPORT_OFFSET) % HOUR_MS === 0) return 0;
  const next = (Math.floor((now - EXPORT_OFFSET) / HOUR_MS) + 1) * HOUR_MS + EXPORT_OFFSET;
  return next - now;
}

/**
 * Export today every hour and the previous days once a UTC day. Compact daily starts at 00:40 UTC
 * and folds the previous six whole days. A later upload of the sixth day misses its final fold.
 */
export function dailyExports(
  write: (source: string, days: string[]) => Promise<string[] | null>,
  log: (message: string) => void = console.error,
  clock?: () => number,
): (source: string, now: number, phase?: "final" | "regular") => Promise<void> {
  const previous = new Map<string, { day: string; pending: string[] }>();
  return async (source, now, phase) => {
    const last = previous.get(source);
    const week = recentDays(now, FOLD_DAYS + 1);
    const today = week.at(-1)!;
    const midnight = Date.parse(today);
    const beforeFold = now < midnight + FOLD_OFFSET;
    const due = beforeFold ? week : week.slice(1);
    const final = week[0]!;
    const warn = (day: string) =>
      log(
        `${source} ${day}: export missed its last scheduled fold, check the day and recover it manually`,
      );
    if (phase === "final") {
      // A final round started before the fold but another source used the rest of the window.
      if (!beforeFold) {
        if (last?.day !== "" && last?.day !== today && !last?.pending.includes(final))
          log(
            `${source} ${final}: this process missed the last scheduled fold, check for an earlier upload before recovery`,
          );
        return;
      }
      if (last?.day === today && !last.pending.includes(final)) return;
    }
    for (const day of last?.pending ?? []) if (!due.includes(day)) warn(day);
    // A new day already includes every outstanding retry.
    const retry = last?.pending.filter((day) => due.includes(day)) ?? [];
    const planned = last?.day !== today ? due : retry.includes(today) ? retry : [today, ...retry];
    // Finish the expiring day across all sources before routine uploads.
    const days =
      phase === "final"
        ? [final]
        : phase === "regular" && last?.day === today
          ? planned.filter((day) => day !== final)
          : planned;
    const deferred = planned.filter((day) => !days.includes(day));
    // Put the day about to expire ahead of any other day that might time out.
    const oldest = days.indexOf(week[0]!);
    if (oldest > 0) days.unshift(...days.splice(oldest, 1));
    let written: string[] | null;
    try {
      written = await write(source, days);
    } catch (error) {
      log(`${source}: export failed: ${error instanceof Error ? error.message : error}`);
      written = [];
    }
    // No station list yet. The first export with a list still needs the whole week.
    if (written === null) {
      previous.set(source, { day: "", pending: retry });
      return;
    }
    const finished = clock?.() ?? now;
    const pending = [...deferred, ...days.filter((day) => !written?.includes(day))];
    if (pending.includes(final) && finished >= midnight + FOLD_OFFSET) {
      warn(final);
      pending.splice(pending.indexOf(final), 1);
    } else if (
      days.includes(final) &&
      pending.includes(final) &&
      finished >= midnight + EXPORT_OFFSET
    )
      log(`${source} ${final}: export still pending for the final fold at 00:40 UTC`);
    // Rotate the retries so a day that kills the process can't keep cutting off the same later days.
    if (phase !== "final" && pending.length > 1) pending.push(pending.shift()!);
    previous.set(source, { day: today, pending });
  };
}
