import { currentEpoch, isHeld } from "../epochs.ts";
import { errata } from "../sources/index.ts";
import {
  listedAsCounted,
  membersOf,
  OUT_OF_SPAN,
  span,
  StoreReadError,
  takenAt,
  type CountedFiles,
  type Erratum,
} from "../errata.ts";
import { countedIn, monthsIn } from "../span.ts";
import { errataReader } from "../store/errata-reader.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { checksPath, stationsPath } from "../store/paths.ts";
import { readYears } from "../store/years.ts";
import type { Migration } from "../jobs/migrations.ts";

/** The sources whose errata name the stations that sent levels outside the span, one backfill step each. */
const SOURCES = ["cco", "cdec", "cmems", "gesla", "pegelonline", "usace", "usgs"];

/** The first year the one erratum without a `since` reaches: CCO's archive starts in 1996 (src/sources/cco/README.md). */
const ARCHIVE_START = 1996;

/**
 * A control the check requires: a station-year of GESLA's release, an archive that doesn't change, whose
 * `gesla-fill-values` check pins it, and whose −6,999 m, 7,395 times, are below the span (read 2026-12-06).
 * Without an `out_of_span` row for it, the counting is broken, though every other station may send none.
 */
const CONTROL = { id: "gesla/cape_roberts-robt-nzl-ttw", year: 2010 };

/**
 * A source's fill-value erratum, or none where it's gone, or lists no stations and has no rule, which then gets
 * no step.
 */
const fillValues = (from: Erratum[], source: string): Erratum | undefined =>
  from.find((x) => x.id === `${source}-fill-values` && (x.rule || x.stations?.length));

/**
 * A backfill step for each source whose fill-value erratum in `from` names stations: those it lists, or for one
 * given by a rule, those `stations.parquet` lists it at when the step runs, which is the membership before any
 * count exists, carried from the lists it had.
 */
export function refetchSteps(from: Erratum[]): { ingest: string; timeout: number }[] {
  return SOURCES.flatMap((source) => {
    const e = fillValues(from, source);
    if (!e) return [];
    const [first, end] = yearsOf(e);
    const stations = e.rule ? `erratum:${e.id}` : e.stations!.join(",");
    return [
      {
        ingest: `backfill ${source} ${stations} ${first} ${end} --refetch`,
        // CCO's year requests take up to several minutes each.
        timeout: source === "cco" ? 360 : 240,
      },
    ];
  });
}

/**
 * Whether a source answered its whole step with nothing, as an outage can, which several adapters
 * don't fail on: it has stations with fetched files (`fetched`) and none of them is counted
 * (`uncounted`). Some counted and some not is a source that answered for part of its stations.
 */
export const answeredNothing = (fetched: number, uncounted: number): boolean =>
  fetched > 0 && uncounted === fetched;

/** The years [from, to) an erratum names: from its `since` to its `until`, or through this year. */
const yearsOf = (e: Erratum): [number, number] => [
  e.since ? Number(e.since.slice(0, 4)) : ARCHIVE_START,
  e.until ? Number(e.until.slice(0, 4)) + 1 : new Date().getUTCFullYear() + 1,
];

/**
 * What the refetch of a rule's erratum did, from one read of the inventory and `stations.parquet` after the
 * publish (`StoreReader.spanFiles`). A migration keeps nothing between its steps, so the stations its step
 * fetched, those `stations.parquet` listed the erratum at then, are found again from the data: a station
 * leaves only on counts of none, so they are those it lists now (`stayed`), and those whose counts in the
 * erratum's days are counted and all none, which it doesn't (`left`). A station a backfill counted whole that was never
 * listed reads as one that left; one counted in part that isn't listed was never listed, and isn't named.
 * `carried` are the ones that stayed because nothing counted decides them. `uncounted` and `withFiles` judge
 * the step by the stations that stayed only, those with a file in those days that no fetch has counted of
 * those with any: one that left may never have been listed, and a backfill's counts of it say nothing of this
 * step. Where they are all of them, the step fetched none. A station another backfill counted sending one
 * since the step, and listed now, counts as answered.
 */
