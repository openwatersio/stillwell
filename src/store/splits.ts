/**
 * Whether a station's new epochs are written, so publish can serve them. A
 * split, or any epoch opened with a start in the past, hands times the
 * published epochs read from one epoch's files to another epoch's files, and
 * every reader goes by span, so until a backfill writes those times into the
 * new epoch's files the values stay only in files no reader takes there.
 * Publish keeps a station's published epochs until each such year is written
 * (docs/stations.md#when-an-epoch-opens).
 */
import { utcDay } from "../errata.ts";
import type { Epoch, Overrides, StoredStation } from "../schema.ts";
import { listYears, readTimes } from "./parquet.ts";
import { seriesDir, seriesPath } from "./paths.ts";
import { epochWindow } from "./recent.ts";
import { readYears, type YearRow } from "./years.ts";

type Span = [number, number];

const startOf = (year: number) => Date.UTC(year, 0, 1);

/**
 * How far inside the earlier file's first and last value there the new file's may start and end: a
 * split starts on a whole day, an adapter can leave out the minutes from a step to the end of that
 * day, and a source can rewrite its last day's file.
 */
export const EDGE_MS = 86_400_000;

/** The parts of `span` outside `minus`. */
function without([a, b]: Span, minus: Span | null): Span[] {
  if (!minus || minus[1] <= a || minus[0] >= b) return [[a, b]];
  return [
    ...(minus[0] > a ? [[a, minus[0]] as Span] : []),
    ...(minus[1] < b ? [[minus[1], b] as Span] : []),
  ];
}

/** How many of `times` fall in `span`, and the first and last of them. */
function extent(times: number[], [a, b]: Span): { count: number; first: number; last: number } {
  let [count, first, last] = [0, Infinity, -Infinity];
  for (const t of times)
    if (t >= a && t < b) {
      count++;
      if (t < first) first = t;
      if (t > last) last = t;
    }
  return { count, first, last };
}

/** A month in which the earlier file holds values on this many days can't be empty in the new one. */
export const SOME_DAYS = 3;

/** The months of `span`, as `YYYY-MM`, in which `times` fall on at least `least` UTC days. */
function months(times: number[], [a, b]: Span, least: number): Set<string> {
  const seen = new Map<string, Set<number>>();
  for (const t of times)
    if (t >= a && t < b) {
      const month = new Date(t).toISOString().slice(0, 7);
      if (!seen.has(month)) seen.set(month, new Set());
      seen.get(month)!.add(Math.floor(t / 86_400_000));
    }
  return new Set([...seen].filter(([, days]) => days.size >= least).map(([month]) => month));
}

/** Whether two lists of epochs give every epoch's files the same span. */
export function sameSpans(a: Epoch[], b: Epoch[]): boolean {
  const ids = new Set([...a, ...b].map((e) => e.id));
  return [...ids].every((id) => {
    const [x, y] = [epochWindow(a, id), epochWindow(b, id)];
    return x === y || (x !== null && y !== null && x[0] === y[0] && x[1] === y[1]);
  });
}

/**
 * Why a station's listed epochs aren't written yet, or null when they are:
 * some time up to `now` that the published epochs read from epoch O's files,
 * where O's file of that year holds values, now falls in another open or
 * closed epoch E's span, and E's file of that year doesn't hold values from
 * within `EDGE_MS` of O's first value there to within `EDGE_MS` of its last.
 * Nor may E's file be empty in a month in which O's holds values on
 * `SOME_DAYS` days or more. It lets through other values E lacks between
 * its first and last, which a whole backfill also leaves where the source no
 * longer serves them. Times in a `withdrawn` span, which the source serves no
 * longer, count on neither side.
 */
