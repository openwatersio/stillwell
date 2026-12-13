import {
  EMPTY_YEAR,
  exists,
  listFiles,
  readRows,
  readYearStats,
  writeTable,
  type YearStats,
} from "./parquet.ts";
import { FILES, FLAG_COUNTS } from "./files.ts";
import { seriesFileOf, seriesPath, sourceSeriesFiles, yearsPath } from "./paths.ts";
import type { Timer } from "./recent.ts";
import { reaches, type SpanFile } from "../span.ts";

/**
 * A source's year files of levels, `<source>/inventory.parquet`: a row
 * per file with `id`, `epoch`, `year`, its `path`, `hours`, a count of values for each
 * flag and `version`, sorted by `id`, `epoch` and `year`, so a reader can
 * tell a year with no file from one it failed to read, and see which years
 * changed. A row with no `epoch` or `year` marks a station whose files a run
 * is writing: until it's gone, its other rows may be out of date and a year
 * may have a file with no row or with only the fetch's counts.
 *
 * Every run that writes a source's year files writes this, in the source's
 * group: backfill and requalify mark each batch of stations before writing
 * and set their rows after, compaction does the same for the stations it
 * folds, then lists the source's files to drop rows whose file is gone and
 * read the files of marked stations (left by a run that stopped partway) or
 * with no row. `delete-years` marks its station, deletes the files, then drops their rows and its mark. `withhold` and each refresh drop withheld stations' rows, and
 * reconcile leaves them out. A source without one gets none until `ingest
 * inventory <source>` reads every file. A writer that doesn't keep it, such as an
 * older build after a rollback, leaves rows out of date until `ingest inventory
 * <source> --rebuild-inventory`.
 */
export type YearRow = {
  id: string;
  epoch: number | null;
  year: number | null;
} & Partial<YearStats> &
  Partial<SpanCounts>;

/**
 * The levels outside `SPAN_M` (src/span.ts) the source sent for each month of
 * a year file, January first, below the span and above it, as the last fetch
 * that got a level in the month counted them (`monthCounts` in
 * src/backfill.ts). A fetch counts a month it reaches whole, and from the
 * epoch's start the month an epoch starts in, whose earlier part is another
 * file's; it blanks one it reaches only part of, and the months outside the
 * file's epoch. A month it got nothing in keeps its count. A month no fetch
 * has counted is null, and a file no fetch has counted has neither list. Only
 * a fetch sees them, since every write leaves them out, so a rewrite from
 * stored rows (compaction, requalify, `misplaced`, a reconcile's read) keeps
 * the counts the file had. A level that isn't a number is on neither side,
 * and isn't counted.
 *
 * Some counts can be missing or stale until the year is fetched again: a
 * backfill stopped after writing a file and before setting its row leaves the
 * counts of the fetch before, and a build
 * from before the columns that rewrites the inventory leaves them out, which
 * reads as not counted, never as a wrong count.
 */
export interface SpanCounts {
  below_span: (number | null)[] | null;
  above_span: (number | null)[] | null;
}

/**
 * What a fetch found for each month it got a level in, by month (0 for
 * January): the levels below and above the span, or null for a month it
 * reached only part of or that lies outside the file's epoch.
 */
export type MonthCounts = Map<number, [number, number] | null>;

/** A file's counts with a fetch's `months` laid over them. */
export function withMonths(had: Partial<SpanCounts> | undefined, months: MonthCounts): SpanCounts {
  const below = had?.below_span ? [...had.below_span] : Array<number | null>(12).fill(null);
  const above = had?.above_span ? [...had.above_span] : Array<number | null>(12).fill(null);
  for (const [month, count] of months) {
    below[month] = count?.[0] ?? null;
    above[month] = count?.[1] ?? null;
  }
  return { below_span: below, above_span: above };
}

/** A row's counts, to carry onto a row for the same file read or written again. */
const countsOf = (row: YearRow | undefined): Partial<SpanCounts> =>
  row?.below_span ? { below_span: row.below_span, above_span: row.above_span ?? null } : {};

