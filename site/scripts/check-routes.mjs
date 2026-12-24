// Fails when a top-level path of the built site has no route in cloudflare.config.ts. stillwell.openwaters.io sends only the
// routed paths to the Worker and the rest to R2, so a page outside them would be a 404 from the bucket.
import { realpathSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Cloudflare's matching: a pattern ending in * matches any path that starts with what comes before it; any other
// matches the path exactly.
export const routed = (patterns, path) =>
  patterns.some((p) => (p.endsWith("*") ? path.startsWith(p.slice(0, -1)) : path === p));

// Files Cloudflare reads rather than serves, and the error page the Worker answers misses with. Dot-files, such
// as .assetsignore, aren't served either.
const INTERNAL = new Set(["_headers", "_redirects", "_routes.json", "404.html"]);

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const worker = new URL("../.cloudflare/output/v1/workers/default/", import.meta.url);
  const { triggers } = JSON.parse(await readFile(new URL("worker.config.json", worker), "utf8"));
  const host = "stillwell.openwaters.io";
  const patterns = triggers
    .filter((t) => t.type === "fetch" && t.pattern.startsWith(`${host}/`))
    .map((t) => t.pattern.slice(host.length));
  const entries = await readdir(new URL("assets/", worker), { withFileTypes: true });
  const missing = entries
    .filter((e) => !INTERNAL.has(e.name) && !e.name.startsWith("."))
    .map((e) => (e.name === "index.html" ? "/" : `/${e.name}${e.isDirectory() ? "/" : ""}`))
    .filter((path) => !routed(patterns, path));
  if (missing.length) {
    console.error(`No route in cloudflare.config.ts for: ${missing.join(", ")}`);
    process.exit(1);
  }
  console.log(`Every top-level path has a route (${patterns.length} routes).`);
}
