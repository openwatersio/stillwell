import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const STATIONS = ["bar", "bou", "cro", "fis", "har", "hin", "hol", "imm", "kin", "lei"]
  .map((code) => `bodc/${code}`)
  .join(",");

// A month of each gauge whose old channel held nothing, or placeholders, where the one now read has levels,
// with a floor under the values it then holds.
const GAINED: [string, string, number][] = [
  ["bodc/bar", "2025-10", 2500],
  ["bodc/hin", "2025-01", 2500],
  ["bodc/imm", "2025-10", 2500],
];

export default {
  description: "Read each BODC gauge's processed channel, and flag Holyhead's January 2026 faults",
  steps: [
    // Replaces each month the processed channel holds values in, from 2022 to now.
    { ingest: `backfill bodc ${STATIONS} 2022 2027 --refetch`, timeout: 60 },
    // Judges each year again with its neighbors as they now are.
    { ingest: `requalify bodc ${STATIONS} 2022 2027`, timeout: 60 },
    { ingest: "requalify ea ea/E70539 2026 2027" },
    { ingest: "requalify cmems cmems/Holyhead 2026 2027" },
    {
      ingest: "requalify gesla gesla/holyhead-hol-gbr-bodc,gesla/holyhead-hol-gbr-cmems 2026 2027",
    },
    { ingest: "compact bodc --rebuild-bounds" },
    { ingest: "publish" },
    // The EA's Harwich gets its LAT through BODC's record, by an offset measured from their levels.
    { ingest: "matches", timeout: 360 },
    { ingest: "links", timeout: 360 },
    { ingest: "publish" },
    {
      check: "each switched gauge holds its processed channel, and the errata read back",
      async verify(store) {
        const reader = errataReader(() => store, store);
        // 00:00 on 1 September 2025 at Harwich is the radar's 1.697 m, not the bubbler's 1.763 m.
        const first = (await reader.levels("bodc/har", "2025-09-01", "2025-09-02"))[0];
        if (!first || Math.abs(first.level - 1.697) > 0.0005)
          throw new Error(`bodc/har's first level on 2025-09-01 is ${first?.level}, not 1.697 m`);
        // April 2026's month was replaced, so the bubbler's values from before the radar's resume are gone.
        const before = await reader.levels("bodc/har", "2026-04-02", "2026-04-03");
        if (before.length)
          throw new Error(`bodc/har holds ${before.length} levels on 2026-04-02, the radar none`);
        for (const [id, month, floor] of GAINED) {
          const rows = await reader.levels(id, `${month}-01`, `${month}-29`);
          if (rows.length < floor)
            throw new Error(`${id} holds ${rows.length} levels in ${month}, under ${floor}`);
        }
        for (const id of [
          "bodc-erddap-channels",
          "bodc-holyhead-2026-january-18",
          "ea-holyhead-2026-january",
          "ea-holyhead-2026-erratic",
        ]) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
