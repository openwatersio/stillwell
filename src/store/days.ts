/**
 * The zero-step scan's files. `<source>/days.parquet` keeps each year file's
 * days of values QC passes (`DayLevels`), with the file's `version`, so the
 * Monthly `steps` command reads only the year files whose inventory version
 * differs, and runs the rules in src/zero-steps.ts over every station epoch
 * from it. `<source>/steps.parquet` holds what they found, which publish
 * turns into `checks.parquet` rows, leaving out those an erratum or epoch
 * settles.
 */
import { readAnalysis } from "./analysis.ts";
import { FILES } from "./files.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  copyFile,
  dropRowsOf,
  exists,
  mergeYearRows,
  readColumns,
  readDayLevels,
  readRows,
  readRowsOf,
  readStationList,
  writeTable,
} from "./parquet.ts";
import { daysPath, seriesPath, stationListPath, stepsPath, yearsPath } from "./paths.ts";
import { epochWindow } from "./recent.ts";
import { readYears, type YearRow } from "./years.ts";
import { zeroSteps, DAY_MS, type Day, type StepRule } from "../zero-steps.ts";

/** A row of `days.parquet`: one year file's days. */
export interface DaysRow {
  id: string;
  epoch: number;
  year: number;
  version: string;
  days: number[];
  median: number[];
  mean: (number | null)[];
}

/** A row of `steps.parquet`: a zero step in a station epoch. */
export interface StepRow {
  station: string;
  epoch: number;
  rule: StepRule;
  /** The first UTC day on the new level, as an ISO instant. */
  since: string;
  /** The last UTC day before the step, as an ISO instant. */
  before: string;
  step_m: number;
  threshold_m: number;
}

/**
 * A row of `steps.parquet` that says what the scan did: `scanned` for a
 * station epoch it read year files of, whatever it found, or `unscanned` for a
 * station, with no epoch, since a year file of its own has no current days or
 * it's marked as being written, when the steps of its last scan, if any, stay
 * beside it. An epoch with year files and neither was listed or written since
 * the scan.
 */
export interface MarkRow {
  station: string;
  epoch: number | null;
  rule: "scanned" | "unscanned";
  since: null;
  before: null;
  step_m: null;
  threshold_m: null;
}

export type StepsRow = StepRow | MarkRow;

/** Whether a row of `steps.parquet` is a step, not a mark. */
export const isStep = (row: StepsRow): row is StepRow =>
  row.rule !== "scanned" && row.rule !== "unscanned";

const mark = (station: string, rule: MarkRow["rule"], epoch: number | null = null): MarkRow => ({
  station,
  epoch,
  rule,
  since: null,
  before: null,
  step_m: null,
  threshold_m: null,
});

const key = (r: { id: string; epoch: number | null; year: number | null }) =>
  `${r.id} ${r.epoch} ${r.year}`;

const list = (value: unknown): unknown[] =>
  value === null || value === undefined
    ? []
    : ((value as { items?: unknown[] }).items ?? (value as unknown[]));

function daysRowOf(r: Record<string, unknown>): DaysRow {
  return {
    id: String(r.id),
    epoch: Number(r.epoch),
    year: Number(r.year),
    version: String(r.version),
    days: list(r.days).map(Number),
    median: list(r.median).map(Number),
    mean: list(r.mean).map((n) => (n === null ? null : Number(n))),
  };
}

/** A source's days rows by station, epoch and year; none where it has no file. */
export async function readDays(store: string, source: string): Promise<Map<string, DaysRow>> {
  const path = daysPath(store, source);
  if (!(await exists(path))) return new Map();
  return new Map((await readRows(path)).map((r) => [key(daysRowOf(r)), daysRowOf(r)]));
}

export function writeDays(store: string, source: string, rows: DaysRow[]): Promise<void> {
  return writeTable(daysPath(store, source), rows, FILES.days);
}

/** A source's steps, or null where it has no file: a source not scanned yet. */
export async function readSteps(store: string, source: string): Promise<StepsRow[] | null> {
  const path = stepsPath(store, source);
  if (!(await exists(path))) return null;
  return (await readRows(path)).map((r) =>
    r.rule === "scanned" || r.rule === "unscanned"
      ? mark(String(r.station), r.rule, r.epoch === null ? null : Number(r.epoch))
      : {
          station: String(r.station),
          epoch: Number(r.epoch),
          rule: String(r.rule) as StepRule,
          since: new Date(r.since as string).toISOString(),
          before: new Date(r.before as string).toISOString(),
          step_m: Number(r.step_m),
          threshold_m: Number(r.threshold_m),
        },
  );
}

