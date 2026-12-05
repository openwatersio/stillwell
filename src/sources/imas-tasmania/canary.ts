import type { Probes } from "../canary.ts";
import { source } from "./index.ts";

export const probes: Probes = {
  "imas-tasmania": {
    async run() {
      const stations = await source.stations();
      const oldBeach = stations.find((station) => station.source_id === "DE_OLDBEACH");
      if (!oldBeach || oldBeach.datum === null) throw new Error("Missing IMAS Old Beach station");
      return source.observations!(
        { ...oldBeach, datum: oldBeach.datum },
        new Date("2020-11-02Z"),
        new Date("2020-11-03Z"),
      );
    },
    recorded: false, // The archive checksum verifies the ZIP's contents.
  },
};
