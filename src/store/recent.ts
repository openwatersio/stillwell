import { commitYears, markYears, reconcileYears } from "./years.ts";
import { readBackfilled, recordYear, writeBackfilled } from "../backfilled.ts";
import { withheldReason } from "../withhold.ts";
import { Blocked } from "../http.ts";
import { FLATLINE_S, fromSource, qc, withSourceFlag, withSpans, type QcOptions } from "../qc.ts";
import { Dropped, leaveOutInto, possible, tallying } from "../span.ts";
import { currentEpoch, DatumChanged, isHeld, recentWindow } from "../epochs.ts";
import {
  Flag,
  type Epoch,
  type StoredStation,
  type Observation,
  type Source,
  type Station,
} from "../schema.ts";
import { archiveWins, mergeFetched, sameRows, upsert } from "./merge.ts";
import { sourceFlag, type HeldRow, type HeldStationDay } from "./explain.ts";
import { chunks } from "../chunks.ts";
import {
  readYearStats,
  readDatums,
  listFiles,
  foldObservationFile,
  readRecent,
  readStationBounds,
  readTimeBounds,
  type StationBounds,
  type YearStats,
  writeStationBounds,
  type FileBounds,
  type StationObservation,
} from "./parquet.ts";
import {
  boundsPath,
  FOLD_DAYS,
  recentDayPaths,
  seriesFileOf,
  seriesPath,
  sourceSeriesFiles,
} from "./paths.ts";

/**
 * Live values and compaction: `refreshStation` merges a fetch into a
 * station's last days, as the poller does for each source's daily files
 * (<source>/recent/<YYYY-MM-DD>.parquet), and `compactRecent` folds the days
 * in those files into each station's year files once a day.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** A batch of stations read, merged and written at a time: every live USGS station's window is about 9 million values. */
const BATCH = 500;

/** What a run did, for its log and the workflow's summary. */
export interface RunSummary {
  title: string;
  /** Stations the run looked at. */
  stations: number;
  /** Stations that sent new values (recent), or whose year files changed (compact). */
  updated: number;
  /** Stations with nothing recent enough, by ID. */
  stale: string[];
  /** Stations the run couldn't fetch or write, with why. */
  failed: string[];
  /** Whether the source blocked this client partway, so the stations after it failed without asking. */
  blocked?: boolean;
  /** Whether a station failed because its source now reports it in another datum, which a station refresh handles. */
  datumChanged?: boolean;
  /** Stations whose values wait in the window for a decision on a held datum change. */
  waiting: string[];
  /** Stations the run judged with less than it should, such as without some errata spans, with why. */
  warned?: string[];
  /** Values new to the store. */
  values: number;
  /** Files written. */
  files: number;
  /** Levels outside `SPAN_M` the run left out, whether fetched or stored, and why. */
  dropped?: Dropped;
  /** The same, by station, for the ones whose fetch lost levels, so a station that went quiet shows why. */
  droppedBy?: Map<string, Dropped>;
  /** Seconds spent in each phase of the run, in the order they first ran. */
  seconds?: Record<string, number>;
}

/** Adds `dropped` to the run's total and, when it names a station, that station's. */
export function noteDropped(summary: RunSummary, dropped: Dropped, station?: string): void {
  if (!dropped.count) return;
  (summary.dropped ??= new Dropped()).merge(dropped);
  if (station) {
    summary.droppedBy ??= new Map();
    summary.droppedBy.set(
      station,
      (summary.droppedBy.get(station) ?? new Dropped()).merge(dropped),
    );
  }
}

/** `work`, a source's fetch, with the levels it left out as outside `SPAN_M` counted in the run's summary. */
export async function fetchCounting<T>(
  summary: RunSummary,
  station: string | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const { result, dropped } = await tallying(work);
  noteDropped(summary, dropped, station);
  return result;
}

/** Runs a phase of work and adds the time it took to its phase's total. */
export type Timer = <T>(phase: string, work: () => Promise<T>) => Promise<T>;

/**
 * A timer that adds each phase's seconds to `seconds` and logs each phase as
 * it starts and ends, so a run stopped at its time limit still shows where
 * the time went and which phase it stopped in.
 */
export function timer(title: string, seconds: Record<string, number>): Timer {
  return async (phase, work) => {
    const began = performance.now();
    console.log(`${title}: ${phase}…`);
    try {
      return await work();
    } finally {
      const took = (performance.now() - began) / 1000;
      seconds[phase] = (seconds[phase] ?? 0) + took;
      console.log(`${title}: ${phase} ${took.toFixed(1)}s`);
    }
  };
}

/** A break in a station's values must be longer than this to count as a gap, where three of its intervals are shorter. */
const GAP_MS = HOUR_MS / 2;

/**
 * Where a fetch starts so that it covers what a station's window lacks, for a
 * source that fills its values in late (`fillsLate`), or null where the
 * window lacks nothing. `times` are the window's, in any order, and `since`
 * is where the fetch starts otherwise.
 *
 * A break between two values longer than three of the station's intervals,
 * and longer than half an hour, is a gap, as is one before its first value,
 * and the fetch starts at the first. A station with no interval has no such
 * gaps to tell. A newest value older than `since` is where the station
 * stopped, so the fetch starts there, and a station with no values is asked
 * for all of it. Nothing is asked from before `from`, the oldest time a value
 * can still reach the year files from.
 */
export function gapStart(
  times: number[],
  { interval_s, from, since }: { interval_s: number | null; from: number; since: number },
): number | null {
  const sorted = times.filter((t) => t >= from).sort((a, b) => a - b);
  const newest = sorted.at(-1);
  if (newest === undefined) return from < since ? from : null;
  if (interval_s) {
    const longest = Math.max(GAP_MS, 3 * interval_s * 1000);
    // The last value before `from` says how long a break across it is; with none, the window starts in one.
    let before = -Infinity;
    for (const time of times) if (time < from && time > before) before = time;
    for (const time of sorted) {
      if (time - before > longest) return Math.max(before, from);
      before = time;
    }
  }
  return newest < since ? newest : null;
}

