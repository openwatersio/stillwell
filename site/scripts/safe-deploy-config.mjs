// Rewrites a built Wrangler config without what would run a command when Wrangler deploys it: `build`, `containers`
// and `env`, and every `__proto__` key at any depth, which JSON.parse keeps as an ordinary key but Wrangler's JSONC
// parser turns into the object's prototype. The Site workflow's deploy job runs it on the build job's output before
// Wrangler reads it with the Cloudflare token set.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DROP = ["build", "containers", "env"];

export function safeConfig(text) {
  const config = JSON.parse(text, (key, value) => (key === "__proto__" ? undefined : value));
  for (const key of DROP) delete config[key];
  return config;
}

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const path = process.argv[2];
  const before = JSON.parse(readFileSync(path, "utf8"));
  const config = safeConfig(readFileSync(path, "utf8"));
  const dropped = Object.keys(before).filter((k) => !(k in config));
  if (dropped.length) console.log(`::warning::dropped ${dropped.join(", ")} from ${path}`);
  writeFileSync(path, JSON.stringify(config));
}