export function refetched(
  read: CountedFiles,
  e: Erratum,
): {
  stayed: string[];
  sending: string[];
  carried: string[];
  left: string[];
  uncounted: string[];
  withFiles: number;
} {
  const days = span(e);
  const members = membersOf(read, e.id);
  const files = (id: string) => read.files.get(id) ?? [];
  const test = (id: string) => takenAt(read, read.files.get(id), e);
  const before = [...new Set([...members, ...read.files.keys()])]
    .filter((id) => members.has(id) || (test(id) === false && countedIn(files(id), days)))
    .sort();
  const stayed = before.filter((id) => members.has(id));
  // A rejected epoch's file is never fetched again, so it says nothing of what the step reached.
  const reached = stayed.filter((id) =>
    files(id).some((f) => !f.rejected && monthsIn(f, days).length),
  );
  return {
    stayed,
    sending: stayed.filter((id) => test(id) === true),
    carried: stayed.filter((id) => test(id) === null),
    left: before.filter((id) => !members.has(id)),
    uncounted: reached.filter((id) => !countedIn(files(id), days)),
    withFiles: reached.length,
  };
}

/**
 * `judge`, again after `pause` where it can't judge the store yet (`StoreReadError`), while another try
 * would start before `deadline` (milliseconds), the last failure thrown. Every source's check shares one
 * deadline, inside the step's timeout, so a failure is reported rather than cut off. The Migrations runner
 * has no state for a check that can't be judged: one that throws fails the migration and holds those that
 * touch the same sources. A check reads in a group of its own, so a backfill can write counts to an
 * inventory after this migration's publish, which the next publish makes comparable again; a compaction
 * carries counts over as they were, so its rewrite agrees.
 */
