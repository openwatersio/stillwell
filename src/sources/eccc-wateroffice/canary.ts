import type { Probes } from "../canary.ts";
import { ALLISTON, waterofficeStages } from "./index.ts";

export const probes: Probes = {
  "eccc-wateroffice": {
    run: (start, end) => waterofficeStages(ALLISTON, start, end),
  },
};