interface RunOptions {
  source: Source;
  /** The source's list from the store; each job picks the stations it covers. */
  stations: StoredStation[];
  /** The store a station's files go to, public or restricted. */
  storeFor: (station: Station) => string;
  /** How many stations to fetch, or files to merge, at once. */
  concurrency?: number;
}

/**
 * One station's live window: its new window from `previous`, its rows from
 * `keepFrom` on, and a fetch from `since`, or its answer in `swept`, a sweep
 * of every station at once. Returns every row the window keeps for it, other
 * epochs' included, and how many values arrived new, adding failures, stale
 * and datum changes to `summary`. The poller (`src/realtime/poll.ts`) runs it
 * for each station.
 *
 * A value first seen in this run gets `received` = `now`; one seen before
 * keeps its first arrival. A station whose fetch fails, or brings nothing,
 * keeps what it had, so a source with a short window of its own never loses
 * values to an outage. A station fetched on its own looks back at least two
 * of its intervals, so a daily gauge that publishes hours late still gets
 * each value. Each row carries the datum epoch it belongs to: rows from
 * before the station's current epoch stay as they are, fetching never reaches
 * back before the current epoch's start, and a station whose new epoch is
 * held isn't fetched but keeps what it had. With `gapsFrom`, a station fetched
 * on its own looks back to what its window lacks (`gapStart`), and that fetch
 * adds and replaces values without deleting any. A station is stale when its
 * newest value is older than three of its intervals, and at least `staleHours`.
 */
export async function refreshStation({
  source,
  station,
  previous,
  swept,
  since,
  now,
  keepFrom,
  gapsFrom,
  addOnly = false,
  staleHours = 6,
  summary,
}: {
  source: Source;
  station: StoredStation;
  previous: StationObservation[];
  swept: Map<string, Observation[] | Error> | Error | undefined;
  since: number;
  now: number;
  keepFrom: number;
  /** On a station's turn at a source that fills values in late: how far back a gap is asked again. */
  gapsFrom?: number;
  /** Whether the fetch deletes no stored value it lacks, as a source's first wide sweep doesn't. */
  addOnly?: boolean;
  staleHours?: number;
  summary: RunSummary;
}): Promise<{ rows: StationObservation[]; fresh: number }> {
  const rows: StationObservation[] = [];
  const usual = swept ? since : Math.min(since, now - 2 * (station.interval_s ?? 0) * 1000);
  // A held station isn't fetched, and a fetch never reaches before the current epoch.
  const begins = isHeld(station.epochs) ? null : currentEpoch(station.epochs).since;
  const gap =
    gapsFrom !== undefined && !swept && !isHeld(station.epochs)
      ? gapStart(
          previous.map((r) => r.time),
          {
            interval_s: station.interval_s,
            from: Math.max(gapsFrom, keepFrom, begins === null ? -Infinity : Date.parse(begins)),
            since: usual,
          },
        )
      : null;
  const lookback = gap === null ? usual : Math.min(usual, gap);
  const window = recentWindow(station.epochs, previous, keepFrom, lookback);
  // Rows from other epochs are in another reference, and stay as they are.
  rows.push(...window.other);
  if (isHeld(station.epochs)) {
    rows.push(...window.current);
    return { rows, fresh: 0 };
  }
  let merged: Observation[] = window.current;
  let failed = false;
  try {
    if (swept instanceof Error) throw swept;
    const answer = swept ? swept.get(station.id) : undefined;
    if (answer instanceof Error) throw answer;
    // A sweep covers the whole window, so values from before the current epoch are left out.
    const got = swept
      ? (answer ?? []).filter((o) => o.time >= window.from)
      : await fetchCounting(summary, station.id, () =>
          source.observations!(station, new Date(window.from), new Date(now)),
        );
    // QC the whole window, so spikes and flatlines are judged against their neighbors.
    // What we had starts again from the source's flags, so a mark can clear,
    // except within a flatline's length of the window's start, where a run
    // that began before it can't be seen whole, and compaction folds those days.
    // Nothing new keeps what we had, rather than clearing the last hours.
    if (got.length) {
      const had = window.current;
      const opts = qcFor(station);
      // The longest run any flatline rule needs to see.
      const longest = Math.max(opts.flatline_s ?? FLATLINE_S, opts.centimeter_flatline_s ?? 0);
      const edge = (had[0]?.time ?? 0) + longest * 1000;
      // A source that can't judge a part of its record keeps the flags stored.
      const suspect = await source
        .suspect?.(station, async function* () {
          yield had;
        })
        .catch(() => null);
      const start =
        suspect === null
          ? had
          : [
              ...had.filter((r) => r.time < edge),
              ...fromSource(
                had.filter((r) => r.time >= edge),
                suspect,
              ),
            ];
      // Seven days can't fit a tide, so residual jumps wait for the year's requalify.
      // A fetch that reaches back for a gap only adds and replaces: an answer that lacks a value
      // the window holds, days back, says less than one of the last hours does.
      merged = qc(
        mergeFetched(
          start,
          withSourceFlag(got),
          window.from,
          now,
          now,
          lookback < usual || addOnly || source.recentKeepsStored,
        ),
        {
          ...opts,
          jumps: false,
        },
      );
    }
  } catch (error) {
    // Keep what we had; a failed fetch mustn't empty the window.
    summary.failed.push(`${station.id}: ${message(error)}`);
    if (error instanceof Blocked) summary.blocked = true;
    // A refresh ignores a rejected change, matched on datum and
    // reference as nextEpochs does, so that one doesn't ask for one; an
    // unknown reference matches none.
    if (
      error instanceof DatumChanged &&
      !station.epochs.some(
        (e) => e.state === "rejected" && e.datum === error.datum && e.reference === error.reference,
      )
    )
      summary.datumChanged = true;
    failed = true;
  }
  for (const r of merged) rows.push({ ...r, station: station.id, epoch: window.epoch });
  const fresh = merged.filter((r) => r.received === now).length;
  summary.values += fresh;
  const newest = merged.at(-1)?.time ?? -Infinity;
  const staleAfter = Math.max(staleHours * HOUR_MS, 3 * (station.interval_s ?? 0) * 1000);
  if (!failed && newest < now - staleAfter) summary.stale.push(station.id);
  return { rows, fresh };
}

