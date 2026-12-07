import { idsOf, publishedMembers } from "../errata.ts";
import { readMatches } from "../matches.ts";
import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { readRows } from "../store/parquet.ts";
import { stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";
import { readingProblems } from "./20261207-reading-lags.ts";

/** The erratum whose stations a rule over the pairs in `matches.parquet` gives. */
const ID = "usace-relay-clock-offsets";

/**
 * The relays whose readings were found, by hand, equal to their USGS gauge's at a
 * lag: `stations.parquet` lists the erratum at each before the rule, and the rule
 * keeps it there, by its pairs or, where they decide nothing, as published.
 */
export const LISTED = [
  "usace/LRP.DuquesneHeights",
  "usace/LRP.Hall",
  "usace/LRP.LittleEtna",
  "usace/LRP.SandRun",
  "usace/MVK.Bush",
  "usace/MVK.Calhoun_City",
  "usace/MVK.Franklinton",
  "usace/MVK.Oxford",
  "usace/MVK.Tendal",
  "usace/MVS.Eureka-Meramec",
  "usace/MVS.Taylor-S_Fabius",
  "usace/MVS.Union-Bourbeuse",
];

/** The stations of `LISTED` that `stations.parquet` doesn't list the erratum at, from its rows. */
export const lost = (rows: Record<string, unknown>[]) =>
  LISTED.filter((id) => !rows.some((r) => r.id === id && idsOf(r.errata).includes(ID)));

// Every linked pair of which one copies the other has its readings compared by `matches`, which Monthly runs,
// and publish gives the erratum its stations from them. This measures every pair again now and publishes, so
// the check reads the files this build wrote.
export default {
  description:
    "Compare the readings of every linked pair of which one copies the other, and list the USACE relays on another clock from them",
  touches: ["matches"],
  steps: [
    { ingest: "matches --concurrency 16", timeout: 300 },
    { ingest: "publish" },
    {
      check:
        "every pair's reading columns are well formed, stations.parquet lists the erratum at each relay the hand list had, and the erratum's own check passes: at Tendal, and both ways at the stations matches.parquet decides",
      async verify(store) {
        const wrong = readingProblems(await readMatches(store));
        if (wrong.length)
          throw new Error(
            `${wrong.length} problems in matches.parquet, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
        const rows = await readRows(stationsPath(store));
        const missing = lost(rows);
        if (missing.length)
          throw new Error(`stations.parquet doesn't list ${ID} at ${missing.join(", ")}`);
        const [erratum] = publishedMembers(
          errata.filter((e) => e.id === ID),
          rows,
        );
        await erratum!.check!(
          errataReader(() => store, store),
          erratum!,
        );
      },
    },
  ],
} satisfies Migration;
