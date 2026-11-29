import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { Flag } from "../schema.ts";
import type { Migration } from "../jobs/migrations.ts";

const FAULT = "refmar-dumont-durville-2024-station-fault";
const IDS = [
  FAULT,
  "refmar-dumont-durville-january-2024-instrument",
  "refmar-dumont-durville-datums",
];

export default {
  description: "Flag Dumont d'Urville's faulty levels from 2024 to early January 2025",
  steps: [
    { ingest: "requalify refmar 108 2024 2026" },
    { ingest: "publish" },
    {
      check: "Dumont d'Urville is flagged over the fault, and its entries are listed and pass",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const stations = await reader.rows("stations.parquet");
        for (const id of IDS) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          for (const station of e.stations!) {
            const listed = JSON.stringify(stations.find((r) => r.id === station)?.errata ?? null);
            if (!listed.includes(id))
              throw new Error(`stations.parquet lists no ${id} for ${station}`);
          }
          await e.check(reader, e);
        }
        // The erratum's check samples days; every value the span held when it was written is read here.
        const fault = errata.find((x) => x.id === FAULT)!;
        const { since, until } = fault;
        const rows = await reader.levels(fault.stations![0]!, since!, until!);
        const unflagged = rows.filter((o) => o.flag < Flag.suspect).length;
        if (rows.length < 23_076 || unflagged)
          throw new Error(`${rows.length} values in the span, ${unflagged} of them unflagged`);
      },
    },
  ],
} satisfies Migration;