export async function untilJudged<T>(
  judge: () => Promise<T>,
  deadline: number,
  pause = 10 * 60_000,
): Promise<T> {
  for (;;) {
    try {
      return await judge();
    } catch (error) {
      if (!(error instanceof StoreReadError) || Date.now() + pause >= deadline) throw error;
      console.log(`${error.message}: judging again in ${pause / 60_000} minutes`);
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}

/** The check's timeout in minutes, and how much of it the checks may spend waiting to be judged. */
const TIMEOUT = 90;
const JUDGING = 70 * 60_000;

/** A list column as DuckDB returns it. */
const list = <T>(value: unknown): T[] =>
  (value as { items?: T[] } | null)?.items ?? (value as T[] | null) ?? [];

// Backfill counts the levels outside the span a fetch gets, by month, in each year file's inventory row, and
// publish turns them into `out_of_span` rows and decides from them the stations of each fill-value erratum given
// by a rule. A file last fetched before the counts were kept has none, so the stations and years each fill-value
// erratum names are fetched again, and the check reports, for each erratum, the stations its step fetched that
// stayed, left and weren't counted (`refetched`), and compares those `stations.parquet` lists it at with the
// stations the counts decide.
export default {
  description: "Count the fill values the fill-value errata's stations send",
  touches: SOURCES,
  steps: [
    ...refetchSteps(errata),
    { ingest: "publish" },
    {
      check:
        "each out_of_span row names a listed station once, with its count the sum of below and above, over sorted years; the control station-year is counted; each fill-value erratum given by a rule is at the stations the counts decide, its source having answered for some of the stations its step fetched",
      // Time to judge again after a backfill writes counts (`untilJudged`).
      timeout: TIMEOUT,
      async verify(store) {
        const deadline = Date.now() + JUDGING;
        const checks = await readRows(checksPath(store));
        const stations = new Map(
          ((await readStationList(stationsPath(store))) ?? []).map((s) => [s.id, s]),
        );
        const reader = errataReader(() => store, store);
        const wrong: string[] = [];
        const sending = new Set<string>();
        for (const row of checks) {
          const source = String(row.station).split("/")[0]!;
          if (row.finding === "inventory_unread" && SOURCES.includes(source))
            wrong.push(`${source}'s inventory is missing or publish couldn't read it`);
          if (row.finding !== "out_of_span") continue;
          const id = String(row.station);
          if (!stations.has(id))
            wrong.push(`out_of_span names ${id}, which stations.parquet lacks`);
          if (sending.has(id)) wrong.push(`out_of_span names ${id} twice`);
          sending.add(id);
          const [count, below, above] = [row.count, row.below, row.above].map(Number);
          if (!(count! > 0) || count !== below! + above!)
            wrong.push(`${id}: count ${count} isn't ${below} below and ${above} above`);
          const years = list<number>(row.years).map(Number);
          if (!years.length || years.some((y, i) => i > 0 && y <= years[i - 1]!))
            wrong.push(`${id}: years ${JSON.stringify(years)} aren't sorted, distinct and some`);
        }
        const control = checks.find(
          (r) => r.finding === "out_of_span" && String(r.station) === CONTROL.id,
        );
        // Only where GESLA's step ran, which an erratum pruned of stations skips.
        if (
          fillValues(errata, "gesla") &&
          !list<number>(control?.years).map(Number).includes(CONTROL.year)
        )
          wrong.push(
            `no out_of_span row counts ${CONTROL.id} in ${CONTROL.year}, whose source sends levels below the span there`,
          );
        for (const source of SOURCES) {
          const e = fillValues(errata, source);
          if (!e) {
            console.log(
              `${source}-fill-values: no such erratum with stations, so nothing was fetched`,
            );
            continue;
          }
          const [from, to] = yearsOf(e);
          if (e.rule === OUT_OF_SPAN) {
            // Its stations against the counts, both ways, from the same read. Not its own check, whose example
            // leaves once the agency has fixed it: that is for the errata report, and a fix is no reason to stop
            // the migrations.
            // Its problems from the last read only, judged again whole where it can't be judged yet.
            const found = await untilJudged(async () => {
              const read = await reader.spanFiles(source);
              if (!read)
                throw new Error(`${source} has no inventory, or the store no stations.parquet`);
              await listedAsCounted(reader, e, read);
              return refetched(read, e);
            }, deadline).catch((error: Error) => {
              wrong.push(`${e.id}: ${error.message}`);
              return null;
            });
            if (!found) continue;
            const before = found.stayed.length + found.left.length;
            console.log(
              [
                `${e.id}, ${from} to ${to - 1}: its step fetched ${before} stations, those stations.parquet lists it at and those whose counts there are all none`,
                `  ${found.stayed.length} stay: ${found.stayed.join(", ") || "none"}`,
                `    ${found.sending.length} counted sending levels outside the span: ${found.sending.join(", ") || "none"}`,
                `    ${found.carried.length} carried, which nothing counted decides: ${found.carried.join(", ") || "none"}`,
                `  ${found.left.length} left, every month of theirs counted with none: ${found.left.join(", ") || "none"}`,
                `  ${found.uncounted.length} with files there no fetch has counted: ${found.uncounted.join(", ") || "none"}`,
              ].join("\n"),
            );
            if (!before)
              wrong.push(
                `${e.id}: stations.parquet lists it at no station and no station's counts decide it, so its step fetched nothing`,
              );
            if (answeredNothing(found.withFiles, found.uncounted.length))
              wrong.push(
                `${source} answered nothing for any of its ${found.withFiles} stations with files from ${from} to ${to - 1}, as in an outage; retry its step`,
              );
            continue;
          }
          // An erratum with a list: its stations are those its step fetched.
          const years = await readYears(store, source);
          if (!years)
            throw new Error(`${source} has no inventory, so nothing it fetched is counted`);
          const inventory = [...years.values()];
          // The station's files that its step fetched: those of its current epoch in the erratum's years,
          // which backfill writes, unless the epoch is held for a decision.
          const fetched = (id: string) => {
            const epochs = stations.get(id)?.epochs;
            if (!epochs || isHeld(epochs)) return [];
            const current = currentEpoch(epochs).id;
            return inventory.filter(
              (r) =>
                r.id === id &&
                r.epoch === current &&
                r.year !== null &&
                r.year >= from &&
                r.year < to,
            );
          };
          const still = e.stations!.filter((id) => sending.has(id));
          // No file of its current epoch in those years, so its step wrote nothing to count.
          const unfetched = e.stations!.filter((id) => !sending.has(id) && !fetched(id).length);
          // A fetch that got any level counts its months, so a station with fetched files and no count
          // is one its source answered nothing for in those years. The control shows the counting
          // works, so these are reported, unless the source answered nothing for all of them.
          const uncounted = e.stations!.filter(
            (id) => fetched(id).length && !fetched(id).some((r) => r.below_span),
          );
          const none = e.stations!.filter(
            (id) => !sending.has(id) && !uncounted.includes(id) && !unfetched.includes(id),
          );
          console.log(
            [
              `${e.id}, ${from} to ${to - 1}: ${still.length} of ${e.stations!.length} stations still send levels outside the span: ${still.join(", ") || "none"}`,
              `  ${none.length} send none: ${none.join(", ") || "none"}`,
              `  ${unfetched.length} not fetched: ${unfetched.join(", ") || "none"}`,
              `  ${uncounted.length} aren't counted: ${uncounted.join(", ") || "none"}`,
            ].join("\n"),
          );
          const withFiles = e.stations!.filter((id) => fetched(id).length).length;
          if (answeredNothing(withFiles, uncounted.length))
            wrong.push(
              `${source} answered nothing for any of its ${withFiles} stations with files from ${from} to ${to - 1}, as in an outage; retry its step`,
            );
        }
        if (wrong.length)
          throw new Error(`${wrong.length} problems, such as: ${wrong.slice(0, 5).join("; ")}`);
      },
    },
  ],
} satisfies Migration;
