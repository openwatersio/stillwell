import { PUBLISH_ID, readMetadata, readTogether } from "../store/parquet.ts";
import { checksPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

// Publish writes one ID to the footers of checks.parquet and stations.parquet, which `checks:drafts` needs. This
// publishes, so the command has a pair to read at once rather than after the next nightly publish. Another publish can
// run beside the check, which reads the two footers again while either file changes or stations.parquet is the older.
export default {
  description: "Give checks.parquet and stations.parquet the ID of the publish that wrote them",
  touches: [],
  steps: [
    { ingest: "publish" },
    {
      check: "checks.parquet and stations.parquet have the same publish ID in their footers",
      async verify(store) {
        const [[checks], [stations]] = (await readTogether(
          [checksPath(store), stationsPath(store)],
          { read: async (path) => [await readMetadata(path)] },
        )) as [[Record<string, string>], [Record<string, string>]];
        const ids = [checks[PUBLISH_ID], stations[PUBLISH_ID]];
        if (!ids[0] || ids[0] !== ids[1])
          throw new Error(
            `checks.parquet has the publish ID ${ids[0] ?? "none"} and stations.parquet ${ids[1] ?? "none"}`,
          );
        console.log(`checks.parquet and stations.parquet are both from publish ${ids[0]}`);
      },
    },
  ],
} satisfies Migration;
