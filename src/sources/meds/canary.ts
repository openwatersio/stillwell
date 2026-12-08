import type { Probes } from "../canary.ts";
import { source } from "./index.ts";

export const probes: Probes = {
  meds: {
    async run() {
      const listed = (await source.stations()).find((station) => station.id === "meds/7120");
      if (!listed?.datum) throw new Error("Missing Victoria Harbour chart datum");
      return source.observations!(
        { ...listed, datum: listed.datum },
        new Date("1909-02-18T09:00:00Z"),
        new Date("1909-02-19T09:00:00Z"),
      );
    },
    recorded: false,
  },
};
