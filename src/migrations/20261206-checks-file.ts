import { differsByData, readMatches, shiftedByData } from "../matches.ts";
import { joinsNoGroup } from "../same-as.ts";
import { FILES } from "../store/files.ts";
import { checkFile, readRows } from "../store/parquet.ts";
import { checksPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list column as DuckDB returns it. */
const list = (value: unknown): string[] =>
  (value as { items?: string[] } | null)?.items ?? (value as string[] | null) ?? [];

const key = (a: string, b: string) => `${a} ${b}`;

/** The pairs in `expected` the rows lack, and the rows of pairs it doesn't hold. */
function compare(finding: string, expected: Set<string>, rows: Set<string>): string[] {
  return [
    ...[...expected].filter((k) => !rows.has(k)).map((k) => `${finding} lacks ${k}`),
    ...[...rows]
      .filter((k) => !expected.has(k))
      .map((k) => `${finding} names ${k}, which matches.parquet doesn't support`),
  ];
}

// Publish writes checks.parquet from what linking and datums report. The Publish workflow runs on the same merge,
// since files.ts changes; this publishes too, so the check reads a file this build wrote.
export default {
  description: "Publish what linking and datums find as checks.parquet",
  touches: ["matches"],
  steps: [
    { ingest: "publish" },
    {
      check:
        "checks.parquet names only stations.parquet's stations, and holds every linked pair whose levels differ or agree only shifted, and no other",
      async verify(store) {
        const problems = await checkFile(checksPath(store), FILES.checks);
        if (problems.length) throw new Error(`checks.parquet: ${problems.join("; ")}`);
        const checks = await readRows(checksPath(store));
        const stations = await readRows(stationsPath(store));
        const byId = new Map(stations.map((s) => [String(s.id), s]));
        const sources = new Set(stations.map((s) => String(s.source)));
        const wrong: string[] = [];
        for (const row of checks) {
          const names = [row.station, row.other, ...list(row.stations)].filter(
            (id): id is string => typeof id === "string",
          );
          for (const id of names) {
            // A dropped link can name a station no list has, but only one of the store's own sources.
            if (!sources.has(id.slice(0, id.indexOf("/"))))
              wrong.push(`${String(row.finding)} names ${id}, of a source this store doesn't hold`);
            else if (!byId.has(id) && row.finding !== "link_dropped")
              wrong.push(`${String(row.finding)} names ${id}, which stations.parquet lacks`);
          }
        }
        // Both ways: each pair of listed stations that matches.parquet says differs while linked, or agrees only
        // shifted, has its row, and no row names a pair it doesn't.
        const matches = await readMatches(store);
        const listed = (id: string) => {
          const s = byId.get(id);
          return (
            s !== undefined &&
            !joinsNoGroup({ source: String(s.source), source_id: String(s.source_id) })
          );
        };
        const linked = (a: string, b: string) => list(byId.get(a)?.same_as).includes(b);
        const pairs = (finding: string) =>
          new Set(
            checks
              .filter((r) => r.finding === finding)
              .map((r) => key(String(r.station), String(r.other))),
          );
        wrong.push(
          ...compare(
            "levels_differ",
            new Set(
              matches
                .filter((m) => differsByData(m) && listed(m.a) && listed(m.b) && linked(m.a, m.b))
                .map((m) => key(m.a, m.b)),
            ),
            pairs("levels_differ"),
          ),
          ...compare(
            "levels_shifted",
            new Set(
              matches
                .filter((m) => shiftedByData(m) && listed(m.a) && listed(m.b))
                .map((m) => key(m.a, m.b)),
            ),
            pairs("levels_shifted"),
          ),
        );
        if (wrong.length)
          throw new Error(
            `${wrong.length} problems in checks.parquet, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
      },
    },
  ],
} satisfies Migration;
