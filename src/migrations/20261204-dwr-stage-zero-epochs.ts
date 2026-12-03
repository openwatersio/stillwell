import { errata } from "../sources/index.ts";
import { zeroSteps } from "../sources/dwr/datum.ts";
import { errataReader } from "../store/errata-reader.ts";
import { seriesPath, stationListPath } from "../store/paths.ts";
import { readObservationsBetween, readStationList } from "../store/parquet.ts";
import type { Migration } from "../jobs/migrations.ts";

const GAUGES = Object.keys(zeroSteps()).sort();
const half = Math.ceil(GAUGES.length / 2);
/** Ten days of 15-minute readings. */
const MOST_WITHDRAWN = 960;
const backfill = (gauges: string[]) => ({
  ingest: `backfill dwr ${gauges.join(",")} 1975 2027`,
  timeout: 360,
});
const TOM_PAINE = "gesla/tom_paine_slough_above_intake_structure-b95421-usa-cdwr";

// DWR's stage files change gauge zero without a note. The refresh opens an epoch at each change, the backfill
// writes each epoch's values into its own files, and `misplaced` takes them out of the earlier epoch's.
export default {
  description: "Split California DWR stage records where the gauge zero changes",
  steps: [
    { ingest: "stations dwr --no-publish" },
    backfill(GAUGES.slice(0, half)),
    backfill(GAUGES.slice(half)),
    { ingest: "requalify gesla tom_paine_slough_above_intake_structure-b95421-usa-cdwr 1995 1998" },
    { ingest: "compact dwr --rebuild-bounds" },
    // Published before `misplaced`, so a reader that has reloaded the list goes to the new epochs before the old
    // rows leave; one still holding the old list misses the moved years until it reloads.
    { ingest: "publish" },
    { ingest: "misplaced dwr" },
    { ingest: "compact dwr --rebuild-bounds" },
    { ingest: "links", timeout: 240 },
    { ingest: "publish" },
    {
      check: "the epochs convert, and the flagged spans are flagged",
      timeout: 120,
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const id of [
          "dwr-stage-zero-changes",
          "dwr-tom-paine-intake-1996",
          "dwr-a02100-zero-change-day",
          "dwr-b91511-zero-change-day",
        ]) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
        }
        // `misplaced` keeps a row past an epoch's end only where the new epoch lacks its time: a reading DWR has
        // since withdrawn, which no reader takes. A year that keeps more than ten days of them is a backfill
        // that didn't write the new epoch.
        const stations = await readStationList(stationListPath(store, "dwr"));
        for (const number of GAUGES) {
          const station = stations?.find((s) => s.source_id === number);
          if (!station) throw new Error(`the store doesn't list dwr/${number}`);
          for (const epoch of station.epochs) {
            if (!epoch.until) continue;
            const end = Date.parse(epoch.until);
            for (let year = new Date(end).getUTCFullYear(); year <= 2026; year++) {
              const path = seriesPath(store, "levels", "dwr", number, year, epoch.id);
              const kept = await readObservationsBetween(path, end, Date.UTC(year + 1, 0, 1));
              if (kept.length > MOST_WITHDRAWN)
                throw new Error(
                  `dwr/${number} epoch ${epoch.id} keeps ${kept.length} readings in ${year}`,
                );
              if (kept.length)
                console.warn(`dwr/${number} epoch ${epoch.id} keeps ${kept.length} in ${year}`);
            }
          }
        }
        // Gauges a backfill wrote into one epoch before the splits read back on both sides of them.
        for (const [number, years] of [
          ["A02104", [1985, 2000, 2010]],
          ["B94150", [1985, 2000, 2010]],
          ["B95261", [2003, 2012]],
        ] as const)
          for (const year of years)
            if (
              !(await reader.levels(`dwr/${number}`, `${year}-01-01`, `${year + 1}-01-01`)).length
            )
              throw new Error(`the store holds no dwr/${number} levels in ${year}`);
        if (!(await reader.station(TOM_PAINE)))
          throw new Error(`the store doesn't list ${TOM_PAINE}`);
      },
    },
  ],
} satisfies Migration;
