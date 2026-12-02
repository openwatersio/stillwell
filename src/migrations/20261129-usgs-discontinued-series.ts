import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

export default {
  description: "Stop listing discontinued USGS gauges as live",
  steps: [
    { ingest: "stations usgs --no-publish" },
    { ingest: "publish" },
    {
      check: "the gauges whose series USGS has ended aren't live",
      async verify(store) {
        const entry = errata.find((e) => e.id === "usgs-discontinued-series-end");
        if (!entry?.check) throw new Error("no erratum usgs-discontinued-series-end with a check");
        await entry.check(
          errataReader(() => store, store),
          entry,
        );
      },
    },
  ],
} satisfies Migration;
