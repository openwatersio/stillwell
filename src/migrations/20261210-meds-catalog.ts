import type { Migration } from "../jobs/migrations.ts";
import catalog from "../sources/meds/catalog.json" with { type: "json" };
import { metadata, source } from "../sources/meds/index.ts";
import { readObservationFile, readPublishedStations } from "../store/parquet.ts";
import { seriesPath, stationsPath } from "../store/paths.ts";
import { readYears } from "../store/years.ts";

/**
 * One year at a few of the added gauges and the hours MEDS gave for it, which
 * GESLA's copy of the gauge holds with the same levels at every one: an
 * Atlantic gauge from 1911, two Great Lakes gauges whose station pages give
 * another datum, and two whose names the Latin-1 CSV spells with accents.
 */
const SAMPLES: Record<string, [year: number, hours: number]> = {
  "1700": [1911, 6547],
  "2780": [2024, 8783],
  "11010": [2024, 8784],
  "11690": [1962, 5466],
  "15720": [1997, 4768],
};

/**
 * Every year an inventory range reaches. The ranges give local days, and
 * Canadian clocks run behind UTC, so each local day holds hours of the UTC day
 * of the same date.
 */
function coveredYears(coverage: string[][]): number[] {
  const years = new Set<number>();
  for (const [begin, finish] of coverage)
    for (let year = Number(begin!.slice(0, 4)); year <= Number(finish!.slice(0, 4)); year++)
      years.add(year);
  return [...years].sort((a, b) => a - b);
}

// The backfill skips the years already complete at the gauges the first MEDS
// migration read. A third of the catalogue took a local run over three hours,
// so each step reads a quarter.
export default {
  description: "Backfill the gauges added to the MEDS catalogue",
  touches: [metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    ...[1, 2, 3, 4].map((i) => ({
      ingest: `backfill ${metadata.id} all 1895 2027 --with-inactive --shard ${i}/4`,
      timeout: 360,
    })),
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check:
        "Every catalogued MEDS gauge is published on chart datum with levels in each year its catalogue coverage reaches",
      async verify(store) {
        const inventory = await readYears(store, metadata.id);
        if (!inventory) throw new Error("MEDS has no year inventory");
        // Years with levels in any epoch, by station.
        const held = new Set(
          [...inventory.values()]
            .filter((r) => r.year !== null && (r.hours ?? 0) > 0)
            .map((r) => `${r.id} ${r.year}`),
        );
        const published = new Map(
          (await readPublishedStations(stationsPath(store))).map((s) => [s.id, s]),
        );
        const listed = await source.stations();
        if (listed.length !== Object.keys(catalog).length)
          throw new Error(
            `MEDS lists ${listed.length} gauges, and the catalogue has ${Object.keys(catalog).length}`,
          );
        for (const station of listed) {
          const row = published.get(station.id);
          if (
            !row ||
            row.datum !== "CD" ||
            row.commercial_use ||
            row.license !== metadata.license.id ||
            !Array.isArray(row.missing_years) ||
            row.missing_years.length
          )
            throw new Error(
              `${station.id} isn't published on CD, non-commercial, with no missing years`,
            );
          const covered = coveredYears(
            (catalog as Record<string, { coverage: string[][] }>)[station.source_id]!.coverage,
          );
          if (Number(row.first?.slice(0, 4)) !== covered[0])
            throw new Error(`${station.id} starts at ${row.first}, not in ${covered[0]}`);
          const missing = covered.find((year) => !held.has(`${station.id} ${year}`));
          if (missing !== undefined)
            throw new Error(
              `${station.id} has no levels in ${missing}, a year its catalogue coverage reaches`,
            );
        }
        for (const [id, [year, hours]] of Object.entries(SAMPLES)) {
          const { rows, datums } = await readObservationFile(
            seriesPath(store, "levels", metadata.id, id, year),
          );
          if (datums.length !== 1 || datums[0] !== "CD" || rows.length !== hours)
            throw new Error(
              `meds/${id} holds ${rows.length} levels in ${year} on ${datums.join(", ")}, not ${hours} on CD`,
            );
        }
      },
    },
  ],
} satisfies Migration;
