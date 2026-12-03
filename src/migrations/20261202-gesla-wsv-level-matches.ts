import { readMatches, sameByData } from "../matches.ts";
import type { Migration } from "../jobs/migrations.ts";

// Pairs `matches` compares by hourly means: GESLA's WSV records against the 1-minute series of their gauges.
const PAIR = ["gesla/cuxhavensteubenhft-5990020-deu-wsv", "pegelonline/5990020"];

export default {
  description: "Compare GESLA's WSV hourly means with the other records of their gauges",
  steps: [
    { ingest: "matches", timeout: 120 },
    { ingest: "publish" },
    {
      check:
        "Cuxhaven Steubenhöft's WSV record and PEGELONLINE's agree in stations/matches.parquet",
      async verify(store) {
        const rows = await readMatches(store);
        const row = rows.find((r) => r.a === PAIR[0] && r.b === PAIR[1]);
        if (!row) throw new Error(`stations/matches.parquet holds no ${PAIR.join(" and ")}`);
        if (!sameByData(row) || row.lag_h !== 0)
          throw new Error(`the pair differs by ${row.rms_m} m RMS at ${row.lag_h} hours`);
      },
    },
  ],
} satisfies Migration;
