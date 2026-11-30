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
import { sourceEpochDirs, sourceFirstEpochFiles, yearsPath } from "./paths.ts";
import type { Timer } from "./recent.ts";

/**
 * A source's year files of levels, `stations/years/<source>.parquet`: a row
 * per file with `id`, `epoch`, `year`, `hours`, a count of values for each
 * flag and `version`, sorted by `id`, `epoch` and `year`, so a reader can
 * tell a year with no file from one it failed to read, and see which years
 * changed. A row with no `epoch` or `year` marks a station whose files a run
 * is writing: until it's gone, its other rows may be out of date and a year
 * may have a file with no row.
 *
 * Every run that writes a source's year files writes this, in the source's
 * group: backfill and requalify mark each batch of stations before writing
 * and set their rows after, compaction does the same for the stations it
 * folds, then lists the source's files to drop rows whose file is gone and
 * read the files of marked stations (left by a run that stopped partway) or
 * with no row. `delete-years` marks its station, deletes the files, then drops their rows and its mark. `withhold` and each refresh drop withheld stations' rows, and
 * reconcile leaves them out. A source without one gets none until `ingest
 * years <source>` reads every file. A writer that doesn't keep it, such as an
 * older build after a rollback, leaves rows out of date until `ingest years
 * <source> --rebuild-years`.
 */
export type YearRow = {
  id: string;
  epoch: number | null;
  year: number | null;
} & Partial<YearStats>;

/** A year file's station, epoch and year, from its path. */
export function fileKey(
  source: string,
  file: string,
): { id: string; epoch: number; year: number } | null {
  const parts = file.split("/");
  const year = Number(parts.at(-1)!.replace(/\.parquet$/, ""));
  // Epoch 1 is the station's directory, under `obs/<source>/`; a later one is a numbered directory in it.
  const first = parts.at(-3) === source && parts.at(-4) === "obs";
  const epoch = first ? 1 : Number(parts.at(-2));
  const dir = parts.at(first ? -2 : -3);
  if (!Number.isInteger(year) || !Number.isInteger(epoch) || !dir) return null;
  try {
    return { id: `${source}/${decodeURIComponent(dir)}`, epoch, year };
  } catch {
    // Not a directory ingest wrote, such as a stray `100%`.
    return null;
  }
}

/** Every year file of levels a source has in `store`, epoch 1's and later epochs'. */
export async function listLevelFiles(store: string, source: string): Promise<string[]> {
  return [
    ...(await listFiles(sourceFirstEpochFiles(store, "levels", source))),
    ...(await listFiles(sourceEpochDirs(store, "levels", source))),
  ];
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
      return [key(row), row];
    }),
  );
}

const FLAGS = FLAG_COUNTS;

/**
 * Each station's share of its levels not flagged suspect or bad, over every
 * year file the source's years file counts; none for a source without one,
 * or for a station marked as being written.
 */
export async function usableShares(store: string, source: string): Promise<Map<string, number>> {
  const rows = [...((await readYears(store, source))?.values() ?? [])];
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

export async function writeYears(store: string, source: string, rows: YearRow[]): Promise<void> {
  await writeTable(
    yearsPath(store, source),
    rows.map(({ flags, ...r }) => ({
      ...r,
      ...Object.fromEntries(FLAGS.map((f, i) => [f, flags?.[i] ?? null])),
    })),
    FILES.years,
  );
}

/**
 * Mark stations as being written, before a run writes their files. Returns
 * the stations it marked, which the run's `commitYears` clears: not one a
 * stopped run left marked, whose files the next reconcile reads. Does nothing
 * for a source without the file, which `ingest years` starts.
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
 * set, `marked`. A file it didn't write keeps its row.
 */
export async function commitYears(
  store: string,
  source: string,
  marked: string[],
  written: Map<string, YearStats>,
): Promise<void> {
  if (!marked.length && !written.size) return;
  const rows = await readYears(store, source);
  if (!rows) return;
  for (const id of marked) rows.delete(markKey(id));
  for (const [file, stats] of written) {
    const at = fileKey(source, file);
    if (at) rows.set(key(at), { ...at, ...stats });
  }
  await writeYears(store, source, [...rows.values()]);
}

/**
 * Bring a source's rows in line with its files in `store`: drop rows whose
 * file is gone or whose station `keep` refuses, such as a withheld one, and
 * read the files with no row, or whose station is marked or in `reread`,
 * then clear every mark. A source without the file gets none unless `start`;
 * `rebuild` reads every file, and replaces a years file it can't read. It
 * reads at most `limit` files and every 5,000 writes what it has, with the
 * stations it hasn't finished marked, so the next run resumes where it was.
 * A file that can't be read gets no row and keeps its station marked, so it's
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
  const had = await time("reconcile: read years", () => readYears(store, source)).catch(
    (error: unknown) => {
      if (rebuild) return null;
      throw error;
    },
  );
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
  for (const file of files) {
    const at = fileKey(source, file);
    if (!at || !keep(at.id)) continue;
    const row = had?.get(key(at));
    if (!rebuild && row?.version && !marked.has(at.id)) rows.set(key(at), row);
    else {
      unread.push(file);
      pending.set(at.id, (pending.get(at.id) ?? 0) + 1);
    }
  }
  const failed = new Set<string>();
  // A station's files together, so a limit cuts few stations short.
  unread.sort();
  // Files past the limit keep the row they had, and their station's mark says it may be out of date.
  for (const file of unread.splice(limit)) {
    const at = fileKey(source, file)!;
    const row = had?.get(key(at));
    if (row) rows.set(key(at), row);
  }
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
            rows.set(key(at), { ...at, ...(stats.get(file) ?? EMPTY_YEAR) });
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
