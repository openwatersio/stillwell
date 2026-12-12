// Preload the recorded year boundary instead of downloading the complete release.
import { readFileSync } from "node:fs";
import { sourceOf } from "../../src/sources/index.ts";
import { listStation, parseLevels } from "../../src/sources/imas-tasmania/index.ts";

const csv = readFileSync(new URL("imas-tasmania-old-beach.csv", import.meta.url), "utf8");
const synthetic = csv
  .replace(",0.209,", ",0.309,")
  .replace(",0.2,", ",0.3,")
  .replace(",0.192,", ",0.292,");
const source = sourceOf("imas-tasmania");
source.stations = async () => {
  const stations = [listStation("DE_OLDBEACH", csv)];
  // The actual archive is all inactive. A synthetic active copy tests a mixed list.
  if (process.env.TEST_MIXED)
    stations.push({ ...listStation("SYNTHETIC", synthetic), status: "active" });
  return stations;
};
source.observations = async (s, start, end) =>
  parseLevels(s.source_id === "SYNTHETIC" ? synthetic : csv, start, end);
