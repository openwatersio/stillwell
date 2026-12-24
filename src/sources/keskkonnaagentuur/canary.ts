/** The weekly canary's probes (scripts/canary.ts): a few days at a long-running gauge, through the adapter. */
import { DAY_MS, type Probes } from "../canary.ts";
import * as estonia from "./index.ts";

/** Checked years stay under 0.75, and telemetry over 0.85, in any ten days since 2019. */
const TELEMETRY_SHARE = 0.8;

export const probes: Probes = {
  // The station list, any station it lacks, Kunda's newest days, and whether the first year taken as preliminary still is.
  keskkonnaagentuur: {
    run: async (start, end) => {
      const listed = new Set((await estonia.stations()).map((s) => s.source_id));
      const codes = await estonia.coastalCodes(new Date(start.getTime() - 2 * DAY_MS));
      const unlisted = codes.filter((code) => !listed.has(code));
      if (unlisted.length)
        throw new Error(`The agency has coastal stations the adapter doesn't list: ${unlisted}`);
      const year = estonia.checked.through + 1;
      const share = await estonia.telemetryShare(year);
      if (share < TELEMETRY_SHARE)
        throw new Error(
          `The agency has replaced ${year} with checked data: check the errata in it, then set \`checked.through\` to ${year}`,
        );
      return estonia.levels(
        "26045",
        new Date(start.getTime() - 2 * DAY_MS),
        new Date(end.getTime() - 2 * DAY_MS),
      );
    },
  },
};
