import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const STATIONS = [
  "middle_river_at_middle_river-b95468-usa-cdwr",
  "middle_river_at_union_point-b95500-usa-cdwr",
  "old_river_head-b95400-usa-cdwr",
  "sacramento_river_at_sacramento_i_street-a02100-usa-cdwr",
  "san_joaquin_river_at_antioch-b95020-usa-cdwr",
  "san_joaquin_river_at_san_andreas_landing_ssa-b95100-usa-cdwr",
];

// GESLA's copies of six DWR gauges hold zeros DWR's own records don't, over spans the stored values need flags for.
export default {
  description: "Flag faults in GESLA's copies of California DWR gauges",
  steps: [
    { ingest: `requalify gesla ${STATIONS.join(",")} 1983 2027` },
    { ingest: "publish" },
    {
      check: "each fault's span is flagged, and differs from DWR's record as the erratum says",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const id of [
          "gesla-dwr-antioch-zero-day-early",
          "gesla-dwr-union-point-zero-day-early",
          "gesla-dwr-old-river-head-zero-early",
          "gesla-dwr-san-andreas-low",
          "gesla-dwr-middle-river-high",
          "gesla-dwr-i-street-before-2016",
        ]) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
