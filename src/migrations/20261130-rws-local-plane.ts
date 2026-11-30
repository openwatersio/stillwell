import { LOCAL_PLANE_IS_NAP } from "../sources/rws/index.ts";
import { errata } from "../sources/index.ts";
import { seriesPath } from "../store/paths.ts";
import { readObservations } from "../store/parquet.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

// The first year each gauge of `LOCAL_PLANE_IS_NAP` holds, with floors under that year's values and under every later
// year's to 2025. A rehearsal read 5,738 to 32,704 values in the first years and 42,218 or more in each year after.
const GAUGES: Record<string, [first: number, floor: number]> = {
  "malden.maaswaalkanaal.inlaatteersesluispolder": [2022, 5_000],
  "nijmegen.maaswaalkanaal.inlaatlandsweijer": [2022, 5_000],
  "nijmegen.maaswaalkanaal.inlaatweurt": [2022, 5_000],
  "ramspolkering.ketelmeer": [2023, 30_000],
  "shertogenbosch.poeldonk.zuidwillemsvaart": [2015, 27_000],
};
const LATER = 40_000;

export default {
  description: "Read the levels RWS served against a local reference plane as NAP",
  steps: [
    {
      ingest: `backfill rws ${[...LOCAL_PLANE_IS_NAP].join(",")} 2015 2026 --refetch`,
      timeout: 120,
    },
    { ingest: "compact rws --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "each gauge holds its values in every year to 2025, and the erratum reads back",
      async verify(store) {
        for (const id of LOCAL_PLANE_IS_NAP) {
          const [first, floor] = GAUGES[id] ?? [];
          if (first === undefined) throw new Error(`no floor for rws/${id}`);
          for (let year = first; year <= 2025; year++) {
            // The years from 2005 on are in each station's second epoch, on NAP 2005.
            const rows = await readObservations(seriesPath(store, "levels", "rws", id, year, 2));
            const least = year === first ? floor! : LATER;
            if (rows.length < least)
              throw new Error(`rws/${id} ${year}: ${rows.length} values, under ${least}`);
          }
        }
        const e = errata.find((x) => x.id === "rws-local-plane-nap");
        if (!e?.check) throw new Error("no erratum rws-local-plane-nap with a check");
        await e.check(
          errataReader(() => store, store),
          e,
        );
      },
    },
  ],
} satisfies Migration;