/**
 * Fold the values in [start, end) from the daily files of the days that range
 * touches into each station's year
 * files, each row into its own datum epoch's, carrying `received`, as `upsert`
 * merges them. A year file is read, merged and written whole. One the fold
 * doesn't change isn't written. Inactive
 * stations are folded too, so the last values of a station retired since they
 * arrived still reach its files, as are those of a station whose list no
 * longer has `levels`. A live, active station with levels and no values in the
 * range is stale. Values at or after a held epoch's start wait for a decision.
 * With saved daily files, compactDaily keeps those days for another pass. Then it writes the source's bounds (`updateBounds`).
 */
export async function compactRecent({
  source,
  stations: all,
  storeFor,
  concurrency = 8,
  start,
  end,
  rebuildBounds = false,
  daily,
}: RunOptions & {
  start: number;
  end: number;
  rebuildBounds?: boolean;
  daily?: {
    paths: string[];
    recoverDay?: string;
    remaining: number;
    known: Set<string>;
    excluded: Map<string, Set<string>>;
    hold(time: number, reason?: string): void;
    settle(held: HeldStationDay): void;
  };
}): Promise<RunSummary> {
  const id = source.metadata.id;
  const summary = emptySummary(`compact ${id}`, 0);
  const routine = Math.max(start, end - FOLD_DAYS * DAY_MS);
  const seconds: Record<string, number> = {};
  summary.seconds = seconds;
  const time = timer(summary.title, seconds);
  // A station whose store can't be named, such as a restricted one with no
  // restricted store set, fails alone rather than stop the source's fold.
  // A station without levels has rows only from before its list dropped them,
  // and one of those whose store can't be named has none to fold there.
  const levels = (s: Station) => s.products.includes("levels");
  const storeOf = new Map<string, string>();
  for (const s of all)
    try {
      storeOf.set(s.id, storeFor(s));
    } catch (error) {
      if (levels(s)) summary.failed.push(`${s.id}: ${message(error)}`);
    }
  const stations = all.filter((s) => storeOf.has(s.id));
  // The daily files of the days [start, end) touches, oldest first; a day with no file has nothing to fold.
  const firstDay = Math.floor(start / DAY_MS);
  const days = Math.ceil(end / DAY_MS) - firstDay;
  summary.stations = stations.filter(levels).length + summary.failed.length;
  // The span of each year file this run folded, by `spanKey`, for the bounds.
  const spans = new Map<string, FileBounds | null>();
  // Stations whose fold the inventory may not have recorded, for the reconcile to read.
  const unmarked: string[] = [];
  // Each station's years folded from January 1, which compaction carries whole, by store.
  const carried = new Map<string, [string, number, number][]>();

  for (const store of new Set(storeOf.values())) {
    const paths =
      daily?.paths ??
      (days > 0 ? recentDayPaths(store, id, (firstDay + days - 1) * DAY_MS, days) : []);
    for (const batch of chunks(
      stations.filter((s) => storeOf.get(s.id) === store),
      BATCH,
    )) {
      const window = Map.groupBy(
        (
          await time("read window", () =>
            readRecent(
              paths,
              batch.map((s) => s.id),
              daily?.excluded,
            ),
          )
        ).filter((r) => (daily || r.time >= start) && r.time < end),
        (r) => r.station,
      );
      if (daily) for (const rows of window.values()) daily.remaining -= rows.length;
      const folding = [...window.keys()];
      const written = new Map<string, YearStats>();
      const uncertain = new Set<string>();
      // A batch that can't be marked still folds, since its rows age out of
      // the window; the reconcile below reads its stations' files instead.
      let marked: string[] = [];
      try {
        marked = await time("mark years", () => markYears(store, id, folding));
      } catch (error) {
        summary.failed.push(`years: ${message(error)}`);
        unmarked.push(...folding);
      }
      await time("fold", () =>
        pool(batch, concurrency, async (station) => {
          const rows = window.get(station.id);
          // A live station sends something every day; one that isn't live may not.
          if (!rows?.some((r) => r.time >= routine)) {
            // A held station isn't fetched, so it has nothing once its rows age out.
            if (
              station.live &&
              station.status === "active" &&
              levels(station) &&
              !isHeld(station.epochs)
            )
              summary.stale.push(station.id);
          }
          if (!rows?.length) return;
          let changed = false;
          // A row goes to the epoch its time falls in, as the poller
          // would move it: a refresh can open an epoch whose start is in the
          // past after the window's rows were tagged. Rows at or after a held
          // epoch's start wait in the window for a decision.
          const heldFrom = Math.min(
            ...station.epochs
              .filter((e) => e.state === "held" && e.since !== null)
              .map((e) => Date.parse(e.since!)),
          );
          const waiting = rows.filter((r) => r.time >= heldFrom);
          for (const r of waiting) daily?.hold(r.time);
          if (waiting.length) summary.waiting.push(`${station.id}: ${waiting.length} values`);
          const cutoff = source.exportUntil?.(station) ?? Infinity;
          const parts = Map.groupBy(
            rows.filter((r) => {
              if (r.time >= cutoff) {
                daily?.hold(r.time, `${station.id} past the end of the record`);
                return false;
              }
              if (r.time >= heldFrom) return false;
              if (!daily) return true;
              const epoch = epochAt(station.epochs, r);
              const window = epochWindow(station.epochs, epoch);
              if (!window) {
                daily.hold(r.time, `${station.id}: no epoch ${epoch}`);
                return false;
              }
              return true;
            }),
            (r) => `${epochAt(station.epochs, r)} ${new Date(r.time).getUTCFullYear()}`,
          );
          for (const [key, values] of parts) {
            const [epochId, year] = key.split(" ").map(Number) as [number, number];
            const label =
              epochId === 1 ? `${station.id} ${year}` : `${station.id} epoch ${epochId} ${year}`;
            let writing = false;
            try {
              // Rows of an epoch the list doesn't have, such as after a restore,
              // have no datum to be written in.
              const epoch = station.epochs.find((e) => e.id === epochId);
              if (!epoch) throw new Error(`the list has no epoch ${epochId}`);
              const file = seriesPath(
                storeFor(station),
                "levels",
                id,
                station.source_id,
                year,
                epochId,
              );
              // A daily export can predate a correction already applied to the year.
              const incoming = withSpans(
                values.map(({ station: _, epoch: __, ...r }) => r as Observation),
                source.flaggedSpans?.(station) ?? [],
              );
              const window = epochWindow(station.epochs, epochId);
              let recovered = false;
              const recovery = daily && incoming.some((r) => r.time < routine);
              // The fold changes rows from its earliest on; the file's earlier rows stay as they are.
              let from = Infinity;
              for (const r of incoming) if (r.time < from) from = r.time;
              let later: FileBounds | null = null;
              let added = 0;
              // The folded days' own, always; the file's, only when its rewrite takes them out.
              const fromIncoming = new Dropped();
              const fromFile = new Dropped();
              let kept = false;
              const { before, stats, replaced } = await foldObservationFile(
                file,
                from,
                epoch.datum,
                window,
                async (existing, datums) => {
                  await refuseOtherDatum(file, { ...station, datum: epoch.datum }, datums);
                  // A level outside `SPAN_M` goes, among the stored rows the fold rewrites
                  // and the window's, which may hold some fetched before fetches dropped them.
                  const stored = leaveOutInto(existing, fromFile);
                  let values = leaveOutInto(incoming, fromIncoming);
                  // An older export predates possible refetches and withdrawals.
                  // Never replace a later correction. An absent year can also
                  // be a withdrawal or a partial restore. Review gaps in either case.
                  if (recovery) {
                    const archive = new Map(stored.map((r) => [r.time, r]));
                    const held: HeldRow[] = [];
                    const considered = values;
                    values = values.filter((r) => {
                      if (r.time >= routine) return true;
                      const before = archive.get(r.time);
                      const day = new Date(r.time).toISOString().slice(0, 10);
                      // Datum changes can leave stored readings between
                      // epochs. Count them in the file without filling gaps
                      // outside the epoch or including them in its bounds.
                      if (!before && window && (r.time < window[0] || r.time >= window[1])) {
                        daily.hold(r.time, `${label} outside epoch ${epochId}`);
                        return false;
                      }
                      if (day === daily.recoverDay) return !before;
                      // A prior receipt makes later edits authoritative. Missing
                      // times still need review, even after an archive restore.
                      if (
                        before &&
                        (daily.known.has(day) ||
                          archiveWins(before, r) ||
                          (before.level === r.level &&
                            (before.source_flag ?? before.flag) === (r.source_flag ?? r.flag)))
                      )
                        return false;
                      held.push({
                        time: r.time,
                        kind: before ? "difference" : "gap",
                        export: { level: r.level, flag: sourceFlag(r) },
                        ...(before && { year: { level: before.level, flag: sourceFlag(before) } }),
                      });
                      return false;
                    });
                    // A station-day's held rows are settled together, by what
                    // `verify` found the source says about all of them.
                    const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
                    for (const [day, rows] of Map.groupBy(held, (r) => dayOf(r.time))) {
                      const times = considered
                        .filter((r) => dayOf(r.time) === day)
                        .map((r) => r.time)
                        .sort((a, b) => a - b);
                      daily.settle({
                        day,
                        station: station.id,
                        epoch: epochId,
                        year,
                        label,
                        rows,
                        times,
                      });
                    }
                    recovered = values.some((r) => r.time < routine);
                  }
                  if (!values.length && !fromIncoming.count) {
                    later = spanOf(existing, window);
                    return null;
                  }
                  const merged = upsert(stored, values);
                  // Rows that would all go stay as they are, since a year file always has some.
                  if (!merged.length) {
                    later = spanOf(existing, window);
                    kept = true;
                    (summary.warned ??= []).push(
                      `${label}: holds only ${fromFile.merge(fromIncoming).describe()}, so its file is kept`,
                    );
                    return null;
                  }
                  later = spanOf(merged, window);
                  if (sameRows(existing, merged)) return null;
                  const had = new Map(existing.map((r) => [r.time, r]));
                  added = merged.filter((r) => {
                    const before = had.get(r.time);
                    return !before || !sameRows([before], [r]);
                  }).length;
                  writing = true;
                  return merged;
                },
                { rejectNullLevels: !!daily },
              );
              spans.set(spanKey(station, epochId, year), joinSpans(before, later));
              // From within its first step, or hour, so it was polled as the year began. A
              // station with no interval steps by its values' shortest gap here.
              const times = incoming.map((r) => r.time).sort((a, b) => a - b);
              let gap = Infinity;
              for (let i = 1; i < times.length; i++)
                if (times[i]! > times[i - 1]!) gap = Math.min(gap, times[i]! - times[i - 1]!);
              const step = station.interval_s
                ? station.interval_s * 1000
                : Number.isFinite(gap)
                  ? gap
                  : 0;
              if (!recovery && from <= Date.UTC(year, 0, 1) + Math.max(3_600_000, step)) {
                const store = storeFor(station);
                carried.set(store, [...(carried.get(store) ?? []), [station.id, epochId, year]]);
              }
              noteDropped(summary, fromIncoming, station.id);
              noteDropped(summary, replaced, station.id);
              if (!stats) continue;
              if (!kept) noteDropped(summary, fromFile, station.id);
              if (recovered) {
                const actual = (await readYearStats([file])).get(file);
                if (actual?.version !== stats.version)
                  throw new Error("archive failed read-back after recovery");
              }
              written.set(file, stats);
              summary.files++;
              summary.values += added;
              changed = true;
            } catch (error) {
              // COPY may have completed before the fold failed to return its stats.
              // Leave the station marked for the reconcile, even if another year succeeded.
              if (writing) uncertain.add(station.id);
              if (daily) for (const r of values) daily.hold(r.time, `${label}: ${message(error)}`);
              else summary.failed.push(`${label}: ${message(error)}`);
            }
          }
          if (changed) summary.updated++;
        }),
      );
      try {
        await time("commit years", () =>
          commitYears(
            store,
            id,
            marked.filter((station) => !uncertain.has(station)),
            written,
          ),
        );
      } catch (error) {
        summary.failed.push(`years: ${message(error)}`);
        unmarked.push(...folding);
      }
    }
  }
  for (const [store, years] of carried)
    try {
      const record = await readBackfilled(store, id);
      for (const [station, epoch, year] of years) recordYear(record, station, epoch, year);
      await writeBackfilled(store, id, record);
    } catch (error) {
      summary.failed.push(`backfilled years: ${message(error)}`);
    }
  // A source's stations share its store, so this is one store. A failure goes
  // first, so the summary's list of failures shows it.
  for (const [store, members] of Map.groupBy(stations, (s) => storeFor(s)))
    try {
      await updateBounds({
        store,
        source: id,
        stations: members,
        spans,
        year: new Date(end).getUTCFullYear(),
        rebuild: rebuildBounds,
        concurrency,
        time,
      });
    } catch (error) {
      summary.failed.unshift(`bounds: ${message(error)}`);
    }
  // Rows a run that stopped partway left out of date, and files written without a row.
  for (const store of new Set(stations.map((s) => storeFor(s))))
    try {
      const years = await reconcileYears(store, id, {
        keep: (station) => withheldReason(source, station) === null,
        reread: unmarked,
        // Enough for a stopped run's stations, and short of compaction's time limit; an unfinished `inventory` build goes on a night at a time.
        limit: 5000,
        concurrency,
        time,
      });
      for (const file of years?.failed ?? []) summary.failed.push(`years: can't read ${file}`);
    } catch (error) {
      summary.failed.unshift(`years: ${message(error)}`);
    }
  return summary;
}

