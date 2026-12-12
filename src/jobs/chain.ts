/**
 * What a budgeted run left for the next, what it finished and what it set aside, which the Ingest
 * workflow's `chain` goes by (docs/contributing/ingest.md): it starts the next run while a run
 * leaves some and finishes some, and has the next read the year files again when a run leaves
 * none and sets some aside. Left and done count work, not distinct stations, since a fit and its datums are each
 * counted; waiting counts stations.
 */
import type { DatumsReport } from "../fit/datums-store.ts";
import type { FitReport } from "../fit/store.ts";

export type Counts = { left: number; done: number; waiting: number };

/**
 * A fit run's counts. Left is the due work its time ended before. Not a failed station, which a
 * next run would only fail again, nor one whose year files are being written, which is set aside
 * before the run can tell whether its fit is due and counted as waiting: a next run would
 * only set it aside again unless it first reads those files. Before the
 * datums step reports, each new fit with constants owes one reduction.
 */
export function fitCounts(
  fit: Pick<FitReport, "fitted" | "none" | "rescored" | "waiting" | "failed" | "left">,
  datums: Pick<DatumsReport, "reduced" | "waiting" | "left"> = {
    reduced: [],
    waiting: [],
    left: fit.fitted.length,
  },
): Counts {
  return {
    left: fit.left + datums.left,
    done: fit.fitted.length + fit.none.length + fit.rescored.length + datums.reduced.length,
    waiting: new Set([...fit.waiting, ...datums.waiting]).size,
  };
}

/**
 * The counts of an `analyze --requalify`. A station requalified and left unmarked is requalified
 * again, so it is left, with those not started, and not done. It sets none aside.
 */
export function requalifyCounts(notStarted: number, requalified: number, unmarked: number): Counts {
  return { left: notStarted + unmarked, done: Math.max(0, requalified - unmarked), waiting: 0 };
}

/**
 * The counts of an `analyze --requalify` whose judging stopped at its budget: a station left
 * unjudged is left, and one given a verdict (`settled`) is done. A station judged with no verdict
 * is due again at once, so it isn't done, and a chain whose runs only judge those stops.
 */
export function analyzeCounts(unjudged: number, settled: number, requalify: Counts): Counts {
  return { ...requalify, left: requalify.left + unjudged, done: requalify.done + settled };
}

/** The counts as the lines of a step's `left`, `done` and `waiting` outputs. */
export function chainOutputs({ left, done, waiting }: Counts): string {
  return `left=${left}\ndone=${done}\nwaiting=${waiting}\n`;
}
