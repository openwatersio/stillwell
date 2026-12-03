import { readMatches, sameByData } from "../matches.ts";
import { errata } from "../sources/index.ts";
import type { Migration } from "../jobs/migrations.ts";

// A pair 4 mm apart when `matches` compares it by hourly means.
const PAIR = ["gesla/cuxhavensteubenhft-5990020-deu-wsv", "pegelonline/5990020"];
// Hundsmühlen's water moves 5 cm (a standard deviation) in too few months for a comparison.
const STILL = new Set(["gesla/hundsmhlen-4960020-deu-wsv"]);

export default {
  description: "Compare GESLA's WSV hourly means with the other records of their gauges",
  steps: [
    // As Monthly's job runs it.
    { ingest: "matches --concurrency 16", timeout: 300 },
    { ingest: "publish" },
    {
      check: "stations/matches.parquet compares each WSV record with PEGELONLINE's of its gauge",
      async verify(store) {
        const rows = await readMatches(store);
        const find = (a: string, b: string) => rows.find((r) => r.a === a && r.b === b);
        // The erratum that moves WSV's times lists every WSV record.
        const records = errata.find((e) => e.id === "gesla-wsv-hourly-means-early")!.stations!;
        const missing = records.filter(
          (id) => !STILL.has(id) && !find(id, `pegelonline/${id.split("-").at(-3)}`),
        );
        if (missing.length)
          throw new Error(
            `${missing.length} WSV records have no comparison with their gauge, ${missing[0]} among them`,
          );
        const row = find(PAIR[0]!, PAIR[1]!)!;
        if (!sameByData(row) || row.lag_h !== 0)
          throw new Error(
            `${PAIR.join(" and ")} differ by ${row.rms_m} m RMS at ${row.lag_h} hours`,
          );
      },
    },
  ],
} satisfies Migration;
