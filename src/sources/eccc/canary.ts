import type { Probes } from "../canary.ts";
import { recent } from "./index.ts";

export const probes: Probes = {
  eccc: {
    recorded: false,
    run: async (start, end) => {
      const alliston = {
        id: "eccc/02ED101",
        source_id: "02ED101",
        province: "ON",
        datum: "GAGE",
        reported_datum: "GAGE",
        corrected_file: null,
      };
      const rows = (await recent([alliston], start, end)).get(alliston.id);
      if (rows instanceof Error) throw rows;
      return rows ?? [];
    },
  },
};
