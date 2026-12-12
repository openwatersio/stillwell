// What the poller and the live Worker exchange, shared by src/realtime/live.ts and store.ts. No imports, so the
// Worker's type check doesn't reach the Node code.

/** Whole UTC days before today that D1 still holds when the live Worker prunes the store. */
export const LIVE_DAYS = 8;
/** The longest a reservation reply may take to reach the poller. */
export const STORE_TIMEOUT_MS = 120_000;

/** A pruned or impossible date looks just like an empty day when read from D1. */
export function liveDay(day: string, now: number): boolean {
  const time = Date.parse(day);
  return (
    Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === day &&
    time <= now &&
    Math.floor(now / 86_400_000) - time / 86_400_000 <= LIVE_DAYS
  );
}

/** A value as D1's `live.rows` holds it: [epoch, time, level, flag, source_flag, received], times in epoch ms. */
export type LiveCell = [number, number, number, number, number | null, number | null];

/** One poller pass, as the `polls` table in schema.sql holds it. */
export interface PollRow {
  source: string;
  started: number;
  finished: number;
  intervals: number[];
  ok: boolean;
  stations: number;
  updated: number;
  values: number;
  stale: string[];
  failed: string[];
  blocked: boolean;
  datum_changed: boolean;
}
