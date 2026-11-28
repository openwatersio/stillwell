# Site

`site/` is the site for people using the data, an [Astro](https://astro.build) project with its own `package.json`, served at <https://stillwell.openwaters.io/> beside the store's files. Its docs are Markdown in `site/src/content/docs/docs/`. The queries shown with their results run against the public store when the site builds, and the schema tables come from the store's `datapackage.json`, so a build fails where one of those queries breaks or a live file's columns differ from its definition. The code on the Tools and Notebooks pages doesn't run. Each source gets a page, in `site/src/pages/`, and each station a page under its source's, such as `/sources/rws/hoekvanholland/`.

```bash
cd site && npm ci
npm run dev                    # preview with live reload, station pages included
npm run build                  # as the Site workflow builds it
npm run preview                # the build, in the Worker's runtime
```

## Hosting

stillwell.openwaters.io is the R2 bucket's custom domain. The `stillwell-site` Worker, configured in [`wrangler.jsonc`](wrangler.jsonc), has a route for each of the site's top-level paths, such as `/docs*` and `/sources/*`, and every other path goes to R2, so the store's files are served by R2 as they would be without the site. A route without a wildcard matches its path only without a query string: `/` is the home page, and `/?ref=x` goes to R2, which answers 404. `npm run check:routes` fails a build where a top-level path in `dist/client` has no route; the Site workflow runs it after every build.

Every page but the station pages is built ahead of time and served from the Worker's static assets. The docs' pages render in Node at build time (`prerenderEnvironment: "node"` in [`astro.config.mjs`](astro.config.mjs)), since they read the store through DuckDB. The Worker's bundle still holds their modules, so the `stillwell:build-only` plugin there gives DuckDB, jsdom and satteri stand-ins that throw if called.

## Station pages

A station page renders when it's asked for, in the Worker, from [`src/lib/live.ts`](src/lib/live.ts): the station's row and its linked stations' rows from `stations.parquet`, its years list, `errata.json` and the store's station ids, read over HTTPS with hyparquet. The whole of `stations.parquet` parses to about 460 MB, more than a Worker's 128 MB, so each read takes only the row group holding the station. Cloudflare keeps a rendered page for an hour (`routeRules` in [`astro.config.mjs`](astro.config.mjs)). The chart of values per year by flag is drawn in the browser, since the Worker has no DOM for Plot; source pages draw the same chart at build time.

## Deploys

The Site workflow builds the site on pull requests that touch `site/`, a source's README, which its source page shows, or a report's script. After the build it renders three station pages in the Worker's runtime with `astro preview`, since the build itself renders none. A pull request from a branch in this repository also uploads a version of the Worker with a preview URL on workers.dev, kept across its pushes by the alias `pr-<number>`, and links it as the pull request's deployment. A preview reads the live store, and only the site's own pages are on its URL. Pushes to `main` build and deploy it, and so does a daily run, which is when a change to the store's files reaches the built pages, since the build reads the published store. The deploy runs in its own job, the only one that sees a Cloudflare token.

A pull request's workflow runs from its own branch, so whoever can push a branch here can change what runs with the preview token. Cloudflare can't limit a token to preview uploads or to one Worker, so the preview token can replace any Worker in the account; required reviewers on `site-preview` (Setup) keep it from running until a maintainer approves the pull request's deploy.

The Pages redirect workflow publishes a page to GitHub Pages that sends each URL under `openwatersio.github.io/stillwell/` to the same page here.

The pages under `/reports/` are for planning which sources and stations to add, and the docs don't link them. Each shows a report the repository's scripts write to `reports/` at the repository's root: `npm run ticon:inventory` the TICON inventory, from a slackwater-database checkout, and `npm run gesla:coverage` the GESLA coverage, from the store. The Site workflow runs both before every build, so the pages follow the store day by day. A report that fails, or a step it needs, fails the build and nothing deploys until one passes, so the deployed site keeps the last good reports. Run the scripts from the repository's root before `npm run build` to see the pages locally.

## Setup

These steps change Cloudflare and the repository's settings, so they need a maintainer with access to the Cloudflare account that holds `openwaters.io`.

1. **The tokens.** Create two Cloudflare API tokens. Production's has Account, Workers Scripts, Edit and, for the `openwaters.io` zone, Zone, Workers Routes, Edit; put it in a GitHub environment `site`, limited to `main`, as `CLOUDFLARE_API_TOKEN`. The preview token has Account, Workers Scripts, Edit only, so a pull request can't change the zone's routes; put it in an environment `site-preview`, with required reviewers, as `CLOUDFLARE_API_TOKEN`. The account's ID is the repository variable `CLOUDFLARE_ACCOUNT_ID` that CI's Worker deploys use. Until an environment holds a token, its deploy is skipped.
2. **The User-Agent rule.** The WAF rule that refuses requests to stillwell.openwaters.io without a project's User-Agent runs before the Worker, so it would refuse a browser opening a page. Exclude the routed paths in `wrangler.jsonc` from it by adding `and not (http.request.uri.path eq "/" or starts_with(http.request.uri.path, "/docs") or starts_with(http.request.uri.path, "/query") or starts_with(http.request.uri.path, "/sources/") or starts_with(http.request.uri.path, "/data/") or starts_with(http.request.uri.path, "/reports/") or starts_with(http.request.uri.path, "/_astro/") or starts_with(http.request.uri.path, "/pagefind/") or starts_with(http.request.uri.path, "/sitemap"))` to its expression, and change it with the routes.
3. **The first deploy.** Run the Site workflow on `main`. Its deploy adds the routes in `wrangler.jsonc`.
4. **The old address.** Run the Pages redirect workflow once.

Then `curl -A "my-app/1.0 (you@example.org)" https://stillwell.openwaters.io/` returns the home page, and `https://stillwell.openwaters.io/stations.parquet` the store's file.

To take the site down, delete the `stillwell-site` Worker: its routes go with it, and R2 answers every path again.
