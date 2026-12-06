import { currentEpoch, isHeld } from "../epochs.ts";
import { errata } from "../sources/index.ts";
import type { Erratum } from "../errata.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { checksPath, stationsPath } from "../store/paths.ts";
import { readYears } from "../store/years.ts";
import type { Migration } from "../jobs/migrations.ts";

/** The sources whose errata name the stations that sent levels outside the span, one backfill step each. */
const SOURCES = ["cco", "cdec", "cmems", "gesla", "pegelonline", "usace", "usgs"];

/** The first year the one erratum without a `since` reaches: CCO's archive starts in 1996 (src/sources/cco/README.md). */
const ARCHIVE_START = 1996;

const fillValues = (source: string): Erratum => {
  const e = errata.find((x) => x.id === `${source}-fill-values`);
  if (!e?.stations?.length) throw new Error(`no erratum ${source}-fill-values with stations`);
  return e;
};

/** The years [from, to) an erratum names: from its `since` to its `until`, or through this year. */
const yearsOf = (e: Erratum): [number, number] => [
  e.since ? Number(e.since.slice(0, 4)) : ARCHIVE_START,
  e.until ? Number(e.until.slice(0, 4)) + 1 : new Date().getUTCFullYear() + 1,
];

/** A list column as DuckDB returns it. */
const list = <T>(value: unknown): T[] =>
  (value as { items?: T[] } | null)?.items ?? (value as T[] | null) ?? [];

// Backfill counts the levels outside the span a fetch gets, by month, in each year file's inventory row, and
// publish turns them into `out_of_span` rows. A file last fetched before the counts were kept has none, so the
// stations and years each fill-value erratum names are fetched again, read from the errata as the steps run, and
// the check reports which stations still send such levels, so the lists can be reviewed against it.
export default {
  description: "Count the fill values the fill-value errata's stations send",
  touches: SOURCES,
  steps: [
    ...SOURCES.map((source) => {
      const e = fillValues(source);
      const [from, to] = yearsOf(e);
      return {
        ingest: `backfill ${source} ${e.stations!.join(",")} ${from} ${to} --refetch`,
        // CCO's year requests take up to several minutes each.
        timeout: source === "cco" ? 360 : 240,
      };
    }),
    { ingest: "publish" },
    {
      check:
        "each out_of_span row names a listed station once, with its count the sum of below and above, over sorted years; each fill-value erratum's stations are counted",
      async verify(store) {
        const checks = await readRows(checksPath(store));
        const stations = new Map(
          ((await readStationList(stationsPath(store))) ?? []).map((s) => [s.id, s]),
        );
        const wrong: string[] = [];
        const sending = new Set<string>();
        for (const row of checks) {
          const source = String(row.station).split("/")[0]!;
          if (row.finding === "inventory_unread" && SOURCES.includes(source))
            wrong.push(`publish couldn't read ${source}'s inventory`);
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
        for (const source of SOURCES) {
          const e = fillValues(source);
          const [from, to] = yearsOf(e);
          const inventory = [...((await readYears(store, source))?.values() ?? [])];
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
          const uncounted = e.stations!.filter(
            (id) => fetched(id).length && !fetched(id).some((r) => r.below_span),
          );
          const none = e.stations!.filter((id) => !sending.has(id) && !uncounted.includes(id));
          console.log(
            [
              `${e.id}, ${from} to ${to - 1}: ${still.length} of ${e.stations!.length} stations still send levels outside the span: ${still.join(", ") || "none"}`,
              `  ${none.length} send none: ${none.join(", ") || "none"}`,
              `  ${uncounted.length} aren't counted: ${uncounted.join(", ") || "none"}`,
            ].join("\n"),
          );
          // A fetch that got any level counts its months, so a station whose fetched files hold none
          // was never asked, or its source now answers with nothing for every one of those years.
          for (const id of uncounted)
            wrong.push(
              `${id} has ${fetched(id).length} files from ${from} to ${to - 1} in its current epoch and none is counted`,
            );
        }
        if (wrong.length)
          throw new Error(`${wrong.length} problems, such as: ${wrong.slice(0, 5).join("; ")}`);
      },
    },
  ],
} satisfies Migration;