type Span = [number, number];

export { REFETCH_YEARS } from "../sources/schedule.ts";
import { REFETCH_YEARS } from "../sources/schedule.ts";

/** The bounds of a file's rows before some time, `a`, and of its rows from then on, `b`, as one. */
function joinSpans(a: FileBounds | null, b: FileBounds | null): FileBounds | null {
  if (!a || !b) return a ?? b;
  return [a[0], b[1], a[2] ?? b[2], a[3] || b[3]];
}

/** A station's year file in one epoch, as `updateBounds` names it. */
function spanKey(station: Pick<Station, "source_id">, epoch: number, year: number): string {
  return `${encodeURIComponent(station.source_id)} ${epoch} ${year}`;
}

/**
 * The times an epoch's files count in, `[since, until)`; null for an epoch
 * whose files aren't part of the series: a held one, or one the list doesn't
 * have, such as after a restore.
 */
export function epochWindow(epochs: Epoch[], id: number): Span | null {
  const epoch = epochs.find((e) => e.id === id);
  if (!epoch || epoch.state === "held") return null;
  return [
    epoch.since ? Date.parse(epoch.since) : -Infinity,
    epoch.until ? Date.parse(epoch.until) : Infinity,
  ];
}

/**
 * An epoch's file as the fill-value rule judges it (`SpanFile` in src/span.ts)
 * and publish sums its counts (`outOfSpan` in src/store/years.ts):
 * `epochWindow`, and whether the epoch is rejected, whose file readers still
 * serve where the epoch that took it back has nothing at that time.
 */
