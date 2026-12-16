import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { epochSpans } from "./backfill.ts";
import { splitStarts } from "./epochs.ts";
import { Blocked, PastDeadline, setDeadline } from "./http.ts";
import type { Observation, Source, StoredStation } from "./schema.ts";
import { possible } from "./span.ts";
import { withheldReason } from "./withhold.ts";
import { dailyVersion } from "./store/daily.ts";
import {
  accepts,
  askable,
  asStored,
  InvalidRecord,
  decide,
  heldDigest,
  heldTimes,
  readExplained,
  readHeld,
  REFRESH_DAYS,
  servesAnother,
  sourceFlag,
  type Explained,
  type Explanation,
  type HeldEntry,
  type HeldRow,
  type Outcome,
} from "./store/explain.ts";
import { exists, readObservationFile, readRecent, writeJson } from "./store/parquet.ts";
import { explainedPath, recentDayPath, seriesPath } from "./store/paths.ts";
import { emptySummary, epochAt, pool, SUMMARY_LISTED, type RunSummary } from "./store/recent.ts";

const DAY = 86_400_000;
/**
 * How often, at most, the records are written between stations, so a killed
 * run loses about this much and the stations it was asking.
 */
const SAVE_EVERY_MS = 60_000;
/**
 * The lines of station-days no answer explained the run's page lists, below the
 * counts, within the warnings it shows; the log has them all.
 */
const LISTED = SUMMARY_LISTED - 1;

type Item = { day: string; key: string; entry: HeldEntry; record?: Explanation };

/**
 * Ask the source about the rows compaction held (`held.json`), as a
 * `backfill <source> <station> <year> <year + 1> --refetch` would ask, and
 * record what its answer says about each station-day (`explained.json`).
 * Compaction then stops holding the rows a current `explained` record covers.
 * Stations are taken in order, `concurrency` at a time: those whose records
 * need refreshing, then those never asked about their current rows, then the
 * rest, longest ago first. With `budget`, a wait that would pass it ends the
 * run, which saves and exits.
 */
