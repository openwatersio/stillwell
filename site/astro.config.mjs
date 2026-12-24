// The public site for people using Stillwell's data; contributor docs stay in docs/.
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";

// Packages that run only at build time, in Node: DuckDB, jsdom, and satteri, through which Starlight renders Markdown.
// The adapter turns off Vite's externals in its server environments, so the prerender environment marks DuckDB and
// jsdom external itself, to load from node_modules rather than be bundled. The Worker's bundle includes every page's
// modules, the docs' MDX among them, though it runs only the station pages, which use none of these; it gets
// stand-ins that throw if called. Some of satteri runs as Starlight's modules load: its define functions pass their
// plugin through, and htmlToHast, which parses the heading-link icon for Markdown, returns an empty tree.
const fail = (name) =>
  `const fail = () => { throw new Error("${name} runs only at build time"); };`;
const STAND_INS = {
  "@duckdb/node-api": `${fail("DuckDB")} export const DuckDBInstance = { create: fail };`,
  jsdom: `${fail("jsdom")} export class JSDOM { constructor() { fail(); } }`,
  satteri: `${fail("satteri")}
    export const defineHastPlugin = (p) => p, defineMdastPlugin = (p) => p;
    export const htmlToHast = () => ({ type: "root", children: [] });
    export const markdownToHtml = fail, markdownToHast = fail, hastToHtml = fail, markdownToJs = fail, mdxToJs = fail;`,
};
const buildOnly = {
  name: "stillwell:build-only",
  enforce: "pre",
  applyToEnvironment: (environment) => ["ssr", "prerender"].includes(environment.name),
  resolveId(id) {
    if (!(id in STAND_INS)) return;
    if (this.environment.name === "ssr") return `\0build-only:${id}`;
    if (id !== "satteri") return { id, external: true };
  },
  load(id) {
    if (id.startsWith("\0build-only:")) return STAND_INS[id.slice("\0build-only:".length)];
  },
};

// Workers serves no static asset over 25 MiB, and DuckDB-WASM's builds are 33 and 38 MiB, so each .wasm is stored
// gzipped, about 8 MiB, and the query page unzips it in the browser (src/lib/duckdb.ts).
const gzipWasm = {
  name: "stillwell:gzip-wasm",
  hooks: {
    "astro:build:done": async ({ dir }) => {
      const { readdir, readFile, writeFile, rm } = await import("node:fs/promises");
      const { gzipSync } = await import("node:zlib");
      const assets = new URL("_astro/", dir);
      for (const name of await readdir(assets)) {
        if (!name.endsWith(".wasm")) continue;
        const file = new URL(name, assets);
        await writeFile(
          new URL(`${name}.gz`, assets),
          gzipSync(await readFile(file), { level: 9 }),
        );
        await rm(file);
      }
    },
  },
};

export default defineConfig({
  site: "https://stillwell.openwaters.io",
  // Pages are built ahead of time except station pages, which render per request in the Worker (cloudflare.config.ts).
  // The built pages render in Node, since they read the store through DuckDB.
  output: "static",
  adapter: cloudflare({ prerenderEnvironment: "node", imageService: "passthrough" }),
  session: false,
  // Cloudflare keeps each station page for an hour, as the store's own files change at most hourly.
  cache: { provider: cacheCloudflare() },
  routeRules: { "/sources/[source]/[id]": { maxAge: 3600, swr: 600 } },
  redirects: {
    "/docs/guides/quality-flags/": "/docs/guides/quality-control/",
    "/docs/guides/gauges/": "/docs/guides/stations/",
  },
  integrations: [
    gzipWasm,
    starlight({
      title: "Stillwell",
      // Shiki's default engine compiles WebAssembly as it loads, which a Worker can't, and station pages render
      // their code block in the Worker.
      expressiveCode: { shiki: { engine: "javascript" } },
      favicon: "/_astro/favicon.svg",
      credits: false,
      components: {
        Header: "./src/components/SiteHeader.astro",
        Sidebar: "./src/components/SiteSidebar.astro",
        MobileMenuFooter: "./src/components/MobileMenuFooter.astro",
        Footer: "./src/components/SiteFooter.astro",
      },
      customCss: ["./src/styles/custom.css"],
      // Plausible counts visits without cookies.
      head: [
        {
          tag: "script",
          attrs: { async: true, src: "https://plausible.io/js/pa-o_7BnC88p_l676saf1k4d.js" },
        },
        {
          tag: "script",
          content:
            "window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};plausible.init()",
        },
      ],
      social: [
        { icon: "github", label: "GitHub", href: "https://github.com/openwatersio/stillwell" },
      ],
      sidebar: [
        {
          label: "Overview",
          items: [
            { label: "Introduction", slug: "docs" },
            "docs/getting-started",
            "docs/sources",
            "docs/guides/stations",
            "docs/guides/datums",
            "docs/guides/harmonics",
            "docs/guides/quality-control",
            "docs/guides/terms",
          ],
        },
        {
          label: "Reference",
          items: [
            "docs/reference/files",
            "docs/reference/stations",
            "docs/reference/observations",
            "docs/reference/predictions",
            "docs/reference/harmonics",
            "docs/reference/offsets",
            "docs/reference/links",
            "docs/reference/sources",
            "docs/reference/errata",
          ],
        },
        {
          label: "Examples",
          items: [
            {
              label: "Notebooks",
              items: [{ autogenerate: { directory: "docs/examples/notebooks" } }],
            },
            { label: "Tools", items: [{ autogenerate: { directory: "docs/examples/tools" } }] },
          ],
        },
        { label: "Query the store", link: "/query/" },
      ],
    }),
  ],
  vite: {
    plugins: [buildOnly],
    // The code renderer loads this CommonJS dependency dynamically in the dev Worker.
    environments: { ssr: { optimizeDeps: { include: ["postcss-nested"] } } },
    // DuckDB-WASM ships its own workers and wasm, which Vite's prebundling breaks.
    optimizeDeps: { exclude: ["@duckdb/duckdb-wasm"] },
  },
});