export function spanWindow(
  epochs: Epoch[],
  id: number,
): { window: Span | null; rejected: boolean } {
  return {
    window: epochWindow(epochs, id),
    rejected: epochs.find((e) => e.id === id)?.state === "rejected",
  };
}

/**
 * The earliest and latest of `rows` inside `window`, and the earliest there
 * the source sent as preliminary, or null when none are inside.
 */
function spanOf(rows: Observation[], window: Span | null): FileBounds | null {
  if (!window) return null;
  // A loop, not Math.min(...): a one-minute year file has too many rows to spread.
  let [first, last, preliminary, screened] = [Infinity, -Infinity, Infinity, false];
  for (const { time, level, flag, source_flag } of rows)
    if (time >= window[0] && time < window[1] && possible(level)) {
      if (time < first) first = time;
      if (time > last) last = time;
      // As readTimeBounds: without `source_flag`, only a good or interpolated flag is the source's.
      if (source_flag === undefined ? flag < Flag.preliminary : source_flag !== Flag.preliminary)
        screened = true;
      if ((source_flag ?? flag) === Flag.preliminary && time < preliminary) preliminary = time;
    }
  return first <= last
    ? [first, last, preliminary < Infinity ? preliminary : null, screened]
    : null;
}

/**
 * Write each station's first and last level to the source's bounds in
 * `store`, over the rows its epochs count: each epoch's files within its
 * `[since, until)`, and none of a held epoch's or one the list doesn't have.
 * Beside them goes the earliest value in the current epoch the source sent as
 * preliminary, which the monthly refetch fetches again from; backfill writes
 * only the current epoch, so earlier epochs' values can't be refetched.
 *
 * A listing of the source's files gives each station's first and last year.
 * The files of those years come from `spans`, the files compaction folded
 * this run; or else from the bound already known, when it's in that year,
 * still inside an epoch, and the year is before last year; or else from a
 * read. So a backfill of earlier years is read, as is any end year from last
 * year on that compaction didn't fold, where backfills of a new station's
 * first weeks and a station that isn't live land. A first run, or `rebuild`,
 * reads every station's end years.
 *
 * The earliest preliminary value is the one already known, or else one in a
 * file compaction folded, whichever is earlier; backfill, which can finalize
 * it, writes its own (`writePreliminary`). A station new to the bounds, or
 * every station on a rebuild, has the current epoch's files read from
 * `REFETCH_YEARS` before this year on until one holds a preliminary value,
 * which for a station with none is at most four files. A bounds file an older build wrote without the column
 * keeps none until a rebuild.
 *
 * shortcut: a backfill within a station's first or last year, when that year
 * is before last year, isn't seen, nor are rows an epoch's widened span takes
 * in; `compact --rebuild-bounds` reads every station again.
 */
