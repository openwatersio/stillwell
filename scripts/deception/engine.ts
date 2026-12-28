import { readFileSync } from "node:fs";
import { createCurrentPredictor, fit, fitVersion } from "@slackwater/engine";
export { createCurrentPredictor, fit };

// Match Slackwater's IHO corrections without changing the water-level engine.
// See https://github.com/openwatersio/slackwater/pull/654 for the refit rule.
const { name, version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.resolve("@slackwater/engine")), "utf8"),
);
// A production-only install would otherwise fall back to the root level solver.
if (fitVersion !== 5) throw Error("Install the current comparison dependencies with npm ci");
export const currentSolver = { package: name, version, fitVersion };
