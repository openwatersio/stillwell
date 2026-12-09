import type { Probes } from "../canary.ts";
import type { Station } from "../../schema.ts";
import { source, type QldStation } from "./index.ts";
import { SITES } from "./sites.ts";

/** Mooloolaba as the list holds it, so the probe asks only the feed, not the archives whose paths change each year. */
const mooloolaba = {
  id: "qld/mooloolaba",
  source_id: "mooloolaba",
  datum: "LAT",
  dataset: SITES.mooloolaba!.dataset,
} as Partial<QldStation> as Station;

export const probes: Probes = {
  qld: {
    async run(start, end) {
      const values = (await source.recent!([mooloolaba], start, end)).get(mooloolaba.id);
      if (values instanceof Error) throw values;
      return values ?? [];
    },
  },
};