/** A list column as DuckDB returns it, or null. */
function counts(value: unknown): (number | null)[] | null {
  if (value === null || value === undefined) return null;
  const items = (value as { items?: unknown[] }).items ?? (value as unknown[]);
  return items.map((n) => (n === null ? null : Number(n)));
}

/** A year file of levels' station, epoch and year, from its path; null for any other file. */
export function fileKey(
  source: string,
  file: string,
): { id: string; epoch: number; year: number } | null {
  const key = seriesFileOf(file);
  if (!key || key.source !== source || key.product !== "levels") return null;
  try {
    return { id: `${source}/${decodeURIComponent(key.dir)}`, epoch: key.epoch, year: key.year };
  } catch {
    // Not a directory ingest wrote, such as a stray `100%`.
    return null;
  }
}

/** Every year file of levels a source has in `store`, in every epoch. */
export async function listLevelFiles(store: string, source: string): Promise<string[]> {
  return listFiles(sourceSeriesFiles(store, "levels", source));
}

const key = (r: Pick<YearRow, "id" | "epoch" | "year">) => `${r.id} ${r.epoch} ${r.year}`;

/**
 * The most hours of a year file that can hold a `good` or `preliminary` value, which are what
 * levels are compared by: its `hours`, or its count of such values where that's smaller. The
 * counts are of values, so a series finer than hourly can hold far fewer such hours: this can
 * rule a year out, and only reading it shows it's in.
 */
export function usableHours(r: Pick<YearRow, "hours" | "flags">): number {
  const { hours = 0, flags } = r;
  if (!flags?.some((n) => n > 0)) return hours;
  return Math.min(hours, flags[FLAGS.indexOf("good")]! + flags[FLAGS.indexOf("preliminary")]!);
}

/** A source's rows by `key`, or null when it has no file yet. */
export async function readYears(
  store: string,
  source: string,
): Promise<Map<string, YearRow> | null> {
  const path = yearsPath(store, source);
  if (!(await exists(path))) return null;
  const rows = await readRows(path);
  return new Map(
    rows.map((r) => {
      const row: YearRow = {
        id: String(r.id),
        epoch: r.epoch === null ? null : Number(r.epoch),
        year: r.year === null ? null : Number(r.year),
      };
      if (r.version !== null)
        Object.assign(row, {
          hours: Number(r.hours),
          flags: FLAGS.map((f) => Number(r[f])),
          version: String(r.version),
        });
      // An inventory written before the counts were kept has no such columns.
      const below = counts(r.below_span);
      if (below) Object.assign(row, { below_span: below, above_span: counts(r.above_span) });
      return [key(row), row];
    }),
  );
}

const FLAGS = FLAG_COUNTS;

/**
 * Each station's share of its levels not flagged suspect or bad, over every
 * year file of a source's inventory `rows`; none for a station marked as being
 * written.
 */
export function usableShares(rows: YearRow[]): Map<string, number> {
  // A marked station's rows may be out of date mid-rewrite, so its share is unknown.
  const marked = new Set(rows.filter((r) => r.year === null).map((r) => r.id));
  const totals = new Map<string, [number, number]>();
  for (const { id, flags } of rows) {
    if (!flags || marked.has(id)) continue;
    const [usable, all] = totals.get(id) ?? [0, 0];
    totals.set(id, [
      usable + flags[0]! + flags[1]! + flags[2]!,
      all + flags.reduce((a, b) => a + b, 0),
    ]);
  }
  return new Map([...totals].map(([id, [usable, all]]) => [id, all ? usable / all : 1]));
}

/** A station's levels outside the span, over every month counted, and the years that hold them. */
export interface OutOfSpan {
  below: number;
  above: number;
  years: number[];
}

/**
 * Each station of a source's inventory `rows` whose counted months hold a
 * level outside the span, with the totals over every epoch. Given each file's
 * `window`, the times its epoch's files count in (`epochWindow` in
 * src/store/recent.ts), only the months that reach into it count, so a
 * split dated into a file's past stops counting the months the next epoch
 * took, and a file whose epoch has no window, such as a held one, counts
 * none. Publish gives a rejected epoch its own span, as the fill-value rule
 * judges its file (`spanWindow` in src/store/recent.ts), since readers still
 * serve it: a time its file and the file of the epoch that took it back both
 * counted counts in each. The month a split falls in counts in both files,
 * each for what it counted: a file counted before the split keeps that
 * month's count whole until its year is fetched again.
 */