export function writeSteps(store: string, source: string, rows: StepsRow[]): Promise<void> {
  return writeTable(stepsPath(store, source), rows, FILES.steps);
}

/** A station epoch's days in order, from its files' rows, kept to the times its epoch's files count in. */
export function epochDays(rows: readonly DaysRow[], window: [number, number]): Day[] {
  const days: Day[] = [];
  for (const r of [...rows].sort((a, b) => a.year - b.year))
    r.days.forEach((day, i) => {
      if ((day + 1) * DAY_MS > window[0] && day * DAY_MS < window[1])
        days.push({ day, median: r.median[i]!, mean: r.mean[i] ?? null });
    });
  return days;
}

const iso = (day: number) => new Date(day * DAY_MS).toISOString();

/** DuckDB's errors for a file that isn't Parquet, unlike one it couldn't fetch. */
const CORRUPT =
  /too small to be a Parquet file|No magic bytes|footer length|TProtocolException|deserialize thrift|Corrupt/i;

/**
 * Drop the rows of the stations `drop` takes from a source's days and steps,
 * as withholding or dropping a station takes its values out of the store.
 * Returns the stations it dropped rows for.
 */
export async function dropZeroSteps(
  store: string,
  source: string,
  drop: (id: string) => boolean,
): Promise<string[]> {
  const path = daysPath(store, source);
  // Both files are derived, so one that isn't Parquet is emptied, not left to stop the
  // withholding: the next scan reads the days again, and publish takes a station epoch without
  // a mark as not scanned. Any other error, such as a timeout, fails the read, so a passing one
  // doesn't throw away months of reading.
  const unreadable = async (file: string, error: unknown) => {
    if (!CORRUPT.test(String(error))) throw error;
    console.warn(`${file} isn't Parquet, so it's emptied: ${String(error)}`);
    await (file === path ? writeDays(store, source, []) : writeSteps(store, source, []));
    return null;
  };
  const inDays = await readColumns(path, ["DISTINCT id"], "id").then(
    (rows) => rows.map((r) => String(r.id)),
    (error: unknown) => unreadable(path, error).then(() => []),
  );
  const gone = new Set(inDays.filter(drop));
  await dropRowsOf(path, "id", [...gone], FILES.days);
  const steps = await readSteps(store, source).catch((error: unknown) =>
    unreadable(stepsPath(store, source), error),
  );
  if (steps?.some((s) => drop(s.station))) {
    for (const s of steps) if (drop(s.station)) gone.add(s.station);
    await writeSteps(
      store,
      source,
      steps.filter((s) => !drop(s.station)),
    );
  }
  return [...gone].sort();
}

/** What a `steps` run did. */
export interface ScanReport {
  /** Year files read, and those that couldn't be. */
  read: number;
  failed: string[];
  /** Year files left to read when the budget ran out. */
  left: number;
  /** Year files whose levels hash to another version than the inventory's row, which is out of date. */
  mismatched: string[];
  /** Station epochs scanned, and the stations not scanned, since a file of theirs has no current days or they're marked as being written. */
  scanned: number;
  pending: string[];
  /** Stations scanned without a judgment of whether their levels carry a tide, at R7a's river threshold. */
  untidal: string[];
  steps: StepsRow[];
}

/** How many new days rows a scan keeps in memory before writing them to a local chunk. */
const CHUNK_FILES = 5_000;
/** How many stations' days the rules read at once. */
const STATION_BATCH = 200;

type YearFile = YearRow & { epoch: number; year: number; version: string };

