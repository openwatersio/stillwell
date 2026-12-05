import { SPREAD_M } from "../links.ts";
import { Flag } from "../schema.ts";
import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { linksPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

const STATIONS = ["bar", "bou", "cro", "fis", "har", "hin", "hol", "imm", "kin", "lei"]
  .map((code) => `bodc/${code}`)
  .join(",");

// Every stretch GESLA's copy of BODC's processed files holds on a changed channel, with a floor under the values
// the two then share, a little under those a local run shared. A month the channel read returns nothing keeps the
// rows it had, so each stretch is compared whole.
const COPIED: [string, string, string, string, number][] = [
  ["bodc/bar", "gesla/barmouth-bar-gbr-bodc", "2025-09-01", "2026-05-01", 18_000],
  ["bodc/bou", "gesla/bournemouth-bou-gbr-bodc", "2025-09-01", "2026-05-01", 18_500],
  ["bodc/cro", "gesla/cromer-cro-gbr-bodc", "2025-09-01", "2026-05-01", 18_600],
  ["bodc/fis", "gesla/fishguard-fis-gbr-bodc", "2025-09-01", "2026-05-01", 18_000],
  ["bodc/har", "gesla/harwich-har-gbr-bodc", "2025-09-01", "2026-05-01", 18_000],
  ["bodc/hin", "gesla/hinkley_point-hin-gbr-bodc", "2022-04-01", "2022-05-01", 2_600],
  ["bodc/hin", "gesla/hinkley_point-hin-gbr-bodc", "2025-01-01", "2025-07-01", 7_500],
  ["bodc/hin", "gesla/hinkley_point-hin-gbr-bodc", "2025-10-01", "2026-05-01", 15_800],
  ["bodc/hol", "gesla/holyhead-hol-gbr-bodc", "2025-09-01", "2026-05-01", 18_000],
  ["bodc/imm", "gesla/immingham-imm-gbr-bodc", "2025-09-01", "2026-05-01", 18_000],
  ["bodc/kin", "gesla/kinlochbervie-kin-gbr-bodc", "2025-10-01", "2026-03-01", 13_300],
  ["bodc/lei", "gesla/leith-lei-gbr-bodc", "2022-04-01", "2025-04-01", 56_000],
  ["bodc/lei", "gesla/leith-lei-gbr-bodc", "2025-10-01", "2026-03-01", 13_300],
];

// May to September 2026, after GESLA's copy ends: each gauge, the EA's series of it, the offset between them and
// a floor under the values they share.
const BEYOND: [string, string, number, number][] = [
  ["bodc/bar", "ea/E73239", 2.44, 13_000],
  ["bodc/bou", "ea/E71939", 1.4, 13_000],
  ["bodc/cro", "ea/E71239", 2.8, 13_000],
  ["bodc/fis", "ea/E73139", 2.44, 13_000],
  ["bodc/har", "ea/E71439", 2.01, 13_000],
  ["bodc/hin", "ea/E72539", 5.9, 13_000],
  ["bodc/hol", "ea/E70539", 3.05, 13_000],
  ["bodc/imm", "ea/E71139", 3.9, 13_000],
];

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
          const rows = (await reader.levels(id, `${month}-01`, `${month}-29`)).filter(
            (o) => o.flag !== Flag.bad,
          );
          if (rows.length < floor)
            throw new Error(`${id} holds ${rows.length} levels in ${month}, under ${floor}`);
        }
        // Every shared time but one in a hundred is `offset` above `other`'s level.
        const follows = async (
          id: string,
          other: string,
          offset: number,
          since: string,
          until: string,
          floor: number,
        ) => {
          const theirs = new Map(
            (await reader.levels(other, since, until))
              .filter((o) => o.flag !== Flag.bad && Math.abs(o.level) > 0.0015)
              .map((o) => [o.time, o.level]),
          );
          const shared = (await reader.levels(id, since, until)).filter((o) => theirs.has(o.time));
          const off = shared.filter(
            (o) => Math.abs(o.level - theirs.get(o.time)! - offset) > 0.0015,
          );
          if (shared.length < floor || off.length > shared.length / 100)
            throw new Error(
              `${off.length} of ${shared.length} values ${id} shares with ${other} from ${since} to ${until} aren't ${offset} m from it, and the floor is ${floor}`,
            );
        };
        for (const [id, copy, since, until, floor] of COPIED)
          await follows(id, copy, 0, since, until, floor);
        for (const [id, ea, offset, floor] of BEYOND)
          await follows(id, ea, offset, "2026-05-01", "2026-10-01", floor);
        // The EA's Harwich keeps its LAT only while the monthly offsets of the pair stay within a centimeter.
        const link = (await reader.rows(linksPath(""))).find(
          (r) => [r.a, r.b].sort().join() === "bodc/har,ea/E71439",
        );
        if (
          !link ||
          Math.abs(Math.abs(Number(link.offset_m)) - 2.015) > 0.0075 ||
          !(Number(link.spread_m) <= SPREAD_M)
        )
          throw new Error(
            `the link of bodc/har and ea/E71439 is ${link ? `${link.offset_m} m with a spread of ${link.spread_m} m` : "missing"}`,
          );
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
