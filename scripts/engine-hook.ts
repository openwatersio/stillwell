/**
 * Resolve `@slackwater/engine` to the build in the package directory
 * `STILLWELL_ENGINE` (its `dist/index.js`), so a script can fit with another
 * engine than the installed one: `node --import ./scripts/engine-hook.ts`.
 */
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const dir = process.env.STILLWELL_ENGINE;
if (!dir) throw new Error("STILLWELL_ENGINE names no engine package");
const url = pathToFileURL(`${dir}/dist/index.js`).href;
register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  return specifier === "@slackwater/engine" ? { url: ${JSON.stringify(url)}, shortCircuit: true } : next(specifier, context);
}`)}`,
);
