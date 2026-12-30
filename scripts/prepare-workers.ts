import { copyFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const fields = new Set([
  "name",
  "main",
  "compatibility_date",
  "compatibility_flags",
  "workers_dev",
  "preview_urls",
  "observability",
  "vars",
  "d1_databases",
  "r2_buckets",
  "triggers",
  "durable_objects",
  "migrations",
]);

// Only the reviewed checkout supplies configuration. The three JSONC files
// support comments and trailing commas. Skip quoted strings in both passes.
export function publishConfig(text: string, live: boolean) {
  const config = JSON.parse(
    text
      .replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n\r]*|\/\*[\s\S]*?\*\//g, (token) =>
        token.startsWith("/") ? " " : token,
      )
      .replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (token) => (token === "," ? "" : token)),
    (key, value) => {
      if (key === "__proto__") throw new Error("Invalid config key");
      return value;
    },
  );
  if (live) {
    const containers = config.containers;
    if (
      !Array.isArray(containers) ||
      containers.length !== 1 ||
      containers[0].class_name !== "Poller" ||
      containers[0].instance_type !== "standard-1" ||
      containers[0].image !== "./Dockerfile" ||
      containers[0].image_build_context !== "../.." ||
      Object.keys(containers[0]).some(
        (k) =>
          ![
            "class_name",
            "image",
            "image_build_context",
            "instance_type",
            "max_instances",
          ].includes(k),
      )
    )
      throw new Error("Unexpected poller build configuration");
    delete config.containers;
    const { class_name, instance_type, max_instances } = containers[0];
    // The deploy script fills in the registry digest after the push succeeds.
    config.containers = [{ class_name, instance_type, max_instances }];
  }
  for (const key of Object.keys(config)) {
    if (!fields.has(key) && !(live && key === "containers"))
      throw new Error(`Unsupported deploy setting: ${key}`);
  }
  if (config.main !== "index.ts") throw new Error("Unexpected Worker entry point");
  return { ...config, main: "index.js" };
}

export function prepare(root: string, temp: string) {
  const input = join(temp, "worker-build");
  const output = join(temp, "publish");
  if (!lstatSync(input).isDirectory()) throw new Error("Expected a build directory");
  mkdirSync(output);
  for (const worker of ["live", "api", "cron"]) {
    const dir = join(output, worker);
    mkdirSync(dir);
    const src = join(input, worker + ".js");
    if (!lstatSync(src).isFile()) throw new Error("Expected a regular Worker bundle");
    copyFileSync(src, join(dir, "index.js"));
    const text = readFileSync(join(root, "workers", worker, "wrangler.jsonc"), "utf8");
    const config = publishConfig(text, worker === "live");
    if (worker === "live") {
      writeFileSync(join(dir, "container.json"), JSON.stringify(config.containers[0]));
      delete config.containers;
    }
    writeFileSync(join(dir, "wrangler.json"), JSON.stringify(config));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  prepare(process.cwd(), process.env.RUNNER_TEMP!);
}