export async function verify({
  source,
  stations,
  store,
  budget,
  concurrency = 1,
  now = Date.now(),
}: {
  source: Source;
  stations: StoredStation[];
  store: string;
  /** Minutes the run may ask for. */
  budget?: number;
  /** Stations asked at once. */
  concurrency?: number;
  now?: number;
}): Promise<RunSummary> {
  const id = source.metadata.id;
  const summary = emptySummary(`verify ${id}`, 0);
  // Logged as well, since the page lists the counts and station-days first and
  // can cut what follows them.
  const warn = (line: string) => {
    console.log(line);
    (summary.warned ??= []).push(line);
  };
  if (!source.observations) {
    warn(`${id} has no observations to ask`);
    return summary;
  }
  const held = await readHeld(store, id);
  // An invalid file starts over; one that couldn't be read stops the run, so a
  // passing error never writes this run's answers over every earlier record.
  let explained: Explained = {};
  let before: string;
  try {
    explained = await readExplained(store, id);
    before = JSON.stringify(explained);
  } catch (error) {
    if (!(error instanceof InvalidRecord)) throw error;
    warn(`${String(error)}; it is written again from this run's answers`);
    before = "invalid";
  }
  // A record for rows compaction no longer holds explains nothing.
  for (const day of Object.keys(explained)) {
    const entries = held[day]?.stations;
    for (const key of Object.keys(explained[day]!))
      if (!entries?.[key]) delete explained[day]![key];
    if (!Object.keys(explained[day]!).length) delete explained[day];
  }
  const items: (Item & { rank: number; at: number })[] = [];
  for (const [day, { stations: entries }] of Object.entries(held))
    for (const [key, entry] of Object.entries(entries)) {
      const record = explained[day]?.[key];
      const current = record?.export === entry.export && record.digest === entry.digest;
      const at = record ? Date.parse(record.at) : -Infinity;
      const fresh = now >= at && now - at < REFRESH_DAYS * DAY;
      if (current && record!.outcome === "explained" && fresh) continue;
      const rank = current && record!.outcome === "explained" ? 0 : current ? 2 : 1;
      items.push({ day, key, entry, record, rank, at });
    }
  // A station's days are asked together, in one request an epoch's year, so
  // no two workers ask one station at once.
  const queue = [...Map.groupBy(items, (i) => i.entry.station).values()].sort((a, b) => {
    const first = (g: typeof a) => [
      Math.min(...g.map((i) => i.rank)),
      Math.min(...g.map((i) => i.at)),
    ];
    const [ra, ta] = first(a);
    const [rb, tb] = first(b);
    const [sa, sb] = [a[0]!.entry.station, b[0]!.entry.station];
    return ra! - rb! || ta! - tb! || (sa < sb ? -1 : 1);
  });
  const byId = new Map(stations.map((s) => [s.id, s]));
  type Counted = Outcome | "refresh failed" | "skipped" | "not asked";
  const counts = new Map<Counted, number>();
  const count = (outcome: Counted, n = 1) => counts.set(outcome, (counts.get(outcome) ?? 0) + n);
  const unsettled: string[] = [];
  const end = budget === undefined ? Infinity : now + budget * 60_000;
  setDeadline(end);
  const dir = await mkdtemp(join(tmpdir(), "stillwell-verify-"));
  let saved = Date.now();
  // One write at a time, as stations finish in parallel; a failed one doesn't stop the next.
  let saving: Promise<void> = Promise.resolve();
  const save = () =>
    (saving = saving
      .catch(() => {})
      .then(async () => {
        const next = JSON.stringify(explained);
        if (next === before) return;
        await writeJson(explainedPath(store, id), explained);
        before = next;
        saved = Date.now();
      }));
  /** A periodic write that failed, which ends the run once the stations being asked finish. */
  let unsaved: unknown;
  const exports = new Map<string, Promise<{ version: string | null; file: string }>>();
  const exportOf = (day: string) => {
    let read = exports.get(day);
    if (!read) {
      const file = join(dir, `${day}.parquet`);
      read = dailyVersion(recentDayPath(store, id, day), file).then((version) => ({
        version,
        file,
      }));
      exports.set(day, read);
      // A failed read is tried again by the next station that holds the day.
      read.catch(() => exports.delete(day));
    }
    return read;
  };
  let stopped: string | undefined;
  /** Station-days recorded `error` by a failure other than the run's deadline, or any a block stopped. */
  let refused = 0;
  /** Ask about one station's held days, recording each day's outcome. */
  const askGroup = async (group: Item[]) => {
    if (stopped || Date.now() >= end) {
      count("not asked", group.length);
      return;
    }
    const { entry } = group[0]!;
    const station = byId.get(entry.station);
    // As backfill skips them: nothing a refetch would write can settle these.
    if (!station || withheldReason(source, station.id) !== null || !askable(source, station)) {
      count("skipped", group.length);
      return;
    }
    summary.stations++;
    const at = new Date().toISOString();
    const resolved = new Set<Item>();
    const write = (item: Item, outcome: Outcome) =>
      ((explained[item.day] ??= {})[item.key] = {
        export: item.entry.export,
        digest: item.entry.digest,
        outcome,
        at,
      });
    const record = (item: Item, outcome: Outcome) => {
      write(item, outcome);
      resolved.add(item);
      count(outcome);
      if (outcome !== "explained" && outcome !== "error" && outcome !== "moved")
        unsettled.push(`${item.entry.station} ${item.day}: ${outcome}`);
    };
    // The attempt, so a station whose files or request fail sorts after those
    // not asked yet next time. A record compaction still accepts is kept
    // until an answer replaces it, and so is one that found the source serving
    // another reading, which compaction fails on, with the attempt's time.
    const attempt = (item: Item) => {
      const { record, entry } = item;
      if (accepts(record, entry.export, entry.digest, Date.now())) return false;
      if (servesAnother(record, entry.export, entry.digest)) {
        write(item, record!.outcome);
        return false;
      }
      write(item, "error");
      return true;
    };
    const asking: { item: Item; rows: HeldRow[] }[] = [];
    const years = new Map<string, Promise<Map<number, Observation>>>();
    let cut = false;
    try {
      for (const item of group) {
        // Reading the files takes time too, so the budget ends the run here
        // as well, leaving the days not yet asked about as they were.
        if (Date.now() >= end) {
          cut = true;
          break;
        }
        const rows = await heldRows(item, station, years);
        if (rows) {
          asking.push({ item, rows });
          continue;
        }
        // A second disagreement after compaction has checked the day again
        // means the two read the store differently.
        const previous = item.record;
        if (previous?.outcome === "moved" && held[item.day]!.checked > previous.at)
          summary.failed.push(
            `${item.entry.station} ${item.day}: the held rows still differ from what compaction recorded`,
          );
        record(item, "moved");
      }
      // Also when the last read crossed the deadline, before any day is marked asked.
      if (cut || Date.now() >= end) {
        count("not asked", group.length - resolved.size);
        stopped = "the run's deadline passed while reading the store";
        return;
      }
      for (const { item } of asking) attempt(item);
      for (const ofEpoch of Map.groupBy(asking, ({ item }) => item.entry.epoch).values())
        for (const days of Map.groupBy(ofEpoch, ({ item }) => item.entry.year).values()) {
          const { epoch, year } = days[0]!.item.entry;
          const answers = await ask(
            station,
            epoch,
            year,
            days.flatMap((d) => d.rows),
          );
          for (const { item, rows } of days) record(item, decide(rows, answers.answer, answers));
        }
    } catch (error) {
      // A day whose record compaction still accepts keeps it.
      const left = group.filter((item) => !resolved.has(item));
      const failed = left.filter(attempt).length;
      if (failed) count("error", failed);
      if (left.length > failed) count("refresh failed", left.length - failed);
      // A block refuses the source's every request, so it counts the station's
      // kept records too: they would pass the run while the rest go unasked.
      if (!(error instanceof PastDeadline))
        refused += error instanceof Blocked ? left.length : failed;
      warn(`${station.id}: ${String(error)}`);
      if (error instanceof Blocked) stopped = String(error);
    }
    if (Date.now() - saved >= SAVE_EVERY_MS)
      try {
        await save();
      } catch (error) {
        unsaved ??= error;
        stopped ??= `${explainedPath(store, id)} could not be written`;
      }
  };
  try {
    // A station's days are asked together, so each worker holds one station at a time.
    await pool(queue, concurrency, askGroup);
    if (unsaved !== undefined) throw unsaved;
    if (stopped) warn(`stopped: ${stopped}`);
    // Compaction only warns of a difference `verify` hasn't answered, so a run
    // in which nothing was answered and a request failed, as with an expired
    // key or a source that blocks the client, fails. One whose only failures
    // are the budget's deadline has saved what it found, and succeeds.
    const answered = (["explained", "export", "third", "none"] as const).some((o) => counts.has(o));
    if (!answered && refused) summary.failed.push(`verify ${id}: no station's request succeeded`);
    await save();
  } finally {
    setDeadline(Infinity);
    await rm(dir, { recursive: true, force: true });
  }
  const order = [
    "explained",
    "export",
    "third",
    "none",
    "error",
    "refresh failed",
    "moved",
    "skipped",
    "not asked",
  ];
  const line = [...counts]
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([outcome, n]) => `${n} ${outcome}`)
    .join(", ");
  const heldCount = Object.values(held).reduce((n, d) => n + Object.keys(d.stations).length, 0);
  const counted = `verify ${id}: ${line || (heldCount ? `${heldCount} held station-days, none due` : "nothing held")}`;
  console.log(counted);
  for (const item of unsettled.sort()) console.log(`  ${item}`);
  // On the run's page too, where the runbook sends a maintainer: first, so the
  // page's list of warnings (`formatSummary`'s first 20) holds them.
  const sorted = unsettled.sort();
  const listed =
    sorted.length > LISTED
      ? [...sorted.slice(0, LISTED - 1), `${sorted.length - LISTED + 1} more in the log`]
      : sorted;
  summary.warned = [counted, ...listed, ...(summary.warned ?? [])];
  return summary;

  /** The held rows of a station-day as compaction saw them, or null when the store has moved since. */
  async function heldRows(
    item: Item,
    station: StoredStation,
    years: Map<string, Promise<Map<number, Observation>>>,
  ): Promise<HeldRow[] | null> {
    const { entry, day } = item;
    const { version, file } = await exportOf(day);
    if (version !== entry.export) return null;
    const exported = (await readRecent(file, [station.id])).filter(
      (r) =>
        possible(r.level) &&
        epochAt(station.epochs, r) === entry.epoch &&
        new Date(r.time).getUTCFullYear() === entry.year,
    );
    const times = heldTimes(
      entry.runs,
      exported.map((r) => r.time),
    );
    if (!times) return null;
    const path = seriesPath(store, "levels", id, station.source_id, entry.year, entry.epoch);
    // Read once for the station's days in it, without levels outside the span,
    // as compaction leaves them out of what it compares.
    let year = years.get(path);
    if (!year) {
      year = readYear(path).then(
        (rows) => new Map(rows.filter((r) => possible(r.level)).map((r) => [r.time, r])),
      );
      years.set(path, year);
    }
    const stored = await year;
    const at = new Map(exported.map((r) => [r.time, r]));
    const rows: HeldRow[] = [];
    for (const [time, kind] of times) {
      const exportRow = at.get(time)!;
      const yearRow = stored.get(time);
      if ((kind === "gap") !== !yearRow) return null;
      rows.push({
        time,
        kind,
        export: { level: exportRow.level, flag: sourceFlag(exportRow) },
        ...(yearRow && { year: { level: yearRow.level, flag: sourceFlag(yearRow) } }),
      });
    }
    return heldDigest(rows) === entry.digest ? rows : null;
  }

  /**
   * The source's answer for the epoch's span of `year`, as backfill asks it,
   * and readings of the neighbouring year's adjacent month, asked only as
   * evidence around a gap in the year's first or last month.
   */
  async function ask(station: StoredStation, epoch: number, year: number, rows: HeldRow[]) {
    const spans = (from: number, to: number) =>
      epochSpans(
        station.epochs,
        new Date(from),
        new Date(to),
        source.metadata.archive,
        splitStarts(source.overrides?.splits?.[station.id], source.metadata.utc_offsets ?? [0, 0]),
      ).filter((s) => s.epoch.id === epoch);
    const get = async (from: number, to: number): Promise<[Observation[], [number, number][]]> => {
      // A year of minute readings is too many to spread into a call's arguments.
      let found: Observation[] = [];
      const covered: [number, number][] = [];
      for (const span of spans(from, to)) {
        const answer = await source.observations!(
          { ...station, datum: span.epoch.datum },
          span.from,
          span.to,
        );
        found = found.concat(answer.filter((r) => possible(r.level)));
        covered.push([span.from.getTime(), span.to.getTime()]);
      }
      return [asStored(found), covered];
    };
    const [answer, covered] = await get(Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1));
    let reach: Observation[] = [];
    const months = new Set(
      rows.filter((r) => r.kind === "gap").map((r) => new Date(r.time).getUTCMonth()),
    );
    if (months.has(0))
      reach = reach.concat((await get(Date.UTC(year - 1, 11, 1), Date.UTC(year, 0, 1)))[0]);
    if (months.has(11))
      reach = reach.concat((await get(Date.UTC(year + 1, 0, 1), Date.UTC(year + 1, 1, 1)))[0]);
    return {
      answer,
      reach,
      keepsStored: !!source.keepsStored,
      covered: (time: number) => covered.some(([from, to]) => time >= from && time < to),
    };
  }
}

/** A year file's rows, or none where it isn't there. */
async function readYear(path: string): Promise<Observation[]> {
  return (await exists(path)) ? (await readObservationFile(path)).rows : [];
}
