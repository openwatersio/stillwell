import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { Flag } from "../schema.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "refmar-nuku-hiva-old-clock-and-datum",
  "refmar-socoa-2018-clock-and-zero",
  "refmar-pont-du-brault-2017-2018-zero",
  "refmar-ciboure-2023-2024-offsets",
  "refmar-le-precheur-low-spans",
  "refmar-deshaies-2026-offset",
  "refmar-la-cotiniere-2015-zero",
  "refmar-la-cotiniere-offsets-2016-2020",
  "refmar-saint-louis-mourillon-zero-change",
];

// La Cotinière's values from 2015 on in the store, by year, read on 2026-11-30. The move into the new epoch's files
// keeps them, allowing 1% for raw values that SHOM's validation has since rejected and a refetch no longer returns.
const MOVED = [335, 26749, 43169, 44366, 48694, 52091, 51528, 48262, 52391, 52658, 52498, 48037];

export default {
  description: "Flag faulty spans at French tide gauges, and split La Cotinière's datum at 2015",
  steps: [
    // La Cotinière's new datum epoch: the list first, then its values into the epoch's files.
    { ingest: "stations refmar --no-publish" },
    { ingest: "backfill refmar 736 2015 2027 --refetch" },
    { ingest: "misplaced refmar" },
    { ingest: "requalify refmar 736 2015 2021" },
    { ingest: "requalify refmar 795 2008 2014" },
    { ingest: "requalify refmar 95 2018 2020" },
    { ingest: "requalify refmar 6269 2017 2019" },
    { ingest: "requalify refmar 6270 2023 2025" },
    { ingest: "requalify refmar 833 2021 2024" },
    { ingest: "requalify refmar 673 2026 2027" },
    { ingest: "requalify cmems SocoaTG 2018 2020" },
    {
      ingest:
        "requalify gesla saint_jean_de_luz_socoa-95-fra-refmar,socoatg_60minute-soc-fra-cmems 2018 2020",
    },
    { ingest: "requalify cmems DeshaiesTG 2026 2027" },
    { ingest: "compact refmar --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "each entry is listed at its stations and its check passes",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const stations = await reader.rows("stations.parquet");
        for (const [i, floor] of MOVED.entries()) {
          const year = 2015 + i;
          // Read by each epoch's span, so a value left behind in the old epoch's file isn't counted.
          const rows = await reader.levels("refmar/736", `${year}-01-01`, `${year + 1}-01-01`);
          if (rows.length < floor * 0.99)
            throw new Error(`refmar/736 holds ${rows.length} values in ${year}, of ${floor}`);
        }
        for (const id of IDS) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          for (const station of e.stations!) {
            const listed = JSON.stringify(stations.find((r) => r.id === station)?.errata ?? null);
            if (!listed.includes(id))
              throw new Error(`stations.parquet lists no ${id} for ${station}`);
          }
          await e.check(reader, e);
          // The entry's check samples its span; every value its stations hold in it is read here.
          if (e.handling !== "flagged") continue;
          const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
          for (const [since, until] of e.days ?? [[e.since!, e.until ?? tomorrow] as const]) {
            let read = 0;
            for (const station of e.stations!) {
              const rows = await reader.levels(station, since, until!);
              const unflagged = rows.filter((o) => o.flag < Flag.suspect).length;
              if (unflagged)
                throw new Error(`${unflagged} of ${station}'s values from ${since} aren't flagged`);
              read += rows.length;
            }
            if (!read) throw new Error(`no station of ${id} holds values from ${since}`);
          }
        }
      },
    },
  ],
} satisfies Migration;
