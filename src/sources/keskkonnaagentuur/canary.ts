/** The weekly canary's probes (scripts/canary.ts): a few days at a long-running gauge, through the adapter. */
import { DAY_MS, type Probes } from "../canary.ts";
import * as estonia from "./index.ts";

/** Every station's telemetry is over this, and in each checked year some stations have a share of 0. */
const TELEMETRY_SHARE = 0.75;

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
      const shares = await estonia.telemetryShares(year);
      const replaced = [...shares].filter(([, share]) => share < TELEMETRY_SHARE);
      if (replaced.length)
        throw new Error(
          `The agency has replaced ${year} with checked data at ${replaced.length} of ${shares.size} stations (${replaced.map(([code]) => code).join(", ")}): check the errata in it, then set \`checked.through\` to ${year}. The others may be replaced too, since checked values can keep the telemetry's digits, and the monthly refetch reads ${year} again at every station for those that follow`,
        );
      return estonia.levels(
        "26045",
        new Date(start.getTime() - 2 * DAY_MS),
        new Date(end.getTime() - 2 * DAY_MS),
      );
    },
  },
};
