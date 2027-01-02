import { createHash } from "node:crypto";
import { utcDay } from "../errata.ts";
import { isHeld } from "../epochs.ts";
import { withSourceFlag } from "../qc.ts";
import type { BulkFile, Flag, Observation, Source, StoredStation } from "../schema.ts";
import { asWritten, readJson, writeJson } from "./parquet.ts";
import { explainedPath, heldPath } from "./paths.ts";

/**
 * The rows compaction holds because their export disagrees with the year file
 * (`held.json`), and what `verify` found the source to say about them
 * (`explained.json`). A held row stops holding its day only while a record
 * covers exactly that row's export and year-file values, so any later write to
 * either voids the record. Records are recent: a day retires only on records
 * made within `RECORD_DAYS`, and `verify` asks again after `REFRESH_DAYS`.
 */
export const RECORD_DAYS = 14;
export const REFRESH_DAYS = 7;

export type HeldKind = "difference" | "gap";
/** A level and the source's flag, `source_flag ?? flag`, as the file holds them. */
export type Reading = { level: number; flag: Flag };
export type HeldRow = { time: number; kind: HeldKind; export: Reading; year?: Reading };
/** One station-day's held rows in one year file, with the export's times for it that the fold read. */
export type HeldStationDay = {
  day: string;
  station: string;
  epoch: number;
  year: number;
  label: string;
  rows: HeldRow[];
  times: number[];
};
/** Consecutive export times all held with one kind: `[first, last, kind, count]`. */
export type Run = [number, number, HeldKind, number];
export type HeldEntry = {
  station: string;
  epoch: number;
  year: number;
  export: string;
  digest: string;
  runs: Run[];
};
export type HeldDay = { checked: string; stations: Record<string, HeldEntry> };
export type Held = Record<string, HeldDay>;

/**
 * `explained`: the source serves the year file's value at every held time, or
 * serves none at a gap it serves readings around. `export`: it serves the
 * export's value at some held time. `third`: another value. `none`: nothing at
 * a held difference, or nothing around a gap. `error`: asking failed or was cut
 * short. `moved`: the store changed since compaction held the rows.
 */