export function outOfSpan(
  rows: YearRow[],
  window: (id: string, epoch: number) => [number, number] | null = () => [-Infinity, Infinity],
): Map<string, OutOfSpan> {
  const found = new Map<string, OutOfSpan>();
  for (const r of rows) {
    if (r.year === null || r.epoch === null) continue;
    const span = window(r.id, r.epoch);
    if (!span) continue;
    const year = r.year;
    const sum = (months: (number | null)[] | null | undefined) =>
      (months ?? []).reduce<number>((a, n, m) => a + (reaches(year, m, span) ? (n ?? 0) : 0), 0);
    const [below, above] = [sum(r.below_span), sum(r.above_span)];
    if (!below && !above) continue;
    const station = found.get(r.id) ?? { below: 0, above: 0, years: [] };
    station.below += below;
    station.above += above;
    if (!station.years.includes(year)) station.years.push(year);
    found.set(r.id, station);
  }
  for (const station of found.values()) station.years.sort((a, b) => a - b);
  return found;
}

/**
 * Each of `stations`' year files in `rows`, with its epoch's `window` and
 * whether the epoch is `rejected` (`spanWindow` in src/store/recent.ts), the
 * window null where the epoch counts nowhere (a held one, or one the station
 * doesn't list), and its counts, for a rule over them (`sentOutsideSpan` in
 * src/span.ts); a station with no row has none. A
 * station marked as being written is left out, so the rule leaves it
 * undecided, since its rows may be out of date.
 */
export function spanFiles(
  rows: YearRow[],
  stations: string[],
  window: (id: string, epoch: number) => Pick<SpanFile, "window" | "rejected">,
): Map<string, SpanFile[]> {
  const files = new Map(stations.map((id) => [id, [] as SpanFile[]]));
  const marked = new Set<string>();
  for (const r of rows) {
    if (r.year === null || r.epoch === null) {
      marked.add(r.id);
      continue;
    }
    files.get(r.id)?.push({
      year: r.year,
      ...window(r.id, r.epoch),
      below_span: r.below_span ?? null,
      above_span: r.above_span ?? null,
    });
  }
  for (const id of marked) files.delete(id);
  return files;
}

export async function writeYears(store: string, source: string, rows: YearRow[]): Promise<void> {
  await writeTable(
    yearsPath(store, source),
    rows.map(({ flags, below_span = null, above_span = null, ...r }) => ({
      ...r,
      below_span,
      above_span,
      path:
        r.epoch === null || r.year === null
          ? null
          : seriesPath("", "levels", source, r.id.slice(source.length + 1), r.year, r.epoch),
      ...Object.fromEntries(FLAGS.map((f, i) => [f, flags?.[i] ?? null])),
    })),
    FILES.inventory,
  );
}

/**
 * Mark stations as being written, before a run writes their files. Returns
 * the stations it marked. Leave out any whose write may have failed when
 * passing these to `commitYears`. The next reconcile reads their files
 * and those of any station an earlier run left marked. Does nothing
 * for a source without the file, which `ingest inventory` starts.
 */
export async function markYears(store: string, source: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await readYears(store, source);
  if (!rows) return [];
  const marked = ids.filter((id) => !rows.has(markKey(id)));
  if (!marked.length) return [];
  for (const id of marked) rows.set(markKey(id), { id, epoch: null, year: null });
  await writeYears(store, source, [...rows.values()]);
  return marked;
}

const markKey = (id: string) => key({ id, epoch: null, year: null });

/**
 * Set the rows of the files a run wrote, by path, and clear the marks it
 * set, `marked`. A file it didn't write keeps its row. A written file keeps
 * its counts of levels outside the span, unless the run fetched its months
 * (`counted`), which a file with a row takes whether or not it was written.
 * A null entry in `written` means COPY succeeded but the statistics failed.
 * A new file then has a row with counts alone until reconcile reads it.
 * A direct read can also confirm a file (`present`) whose row a previous
 * writer never saved. A refetch that changes no stored values still counts.
 */