export async function updateBounds({
  store,
  source,
  stations,
  spans,
  year: thisYear,
  rebuild = false,
  concurrency = 8,
  time = (_, work) => work(),
}: {
  store: string;
  source: string;
  stations: StoredStation[];
  spans: Map<string, FileBounds | null>;
  /** The year compaction ran up to. */
  year: number;
  rebuild?: boolean;
  concurrency?: number;
  time?: Timer;
}): Promise<void> {
  const path = boundsPath(store, source);
  const had = await time("bounds: read bounds", () => readStationBounds(path));
  const known = rebuild ? new Map<string, never>() : had;
  // Bounds an older build wrote, without `preliminary`, stay without it until
  // a rebuild: filling it in reads nearly every file, too long for a nightly run.
  const legacy = [...known.values()].some((b) => b.preliminary === undefined);
  // Files by station directory, then year, from every epoch's directory.
  const listed = new Map<string, Map<number, { epoch: number; file: string }[]>>();
  for (const file of await time("bounds: list files", () =>
    listFiles(sourceSeriesFiles(store, "levels", source)),
  )) {
    const key = seriesFileOf(file);
    if (!key) continue;
    const byYear = listed.get(key.dir) ?? new Map<number, { epoch: number; file: string }[]>();
    byYear.set(key.year, [...(byYear.get(key.year) ?? []), { epoch: key.epoch, file }]);
    listed.set(key.dir, byYear);
  }
  // A listing that finds nothing when the store had bounds is a wrong path or a failed list, not a store emptied.
  if (!listed.size && had.size)
    throw new Error(`no ${source} files listed in ${store}, yet it has bounds; keeping them`);

  // Each end of each station: its counted years from that end inward, and
  // the bound kept there, if any.
  type File = { file: string; key: string; window: Span; epoch: number };
  // Pick 0 is first, 1 last, and 2 the earliest preliminary, over the current epoch alone.
  type End = { id: string; pick: 0 | 1 | 2; years: File[][]; at: number; value?: number | null };
  const ends: End[] = [];
  // Each station's current-epoch files, for `screened`.
  const own = new Map<string, File[]>();
  for (const station of stations) {
    const dir = encodeURIComponent(station.source_id);
    const counted = new Map<number, File[]>();
    for (const [year, files] of listed.get(dir) ?? [])
      for (const { epoch, file } of files) {
        const window = epochWindow(station.epochs, epoch);
        if (window)
          counted.set(year, [
            ...(counted.get(year) ?? []),
            { file, key: spanKey(station, epoch, year), window, epoch },
          ]);
      }
    const ascending = [...counted.keys()].sort((x, y) => x - y);
    const current = station.epochs.filter((e) => e.state === "open").at(-1);
    const window = current && epochWindow(station.epochs, current.id);
    // Earlier years are never refetched, so their values aren't looked for.
    const years = ascending
      .filter((y) => y >= thisYear - REFETCH_YEARS)
      .map((y) => counted.get(y)!.filter((f) => f.epoch === current?.id))
      .filter((files) => files.length);
    own.set(
      station.id,
      ascending.flatMap((y) => counted.get(y)!.filter((f) => f.epoch === current?.id)),
    );
    const preliminary: End = { id: station.id, pick: 2, years, at: 0 };
    const prior = known.get(station.id)?.preliminary;
    const time = prior ? Date.parse(prior) : NaN;
    // One from an earlier epoch says nothing of this one's files, so they're read like a new station's.
    const stale = prior && !(window && time >= window[0] && time < window[1]);
    if (prior !== undefined && !stale) {
      // Known, and kept unless a file folded this run holds an earlier one.
      const times = years.flat().flatMap((f) => spans.get(f.key)?.[2] ?? []);
      if (prior) times.push(time);
      preliminary.value = times.length ? Math.min(...times) : null;
    }
    if (!legacy) ends.push(preliminary);
    for (const pick of [0, 1] as const) {
      const years = (pick === 0 ? ascending : ascending.toReversed()).map((y) => counted.get(y)!);
      const end: End = { id: station.id, pick, years, at: 0 };
      const bound = known.get(station.id)?.[pick === 0 ? "first" : "last"];
      const time = bound ? Date.parse(bound) : NaN;
      const year = (pick === 0 ? ascending[0] : ascending.at(-1)) ?? NaN;
      const files = years[0] ?? [];
      if (
        new Date(time).getUTCFullYear() === year &&
        year < thisYear - 1 &&
        files.some((f) => time >= f.window[0] && time < f.window[1]) &&
        !files.some((f) => spans.has(f.key))
      )
        end.value = time;
      ends.push(end);
    }
  }

  // Each end's year is read, files compaction didn't give in batches at once;
  // a year with no counted rows moves the end a year inward.
  let readCount = 0;
  for (let open = ends.filter((e) => e.value === undefined && e.years.length); open.length;) {
    const unread = new Map<string, File>();
    for (const e of open)
      for (const f of e.years[e.at]!) if (!spans.has(f.key)) unread.set(f.key, f);
    await time(`bounds: read files`, () =>
      pool([...chunks([...unread], 100)], concurrency, async (batch) => {
        const read = await readTimeBounds(batch.map(([, f]) => f));
        for (const [key, f] of batch) spans.set(key, read.get(f.file) ?? null);
      }),
    );
    readCount += unread.size;
    for (const e of open) {
      const times = e.years[e.at]!.flatMap((f) => spans.get(f.key)?.[e.pick] ?? []);
      if (times.length) e.value = e.pick === 1 ? Math.max(...times) : Math.min(...times);
      else e.at++;
    }
    open = open.filter((e) => e.value === undefined && e.at < e.years.length);
  }

  console.log(`${source} bounds: read ${readCount} files`);
  const found = Map.groupBy(ends, (e) => e.id);
  const bounds: ({ id: string } & StationBounds)[] = [];
  for (const station of stations) {
    const picked = found.get(station.id)!;
    const [first, last] = picked.filter((e) => e.pick !== 2).map((e) => e.value);
    const preliminary = picked.find((e) => e.pick === 2)?.value;
    // Screened if any file read this run says so, else as known; once screened, always.
    const prior = had.get(station.id)?.screened ?? null;
    const screened = own.get(station.id)!.some((f) => spans.get(f.key)?.[3]) ? true : prior;
    if (typeof first === "number" && typeof last === "number")
      bounds.push({
        id: station.id,
        first: iso(first),
        last: iso(last),
        preliminary: typeof preliminary === "number" ? iso(preliminary) : null,
        screened,
      });
  }
  // A station not in this run, such as one whose store can't be named, keeps
  // what it had; so does one with no counted rows, unless this is a rebuild.
  const here = new Set(stations.map((s) => s.id));
  const bounded = new Set(bounds.map((b) => b.id));
  for (const [id, b] of had)
    if (!bounded.has(id) && (!rebuild || !here.has(id))) bounds.push({ id, ...b });
  await time("bounds: write bounds", () => writeStationBounds(path, bounds, !legacy));
}

