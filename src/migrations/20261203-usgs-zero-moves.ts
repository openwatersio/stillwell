import { errata } from "../sources/index.ts";
import { overrides } from "../sources/usgs/overrides.ts";
import { errataReader } from "../store/errata-reader.ts";
import { readTimes } from "../store/parquet.ts";
import { seriesPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = ["usgs-marked-zero-moves", "usgs-unmarked-zero-moves"];

// The stations whose epochs split here, and whose values the steps above refetch.
const SPLIT = [
  "01029500",
  "02176603",
  "03115400",
  "03259000",
  "03262700",
  "03269500",
  "03351350",
  "05078500",
  "06803520",
  "08075500",
  "08150700",
  "08412500",
  "11455315",
  "14354200",
].map((id) => `usgs/${id}`);

// Days the store holds that USGS no longer serves, found by reading both on 3 December 2026 from each
// move on; at the other twelve gages it serves every stored time. No backfill can move these.
const WITHDRAWN: Record<string, [string, string][]> = {
  "usgs/08412500": [["2026-09-25", "2026-09-28"]],
  "usgs/11455315": [["2023-11-13", "2023-12-04"]],
};

// Readings USGS may withdraw before the backfill runs. A page of its answers holds far more.
const NEWLY_WITHDRAWN = 96;

export default {
  description: "Split datum epochs at fourteen USGS gages whose zeros moved",
  steps: [
    // The new epochs: the list first, then the values from each move's year into the epochs' files.
    { ingest: "stations usgs --no-publish" },
    { ingest: "backfill usgs 08075500 2016 2027", timeout: 240 },
    { ingest: "backfill usgs 05078500,11455315 2018 2027", timeout: 240 },
    { ingest: "backfill usgs 03351350 2020 2027" },
    { ingest: "backfill usgs 08150700,14354200 2021 2027", timeout: 240 },
    { ingest: "backfill usgs 01029500,03115400,03259000 2022 2027" },
    { ingest: "backfill usgs 02176603,06803520 2023 2027" },
    { ingest: "backfill usgs 03262700,08412500 2024 2027" },
    { ingest: "backfill usgs 03269500 2025 2027" },
    { ingest: "misplaced usgs" },
    { ingest: "compact usgs --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "each gage's record is split where its zero moved, and each erratum's check passes",
      async verify(store) {
        const reader = errataReader(() => store, store);
        // A reading left in the earlier epoch's file at a time the later one spans is missing from
        // the series: a backfill came back short. Only what USGS has withdrawn may stay. Each file
        // is read by its path, since a listing that came back short would pass.
        for (const id of SPLIT) {
          const station = await reader.station(id);
          const split = Date.parse(overrides.splits![id]![0]!.since);
          const [before, after] = station?.epochs ?? [];
          if (!station || !before || !after || Date.parse(after.since ?? "") !== split)
            throw new Error(`${id}'s record isn't split at ${new Date(split).toISOString()}`);
          const gone = (t: number) =>
            (WITHDRAWN[id] ?? []).some(([a, b]) => t >= Date.parse(a) && t < Date.parse(b));
          const first = new Date(split).getUTCFullYear();
          let left = 0;
          for (let year = first; year <= new Date().getUTCFullYear(); year++) {
            const { source, source_id } = station;
            const path = seriesPath(store, "levels", source, source_id, year, before.id);
            left += (await readTimes(path)).filter((t) => t >= split && !gone(t)).length;
          }
          if (left > NEWLY_WITHDRAWN)
            throw new Error(`${left} of ${id}'s readings are left in its earlier epoch's files`);
          const rows = await reader.levels(id, `${first}-01-01`, `${first + 2}-01-01`);
          if (!rows.some((o) => o.epoch === after.id))
            throw new Error(`${id} holds no levels in its new epoch`);
        }
        for (const id of IDS) {
          const entry = errata.find((x) => x.id === id);
          if (!entry?.check) throw new Error(`no erratum ${id} with a check`);
          await entry.check(reader, entry);
        }
      },
    },
  ],
} satisfies Migration;
