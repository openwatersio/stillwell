/** The weekly canary's probes (scripts/canary.ts): the station list and a few days at a gauge, through the adapter. */
import type { Station } from "../../schema.ts";
import type { Probes } from "../canary.ts";
import { source } from "./index.ts";

export const probes: Probes = {
  // Oban, from the time the list says its series starts.
  sepa: {
    run: async (start, end) => {
      const oban = (await source.stations()).find((s) => s.source_id === "490749");
      if (!oban) throw new Error("SEPA doesn't list Oban");
      return source.observations!(oban as Station, start, end);
    },
  },
};