export const OUTCOMES = ["explained", "export", "third", "none", "error", "moved"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type Explanation = { export: string; digest: string; outcome: Outcome; at: string };
export type Explained = Record<string, Record<string, Explanation>>;

export const heldKey = (station: string, epoch: number) => `${station} ${epoch}`;
export const sourceFlag = (r: Pick<Observation, "flag" | "source_flag">): Flag =>
  r.source_flag ?? r.flag;

/** The held rows' fingerprint, in time order, from the values both files hold at those times. */
export function heldDigest(rows: HeldRow[]): string {
  const sorted = [...rows].sort((a, b) => a.time - b.time);
  const parts = sorted.map((r) => [
    r.time,
    r.kind,
    r.export.level,
    r.export.flag,
    r.year?.level ?? null,
    r.year?.flag ?? null,
  ]);
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/** The runs of held times among the export's times, sorted. */
export function runsOf(times: number[], held: Map<number, HeldKind>): Run[] {
  const runs: Run[] = [];
  let run: Run | undefined;
  for (const time of times) {
    const kind = held.get(time);
    if (kind && run && run[2] === kind) {
      run[1] = time;
      run[3]++;
      continue;
    }
    run = kind ? [time, time, kind, 1] : undefined;
    if (run) runs.push(run);
  }
  return runs;
}

/** The held times `runs` name among the export's times, or null when the export no longer matches them. */
export function heldTimes(runs: Run[], times: number[]): Map<number, HeldKind> | null {
  const held = new Map<number, HeldKind>();
  for (const [first, last, kind, count] of runs) {
    const inRun = times.filter((t) => t >= first && t <= last);
    if (inRun.length !== count || inRun[0] !== first || inRun.at(-1) !== last) return null;
    for (const t of inRun) held.set(t, kind);
  }
  return held;
}

/**
 * Whether `verify` asks the source about a station's held rows, as backfill
 * would fetch them. The caller leaves out withheld and unlisted stations.
 */
export function askable(
  source: Pick<Source, "observations" | "backfillHold">,
  station: StoredStation,
): boolean {
  return !!source.observations && !isHeld(station.epochs) && !source.backfillHold?.(station);
}

/** Whether `record` found the source serving another reading than the year file's at these rows of this export. */
export function servesAnother(
  record: Explanation | undefined,
  version: string | undefined,
  digest: string,
): boolean {
  return (
    !!record &&
    record.export === version &&
    record.digest === digest &&
    (record.outcome === "export" || record.outcome === "third")
  );
}

/** Whether `record` covers these rows of this export now, and is recent enough to retire on. */
export function accepts(
  record: Explanation | undefined,
  version: string | undefined,
  digest: string,
  now: number,
): boolean {
  return (
    !!record &&
    record.outcome === "explained" &&
    record.export === version &&
    record.digest === digest &&
    now >= Date.parse(record.at) &&
    now - Date.parse(record.at) < RECORD_DAYS * 86_400_000
  );
}

/** How near a reading the source serves must be, on each side, to a gap it shows it withdrew. */
export const GAP_REACH_MS = 86_400_000;

/**
 * Whether an answer read from a source's bulk file can stand for the source's
 * own at these held rows. It can at a row it has a reading for. One it lacks
 * must be at least `GAP_REACH_MS` inside the file's first and last reading,
 * since a source can publish a late reading behind the newest the file has
 * after writing it, and the answer must have every reading the year file
 * (`stored`, its times in order) has that near it, the row's own included: a
 * file missing one of those may be short, so it can't show that the source
 * withdrew the reading. Nor can it that near New Year, where some of those
 * readings are in another year file.
 */
export function holdsAround(
  file: Pick<BulkFile, "from" | "to">,
  rows: HeldRow[],
  stored: Iterable<number>,
  answer: Observation[],
): boolean {
  const served = new Set(answer.map((r) => r.time));
  const lacking = rows
    .map((r) => r.time)
    .filter((t) => !served.has(t))
    .sort((a, b) => a - b);
  const year = (t: number) => new Date(t).getUTCFullYear();
  if (
    lacking.some(
      (t) =>
        t - GAP_REACH_MS < file.from ||
        t + GAP_REACH_MS > file.to ||
        year(t - GAP_REACH_MS) !== year(t + GAP_REACH_MS),
    )
  )
    return false;
  let i = 0;
  for (const t of stored) {
    while (i < lacking.length && lacking[i]! < t - GAP_REACH_MS) i++;
    if (i < lacking.length && lacking[i]! <= t + GAP_REACH_MS && !served.has(t)) return false;
  }
  return true;
}

/** An answer as backfill writes it: levels to 0.1 mm, then through the file's FLOAT. */
export function asStored(rows: Observation[]): Observation[] {
  return asWritten(withSourceFlag(rows)).sort((a, b) => a.time - b.time);
}

const monthOf = (time: number) => new Date(time).toISOString().slice(0, 7);
const same = (a: Reading, b: Observation) => a.level === b.level && a.flag === sourceFlag(b);

/**
 * What the source's answer says about one station-day's held rows. `answer` is
 * `asStored`, `covered` says which held times a refetch of the station would
 * ask for at all, and `reach` adds readings asked only as evidence around a gap,
 * such as the next year's first month.
 */
export function decide(
  rows: HeldRow[],
  answer: Observation[],
  {
    keepsStored = false,
    covered = () => true,
    reach = [],
  }: { keepsStored?: boolean; covered?: (time: number) => boolean; reach?: Observation[] },
): Outcome {
  // Backfill's merge keeps the first of two readings at one time.
  const at = new Map<number, Observation>();
  for (const r of answer) if (!at.has(r.time)) at.set(r.time, r);
  const months = new Set(answer.map((r) => monthOf(r.time)));
  const times = Float64Array.from([answer, reach].flat(), (r) => r.time).sort();
  /** Whether the answer has a reading within `GAP_REACH_MS` before and after `t`. */
  const between = (t: number) => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid]! < t) lo = mid + 1;
      else hi = mid;
    }
    let after = lo;
    while (after < times.length && times[after] === t) after++;
    return (
      lo > 0 &&
      t - times[lo - 1]! <= GAP_REACH_MS &&
      after < times.length &&
      times[after]! - t <= GAP_REACH_MS
    );
  };
  const outcomes = rows.map((row): Outcome => {
    if (!covered(row.time)) return "none";
    const reading = at.get(row.time);
    if (row.kind === "difference") {
      if (!reading) return "none";
      if (same(row.year!, reading)) return "explained";
      return same(row.export, reading) ? "export" : "third";
    }
    if (reading) return same(row.export, reading) ? "export" : "third";
    // A refetch keeps a month it gets nothing for, and an answer that stops
    // short of a time, or misses a stretch around it, can't show the source
    // withdrew it.
    if (keepsStored || !months.has(monthOf(row.time))) return "none";
    return between(row.time) ? "explained" : "none";
  });
  for (const outcome of ["export", "third", "none"] as const)
    if (outcomes.includes(outcome)) return outcome;
  return "explained";
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isDigest = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
/** A time as the writers give it, `toISOString`, so no date rolls over into another. */
const isTime = (value: unknown) =>
  typeof value === "string" &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

/** A record that isn't what its writers write, as against one that couldn't be read. */
export class InvalidRecord extends Error {}

