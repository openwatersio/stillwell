import { DIFFERS_FROM_FIT_M, FIT_DATUMS } from "../fit/datum-checks.ts";
import { FILES } from "../store/files.ts";
import { checkFile, readRows } from "../store/parquet.ts";
import { checksPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A MAP as DuckDB returns it, as an object; null stays empty. */
function mapOf(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {};
  const { entries } = value as { entries: { key: unknown; value: unknown }[] };
  return Object.fromEntries(entries.map((e) => [String(e.key), e.value]));
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

// Publish writes the datum_differs_from_fit rows of checks.parquet from each source's fits. The
// Publish workflow runs on the same merge, since files.ts changes; this publishes too, so the
// check reads a file this build wrote. The check reads only the two files one publish writes
// together: the fit files are rewritten by Monthly's fits in their sources' groups, so a row it
// can't find in them may be one a later fit changed. It can't say which stations should have a
// row, which needs the fit files, so it checks that each row stands on what stations.parquet holds.
export default {
  description: "Publish the gaps between stations' datums and their own fits' in checks.parquet",
  steps: [
    { ingest: "publish" },
    {
      check:
        "checks.parquet has its definition, and each datum_differs_from_fit row names a tidal station in stations.parquet once per datum, with its offset and where it came from, and a gap wider than the limit and the fit's held-out RMS",
      async verify(store) {
        const problems = await checkFile(checksPath(store), FILES.checks);
        if (problems.length) throw new Error(`checks.parquet: ${problems.join("; ")}`);
        const rows = (await readRows(checksPath(store))).filter(
          (r) => r.finding === "datum_differs_from_fit",
        );
        const stations = new Map(
          (await readRows(stationsPath(store))).map((s) => [String(s.id), s]),
        );
        const wrong: string[] = [];
        const seen = new Set<string>();
        for (const row of rows) {
          const [id, datum] = [String(row.station), String(row.datum)];
          const at = `${id} ${datum}`;
          if (seen.has(at)) wrong.push(`${at} has two rows`);
          seen.add(at);
          const station = stations.get(id);
          if (!station) {
            wrong.push(`${at}: stations.parquet lacks the station`);
            continue;
          }
          if (station.tidal !== true) wrong.push(`${at}: the station isn't tidal`);
          if (!(datum in FIT_DATUMS)) wrong.push(`${at}: the datum isn't one compared with a fit`);
          const offset = mapOf(station.datums)[datum];
          if (row.offset_m !== offset)
            wrong.push(`${at}: offset_m is ${String(row.offset_m)}, datums has ${String(offset)}`);
          const source = mapOf(station.datums_source)[datum];
          if (row.datums_source !== source)
            wrong.push(
              `${at}: datums_source is ${String(row.datums_source)}, stations.parquet has ${String(source)}`,
            );
          const [fit, rms] = [row.fit_offset_m, row.rms_m];
          if (!finite(fit) || !finite(rms) || !finite(offset))
            wrong.push(`${at}: fit_offset_m, rms_m or offset_m isn't a number`);
          else if (Math.abs(offset - fit) <= Math.max(DIFFERS_FROM_FIT_M, rms))
            wrong.push(`${at}: ${offset} and ${fit} m are within the limit or the fit's RMS`);
        }
        if (wrong.length)
          throw new Error(
            `${wrong.length} problems in checks.parquet's datum_differs_from_fit rows, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
      },
    },
  ],
} satisfies Migration;
