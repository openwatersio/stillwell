import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { checkPublishedErrata } from "../store/errata-reader.ts";

// Older applied records discarded these two retired spans even when a
// short listing could have hidden their files from the release check.
export default {
  description: "Recheck the two PEGELONLINE flag releases against the replacement archive readings",
  touches: ["pegelonline"],
  steps: [
    { ingest: "requalify pegelonline 4970030,47900118 2026 2027" },
    {
      check: "Both released spans match the archive readings and recomputed flags",
      verify(store) {
        const corrections = [
          "pegelonline-rechtenfleth-2026-11-11",
          "pegelonline-nienburg-2026-11-06",
        ].map((id) => {
          const entry = errata.find((e) => e.id === id);
          if (!entry) throw new Error(`${id} is missing`);
          return entry;
        });
        return checkPublishedErrata(store, corrections);
      },
    },
  ],
} satisfies Migration;
