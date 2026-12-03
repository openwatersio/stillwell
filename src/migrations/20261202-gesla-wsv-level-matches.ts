import { DIFFER_M, readMatches, sameByData } from "../matches.ts";
import { errata } from "../sources/index.ts";
import type { Migration } from "../jobs/migrations.ts";

// Hundsmühlen's water moves 5 cm (a standard deviation) in too few months for a comparison.
const STILL = new Set(["gesla/hundsmhlen-4960020-deu-wsv"]);
// Pinnau-Sperrwerk BP's pair differs by 11.5 mm RMS, so it needs only to be under `DIFFER_M`.
const APART = new Set(["gesla/pinnausperrwerkbp-5970018-deu-wsv"]);

export default {
  description: "Compare GESLA's WSV hourly means with the other records of their gauges",
  steps: [
    // As Monthly's job runs it.
    { ingest: "matches --concurrency 16", timeout: 300 },
    { ingest: "publish" },
    {
      check: "stations/matches.parquet has each WSV record and PEGELONLINE's of its gauge agreeing",
      async verify(store) {
        const rows = await readMatches(store);
        // The erratum that moves WSV's times lists every WSV record.
        const records = errata.find((e) => e.id === "gesla-wsv-hourly-means-early")!.stations!;
        const wrong = records.flatMap((id) => {
          if (STILL.has(id)) return [];
          const gauge = `pegelonline/${id.split("-").at(-3)}`;
          const row = rows.find((r) => r.a === id && r.b === gauge);
          if (!row) return [`${id} has no comparison with ${gauge}`];
          const agrees = APART.has(id) ? row.rms_m < DIFFER_M : sameByData(row);
          return agrees && row.lag_h === 0
            ? []
            : [`${id} differs from ${gauge} by ${row.rms_m} m RMS, best at ${row.lag_h} hours`];
        });
        if (wrong.length) throw new Error(`${wrong.length} WSV records fail, such as: ${wrong[0]}`);
      },
    },
  ],
} satisfies Migration;
