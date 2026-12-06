import { sources as registry } from "../sources/index.ts";
import { FILES } from "../store/files.ts";
import { checkFile, readRows } from "../store/parquet.ts";
import { checksPath, stationsPath } from "../store/paths.ts";
import { withheldReason } from "../withhold.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list column as DuckDB returns it. */
const list = (value: unknown): string[] =>
  (value as { items?: string[] } | null)?.items ?? (value as string[] | null) ?? [];

const withheld = (id: string) => {
  const source = registry[id.slice(0, id.indexOf("/"))];
  return source !== undefined && withheldReason(source, id) !== null;
};

// Publish writes checks.parquet from what linking and datums report. The Publish workflow runs on the same merge,
// since files.ts changes; this publishes too, so the check reads a file this build wrote. The check reads only the
// two files one publish writes together, so a `matches` or `links` run in its own group can't fail it.
export default {
  description: "Publish what linking and datums find as checks.parquet",
  steps: [
    { ingest: "publish" },
    {
      check:
        "checks.parquet has its definition, no row twice, and names only listed stations of the store's sources, none withheld, with linked pairs for levels_differ",
      async verify(store) {
        const problems = await checkFile(checksPath(store), FILES.checks);
        if (problems.length) throw new Error(`checks.parquet: ${problems.join("; ")}`);
        // A store can have no findings among its own stations, so an empty file is a valid one.
        const checks = await readRows(checksPath(store));
        const stations = await readRows(stationsPath(store));
        const byId = new Map(stations.map((s) => [String(s.id), s]));
        const sources = new Set(stations.map((s) => String(s.source)));
        const wrong: string[] = [];
        const seen = new Set<string>();
        for (const row of checks) {
          const text = JSON.stringify({ ...row, stations: list(row.stations) });
          if (seen.has(text))
            wrong.push(`a ${String(row.finding)} row is there twice: ${String(row.detail)}`);
          seen.add(text);
          const names = [row.station, row.other, ...list(row.stations)].filter(
            (id): id is string => typeof id === "string",
          );
          for (const id of names) {
            if (!sources.has(id.slice(0, id.indexOf("/"))))
              wrong.push(`${String(row.finding)} names ${id}, of a source this store doesn't hold`);
            else if (withheld(id))
              wrong.push(`${String(row.finding)} names ${id}, which is withheld`);
            // A dropped link or decision can name a station no list has.
            else if (!byId.has(id) && row.finding !== "link_dropped")
              wrong.push(`${String(row.finding)} names ${id}, which stations.parquet lacks`);
          }
          if (
            row.finding === "levels_differ" &&
            !list(byId.get(String(row.station))?.same_as).includes(String(row.other))
          )
            wrong.push(
              `levels_differ names ${String(row.station)} and ${String(row.other)}, which aren't linked`,
            );
        }
        if (wrong.length)
          throw new Error(
            `${wrong.length} problems in checks.parquet, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
      },
    },
  ],
} satisfies Migration;
