import type { Migration } from "../jobs/migrations.ts";
import catalog from "../sources/meds/catalog.json" with { type: "json" };
import { metadata, source } from "../sources/meds/index.ts";
import { exists, readObservationFile, readPublishedStations } from "../store/parquet.ts";
import { seriesPath, stationsPath } from "../store/paths.ts";

/**
 * One year at each gauge and the hours MEDS gave for it, which GESLA's copy of
 * the gauge holds with the same levels at every one.
 */
const SAMPLES: Record<string, [year: number, hours: number]> = {
  "65": [2019, 8758],
  "380": [1971, 3336],
  "382": [1971, 2688],
  "490": [2013, 7127],
  "580": [1955, 2727],
  "818": [2000, 765],
  "835": [2019, 8442],
  "905": [2019, 8715],
  "2637": [1999, 8480],
  "3765": [2019, 8686],
  "4170": [2014, 5130],
  "4538": [1982, 1337],
  "5040": [1997, 1215],
  "5141": [1981, 1197],
  "6476": [1982, 1033],
  "6765": [1962, 708],
  "7120": [2019, 8760],
  "7735": [2019, 8758],
  "8280": [1978, 8003],
  "8488": [1960, 696],
  "8615": [2019, 8760],
  "9338": [2015, 8340],
  "9448": [1965, 721],
  "9950": [1980, 789],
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

export default {
  description: "Backfill the MEDS archive's catalogued gauges",
  touches: [metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    // A local run of this backfill took well under an hour, with no failed year.
    { ingest: `backfill ${metadata.id} all 1895 2027 --with-inactive`, timeout: 360 },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check: "Every catalogued MEDS gauge is published on chart datum with its sample year whole",
      async verify(store) {
        const published = new Map(
          (await readPublishedStations(stationsPath(store))).map((s) => [s.id, s]),
        );
        const listed = await source.stations();
        if (listed.length !== Object.keys(SAMPLES).length)
          throw new Error(
            `MEDS lists ${listed.length} gauges, and the samples cover ${Object.keys(SAMPLES).length}`,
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
          const years = coveredYears(
            (catalog as Record<string, { coverage: string[][] }>)[station.source_id]!.coverage,
          );
          if (Number(row.first?.slice(0, 4)) !== years[0])
            throw new Error(`${station.id} starts at ${row.first}, not in ${years[0]}`);
          // A few reads at a time, so the check reads hundreds of remote files within its timeout.
          for (let i = 0; i < years.length; i += 16) {
            const batch = years.slice(i, i + 16);
            const found = await Promise.all(
              batch.map((year) =>
                exists(seriesPath(store, "levels", metadata.id, station.source_id, year)),
              ),
            );
            const missing = batch.find((_, j) => !found[j]);
            if (missing !== undefined)
              throw new Error(`${station.id} has no ${missing} file, a year its inventory covers`);
          }
          const [year, hours] = SAMPLES[station.source_id]!;
          const { rows, datums } = await readObservationFile(
            seriesPath(store, "levels", metadata.id, station.source_id, year),
          );
          if (datums.length !== 1 || datums[0] !== "CD" || rows.length !== hours)
            throw new Error(
              `${station.id} holds ${rows.length} levels in ${year} on ${datums.join(", ")}, not ${hours} on CD`,
            );
        }
      },
    },
  ],
} satisfies Migration;