/**
 * Bring `<source>/days.parquet` in line with the source's inventory, reading
 * each year file whose version it lacks, for at most `budget` milliseconds,
 * then run the zero-step rules over every listed station's epochs whose files
 * all have current days, and write `<source>/steps.parquet`. A station with a
 * file not yet read, or marked in the inventory as being written, isn't
 * scanned and keeps the steps it had, since a year it lacks would read as a
 * gap, and so is one with a file whose inventory row has no version. Files
 * never read are read first. A file whose levels hash to another version than
 * its inventory row's is kept at the row's, so it isn't read every run, and
 * named in `mismatched`. A held epoch isn't scanned, nor a rejected one, whose
 * days are read into the epoch that took them back where that has none, as
 * readers serve them. Days of files the inventory no longer lists go, and so
 * do the days and steps of a station `keep` leaves out.
 * New days go to local chunks and DuckDB merges them with the old file, and
 * the rules read a batch of stations at a time, so a source's days never sit
 * in memory whole.
 */
export async function scanSteps(
  store: string,
  source: string,
  {
    budget = Infinity,
    batch = 100,
    keep = () => true,
  }: { budget?: number; batch?: number; keep?: (id: string) => boolean } = {},
): Promise<ScanReport> {
  const started = Date.now();
  const inventory = await readYears(store, source);
  if (!inventory)
    throw new Error(
      `${source} has no inventory, so its year files aren't known: run \`ingest inventory ${source}\``,
    );
  // A station withheld since the list was written is left out, as publish leaves it out.
  const stations = (await readStationList(stationListPath(store, source)))?.filter((s) =>
    keep(s.id),
  );
  if (!stations) throw new Error(`${source} has no station list`);
  // Rows a station withheld since the last scan left, which the merge would carry.
  await dropZeroSteps(store, source, (id) => !keep(id));
  const analysis = await readAnalysis(store, source);
  const path = daysPath(store, source);
  const had = new Map(
    (await readColumns(path, ["id", "epoch", "year", "version"], "id, epoch, year")).map((r) => [
      key({ id: String(r.id), epoch: Number(r.epoch), year: Number(r.year) }),
      String(r.version),
    ]),
  );
  const rows = [...inventory.values()];
  // A station marked as being written, or with a file whose row has no version, as a row
  // from before versions were kept, can't be told current.
  const marked = new Set(
    rows.filter((r) => r.year === null || r.version === undefined).map((r) => r.id),
  );
  const files = rows.filter(
    (r): r is YearFile => r.epoch !== null && r.year !== null && r.version !== undefined,
  );
  // Files never read first, then those of stations the last scan didn't reach, so a budget
  // that runs out each month doesn't leave the same stations behind.
  const before = (await readSteps(store, source)) ?? [];
  const behind = new Set(before.filter((s) => s.rule === "unscanned").map((s) => s.station));
  const order = (f: YearFile) => (had.has(key(f)) ? 1 : 0) * 2 + (behind.has(f.id) ? 0 : 1);
  const stale = files
    .filter((f) => keep(f.id) && !marked.has(f.id) && had.get(key(f)) !== f.version)
    .sort((a, b) => order(a) - order(b));
  // The version each file's days are at once this run's are written.
  const versions = new Map(
    files.flatMap((f) => (had.has(key(f)) ? [[key(f), had.get(key(f))!]] : [])),
  );
  const dir = await mkdtemp(join(tmpdir(), "stillwell-days-"));
  try {
    const chunks: string[] = [];
    let pending: DaysRow[] = [];
    const flush = async () => {
      if (!pending.length) return;
      const chunk = join(dir, `${chunks.length}.parquet`);
      await writeTable(chunk, pending, FILES.days);
      chunks.push(chunk);
      pending = [];
    };
    const failed: string[] = [];
    const mismatched: string[] = [];
    let read = 0;
    let next = 0;
    for (; next < stale.length && Date.now() - started < budget; next += batch) {
      const part = stale.slice(next, next + batch);
      const paths = new Map(
        part.map((f) => [
          seriesPath(store, "levels", source, f.id.slice(source.length + 1), f.year, f.epoch),
          f,
        ]),
      );
      const bad = new Set<string>();
      const levels = await readDayLevels([...paths.keys()]).catch(() =>
        // One bad file shouldn't cost the batch: read each alone to find it.
        Promise.all(
          [...paths.keys()].map((p) =>
            readDayLevels([p]).catch((e: unknown) => {
              bad.add(p);
              failed.push(`${p}: ${String(e)}`);
              return new Map();
            }),
          ),
        ).then((maps) => new Map(maps.flatMap((m) => [...m]))),
      );
      for (const [p, f] of paths) {
        if (bad.has(p)) continue;
        const at = { id: f.id, epoch: f.epoch, year: f.year };
        // A file with no rows has no entry, and no days.
        const got = levels.get(p) ?? { version: f.version, days: [], median: [], mean: [] };
        // Kept at the inventory's version, so the file isn't read again each run, and named.
        if (got.version !== f.version) mismatched.push(p);
        pending.push({ ...at, ...got, version: f.version });
        versions.set(key(f), f.version);
        read++;
      }
      if (pending.length >= CHUNK_FILES) await flush();
    }
    await flush();
    const left = Math.max(0, stale.length - next);
    const merged = join(dir, "days.parquet");
    await mergeYearRows(merged, path, chunks, yearsPath(store, source), FILES.days);
    await copyFile(merged, path);

    const stored = new Set(files.map((f) => `${f.id} ${f.epoch}`));
    const marks: MarkRow[] = [];
    const pendingIds = new Set(marked);
    for (const f of files) if (versions.get(key(f)) !== f.version) pendingIds.add(f.id);
    const steps: StepRow[] = [];
    const untidal: string[] = [];
    let scanned = 0;
    const scan = stations.filter((s) => !pendingIds.has(s.id));
    for (let i = 0; i < scan.length; i += STATION_BATCH) {
      const part = scan.slice(i, i + STATION_BATCH);
      const byEpoch = new Map<string, DaysRow[]>();
      for (const r of await readRowsOf(
        merged,
        part.map((s) => s.id),
        "id, epoch, year",
      )) {
        const row = daysRowOf(r);
        const at = `${row.id} ${row.epoch}`;
        byEpoch.set(at, [...(byEpoch.get(at) ?? []), row]);
      }
      for (const station of part) {
        const tidal = analysis.get(station.id)?.tidal ?? null;
        if (tidal === null) untidal.push(station.id);
        const rejected = station.epochs.filter((e) => e.state === "rejected");
        for (const epoch of station.epochs) {
          if (epoch.state === "rejected") continue;
          const window = epochWindow(station.epochs, epoch.id);
          if (!window) continue;
          const own = epochDays(byEpoch.get(`${station.id} ${epoch.id}`) ?? [], window);
          // A rejected epoch's file is served where the epoch that took it back has nothing.
          // One value a day, within both epochs' spans, as readers serve one value a time.
          const have = new Set(own.map((d) => d.day));
          const served: Day[] = [];
          for (const r of rejected) {
            const span = epochWindow(station.epochs, r.id);
            if (!span) continue;
            const both: [number, number] = [
              Math.max(span[0], window[0]),
              Math.min(span[1], window[1]),
            ];
            if (both[0] >= both[1]) continue;
            for (const d of epochDays(byEpoch.get(`${station.id} ${r.id}`) ?? [], both))
              if (!have.has(d.day)) {
                have.add(d.day);
                served.push(d);
              }
          }
          const days = served.length ? [...own, ...served].sort((a, b) => a.day - b.day) : own;
          const found = zeroSteps(days, tidal);
          scanned++;
          if (stored.has(`${station.id} ${epoch.id}`))
            marks.push(mark(station.id, "scanned", epoch.id));
          steps.push(
            ...found.map((s) => ({
              station: station.id,
              epoch: epoch.id,
              rule: s.rule,
              since: iso(s.day),
              before: iso(s.before),
              step_m: s.step_m,
              threshold_m: s.threshold_m,
            })),
          );
        }
      }
    }
    // A station not scanned keeps what it had, so a month's unread file doesn't drop its
    // findings, and says it wasn't scanned, so no row isn't read as no step.
    const listed = new Set(stations.map((s) => s.id));
    const kept = before.filter(
      (s) => isStep(s) && pendingIds.has(s.station) && listed.has(s.station),
    );
    const notScanned = [...pendingIds].filter((id) => listed.has(id)).sort();
    const all = [...steps, ...kept, ...marks, ...notScanned.map((id) => mark(id, "unscanned"))];
    await writeSteps(store, source, all);
    return {
      read,
      failed,
      left,
      scanned,
      pending: notScanned,
      mismatched,
      untidal: untidal.sort(),
      steps: all,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