export async function unwritten(
  store: string,
  station: Pick<StoredStation, "id" | "source" | "source_id" | "epochs">,
  published: Epoch[],
  context: { years: Map<string, YearRow> | null; now: number; withdrawn?: [string, string][] },
): Promise<string | null> {
  const { years, now } = context;
  const withdrawn = (context.withdrawn ?? []).map(([a, b]) => [utcDay(a), utcDay(b)]);
  const served = (t: number) => !withdrawn.some(([a, b]) => t >= a! && t < b!);
  const listed = station.epochs;
  const file = (epoch: number, year: number) =>
    seriesPath(store, "levels", station.source, station.source_id, year, epoch);
  const fileYears = async (epoch: number): Promise<number[]> =>
    years
      ? [...years.values()]
          .filter((r) => r.id === station.id && r.epoch === epoch && r.year !== null)
          .map((r) => r.year!)
      : [
          ...(await listYears(
            seriesDir(store, "levels", station.source, station.source_id, epoch),
          )),
        ];

  for (const old of published) {
    const was = epochWindow(published, old.id);
    if (!was) continue;
    const moved = without([was[0], Math.min(was[1], now)], epochWindow(listed, old.id));
    if (!moved.length) continue;
    const held = await fileYears(old.id);
    for (const piece of moved)
      for (const next of listed) {
        // Only an open or closed epoch takes values; a rejected one reads as the epoch before it.
        const takes = next.state === "open" || next.state === "closed";
        const span = !takes || next.id === old.id ? null : epochWindow(listed, next.id);
        if (!span) continue;
        const part: Span = [Math.max(piece[0], span[0]), Math.min(piece[1], span[1])];
        if (part[0] >= part[1]) continue;
        // Every year of a part with a start, so a years file or listing that came back short can't
        // pass one; a part with none reaches back only as far as the earlier epoch's files are known.
        const from = Number.isFinite(part[0]) ? new Date(part[0]).getUTCFullYear() : Infinity;
        const last = new Date(part[1] - 1).getUTCFullYear();
        const range = Number.isFinite(from)
          ? Array.from({ length: last - from + 1 }, (_, i) => from + i)
          : [];
        for (const year of [...new Set([...held, ...range])].sort((a, b) => a - b)) {
          const inYear: Span = [
            Math.max(part[0], startOf(year)),
            Math.min(part[1], startOf(year + 1)),
          ];
          if (inYear[0] >= inYear[1]) continue;
          const earlier = (await readTimes(file(old.id, year))).filter(served);
          const theirs = extent(earlier, inYear);
          if (!theirs.count) continue;
          const later = (await readTimes(file(next.id, year))).filter(served);
          const ours = extent(later, inYear);
          if (
            ours.count &&
            ours.first <= theirs.first + EDGE_MS &&
            ours.last >= theirs.last - EDGE_MS
          ) {
            // Reaching both ends isn't enough where a backfill of part of the year left months out between.
            const filled = months(later, inYear, 1);
            const empty = [...months(earlier, inYear, SOME_DAYS)].filter((m) => !filled.has(m));
            if (!empty.length) continue;
            return `epoch ${next.id}'s ${year} file holds nothing in ${empty.join(", ")}, where epoch ${old.id}'s holds values`;
          }
          const at = new Date(theirs.first).toISOString();
          return ours.count
            ? `epoch ${next.id}'s ${year} file doesn't reach from ${at} to ${new Date(theirs.last).toISOString()}, where epoch ${old.id}'s holds ${theirs.count} values`
            : `epoch ${next.id} has no ${year} file, where epoch ${old.id}'s holds ${theirs.count} values from ${at}`;
        }
      }
  }
  return null;
}

/**
 * The stations of one source whose listed epochs aren't written yet
 * (`unwritten`), by ID, with why; a station that isn't published, or whose
 * spans are as published, is never one. A file that can't be read leaves
 * every changed station of the source as published, rather than stop the
 * publish of every source.
 */
export async function unwrittenSplits(
  store: string,
  source: string,
  stations: StoredStation[],
  published: Map<string, Epoch[]>,
  now: number = Date.now(),
  withdrawn: Overrides["withdrawn"] = {},
): Promise<Map<string, string>> {
  const changed = stations.filter((s) => {
    const was = published.get(s.id);
    return was && !sameSpans(was, s.epochs);
  });
  const out = new Map<string, string>();
  if (!changed.length) return out;
  try {
    const context = { years: await readYears(store, source), now };
    for (const s of changed) {
      const why = await unwritten(store, s, published.get(s.id)!, {
        ...context,
        withdrawn: withdrawn[s.id],
      });
      if (why) out.set(s.id, why);
    }
  } catch (error) {
    const why = `couldn't check its new epochs: ${error instanceof Error ? error.message : String(error)}`;
    for (const s of changed) out.set(s.id, why);
  }
  return out;
}
