/**
 * The years each station's levels came back for, by datum epoch:
 * `<source>/.state/backfilled.json`, a row per station and epoch with its
 * ranges of UTC years, `[from, to)`. Publish turns this and the inventory
 * into each station's `missing_years` and its source's `backfill` in
 * `sources.json`. An optional `invalidated` list records disproved cache
 * entries even when the epoch has no completed years.
 *
 * Backfill records the whole years of its run that each epoch's span reaches
 * into, values or empty, leaving out a year whose fetch failed; a run stopped
 * partway records nothing for the stations it was walking. Compaction records
 * a year it folds a station's values from January 1 of, since it carries
 * such a year whole. Whether an empty answer means the source has nothing is
 * publish's call (`missingYears`), from the files as they are then. Ranges
 * are by epoch, so a new epoch, or one a split ends, never inherits years
 * another's walk answered.
 */
import { COMPACTED_SINCE, epochSpans } from "./backfill.ts";
import { EMPTY_KEEP_DAYS } from "./empty-years.ts";
import { splitStarts } from "./epochs.ts";
import type { Epoch, Source, StoredStation } from "./schema.ts";
import { readJsonArray, writeJsonArray } from "./store/parquet.ts";
import { backfilledPath } from "./store/paths.ts";
import { readYears } from "./store/years.ts";

export type Ranges = [number, number][];
/** By station ID, then epoch ID. */
export type Backfilled = Map<string, Map<number, Ranges>> & {
  // A cached answer can outlive a failed write to empty.json. Keep its
  // invalidation with the retraction until the cache itself expires.
  invalidated?: Map<string, { id: string; epoch: number; at: number; reopen?: true }>;
};

type Coverage = {
  id: string;
  epoch: number;
  years: Ranges;
  invalidated?: { key: string; at: number; reopen?: boolean }[];
};

/** A source's record; empty when it has none. */
export async function readBackfilled(store: string, source: string): Promise<Backfilled> {
  const rows = ((await readJsonArray(backfilledPath(store, source))) ?? []) as Coverage[];
  const record: Backfilled = new Map();
  for (const r of rows) {
    for (const { key, at, reopen } of r.invalidated ?? [])
      (record.invalidated ??= new Map()).set(key, {
        id: r.id,
        epoch: r.epoch,
        at,
        ...(reopen && { reopen }),
      });
    if (!r.years.length) continue;
    if (!record.has(r.id)) record.set(r.id, new Map());
    record.get(r.id)!.set(r.epoch, r.years);
  }
  return record;
}

export async function writeBackfilled(
  store: string,
  source: string,
  record: Backfilled,
): Promise<void> {
  const rows = [...record]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([id, epochs]) =>
      [...epochs].sort(([a], [b]) => a - b).map(([epoch, years]) => ({ id, epoch, years })),
    );
  if (record.invalidated?.size) {
    const byEpoch = new Map<string, Coverage>(rows.map((r) => [`${r.id} ${r.epoch}`, r]));
    const cutoff = Date.now() - EMPTY_KEEP_DAYS * 86_400_000;
    for (const [key, { id, epoch, at, reopen }] of record.invalidated) {
      // A missed campaign update remains due even after the empty answer expires.
      if (!reopen && at < cutoff) continue;
      const k = `${id} ${epoch}`;
      const row: Coverage = byEpoch.get(k) ?? { id, epoch, years: [] };
      // DuckDB unifies object keys across rows. Fixed fields keep a
      // station's cache keys out of every other station's record.
      (row.invalidated ??= []).push({ key, at, reopen: !!reopen });
      byEpoch.set(k, row);
    }
    // Include the optional field in the first rows sampled by read_json.
    const saved = [...byEpoch.values()].sort(
      (a, b) => Number(!!b.invalidated) - Number(!!a.invalidated),
    );
    return writeJsonArray(backfilledPath(store, source), saved);
  }
  await writeJsonArray(backfilledPath(store, source), rows);
}

/**
 * The whole UTC years a run over [start, end) asks for: those from its first
 * January 1 to its last, and the current year too when the run reaches the
 * present. Null when that's none.
 */
export function wholeYears(start: Date, end: Date, now: number): [number, number] | null {
  const startYear = start.getUTCFullYear();
  const from = start.getTime() === Date.UTC(startYear, 0, 1) ? startYear : startYear + 1;
  const endYear = end.getUTCFullYear();
  // A year the run ends partway through counts only when that's the present; later years can't have values yet.
  const boundary = end.getTime() === Date.UTC(endYear, 0, 1);
  const to = Math.min(
    boundary || end.getTime() < now ? endYear : endYear + 1,
    new Date(now).getUTCFullYear() + 1,
  );
  return from < to ? [from, to] : null;
}

