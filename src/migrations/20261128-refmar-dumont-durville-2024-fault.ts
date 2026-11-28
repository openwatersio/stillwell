import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = ["refmar-dumont-durville-2024-station-fault", "refmar-dumont-durville-datums"];

export default {
  description: "Flag Dumont d'Urville's faulty levels from 2024 to early January 2025",
  steps: [
    { ingest: "requalify refmar 108 2024 2026" },
    { ingest: "publish" },
    {
      check: "Dumont d'Urville is flagged over the fault, and both its entries' checks pass",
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
