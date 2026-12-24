import type { Migration } from "../jobs/migrations.ts";
import { metadata } from "../sources/imgw/index.ts";
import {
  readObservationFile,
  readObservationsBetween,
  readPublishedStations,
  readYearStats,
} from "../store/parquet.ts";
import { seriesPath, stationsPath } from "../store/paths.ts";
import { readYears } from "../store/years.ts";

/** Each gauge's first year, and its levels to the end of November 2026, counted in IMGW's files apart from the adapter. */
const ARCHIVE: Record<string, [first: number, levels: number]> = {
  "153140010": [2008, 991926],
  "153140040": [2008, 990115],
  "153180120": [2008, 989835],
  "154150030": [2008, 862945],
  "154160110": [2008, 992468],
  "154170100": [2008, 991756],
  "154170330": [2024, 92250],
  "154180090": [2008, 968443],
  "154180100": [2008, 990406],
  "154180120": [2008, 989741],
  "154180280": [2023, 150108],
  "154190030": [2008, 978678],
  "154190050": [2008, 925149],
  "154190070": [2024, 137724],
  "154190090": [2008, 863293],
  "154190130": [2008, 988345],
  "154190180": [2023, 191554],
  "154190200": [2023, 195018],
};
const COUNTED_TO = Date.UTC(2026, 11, 1);
const LAST_YEAR = 2026;
/** Nowe Batorowo has no levels in the archive this year. */
const EMPTY = { station: "154190050", year: 2023 };
const GDYNIA = "154180120";
const GDYNIA_SPLIT = "2014-01-01T00:00:00Z";
/** A day of levels, room for IMGW to issue a month again before this runs. */
const SPARE = 144;

export default {
  description: "Load IMGW-PIB's Baltic and lagoon levels from the start of its archive",
  touches: [metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    // Every year of every gauge, so also each one an erratum's check compares with. The end is
    // exclusive, so 2028 takes in the current year whether this runs in 2026 or 2027.
    { ingest: `backfill ${metadata.id} all 2008 2028 --with-inactive`, timeout: 180 },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check: "Every IMGW gauge is published on its own zero with its whole archive and no more",
      // It counts levels, so a gauge short by up to `SPARE` passes, and so do levels with wrong values.
      async verify(store) {
        const published = new Map(
          (await readPublishedStations(stationsPath(store)))
            .filter((s) => s.source === metadata.id)
            .map((s) => [s.source_id, s]),
        );
        const extra = [...published.keys()].filter((id) => !(id in ARCHIVE));
        if (extra.length) throw new Error(`IMGW gauges ${extra.join(", ")} aren't expected`);

        const inventory = await readYears(store, metadata.id);
        if (!inventory) throw new Error("IMGW has no inventory");
        const files = new Set<string>();
        for (const row of inventory.values()) {
          if (row.year === null) throw new Error(`${row.id} is marked as being written`);
          files.add(`${row.id} ${row.epoch} ${row.year}`);
        }

        for (const [id, [first, expected]] of Object.entries(ARCHIVE)) {
          const station = published.get(id);
          if (!station) throw new Error(`imgw/${id} isn't published`);
          if (
            station.datum !== "ZERO" ||
            Object.keys(station.datums ?? {}).length ||
            !station.commercial_use ||
            station.license !== metadata.license.id ||
            !station.attribution.includes(metadata.attribution)
          )
            throw new Error(`${station.id} has the wrong datum, licence or credit`);
          if (!Array.isArray(station.missing_years) || station.missing_years.length)
            throw new Error(`${station.id} lists missing years: ${station.missing_years}`);
          if (Number(station.first?.slice(0, 4)) !== first)
            throw new Error(`${station.id} starts at ${station.first}, not in ${first}`);

          const ended: string[] = [];
          let stored = 0;
          for (let year = first; year <= LAST_YEAR; year++) {
            if (id === EMPTY.station && year === EMPTY.year) continue;
            const epoch = id === GDYNIA && year >= 2014 ? 2 : 1;
            const key = `${station.id} ${epoch} ${year}`;
            if (!files.delete(key))
              throw new Error(`${station.id} has no ${year} file in epoch ${epoch}`);
            const path = seriesPath(store, "levels", metadata.id, id, year, epoch);
            if (year < LAST_YEAR) ended.push(path);
            // Later levels don't count, or they would stand in for lost ones.
            else
              stored += (await readObservationsBetween(path, Date.UTC(year, 0, 1), COUNTED_TO))
                .length;
          }
          for (const { flags } of (await readYearStats(ended)).values())
            stored += flags.reduce((a, b) => a + b, 0);
          if (Math.abs(stored - expected) > SPARE)
            throw new Error(
              `${station.id} holds ${stored} levels to the end of November 2026, not ${expected}`,
            );
        }
        // The poller can have begun a file for a year since.
        const unexpected = [...files].filter(
          (key) => Number(key.split(" ")[2]) <= LAST_YEAR || !(key.split(/[/ ]/)[1]! in ARCHIVE),
        );
        if (unexpected.length)
          throw new Error(`IMGW year files not expected: ${unexpected.join(", ")}`);

        const { epochs } = published.get(GDYNIA)!;
        if (
          epochs.length !== 2 ||
          Date.parse(epochs[1]!.since ?? "") !== Date.parse(GDYNIA_SPLIT) ||
          epochs[0]!.to_current !== null
        )
          throw new Error(`Gdynia's epochs are ${JSON.stringify(epochs)}`);

        const { rows, datums } = await readObservationFile(
          seriesPath(store, "levels", metadata.id, GDYNIA, 2008),
        );
        const start = rows.find((o) => o.time === Date.UTC(2008, 0, 1));
        if (datums.join() !== "ZERO" || start?.level !== 5.368)
          throw new Error(
            `Gdynia's 2008 opens at ${start?.level} m on ${datums.join(", ")}, not 5.368 m on ZERO`,
          );
      },
    },
  ],
} satisfies Migration;
