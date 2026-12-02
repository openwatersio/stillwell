/**
 * What a budgeted run left for the next and what it finished, which the Ingest workflow's `chain`
 * goes by (docs/contributing/ingest.md): it starts the next run while a run leaves some and
 * finishes some. Counts of work, not of distinct stations, since a fit and its datums are each
 * counted.
 */
import type { DatumsReport } from "../fit/datums-store.ts";
import type { FitReport } from "../fit/store.ts";

export type Counts = { left: number; done: number };

/**
 * A fit run's counts. Left is the due work its time ended before. Not a failed station, which a
 * next run would only fail again, nor one whose year files are being written, which is set aside
 * before the run can tell whether its fit is due: a chain doesn't go on for either, and the next
 * Monthly run takes them up.
 */
export function fitCounts(
  fit: Pick<FitReport, "fitted" | "none" | "rescored" | "waiting" | "failed" | "left">,
  datums: Pick<DatumsReport, "reduced" | "waiting" | "left">,
): Counts {
  return {
    left: fit.left + datums.left,
    done: fit.fitted.length + fit.none.length + fit.rescored.length + datums.reduced.length,
  };
}

/**
 * The counts of an `analyze --requalify`. A station requalified and left unmarked is requalified
 * again, so it is left, with those not started, and not done.
 */
export function requalifyCounts(notStarted: number, requalified: number, unmarked: number): Counts {
  return { left: notStarted + unmarked, done: Math.max(0, requalified - unmarked) };
}

/** The counts as the lines of a step's `left` and `done` outputs. */
export function chainOutputs({ left, done }: Counts): string {
  return `left=${left}\ndone=${done}\n`;
}
