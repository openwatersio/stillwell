import { LOCAL_PLANE_IS_NAP } from "../sources/rws/index.ts";
import { seriesPath } from "../store/paths.ts";
import { readObservations } from "../store/parquet.ts";
import type { Migration } from "../jobs/migrations.ts";

// The gauges whose levels up to November 2025 RWS served against a local reference plane (`LOCAL_PLANE_IS_NAP`), each
// with the first year it holds and a floor under that year's values. RWS counts 29,944 to 52,704 values in each year
// from then to 2024, but 6,040 in 2022 on the Maas-Waal canal.
const FIRST: [gauges: string[], year: number, floor: number][] = [
  [["shertogenbosch.poeldonk.aa", "shertogenbosch.poeldonk.zuidwillemsvaart"], 2015, 25_000],
  [
    [
      "werkendam.binnenkievitswaard",
      "werkendam.happenhennip",
      "werkendam.kleinezalm",
      "werkendam.kooike",
      "werkendam.middelstekievitswaard",
      "werkendam.steenenmuur",
      "werkendam.vogelenzang",
    ],
    2016,
    35_000,
  ],
  [["werkendam.steurgat"], 2017, 35_000],
  [
    [
      "malden.maaswaalkanaal.inlaatteersesluispolder",
      "nijmegen.maaswaalkanaal.inlaatlandsweijer",
      "nijmegen.maaswaalkanaal.inlaatweurt",
    ],
    2022,
    5_000,
  ],
  [["ramspolkering.ketelmeer"], 2023, 30_000],
];
// Every gauge's 2024 holds 51,939 values or more at RWS, some of them missing-value sentinels.
const FLOOR_2024 = 45_000;

export default {
  description: "Read the levels RWS served against a local reference plane as NAP",
  steps: [
    {
      ingest: `backfill rws ${[...LOCAL_PLANE_IS_NAP].join(",")} 2015 2026 --refetch`,
      timeout: 240,
    },
    { ingest: "compact rws --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "each gauge's first year and 2024 hold their values",
      async verify(store) {
        for (const [gauges, first, floor] of FIRST)
          for (const id of gauges)
            for (const [year, least] of [
              [first, floor],
              [2024, FLOOR_2024],
            ] as const) {
              // The years from 2005 on are in each station's second epoch, on NAP 2005.
              const rows = await readObservations(seriesPath(store, "levels", "rws", id, year, 2));
              if (rows.length < least)
                throw new Error(`rws/${id} ${year}: ${rows.length} values, under ${least}`);
            }
      },
    },
  ],
} satisfies Migration;
