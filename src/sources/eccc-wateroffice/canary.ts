import type { Probes } from "../canary.ts";
import { waterofficeStages } from "./index.ts";

export const probes: Probes = {
  "eccc-wateroffice": {
    run: waterofficeStages,
  },
};
