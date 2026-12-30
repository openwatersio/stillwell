import { readFileSync } from "node:fs";
import { createCurrentPredictor, fit, fitVersion } from "@slackwater/engine";
export { createCurrentPredictor, fit };

// This workspace pins the engine release whose IHO corrections match Slackwater's.
// See https://github.com/openwatersio/slackwater/pull/654 for the refit rule.
const { name, version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.resolve("@slackwater/engine")), "utf8"),
);
// Refuse an engine with other corrections, such as a root dependency this workspace falls back to.
if (fitVersion !== 5) throw Error("Install the current comparison dependencies with npm ci");
export const currentSolver = { package: name, version, fitVersion };
