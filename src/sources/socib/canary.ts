/** The weekly canary's probe (scripts/canary.ts): the watches, the list and the newest months, through the adapter. The release's files are pinned by checksum, so they aren't read again. */
import { Flag, type Observation } from "../../schema.ts";
import type { Probes } from "../canary.ts";
import { news, source } from "./index.ts";

/** The newest levels, or throws where none is usable or one isn't a number. */
export function sound(newest: Observation[]): Observation[] {
  if (!newest.every((o) => Number.isFinite(o.time) && Number.isFinite(o.level)))
    throw new Error("SOCIB's newest levels hold one that isn't a number");
  // Any one gauge can be out for days, so only all of them silent is a failure.
  if (!newest.some((o) => o.flag !== Flag.bad)) throw new Error("SOCIB's newest levels are empty");
  return newest;
}

export const probes: Probes = {
  socib: {
    async run(start, end) {
      const found = await news((error) => {
        throw error;
      });
      if (found.length) throw new Error(found.join("; "));
      const active = (await source.stations()).filter((s) => s.status === "active");
      const newest = await Promise.all(
        active.map((s) => source.observations!({ ...s, datum: s.datum! }, start, end)),
      );
      return sound(newest.flat());
    },
    // The files are binary, and their paths change each month.
    recorded: false,
  },
};
