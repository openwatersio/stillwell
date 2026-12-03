import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { Flag } from "../schema.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "refmar-socoa-1998-2001-raw-zero",
  "refmar-port-2000-2023-2025-dropouts",
  "refmar-vigie-le-havre-2024-12-readings",
  "refmar-hiva-oa-2024-10-low",
  "refmar-le-havre-2024-2026-drops",
  "uhslc-hiva-oa-2024-zero-drift",
];

export default {
  description: "Flag faulty levels at Saint-Jean-de-Luz Socoa, three Le Havre gauges and Hiva Oa",
  steps: [
    { ingest: "requalify refmar 95 1998 2002" },
    { ingest: "requalify refmar 6367 2023 2026" },
    { ingest: "requalify refmar 6366 2024 2025" },
    { ingest: "requalify refmar 495 2023 2026" },
    { ingest: "requalify refmar 4 2024 2027" },
    { ingest: "requalify cmems LeHavreTG 2024 2027" },
    { ingest: "requalify uhslc 017 2023 2026" },
    { ingest: "requalify gesla hiva_oa-017-fra-uhslc_fd 2023 2026" },
    { ingest: "publish" },
    {
      check:
        "each entry is listed at its station, its check passes and every value in it is flagged",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const stations = await reader.rows("stations.parquet");
        for (const id of IDS) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
          for (const station of e.stations!) {
            const listed = JSON.stringify(stations.find((r) => r.id === station)?.errata ?? null);
            if (!listed.includes(id))
              throw new Error(`stations.parquet lists no ${id} for ${station}`);
            // The entry's check can sample its span; every value in it is read here.
            for (const [since, until] of e.days ?? [[e.since!, e.until!] as const]) {
              const rows = await reader.levels(station, since, until);
              // A copy needn't reach every run; the entry's own station holds each.
              if (
                (station === e.stations![0] && !rows.length) ||
                rows.some((o) => o.flag < Flag.suspect)
              )
                throw new Error(
                  `${station} from ${since} holds ${rows.length} values, not all flagged`,
                );
            }
          }
        }
      },
    },
  ],
} satisfies Migration;