/**
 * Set the earliest preliminary value of the stations a backfill read, by ID,
 * and whether they hold a value the source screened, where given, in the
 * source's bounds in `store`, keeping every other station's bounds and their
 * first and last. A station with no row and none gets no row. Returns
 * false, writing nothing, when the bounds have no `preliminary` column yet,
 * since writing one would mark every other station as having none;
 * `compact --rebuild-bounds` fills them in first.
 */
export async function writePreliminary(
  store: string,
  source: string,
  found: Map<string, { preliminary: number | null; screened?: boolean }>,
): Promise<boolean> {
  const path = boundsPath(store, source);
  const bounds = await readStationBounds(path);
  if ([...bounds.values()].some((b) => b.preliminary === undefined)) return false;
  let changed = false;
  for (const [id, { preliminary: time, screened }] of found) {
    const preliminary = time === null ? null : iso(time);
    const had = bounds.get(id);
    if (!had && preliminary === null) continue;
    if (
      (had?.preliminary ?? null) === preliminary &&
      (screened === undefined || (had?.screened ?? null) === screened)
    )
      continue;
    bounds.set(id, {
      first: null,
      last: null,
      ...had,
      preliminary,
      ...(screened === undefined ? {} : { screened }),
    });
    changed = true;
  }
  if (changed)
    await writeStationBounds(
      path,
      [...bounds].map(([id, b]) => ({ id, ...b })),
    );
  return true;
}

function iso(time: number): string {
  return new Date(time).toISOString().replace(/\.\d+Z$/, "Z");
}

/**
 * The epoch a recent row belongs to: its own, or a later open or closed one
 * whose known start is at or before the row's time.
 */
export function epochAt(epochs: Epoch[], row: { time: number; epoch: number }): number {
  let id = row.epoch;
  for (const e of epochs)
    if (
      (e.state === "open" || e.state === "closed") &&
      e.since !== null &&
      Date.parse(e.since) <= row.time
    )
      id = Math.max(id, e.id);
  return id;
}

/** The `days` whole UTC days before `now`, as [start, end). */
export function lastDays(now: number, days = 1): [number, number] {
  const end = Math.floor(now / DAY_MS) * DAY_MS;
  return [end - days * DAY_MS, end];
}

/**
 * Adapters return values in the station's datum; this keeps a file from gaining
 * them when it already holds another, whatever the station list says.
 */