/** `ranges` with [from, to) added, merged where they touch, in order. */
export function addRange(ranges: Ranges, from: number, to: number): Ranges {
  const merged: Ranges = [];
  for (const [a, b] of [...ranges, [from, to] as [number, number]].sort((x, y) => x[0] - y[0])) {
    const last = merged.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

/** Add `year` to a station's epoch in `record`. */
export function recordYear(record: Backfilled, id: string, epoch: number, year: number): void {
  if (!record.has(id)) record.set(id, new Map());
  const epochs = record.get(id)!;
  epochs.set(epoch, addRange(epochs.get(epoch) ?? [], year, year + 1));
}

/** A rejected response without a file disproves a previous empty answer. */
export function forgetYear(record: Backfilled, id: string, epoch: number, year: number): void {
  const epochs = record.get(id);
  const ranges = epochs?.get(epoch);
  if (!epochs || !ranges) return;
  const kept: Ranges = [];
  for (const [a, b] of ranges) {
    if (year < a || year >= b) kept.push([a, b]);
    else {
      if (a < year) kept.push([a, year]);
      if (year + 1 < b) kept.push([year + 1, b]);
    }
  }
  if (kept.length) epochs.set(epoch, kept);
  else epochs.delete(epoch);
  if (!epochs.size) record.delete(id);
}

/** `record` with every range of `added` merged in. */
export function mergeBackfilled(record: Backfilled, added: Backfilled): Backfilled {
  for (const [id, epochs] of added)
    for (const [epoch, ranges] of epochs)
      for (const [from, to] of ranges)
        for (let y = from; y < to; y++) recordYear(record, id, epoch, y);
  return record;
}

const DAY_MS = 86_400_000;

/** The longest any source serves a station's last days for (`pollOnly`), in days: PEGELONLINE's 31. */
export const POLL_ONLY_DAYS = 31;

/** Whether [from, to), in milliseconds, reaches into UTC `year`. */
const into = (from: number, to: number, year: number) =>
  from < Date.UTC(year + 1, 0, 1) && to > Date.UTC(year, 0, 1);

/**
 * Record a station's walk over [start, end): each of its whole years
 * (`wholeYears`) that an epoch's span (`epochSpans`) reaches into goes to that
 * epoch, unless it's in `failed`, as `<epoch> <year>`. A year an epoch starts partway through
 * counts, since the walk asked for all of it the epoch holds. The current
 * year counts only for a live station, which compaction carries on from
 * here; another's later months would go unasked.
 */
export function recordWalk(
  record: Backfilled,
  { id, live }: { id: string; live: boolean },
  spans: { epoch: Pick<Epoch, "id">; from: Date; to: Date }[],
  start: Date,
  end: Date,
  now: number,
  failed: Set<string> = new Set(),
): void {
  const years = wholeYears(start, end, now);
  if (!years) return;
  const last = live ? years[1] : Math.min(years[1], new Date(now).getUTCFullYear());
  for (const { epoch, from, to } of spans)
    for (let y = years[0]; y < last; y++)
      if (!failed.has(`${epoch.id} ${y}`) && into(from.getTime(), to.getTime(), y))
        recordYear(record, id, epoch.id, y);
}

/**
 * The first and last UTC years of the record a source states for a station
 * (`recordSpan`), outside which it has nothing; infinite for an end it
 * doesn't state.
 */
export function statedYears(
  source: Pick<Source, "recordSpan">,
  station: StoredStation,
): [number, number] {
  const stated = source.recordSpan?.(station);
  return [
    stated?.first ? new Date(stated.first).getUTCFullYear() : -Infinity,
    stated?.last ? new Date(stated.last).getUTCFullYear() : Infinity,
  ];
}

/** What `missingYears` knows of one station. */
export type StationYears = {
  /** Years with a file of levels inside its epoch's span. */
  files: Set<number>;
  /** Years with a file in any epoch, which bound the station's record. */
  stored: Set<number>;
  /** Whether a range of an epoch whose span reaches into the year covers it. */
  asked: (year: number) => boolean;
  /**
   * Whether any epoch's span reaches into the year, within any record the
   * source states, so a backfill can get values for it.
   */
  reachable: (year: number) => boolean;
  /** Whether the station is inactive, so years after its record are empty, not unpublished yet. */
  closed: boolean;
  /** Whether the source is polled hourly, so compaction may have written the station's files from `COMPACTED_SINCE` on. */
  compacted: boolean;
  /**
   * Years between the first and last of the station's series whose files in it
   * hold no more hours than a local-time source's offset from UTC puts
   * in them from a neighbouring local year, at a source whose empty answer
   * isn't sure: the year's own local year may have no values.
   */
  thin?: Set<number>;
};

/**
 * The years from `since` to `through`, inclusive, not accounted for at a station.
 * A year counts as had when:
 *
 * - no epoch's span reaches into it, so no backfill can ask for it, as before
 *   a current epoch whose source serves only its current reference, or it's
 *   outside the record the source states for the station (`recordSpan`);
 * - it has a file and every other reachable epoch has a file or recorded walk, at a source that isn't polled hourly, or before
 *   `COMPACTED_SINCE`, when only backfill wrote them;
 * - it has a file, at an hourly source from then on, and a range covers it,
 *   since compaction began in November 2026 and writes a station's first
 *   year from when it was first polled; compaction adds a year to the record
 *   when it folds the station's values from the year's start;
 * - or a range covers it with no file, and the empty answer is sure: the
 *   source answers an outage with an error (`emptyMeansNone`), or the year is
 *   before the station's first stored year or, for an inactive station, after
 *   its last, outside its record. At a source whose empty answer isn't sure,
 *   an empty year within the record may be an outage, so it stays missing, and
 *   so does every year of a station with nothing stored, unless its source
 *   serves it only its last days (see `backfillStatus`). An outage that answers empty at either end of a record
 *   goes unnoticed.
 *
 * Where one reachable epoch has a file, a recorded empty walk of another
 * epoch in that year suffices even at a source whose empty answers are uncertain.
 * A file of a `thin` year doesn't count: it may hold only a neighbouring
 * local year's hours, so the year is judged as one with no file.
 */
export function missingYears(
  station: StationYears,
  emptyMeansNone: boolean,
  since: number,
  through: number,
): number[] {
  const { files, stored, asked, reachable, closed, compacted, thin } = station;
  const first = Math.min(...stored);
  const last = Math.max(...stored);
  const sure = (y: number) =>
    emptyMeansNone || (stored.size > 0 && (y < first || (closed && y > last)));
  const missing: number[] = [];
  for (let y = since; y <= through; y++) {
    const had = !reachable(y)
      ? true
      : files.has(y) && !thin?.has(y)
        ? y < COMPACTED_SINCE || !compacted || asked(y)
        : asked(y) && sure(y);
    if (!had) missing.push(y);
  }
  return missing;
}

/**
 * A source's completeness: `since`, the first year any of `stations` has a
 * file of levels, and each station's `missingYears` from then on: to this
 * year for a live station, which compaction carries, and otherwise to the
 * year after its last stored one or the last year a range covers, whichever
 * is later, so a run cut short shows, but not this year, which only a
 * refetch brings. Where the source states a station's record (`recordSpan`),
 * only its years are judged, and a station that isn't live is judged through
 * its last. One with nothing stored whose stated record ends before `since`
 * has no year to judge, so it gets none. One its source serves only its last days of (`pollOnly`)
 * misses none once anything is stored, since no backfill can add to its past years. With nothing stored, a live one
 * is judged only from the year `POLL_ONLY_DAYS` back, and one that isn't live misses none. A station a run marked in the inventory may have files
 * without rows, and one whose epochs can't be walked has no span, so neither
 * has any. Null where the source has no inventory, so which years it holds
 * isn't known.
 */
export async function backfillStatus(
  store: string,
  source: Pick<Source, "metadata" | "overrides" | "recordSpan" | "pollOnly">,
  stations: Pick<StoredStation, "id" | "products" | "epochs" | "live" | "status">[],
  now: number,
): Promise<{ since: number | null; missing: Map<string, number[]> } | null> {
  const id = source.metadata.id;
  const rows = await readYears(store, id);
  if (!rows) return null;
  const record = await readBackfilled(store, id);
  // Only the listed stations', so one withheld or removed doesn't move `since`.
  const byId = new Map(stations.map((s) => [s.id, s]));
  const byFile = new Map<string, { epoch: number; year: number; hours: number }[]>();
  const marked = new Set<string>();
  let first = Infinity;
  for (const { id: station, epoch, year, hours } of rows.values()) {
    if (!byId.has(station)) continue;
    if (year === null || epoch === null) {
      marked.add(station);
      continue;
    }
    first = Math.min(first, year);
    if (!byFile.has(station)) byFile.set(station, []);
    // A row without hours isn't known to be thin.
    byFile.get(station)!.push({ epoch, year, hours: hours ?? Infinity });
  }
  // A source on local time puts the first hours of each local year in the UTC year before, ahead of UTC, or its
  // last hours in the UTC year after, behind it.
  const offset = Math.max(0, ...(source.metadata.utc_offsets ?? [0, 0]).map(Math.abs));
  const since = Number.isFinite(first) ? first : null;
  const missing = new Map<string, number[]>();
  if (since === null) return { since, missing };
  const current = new Date(now).getUTCFullYear();
  for (const s of stations) {
    if (!s.products.includes("levels") || marked.has(s.id)) continue;
    // What a backfill from `since` to now would walk; a station with no open epoch has none.
    let spans: { epoch: number; from: number; to: number }[];
    try {
      spans = epochSpans(
        s.epochs,
        new Date(Date.UTC(since, 0, 1)),
        new Date(Date.UTC(current + 1, 0, 1)),
        source.metadata.archive,
        splitStarts(source.overrides?.splits?.[s.id], source.metadata.utc_offsets ?? [0, 0]),
      ).map(({ epoch, from, to }) => ({ epoch: epoch.id, from: from.getTime(), to: to.getTime() }));
    } catch {
      continue;
    }
    // The whole years of the station's stated record, outside which its source has nothing.
    const [firstYear, statedLast] = statedYears(source, s as StoredStation);
    // -Infinity where no last year is stated, so it sets no year to judge through.
    const lastYear = Number.isFinite(statedLast) ? statedLast : -Infinity;
    const from = Number.isFinite(firstYear) ? Date.UTC(firstYear, 0, 1) : -Infinity;
    const to = Number.isFinite(lastYear) ? Date.UTC(lastYear + 1, 0, 1) : Infinity;
    spans = spans
      .map((span) => ({
        epoch: span.epoch,
        from: Math.max(span.from, from),
        to: Math.min(span.to, to),
      }))
      .filter((span) => span.from < span.to);
    const ranges = record.get(s.id) ?? new Map<number, Ranges>();
    const files = new Set<number>();
    const fileEpochs = new Set<string>();
    const stored = new Set<number>();
    const hours = new Map<number, number>();
    for (const { epoch, year, hours: h } of byFile.get(s.id) ?? []) {
      stored.add(year);
      // A file outside the span a walk of its epoch reaches, as after a split, isn't in the station's series.
      if (spans.some((span) => span.epoch === epoch && into(span.from, span.to, year))) {
        files.add(year);
        fileEpochs.add(`${epoch} ${year}`);
        hours.set(year, (hours.get(year) ?? 0) + h);
      }
    }
    // An unfinished split can still be the first or last file year inside the series.
    const firstFile = Math.min(...hours.keys());
    const lastFile = Math.max(...hours.keys());
    const pollOnly = source.pollOnly?.(s as StoredStation) ?? false;
    // The poller's files are all the record a backfill can't add to, so with any of them in its series it's whole,
    // and one the poller no longer polls, with none, has nothing it can gain.
    if (pollOnly && (files.size || !s.live)) {
      missing.set(s.id, []);
      continue;
    }
    // A file on one side of a datum change says nothing about the other.
    const covers = (y: number, test: (epoch: number) => boolean) =>
      spans.every((span) => !into(span.from, span.to, y) || test(span.epoch));
    const walked = (epoch: number, y: number) =>
      (ranges.get(epoch) ?? []).some(([a, b]) => a <= y && y < b);
    for (const y of files)
      if (!covers(y, (epoch) => fileEpochs.has(`${epoch} ${y}`) || walked(epoch, y)))
        files.delete(y);
    const asked = (y: number) =>
      covers(
        y,
        (epoch) =>
          ((y < COMPACTED_SINCE || !source.metadata.hourly) && fileEpochs.has(`${epoch} ${y}`)) ||
          walked(epoch, y),
      );
    if (!stored.size && lastYear !== -Infinity && lastYear < since) continue;
    let end = lastYear;
    for (const y of stored) end = Math.max(end, y + 1);
    for (const r of ranges.values()) for (const [, b] of r) end = Math.max(end, b - 1);
    // On January 1 compaction hasn't folded the new year yet, so a live station is judged to the last.
    const live = now >= Date.UTC(current, 0, 2, 1) ? current : current - 1;
    // Never before `since`, so a station with nothing judged isn't complete for want of years.
    const through = Math.max(
      since,
      s.live ? live : Math.min(current - 1, end === -Infinity ? current : end),
    );
    missing.set(
      s.id,
      missingYears(
        {
          files,
          stored,
          asked,
          reachable: (y) => spans.some((span) => into(span.from, span.to, y)),
          closed: s.status === "inactive",
          compacted: source.metadata.hourly,
          // The series' first and last years' few hours are the record's ends, not a gap, a source whose empty
          // answer is sure has only what it sent, and a source on UTC has no neighbouring local year.
          thin: new Set(
            source.metadata.empty_means_none || offset === 0
              ? []
              : [...hours]
                  .filter(([y, h]) => h <= offset && y > firstFile && y < lastFile)
                  .map(([y]) => y),
          ),
        },
        source.metadata.empty_means_none ?? false,
        // One whose source serves only its last days can gain no year before the one `POLL_ONLY_DAYS` back.
        pollOnly
          ? Math.max(
              since,
              Math.min(through, new Date(now - POLL_ONLY_DAYS * DAY_MS).getUTCFullYear()),
            )
          : since,
        through,
      ),
    );
  }
  return { since, missing };
}
