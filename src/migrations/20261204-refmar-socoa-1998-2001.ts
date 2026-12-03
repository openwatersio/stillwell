import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { Flag } from "../schema.ts";
import type { Migration } from "../jobs/migrations.ts";

const ID = "refmar-socoa-1998-2001-raw-zero";

export default {
  description: "Flag Saint-Jean-de-Luz Socoa's levels off their zero in 1998, 1999 and 2001",
  steps: [
    { ingest: "requalify refmar 95 1998 2002" },
    { ingest: "publish" },
    {
      check:
        "the entry is listed at Socoa, its check passes and every value in its days is flagged",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const e = errata.find((x) => x.id === ID);
        if (!e?.check) throw new Error(`no erratum ${ID} with a check`);
        const station = (await reader.rows("stations.parquet")).find((r) => r.id === "refmar/95");
        if (!JSON.stringify(station?.errata ?? null).includes(ID))
          throw new Error(`stations.parquet lists no ${ID} for refmar/95`);
        await e.check(reader, e);
        // The entry's check reads each run; this reads that no run is empty.
        for (const [since, until] of e.days!) {
          const rows = await reader.levels("refmar/95", since, until);
          if (!rows.length || rows.some((o) => o.flag < Flag.suspect))
            throw new Error(`refmar/95 from ${since} holds ${rows.length} values, not all flagged`);
        }
      },
    },
  ],
} satisfies Migration;
