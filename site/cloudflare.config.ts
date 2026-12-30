import { defineConfig, triggers } from "cf/config";

const route = (path: string) =>
  triggers.fetch({ pattern: `stillwell.openwaters.io${path}`, zone: "openwaters.io" });

export default defineConfig({
  // The adapter adds the Worker's entrypoint and the static assets. A request for a built file is answered from the
  // assets without running the Worker; anything else, such as a station page, runs the Worker.
  worker: {
    name: "stillwell-site",
    compatibilityDate: "2026-10-01",
    compatibilityFlags: ["nodejs_compat"],
    // stillwell.openwaters.io is the store's R2 custom domain. These routes send the site's paths to this Worker and
    // leave every other path to R2. A route without a wildcard matches only that path with no query string.
    // check-routes.mjs fails the build when a top-level path in the built site has no route here.
    triggers: [
      route("/"),
      route("/docs*"),
      route("/query*"),
      route("/sources/*"),
      route("/data/*"),
      route("/reports/*"),
      route("/_astro/*"),
      route("/pagefind/*"),
      route("/sitemap*"),
      route("/ns/*"),
    ],
    // Pull requests upload a version with its own preview URL on workers.dev.
    workersDev: true,
    previewUrls: true,
    observability: { enabled: true },
  },
});
