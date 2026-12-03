import { readMatches, sameByData } from "../matches.ts";
import type { Migration } from "../jobs/migrations.ts";

// Pairs `matches` compares by hourly means: GESLA's WSV records against the 1-minute series of their gauges.
const PAIR = ["gesla/cuxhavensteubenhft-5990020-deu-wsv", "pegelonline/5990020"];
// Half of the 740 rows naming a WSV record that a run over the public store gave on 2026-12-02.
const FLOOR = 370;

export default {
  description: "Compare GESLA's WSV hourly means with the other records of their gauges",
  steps: [
    // As Monthly's job runs it.
    { ingest: "matches --concurrency 16", timeout: 300 },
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
        const wsv = rows.filter((r) => [r.a, r.b].some((id) => /^gesla\/.+-deu-wsv$/.test(id)));
        if (wsv.length < FLOOR)
          throw new Error(`${wsv.length} rows name a WSV record, under ${FLOOR}`);
      },
    },
  ],
} satisfies Migration;
