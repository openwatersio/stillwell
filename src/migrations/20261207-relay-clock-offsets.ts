import { idsOf, publishedMembers } from "../errata.ts";
import { readMatches, relaysOffset } from "../matches.ts";
import { errata } from "../sources/index.ts";
import { errataReader, MatchesChangedError, stationsOf } from "../store/errata-reader.ts";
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

/** The stations of `LISTED` that `offsets`, from `relaysOffset`, doesn't find on another clock. */
export const unjudged = (offsets: Map<string, boolean>) =>
  LISTED.filter((id) => offsets.get(id) !== true);

/**
 * Rethrows `error` unless `matches.parquet` changed since the publish the check reads: Monthly rewrites it in its
 * own lane, and `stations.parquet` follows it only from the next publish, so the erratum can't be judged this run.
 */
export function excuseChanged(error: unknown): void {
  if (!(error instanceof MatchesChangedError)) throw error;
  console.log(`The erratum can't be judged against this matches.parquet: ${error.message}`);
}

/** The stations of `LISTED` that `stations.parquet` doesn't list the erratum at, from its rows. */
export const lost = (rows: Record<string, unknown>[]) =>
  LISTED.filter((id) => !rows.some((r) => r.id === id && idsOf(r.errata).includes(ID)));

// Every linked pair of which one copies the other has its readings compared by `matches`, which Monthly runs,
// and publish gives the erratum its stations from them. Rows a build without `reading_on_time` wrote decide
// nothing, so until this runs every station keeps the erratum as published. This measures every pair again now
// and publishes, so the check reads the files this build wrote. It reads USACE's and USGS's levels at Tendal.
export default {
  description:
    "Compare the readings of every linked pair of which one copies the other, and list the USACE relays on another clock from them",
  touches: ["matches", "usace", "usgs"],
  steps: [
    { ingest: "matches --concurrency 16", timeout: 300 },
    { ingest: "publish" },
    {
      check:
        "every pair's reading columns are well formed, stations.parquet lists the erratum at each relay the hand list had, matches.parquet decides each of them is one, and the erratum's own check passes: at Tendal, and, unless matches.parquet changed since publish, both ways at the stations it decides",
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
        // From matches.parquet as it is, whichever run wrote it last, so this never passes without judging them.
        const undecided = unjudged(relaysOffset(stationsOf(rows), await readMatches(store)));
        if (undecided.length)
          throw new Error(
            `matches.parquet doesn't find ${undecided.join(", ")} on another clock, so this run didn't measure them`,
          );
        await erratum!.check!(
          errataReader(() => store, store),
          erratum!,
        ).catch(excuseChanged);
      },
    },
  ],
} satisfies Migration;
