/** The weekly canary's probes (scripts/canary.ts): the live reply and a recent month's archive, through the adapter. */
import { DAY_MS, type Probes } from "../canary.ts";
import { levels, recent, stations } from "./index.ts";

export const probes: Probes = {
  // Every listed gauge's name, position, zero and latest level, which one request answers.
  imgw: {
    run: async (start, end) => {
      const listed = await stations();
      const unnamed = listed.filter((s) => s.gauge_zero_m === null).map((s) => s.name);
      if (unnamed.some((name) => name !== "Łebsko"))
        throw new Error(`no gauge zero at ${unnamed.join(", ")}`);
      const read = await recent(
        listed,
        new Date(start.getTime() - 4 * DAY_MS),
        // A reading of the last minutes is later than the hour `end` is cut to.
        new Date(end.getTime() + DAY_MS),
      );
      return [...read.values()].flatMap((r) => {
        if (r instanceof Error) throw r;
        return r;
      });
    },
  },
  // Gdynia in the month before last, which is out by then. Its path names the month, so it's never recorded.
  "imgw-archive": {
    run: (_start, end) => {
      const month = (back: number) =>
        new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - back, 1));
      return levels("154180120", month(2), month(1));
    },
    recorded: false,
  },
};
