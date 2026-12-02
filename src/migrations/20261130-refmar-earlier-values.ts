import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { Flag } from "../schema.ts";
import type { Migration } from "../jobs/migrations.ts";

const ID = "refmar-first-observation-late";

// Each gauge's months from its start to where its values stopped or the store's already began, and the months among
// them SHOM serves nothing for, read on 2026-11-30.
const ADDED = [
  { id: "refmar/804", from: "2009-11", to: "2012-11", empty: ["2011-08"] },
  { id: "refmar/832", from: "2011-10", to: "2013-03", empty: ["2012-12"] },
  { id: "refmar/833", from: "2010-01", to: "2011-08", empty: [] },
  { id: "refmar/6270", from: "2009-03", to: "2014-07", empty: [] },
  { id: "refmar/6271", from: "2007-05", to: "2013-06", empty: [] },
] as const;

export default {
  description: "Fetch the REFMAR levels from before the first observation SHOM gives",
  steps: [
    // Months before each gauge's start aren't asked for, and years the store holds whole are skipped.
    { ingest: "backfill refmar 804,832,833,6270,6271 2007 2015 --concurrency 1" },
    { ingest: "compact refmar --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "each gauge holds levels in every month added, and nothing before its start",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const e = errata.find((x) => x.id === ID);
        if (!e?.check) throw new Error(`no erratum ${ID} with a check`);
        await e.check(reader, e);
        for (const { id, from, to, empty } of ADDED) {
          const levels = await reader.levels(id, "2000-01-01", "2015-01-01");
          const months = new Set(
            levels
              .filter((o) => o.flag < Flag.bad)
              .map((o) => new Date(o.time).toISOString().slice(0, 7)),
          );
          const first = [...months].sort()[0];
          if (first !== from) throw new Error(`${id} starts in ${first}, not ${from}`);
          const month = new Date(`${from}-01T00:00:00Z`);
          for (let m: string = from; m <= to; m = month.toISOString().slice(0, 7)) {
            if (!months.has(m) && !(empty as readonly string[]).includes(m))
              throw new Error(`the store holds no ${id} levels in ${m}`);
            month.setUTCMonth(month.getUTCMonth() + 1);
          }
        }
      },
    },
  ],
} satisfies Migration;
