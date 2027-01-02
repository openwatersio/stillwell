import { exists } from "../store/parquet.ts";
import { readFolds } from "../store/folds.ts";
import { recentDayPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

// Compact daily keeps these exports, and fails, because each holds readings its year file lacks and the agency no
// longer serves, so `verify` can't tell a withdrawal from a loss. On 2027-01-02 (UTC) they were the only held rows at
// these sources nothing explained. Each was reviewed and is accepted as a withdrawal, which deletes the export:
// - sfwmd/S46_T, 2,151 readings from 16 to 24 November 2026. They swing between -1.60 and 2.07 m on the 16th and 17th,
//   and look sound from the 18th. The District had approved the gauge's November only up to the gap, so it may serve
//   them again. The monthly refetch brings them back if it does so while the store still holds a provisional November
//   value of the gauge, and otherwise that takes a backfill of the month.
// - usace/MVM.TY111, 63 readings from 27 to 29 November, all 2.743 m, a stuck value, against 2.23 to 2.26 m around them.
// - smhi/35183, two readings on 26 November that look sound.
// The SFWMD exports also hold 3,019 readings at seven other gauges that `verify` has explained as withdrawn.
//
// A step can't be run again once its export is gone: it fails, and makes the day pending again. Either put the kept copy
// of the export back and retry, or skip the migration and run `compact <source> --accept-missing <day>`, then the steps
// left by hand.
// The source, the day and the SHA-256 digest of the export reviewed; a step refuses an export with another digest.
const WITHDRAWN: [source: string, day: string, sha256: string][] = [
  ["sfwmd", "2026-11-16", "45d500797810779b13bbd795a6ff5aa7683f6f3e527dac43fdcbeec70609691e"],
  ["sfwmd", "2026-11-17", "28688f80dddc6990d6291999f2f910403494e18dce1df5cd8f2269b456d95993"],
  ["sfwmd", "2026-11-18", "94af3714d55bb04d2cc9694d006f5c9fd5db9b5256bfefff60f39d4b6768eb44"],
  ["sfwmd", "2026-11-19", "3d2808ac6f2b54e44c0d4b8ceca5d6b03af1225b5039a084680039026622621a"],
  ["sfwmd", "2026-11-20", "03fef7cb2912d484c23f2a2f76cca42906efc999d487581600792eca9c5925c5"],
  ["sfwmd", "2026-11-21", "a2137c4dfdb7ddba6b74b42e346a8b9007f8bf16f8ba53b79d43eb7cfa6f760e"],
  ["sfwmd", "2026-11-22", "41308e26864d33853380a3fcc9f3679051ad6b6e660863902f9a283b33b1e6ec"],
  ["sfwmd", "2026-11-23", "bc1bdcaacb4baa37242c6646edefc8ba6a4ad36df6af0754f9dd4cead2400b35"],
  ["sfwmd", "2026-11-24", "2fbcd6c5034e16dd6a383392a4465b866a6fcc953fbe727445a2388ba99d9330"],
  ["usace", "2026-11-27", "2ebbb6c5a01eef516c48eede581a3d1e8077aa0040d558b3bbb5b7664c4e9125"],
  ["usace", "2026-11-28", "cee5f35270833137c08256beca02e7f834869b0d2509e723db4ecec34e3c68d0"],
  ["usace", "2026-11-29", "633f34b86c25af23a81a3f5cdba99d02ae46ca60c74454790a8b9eff6ce3a11e"],
  ["smhi", "2026-11-26", "3508b5126186aadc7fb1c6d2f8459a8122c1cd50cc13d5eee4dbe87af4d2499f"],
];

export default {
  description: "Accept the November 2026 readings that SFWMD, USACE and SMHI no longer serve",
  touches: ["sfwmd", "usace", "smhi"],
  steps: [
    ...WITHDRAWN.map(([source, day, sha256]) => ({
      ingest: `compact ${source} --keep-archive ${day} --sha256 ${sha256}`,
    })),
    {
      check:
        "the store has none of the exports these steps retire, and compaction waits for none of them",
      async verify(store) {
        for (const [source, day] of WITHDRAWN) {
          if (await exists(recentDayPath(store, source, day)))
            throw new Error(`${source} still has its export of ${day}`);
          const { pending, failed } = await readFolds(store, source);
          if (pending.includes(day) || failed?.includes(day))
            throw new Error(`${source}'s compaction still waits for ${day}`);
        }
      },
    },
  ],
} satisfies Migration;
