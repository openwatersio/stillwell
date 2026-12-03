import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { readTimes } from "../store/parquet.ts";
import { PRODUCTS, seriesPath } from "../store/paths.ts";
import { Flag } from "../schema.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "cdec-lib-early-zero-moves",
  "cdec-lib-2019-zero",
  "cdec-lib-july-2020-offset",
  "gesla-liberty-island-2015-2019-zero",
  "gesla-soma-2011-zero",
  "jodc-tadotsu-2021-zero",
  "jodc-soma-zero-moves",
  "coops-ponce-inlet-2022-zero",
  "uhslc-qaqortoq-2008-datum",
  "uhslc-qaqortoq-1996-reading",
  "usace-ihnc-lock-low-readings",
  "usace-calcasieu-lock-2025-readings",
];

// The stations whose epochs split. Their values move into the new epochs' files.
const SPLIT = ["cdec/LIB", "jodc/7319", "jodc/GS18", "coops/8721147", "uhslc/299"];

export default {
  description:
    "Split datum epochs at five gauges whose zeros moved unmarked, and flag faulty spans",
  steps: [
    // The new epochs: the lists first, then their values into the epochs' files.
    { ingest: "stations cdec --no-publish" },
    { ingest: "stations jodc --no-publish" },
    { ingest: "stations coops --no-publish" },
    { ingest: "stations uhslc --no-publish" },
    { ingest: "backfill cdec LIB 2011 2027", timeout: 240 },
    { ingest: "backfill jodc 7319,GS18 2011 2027" },
    { ingest: "backfill coops 8721147 2022 2027", timeout: 240 },
    { ingest: "backfill uhslc 299 2008 2027" },
    { ingest: "misplaced cdec" },
    { ingest: "misplaced jodc" },
    { ingest: "misplaced coops" },
    { ingest: "misplaced uhslc" },
    // The flagged errata's spans in the values already stored.
    { ingest: "requalify cdec LIB 2010 2021" },
    { ingest: "requalify uhslc 299 1996 1997" },
    { ingest: "requalify usace MVN.IHNC_Lock 2020 2022" },
    { ingest: "requalify usace MVN.Calcasieu_Lock-West,MVN.Calcasieu_Lock-East 2025 2026" },
    {
      ingest:
        "requalify gesla liberty_island_at_approx_cntr_s_end-lib-usa-cdwr,soma-gs18-jpn-jodc_giaj,qaqortoq-299a-dnk-uhslc_rq 1996 2024",
    },
    // Six days, as Compact daily folds: one day fails when the poller got nothing from CDEC for it (#742).
    { ingest: "compact cdec --days 6 --rebuild-bounds" },
    { ingest: "compact jodc --rebuild-bounds" },
    { ingest: "compact coops --rebuild-bounds" },
    { ingest: "compact uhslc --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "the values moved into the new epochs, and each erratum's check passes",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const id of SPLIT) {
          const station = await reader.station(id);
          if (!station) throw new Error(`the store doesn't list ${id}`);
          const inside = (e: (typeof station.epochs)[number], t: number) =>
            (e.since === null || t >= Date.parse(e.since)) &&
            (e.until === null || t < Date.parse(e.until));
          const split = station.epochs[1]?.since;
          if (!split) throw new Error(`${id}'s record isn't split`);
          const from = new Date(split).getUTCFullYear();
          // A row left in an earlier epoch's file at a time a later epoch spans is missing from the series:
          // `misplaced` didn't drop it, or the source no longer returns it, which takes a decision. Only the
          // hours of a split day, which no epoch spans, may stay. Each file is read by its path, since a listing
          // that came back short would pass with rows left behind.
          for (const product of PRODUCTS)
            for (const epoch of station.epochs)
              for (let year = from; year <= new Date().getUTCFullYear(); year++) {
                const path = seriesPath(
                  store,
                  product,
                  station.source,
                  station.source_id,
                  year,
                  epoch.id,
                );
                const left = (await readTimes(path)).filter(
                  (t) => !inside(epoch, t) && station.epochs.some((e) => inside(e, t)),
                ).length;
                if (left) throw new Error(`${left} of ${id}'s rows are left in ${path}`);
              }
        }
        // The requalify recomputes GESLA's jump flags too, which the Soma copy relies on from September 2015.
        const jumps = errata.find((x) => x.id === "gesla-datum-jumps");
        if (!jumps?.check) throw new Error("no erratum gesla-datum-jumps with a check");
        await jumps.check(reader, jumps);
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
          // The entry's check samples its span; every value its stations hold in it is read here.
          if (e.handling !== "flagged") continue;
          const since = e.days?.[0]![0] ?? e.since ?? "1990-01-01";
          const until = e.days?.[0]![1] ?? e.until!;
          for (const station of e.stations!) {
            const rows = await reader.levels(station, since, until);
            if (!rows.length) throw new Error(`${station} holds no values from ${since}`);
            const unflagged = rows.filter((o) => o.flag < Flag.suspect).length;
            if (unflagged)
              throw new Error(`${unflagged} of ${station}'s values from ${since} aren't flagged`);
          }
        }
      },
    },
  ],
} satisfies Migration;
