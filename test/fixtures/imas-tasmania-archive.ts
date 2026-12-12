// Preload the recorded year boundary instead of downloading the complete release.
import { readFileSync } from "node:fs";
import { sourceOf } from "../../src/sources/index.ts";
import { listStation, parseLevels } from "../../src/sources/imas-tasmania/index.ts";

const csv = readFileSync(new URL("imas-tasmania-old-beach.csv", import.meta.url), "utf8");
const source = sourceOf("imas-tasmania");
source.stations = async () => {
  const stations = [listStation("DE_OLDBEACH", csv)];
  // The actual archive is all inactive. A synthetic active copy tests a mixed list.
  if (process.env.TEST_MIXED) stations.push({ ...listStation("ACTIVE", csv), status: "active" });
  return stations;
};
source.observations = async (_, start, end) => parseLevels(csv, start, end);
