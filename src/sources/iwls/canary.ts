import type { Probes } from "../canary.ts";
import { listStations, source } from "./index.ts";

export const probes: Probes = {
  iwls: {
    recorded: false,
    async run(start, end) {
      const [victoria] = await listStations("07120");
      if (!victoria?.datum) throw new Error("Missing IWLS chart datum for Victoria Harbour");
      return source.observations!({ ...victoria, datum: victoria.datum }, start, end);
    },
  },
};
