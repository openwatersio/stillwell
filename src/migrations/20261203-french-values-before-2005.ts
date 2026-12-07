import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "refmar-urt-legal-time",
  "refmar-bayonne-lesseps-legal-time",
  "refmar-seine-1985-summer-clock",
  "refmar-crozet-1997-2004-clock-and-zero",
];

// The gauges that gain raw 1-minute values from before 2005, from a probe of every month the store holds less than
// whole, each with the fewest levels it holds from 1984 to 2004 once they're in: about 90% of what a rehearsal gave.
const GAINS = [
  ["150", 766_000],
  ["173", 28_000],
  ["191", 641_000],
  ["192", 208_000],
  ["196", 711_000],
  ["297", 565_000],
  ["385", 809_000],
  ["386", 766_000],
  ["4201", 389_000],
  ["6117", 749_000],
  ["6118", 747_000],
  ["6272", 15_300],
  ["6275", 98_800],
] as const;
const GAUGES = GAINS.map(([id]) => id).join(",");

export default {
  description: "Add French gauges' raw values from before 2005 and flag four clock and zero faults",
  steps: [
    { ingest: `backfill refmar ${GAUGES} 1984 2005`, timeout: 360 },
    // Backfill skips a year already complete, and the two Adour gauges' faults run into 2007, past it.
    { ingest: "requalify refmar 173,385,386,6272,6275 1985 2008" },
    { ingest: "requalify cmems UrtTG 2005 2006" },
    { ingest: "requalify cmems IlePossessionCrozetTG 1997 2002" },
    { ingest: "requalify gesla ilepossessioncrozettg_60minute-ile-fra-cmems 1997 2002" },
    { ingest: "requalify gesla balisearouentg_05minute-bal-fra-cmems 1985 1986" },
    { ingest: "compact refmar --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "the older values are in the store and the four faults are flagged",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const [id, least] of GAINS) {
          let n = 0;
          // A year at a time, since a gauge holds up to 50,000 levels of each.
          for (let year = 1984; year < 2005; year++)
            n += (await reader.levels(`refmar/${id}`, `${year}-01-01`, `${year + 1}-01-01`)).length;
          if (n < least)
            throw new Error(`refmar/${id} holds ${n} levels from 1984 to 2004, not ${least}`);
        }
        const rows = await reader.rows("stations.parquet");
        for (const id of IDS) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          for (const station of e.stations!) {
            const listed = JSON.stringify(rows.find((r) => r.id === station)?.errata ?? null);
            if (!listed.includes(`"${id}"`))
              throw new Error(`stations.parquet lists no ${id} for ${station}`);
          }
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