export async function refuseOtherDatum(
  path: string,
  station: Station,
  datums?: string[],
): Promise<void> {
  const held = (datums ?? (await readDatums(path))).filter((d) => d !== station.datum);
  if (held.length)
    throw new Error(`${path} holds ${held.join(", ")}, not ${station.datum}; resolve by hand`);
}

/**
 * Below this lunar tide, in meters (`Station.tide_m`), a tide gauge whose
 * values move in whole centimeters gets still water's two days before a
 * flatline is suspect. A smaller tide, such as Göteborg's 9 cm, can sit on
 * one centimeter for hours at the turn; at 30 cm the level leaves it within
 * about an hour, even a diurnal tide's, so a longer run is a stuck gauge.
 * A change to it, or to `qcFor`'s other limits, adds a version to
 * `RULES_HISTORY` in `src/store/analysis.ts` reaching any station.
 */
export const CENTIMETER_TIDE_M = 0.3;

/**
 * How far, in meters, a tide gauge's level can waver from a run's first value
 * and still count as one flatline: a stuck gauge that dithers by a millimeter
 * either way, which spans 2 mm from the first: QARTOD's flat line test takes
 * values equal within 1 mm of each other. A centimeter flags hours of real
 * water where a small tide turns, as at Berwick, Louisiana. A change to it
 * adds a version to `RULES_HISTORY` in `src/store/analysis.ts`.
 */
export const FLATLINE_M = 0.002;

/**
 * QC's rules for a station, by whether its levels carry a tide
 * (`Station.tidal`, from `src/store/analysis.ts`), the same for every source.
 * Still water, a pooled river, a lake or a creek drained to its sill, holds
 * one level to the centimeter for a day or more, so it gets two days before a
 * flatline counts as suspect, and it sits nearly flat for months and then
 * rises meters in a flood, so a level far outside its own range isn't suspect
 * for that alone, and a pool can be let up for a few hours and back down, so
 * neither is a level held between two steps. A sea without a tide, such as the Baltic, holds a
 * centimeter for a day on calm days too, but a millimeter for hours only when
 * its gauge is stuck, so it keeps six hours where its values move in
 * millimeters. Tidal water never holds still that long, so it gets six hours,
 * counting a level within `FLATLINE_M` of a run's first as unchanged,
 * or two days where its tide is under `CENTIMETER_TIDE_M` and its values move
 * in whole centimeters. A tidal river or lake still floods, so it keeps the
 * outlier check off, and its tide is too far from harmonic for the residual
 * jumps; tidal water of any other kind, or none, keeps both. A
 * station with no verdict yet is judged by its kind: a river or lake as
 * still, anything else as tidal, as a tide gauge is, since sources such as
 * RWS and REFMAR leave their tide gauges' kind unset.
 */
export function qcFor(station: Pick<Station, "kind" | "tidal" | "tide_m">): QcOptions {
  const river = station.kind === "river" || station.kind === "lake";
  if (!(station.tidal ?? !river))
    return station.kind === "coastal"
      ? { centimeter_flatline_s: 48 * 3600, outliers: false, held: false }
      : { flatline_s: 48 * 3600, outliers: false, held: false };
  const small = station.tide_m != null && station.tide_m < CENTIMETER_TIDE_M;
  return {
    flatline_m: FLATLINE_M,
    ...(small ? { centimeter_flatline_s: 48 * 3600 } : {}),
    ...(river ? { outliers: false } : { jumps: true }),
  };
}

/** Run `work` over `items`, `concurrency` at a time. */
export async function pool<T>(
  items: T[],
  concurrency: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: concurrency }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  });
  await Promise.all(workers);
}

/**
 * `pool`, but an item whose turn comes after `until` isn't started. Returns
 * those, in order.
 */
export async function poolUntil<T>(
  items: T[],
  concurrency: number,
  until: number,
  work: (item: T) => Promise<void>,
  now = Date.now,
): Promise<T[]> {
  const left: T[] = [];
  await pool(items, concurrency, (item) =>
    now() > until ? Promise.resolve(void left.push(item)) : work(item),
  );
  return left;
}

/** The summary as Markdown, for the log and `$GITHUB_STEP_SUMMARY`. */
/** How many of each list `formatSummary` shows by default. */
export const SUMMARY_LISTED = 20;

export function formatSummary(s: RunSummary, listed = SUMMARY_LISTED): string {
  const lines = [
    `### ${s.title}`,
    "",
    "| Stations | Updated | Stale | Failed | Values written | Files written |",
    "| -: | -: | -: | -: | -: | -: |",
    `| ${s.stations} | ${s.updated} | ${s.stale.length} | ${s.failed.length} | ${s.values} | ${s.files} |`,
  ];
  if (s.dropped?.count) lines.push("", `Left out ${s.dropped.describe()}.`);
  const phases = Object.entries(s.seconds ?? {});
  if (phases.length) {
    lines.push("", "| Phase | Seconds |", "| - | -: |");
    for (const [phase, took] of phases) lines.push(`| ${phase} | ${took.toFixed(1)} |`);
  }
  for (const [what, items] of [
    ["Failed", s.failed],
    ["Stale", s.stale],
    ["Waiting on a held datum change", s.waiting],
    ["Warnings", s.warned ?? []],
  ] as const)
    if (items.length) {
      lines.push("", `${what}${items.length > listed ? ` (first ${listed})` : ""}:`, "");
      for (const item of items.slice(0, listed)) {
        const lost = what === "Stale" ? s.droppedBy?.get(item) : undefined;
        lines.push(`- ${item}${lost ? `: its fetch left out ${lost.describe()}` : ""}`);
      }
    }
  return lines.join("\n") + "\n";
}

export { chunks };

export function emptySummary(title: string, stations: number): RunSummary {
  return { title, stations, updated: 0, stale: [], failed: [], waiting: [], values: 0, files: 0 };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
