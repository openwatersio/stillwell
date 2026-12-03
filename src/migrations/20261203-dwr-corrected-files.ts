import { source } from "../sources/dwr/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const GAUGES = [
  "B91475",
  "B91510",
  "B91511",
  "B91560",
  "B95020",
  "B95340",
  "B95460",
  "B95500",
  "B95580",
];

// WDL's stage files for eight gauges now hold data, and B95580's carries its own header. None of the nine has
// values in the store, so they're listed and backfilled over their whole records.
export default {
  description: "Add nine California DWR gauges whose files now hold data",
  steps: [
    { ingest: "stations dwr --no-publish" },
    { ingest: `backfill dwr ${GAUGES.join(",")} 1975 2027 --skip-written`, timeout: 300 },
    { ingest: "compact dwr --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "the nine gauges are listed and hold levels in 2025",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const number of GAUGES) {
          const id = `${source.metadata.id}/${number}`;
          if (!(await reader.station(id))) throw new Error(`the store doesn't list ${id}`);
          if (!(await reader.levels(id, "2025-01-01", "2026-01-01")).length)
            throw new Error(`the store holds no ${id} levels in 2025`);
        }
      },
    },
  ],
} satisfies Migration;