export async function commitYears(
  store: string,
  source: string,
  marked: string[],
  written: ReadonlyMap<string, YearStats | null>,
  counted: Map<string, MonthCounts> = new Map(),
  present: ReadonlySet<string> = new Set(),
  absent: ReadonlySet<string> = new Set(),
): Promise<void> {
  if (!marked.length && !written.size && !counted.size && !absent.size) return;
  const rows = await readYears(store, source);
  if (!rows) return;
  for (const id of marked) rows.delete(markKey(id));
  for (const file of absent) {
    const at = fileKey(source, file);
    if (at) rows.delete(key(at));
  }
  for (const [file, stats] of written) {
    const at = fileKey(source, file);
    if (!at) continue;
    if (!stats) rows.set(markKey(at.id), { id: at.id, epoch: null, year: null });
    rows.set(key(at), { ...rows.get(key(at)), ...at, ...stats });
  }
  for (const [file, months] of counted) {
    const at = fileKey(source, file);
    if (!at) continue;
    const row = rows.get(key(at));
    if (!row) {
      if (!present.has(file)) continue;
      rows.set(markKey(at.id), { id: at.id, epoch: null, year: null });
    }
    rows.set(key(at), { ...(row ?? at), ...withMonths(row, months) });
  }
  await writeYears(store, source, [...rows.values()]);
}

/**
 * Bring a source's rows in line with its files in `store`: drop rows whose
 * file is gone or whose station `keep` refuses, such as a withheld one, and
 * read the files with no row, or whose station is marked or in `reread`,
 * then clear every mark. A source without the file gets none unless `start`;
 * `rebuild` reads every file, keeping counts from the previous inventory. It
 * reads at most `limit` files and every 5,000 writes what it has, with the
 * stations it hasn't finished marked, so the next run resumes where it was.
 * A file that can't be read keeps any old row and its station marked, so it's
 * read again next time. Returns how many files it read and the ones it
 * couldn't, or null when the source has no file and it didn't start one.
 */
