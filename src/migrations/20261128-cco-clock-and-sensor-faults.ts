import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = ["cco-repeated-hour", "cco-west-bay-floor", "cco-lymington-sensor-failures"];

export default {
  description: "Flag CCO's repeated clock-change hour and the faults of two of its gauges",
  steps: [
    { ingest: "requalify cco all 1996 2027", timeout: 240 },
    { ingest: "requalify gesla west_bay_harbour-wbh-gbr-cco 2011 2020" },
    { ingest: "publish" },
    {
      check: "the three errata read back",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const id of IDS) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
