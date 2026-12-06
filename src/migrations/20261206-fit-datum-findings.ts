import { FIT_DATUMS, differsFromFit, type FitDatum } from "../fit/datum-rule.ts";
import { FILES } from "../store/files.ts";
import { checkFile, readTogether } from "../store/parquet.ts";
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

// Publish writes the datum_differs_from_fit rows of checks.parquet from each source's fits, and a
// fits_unread row for a source whose fits it couldn't read. The Publish workflow runs on the same
// merge, since files.ts changes; this publishes too, so the check reads a file this build wrote.
// The check reads only checks.parquet and stations.parquet, which one publish writes in that order,
// and reads them again while either changes under it, since checks run beside the store's
// publishes. It doesn't read the fit files, which Monthly's fits rewrite in their sources' groups,
// so it can't say which stations should have a row; it fails where publish couldn't read a
// source's fits, and passes a source not fitted yet, which has no row.
export default {
  description: "Publish the gaps between stations' datums and their own fits' in checks.parquet",
  steps: [
    { ingest: "publish" },
    {
      check:
        "checks.parquet has its definition and no fits_unread row, and each datum_differs_from_fit row names a tidal station in stations.parquet once per datum, with its offset and where it came from, and a gap the rule counts",
      async verify(store) {
        const problems = await checkFile(checksPath(store), FILES.checks);
        if (problems.length) throw new Error(`checks.parquet: ${problems.join("; ")}`);
        const [checks, listed] = await readTogether([checksPath(store), stationsPath(store)]);
        const unread = checks!.filter((r) => r.finding === "fits_unread");
        if (unread.length)
          throw new Error(
            `publish couldn't read the fits of ${unread.length} sources: ${unread.map((r) => String(r.detail)).join(" ")}`,
          );
        const rows = checks!.filter((r) => r.finding === "datum_differs_from_fit");
        const stations = new Map(listed!.map((s) => [String(s.id), s]));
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
          if (!(datum in FIT_DATUMS)) {
            wrong.push(`${at}: the datum isn't one compared with a fit`);
            continue;
          }
          const offset = mapOf(station.datums)[datum];
          if (row.offset_m !== offset)
            wrong.push(`${at}: offset_m is ${String(row.offset_m)}, datums has ${String(offset)}`);
          const source = mapOf(station.datums_source)[datum];
          if (row.offset_source !== source)
            wrong.push(
              `${at}: offset_source is ${String(row.offset_source)}, datums_source has ${String(source)}`,
            );
          const [fit, rms] = [row.fit_offset_m, row.rms_m];
          if (!finite(fit) || !finite(offset) || !(rms === null || finite(rms)))
            wrong.push(`${at}: fit_offset_m, rms_m or offset_m isn't a number`);
          else if (!differsFromFit(datum as FitDatum, offset, fit, rms))
            wrong.push(`${at}: ${offset} and ${fit} m don't differ by the rule`);
        }
        if (wrong.length)
          throw new Error(
            `${wrong.length} problems in checks.parquet's datum_differs_from_fit rows, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
      },
    },
  ],
} satisfies Migration;