export async function reconcileYears(
  store: string,
  source: string,
  {
    start = false,
    rebuild = false,
    keep = () => true,
    reread = [],
    limit = Infinity,
    concurrency = 8,
    time = (_, work) => work(),
  }: {
    start?: boolean;
    rebuild?: boolean;
    keep?: (id: string) => boolean;
    reread?: string[];
    limit?: number;
    concurrency?: number;
    time?: Timer;
  } = {},
): Promise<{ read: number; failed: string[] } | null> {
  // A transient read error during a rebuild mustn't erase fetch-only counts.
  const had = await time("reconcile: read years", () => readYears(store, source));
  if (!had && !start && !rebuild) return null;
  const rows = new Map<string, YearRow>();
  const marked = new Set([
    ...[...(had?.values() ?? [])].filter((r) => r.year === null).map((r) => r.id),
    ...reread,
  ]);
  const files = await time("reconcile: list files", () => listLevelFiles(store, source));
  // A listing that finds nothing when there are rows is a wrong path or a failed list, not a store emptied.
  if (!files.length && [...(had?.values() ?? [])].some((r) => r.year !== null))
    throw new Error(`no ${source} files listed in ${store}, yet it has years; keeping them`);
  const unread: string[] = [];
  // Files left to read, by station, so a write partway marks the unfinished ones.
  const pending = new Map<string, number>();
  const consider = (file: string) => {
    const at = fileKey(source, file);
    if (!at || !keep(at.id)) return;
    const row = had?.get(key(at));
    // A failed read or a save partway keeps the last fetch's counts under
    // the station's mark. The file can't tell us what the fetch left out.
    if (row) rows.set(key(at), row);
    if (rebuild || !row?.version || marked.has(at.id)) {
      unread.push(file);
      pending.set(at.id, (pending.get(at.id) ?? 0) + 1);
    }
  };
  for (const file of files) consider(file);
  // A short listing can omit a live file. Compare inventory keys because
  // DuckDB normalizes directory paths. A dropped row loses its fetch counts.
  const missing: string[] = [];
  for (const [id, row] of had ?? []) {
    if (rows.has(id) || row.year === null || row.epoch === null || !keep(row.id)) continue;
    const file = seriesPath(
      store,
      "levels",
      source,
      row.id.slice(source.length + 1),
      row.year,
      row.epoch,
    );
    if (/[*?[]/.test(file))
      throw new Error(`can't confirm removal of ${file}, which has a glob character`);
    missing.push(file);
  }
  if (missing.length)
    await time("reconcile: check missing", async () => {
      for (let i = 0; i < missing.length; i += concurrency) {
        const batch = missing.slice(i, i + concurrency);
        const present = await Promise.all(batch.map(exists));
        for (const [j, file] of batch.entries()) if (present[j]) consider(file);
      }
    });
  const failed = new Set<string>();
  // A station's files together, so a limit cuts few stations short.
  unread.sort();
  // Files past the limit keep their station pending.
  unread.splice(limit);
  const save = () =>
    time("reconcile: write years", () =>
      writeYears(store, source, [
        ...rows.values(),
        ...[...pending.keys()].map((id) => ({ id, epoch: null, year: null })),
      ]),
    );
  console.log(`${source} reconcile: reading ${unread.length} files`);
  const batches = Array.from({ length: Math.ceil(unread.length / 100) }, (_, i) =>
    unread.slice(i * 100, i * 100 + 100),
  );
  // Each batch's files at once, a few batches at a time, as compaction reads its bounds.
  for (let i = 0; i < batches.length; i += concurrency) {
    await time("reconcile: read files", () =>
      Promise.all(
        batches.slice(i, i + concurrency).map(async (batch) => {
          // A batch that fails is read a file at a time, so one bad file doesn't hold up the rest.
          const stats = await readYearStats(batch).catch(async () => {
            const each = new Map<string, YearStats>();
            for (const file of batch)
              try {
                for (const [f, s] of await readYearStats([file])) each.set(f, s);
              } catch {
                failed.add(file);
              }
            return each;
          });
          for (const file of batch) {
            const at = fileKey(source, file)!;
            // A station's file that failed to read keeps it marked, so it's read again.
            if (failed.has(file)) continue;
            // A read of the stored rows can't see what a fetch left out, so the file keeps its counts.
            rows.set(key(at), {
              ...countsOf(had?.get(key(at))),
              ...at,
              ...(stats.get(file) ?? EMPTY_YEAR),
            });
            const left = pending.get(at.id)! - 1;
            if (left) pending.set(at.id, left);
            else pending.delete(at.id);
          }
        }),
      ),
    );
    if (Math.floor((i + concurrency) / 50) > Math.floor(i / 50) && pending.size) await save();
  }
  await save();
  return { read: unread.length - failed.size, failed: [...failed] };
}

/** Drop the rows of stations `drop` names; returns the IDs it dropped rows for. */
export async function dropYears(
  store: string,
  source: string,
  drop: (id: string) => boolean,
): Promise<string[]> {
  const rows = await readYears(store, source);
  const gone = [...(rows?.values() ?? [])].filter((r) => drop(r.id));
  if (!gone.length) return [];
  await writeYears(
    store,
    source,
    [...rows!.values()].filter((r) => !drop(r.id)),
  );
  return [...new Set(gone.map((r) => r.id))];
}

/**
 * Drop the rows of the year files `files` names, which a run has deleted, and
 * clear `marked`, the stations the run marked before deleting; a mark another
 * run left stays for the next reconcile. Returns how many rows it dropped.
 */
export async function dropYearFiles(
  store: string,
  source: string,
  files: { id: string; epoch: number; year: number }[],
  marked: string[] = [],
): Promise<number> {
  const rows = await readYears(store, source);
  if (!rows) return 0;
  const gone = files.map(key).filter((k) => rows.has(k));
  const marks = marked.map(markKey).filter((k) => rows.has(k));
  if (!gone.length && !marks.length) return 0;
  for (const k of [...gone, ...marks]) rows.delete(k);
  await writeYears(store, source, [...rows.values()]);
  return gone.length;
}