/**
 * A record's JSON, or null where it isn't there; a file that isn't JSON, or
 * holds only `null` (`readJson`'s `rejectNull`), is `invalid`.
 */
async function readRecord(path: string, invalid: () => InvalidRecord): Promise<unknown> {
  try {
    return await readJson(path, { rejectNull: true });
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      /^Invalid JSON record at /.test(String((error as Error).message))
    )
      throw invalid();
    throw error;
  }
}

/** A day key a writer would give, or `invalid`. */
function checkDay(day: string, invalid: () => InvalidRecord): void {
  try {
    utcDay(day);
  } catch {
    throw invalid();
  }
}

/** `held.json`, validated; an absent file holds nothing. */
export async function readHeld(store: string, source: string): Promise<Held> {
  const path = heldPath(store, source);
  const invalid = () => new InvalidRecord(`Invalid held record at ${path}`);
  const value = await readRecord(path, invalid);
  if (value === null) return {};
  if (!isObject(value)) throw invalid();
  for (const [day, entry] of Object.entries(value)) {
    checkDay(day, invalid);
    if (!isObject(entry) || !isTime(entry.checked) || !isObject(entry.stations)) throw invalid();
    for (const [key, held] of Object.entries(entry.stations)) {
      const h = held as HeldEntry;
      if (
        !isObject(h) ||
        typeof h.station !== "string" ||
        !Number.isInteger(h.epoch) ||
        !Number.isInteger(h.year) ||
        key !== heldKey(h.station, h.epoch) ||
        typeof h.export !== "string" ||
        !h.export ||
        !isDigest(h.digest) ||
        !Array.isArray(h.runs) ||
        !h.runs.length ||
        h.runs.some(
          (r) =>
            !Array.isArray(r) ||
            r.length !== 4 ||
            !Number.isSafeInteger(r[0]) ||
            !Number.isSafeInteger(r[1]) ||
            r[0] > r[1] ||
            (r[2] !== "difference" && r[2] !== "gap") ||
            !Number.isSafeInteger(r[3]) ||
            r[3] < 1,
        )
      )
        throw invalid();
    }
  }
  return value as Held;
}

/** `explained.json`, validated; an absent file explains nothing. */
export async function readExplained(store: string, source: string): Promise<Explained> {
  const path = explainedPath(store, source);
  const invalid = () => new InvalidRecord(`Invalid explanation record at ${path}`);
  const value = await readRecord(path, invalid);
  if (value === null) return {};
  if (!isObject(value)) throw invalid();
  for (const [day, entries] of Object.entries(value)) {
    checkDay(day, invalid);
    if (!isObject(entries)) throw invalid();
    for (const record of Object.values(entries)) {
      const r = record as Explanation;
      if (
        !isObject(r) ||
        typeof r.export !== "string" ||
        !isDigest(r.digest) ||
        !OUTCOMES.includes(r.outcome) ||
        !isTime(r.at)
      )
        throw invalid();
    }
  }
  return value as Explained;
}

/**
 * Drop the stations `gone` names from `held.json` and `explained.json`,
 * rewriting only a file that holds one. Returns the stations it dropped.
 */
export async function dropHeld(
  store: string,
  source: string,
  gone: (station: string) => boolean,
): Promise<string[]> {
  const dropped = new Set<string>();
  const stationOf = (key: string) => key.slice(0, key.lastIndexOf(" "));
  const prune = <T>(days: Record<string, T>, entries: (day: T) => Record<string, unknown>) => {
    let changed = false;
    for (const [day, value] of Object.entries(days)) {
      const of = entries(value);
      for (const key of Object.keys(of))
        if (gone(stationOf(key))) {
          dropped.add(stationOf(key));
          delete of[key];
          changed = true;
        }
      if (!Object.keys(of).length) delete days[day];
    }
    return changed;
  };
  // An invalid file may hold a withheld station anywhere, so it starts over
  // empty: compaction lists its holds again, and nothing is accepted meanwhile.
  const read = async <T>(get: () => Promise<T>, empty: T): Promise<[T, boolean]> => {
    try {
      return [await get(), false];
    } catch (error) {
      if (error instanceof InvalidRecord) return [empty, true];
      throw error;
    }
  };
  const [held, heldInvalid] = await read(() => readHeld(store, source), {} as Held);
  if (prune(held, (day) => day.stations) || heldInvalid)
    await writeJson(heldPath(store, source), held);
  const [explained, explainedInvalid] = await read(
    () => readExplained(store, source),
    {} as Explained,
  );
  if (prune(explained, (day) => day) || explainedInvalid)
    await writeJson(explainedPath(store, source), explained);
  return [...dropped].sort();
}
