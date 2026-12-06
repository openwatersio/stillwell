import { sources } from "../sources/index.ts";
import { FILES } from "../store/files.ts";
import { checkFile, readRows } from "../store/parquet.ts";
import { checksPath, stationsPath } from "../store/paths.ts";
import { withheldReason } from "../withhold.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list column as DuckDB returns it. */
const list = (value: unknown): string[] =>
  (value as { items?: string[] } | null)?.items ?? (value as string[] | null) ?? [];

const withheld = (id: string) => {
  const source = sources[id.slice(0, id.indexOf("/"))];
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
        "checks.parquet has its definition and rows, none twice, naming listed stations, none withheld, and linked pairs for levels_differ",
      async verify(store) {
        const problems = await checkFile(checksPath(store), FILES.checks);
        if (problems.length) throw new Error(`checks.parquet: ${problems.join("; ")}`);
        const checks = await readRows(checksPath(store));
        // The store has dropped links and skipped ones every publish, so an empty file is one written short.
        if (!checks.length) throw new Error("checks.parquet has no rows");
        const byId = new Map((await readRows(stationsPath(store))).map((s) => [String(s.id), s]));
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
            if (withheld(id)) wrong.push(`${String(row.finding)} names ${id}, which is withheld`);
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
