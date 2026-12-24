/** The weekly canary's probe (scripts/canary.ts): the list, the newest months and a minute of the release, through the adapter. */
import { Flag, type Observation } from "../../schema.ts";
import type { Probes } from "../canary.ts";
import { source } from "./index.ts";

/** A minute of the Sant Antoni release, at the turn of a year. */
const SAMPLE = { time: Date.UTC(2020, 0, 1), level: -0.123, flag: Flag.good };

/** The newest levels, or throws where none is usable, one isn't a number, or the release's minute isn't `SAMPLE`. */
export function sound(newest: Observation[], release: Observation[]): Observation[] {
  if (JSON.stringify(release) !== JSON.stringify([SAMPLE]))
    throw new Error(`SOCIB's release reads ${JSON.stringify(release)}, not its known minute`);
  if (!newest.every((o) => Number.isFinite(o.time) && Number.isFinite(o.level)))
    throw new Error("SOCIB's newest levels hold one that isn't a number");
  // Any one gauge can be out for days, so only all of them silent is a failure.
  if (!newest.some((o) => o.flag !== Flag.bad)) throw new Error("SOCIB's newest levels are empty");
  return newest;
}

export const probes: Probes = {
  socib: {
    async run(start, end) {
      const stations = await source.stations();
      const news = stations.flatMap((s) => s.review ?? []);
      if (news.length) throw new Error(news.join("; "));
      const levels = (id: string, from: Date, to: Date) => {
        const station = stations.find((s) => s.source_id === id);
        if (!station?.datum) throw new Error(`SOCIB lists no ${id}`);
        return source.observations!({ ...station, datum: station.datum }, from, to);
      };
      const active = stations.filter((s) => s.status === "active");
      const newest = await Promise.all(active.map((s) => levels(s.source_id, start, end)));
      const release = await levels(
        "Station_SantAntoni",
        new Date(SAMPLE.time),
        new Date(SAMPLE.time + 60_000),
      );
      return sound(newest.flat(), release);
    },
    // The files are binary, and their paths change each month.
    recorded: false,
  },
};
