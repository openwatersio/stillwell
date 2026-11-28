# Site

`site/` is the site for people using the data, an [Astro](https://astro.build) project with its own `package.json`, served at <https://stillwell.openwaters.io/> beside the store's files. Its docs are Markdown in `site/src/content/docs/docs/`. The queries shown with their results run against the public store when the site builds, and the schema tables come from the store's `datapackage.json`, so a build fails where one of those queries breaks or a live file's columns differ from its definition. The code on the Tools and Notebooks pages doesn't run. Each source gets a page, in `site/src/pages/`, and each station a page under its source's, such as `/sources/rws/hoekvanholland/`.

```bash
cd site && npm ci
npm run dev                    # preview with live reload, station pages included
npm run build                  # as the Site workflow builds it
npm run preview                # the build, in the Worker's runtime
```

## Hosting

stillwell.openwaters.io is the R2 bucket's custom domain. The `stillwell-site` Worker, configured in [`wrangler.jsonc`](wrangler.jsonc), has a route for each of the site's top-level paths, such as `/docs*` and `/sources/*`, and every other path goes to R2, so the store's files are served by R2 as they would be without the site. A route without a wildcard matches its path only without a query string: `/` is the home page, and `/?ref=x` goes to R2, which answers 404. `npm run check:routes` fails where a top-level path in `dist/client` has no route; the Site workflow runs it after every build.

Every page but the station pages is built ahead of time and served from the Worker's static assets. The docs' pages render in Node at build time (`prerenderEnvironment: "node"` in [`astro.config.mjs`](astro.config.mjs)), since they read the store through DuckDB. The Worker's bundle still holds their modules, so the `stillwell:build-only` plugin there gives DuckDB, jsdom and satteri stand-ins that throw if called.

## Station pages

A station page renders when it's asked for, in the Worker, from [`src/lib/live.ts`](src/lib/live.ts): the station's row and its linked stations' rows from `stations.parquet`, its years list, `errata.json` and the store's station ids, read over HTTPS with hyparquet. The whole of `stations.parquet` parses to about 460 MB, more than a Worker's 128 MB, so each read takes only the row group holding the station. Cloudflare keeps a rendered page for an hour (`routeRules` in [`astro.config.mjs`](astro.config.mjs)). The chart of values per year by flag is drawn in the browser, since the Worker has no DOM for Plot; source pages draw the same chart at build time.

## Deploys

The Site workflow builds the site on pull requests and pushes that touch `site/`, or a source's README, which its source page shows. It runs `npm run check` on the build: the routes check, then three station pages rendered in the Worker's runtime with `astro preview`, since the build renders none. Its `deploy` job then deploys the built site, the only job that sees a Cloudflare token:

- A push to `main` deploys with `wrangler deploy`, as does the run that follows each Reports run, so a change to the store's files reaches the built pages within a day. A daily schedule is that run's backup.
- A pull request from a branch in this repository uploads a version with `wrangler versions upload`, with a URL on workers.dev kept across its pushes by the alias `pr-<number>`, and links it as the pull request's deployment. A preview reads the live store, and only the site's own pages are on its URL.
- Pull requests from forks and Dependabot get no secrets, so they only build.

The job installs with `--ignore-scripts` and runs only Wrangler, on the site the build job built without a token. A pull request's workflow runs from its own branch, though, so whoever can push a branch here decides what runs with the preview token. The preview token is limited to the site's Worker, but on that Worker it can deploy as well as upload, so it could replace the production site; required reviewers on `site-preview` (Setup) hold each upload until a maintainer approves it.

The site doesn't use Workers Builds: it sets its token as `CLOUDFLARE_API_TOKEN` for every step of a build, dependencies' install scripts included, and builds every branch it's given without an approval step.

The Pages redirect workflow publishes a page to GitHub Pages that sends each URL under `openwatersio.github.io/stillwell/` to the same page here.

## Reports

The pages under `/reports/` are for planning which sources and stations to add, and the docs don't link them. Each shows a report the repository's scripts write: `npm run ticon:inventory` the TICON inventory, from a slackwater-database checkout, and `npm run gesla:coverage` the GESLA coverage, from the store. The Reports workflow runs both each night and publishes each to the store as `site/reports/<name>.json` with `scripts/publish-reports.ts`, then the Site workflow rebuilds and deploys the site, which reads them over HTTPS. A report that fails isn't published, so the store and the site keep the last good one. To see a report change locally, run its script from the repository's root, then build with `STILLWELL_REPORTS=reports`.

## Setup

These steps change Cloudflare and the repository's settings, so they need a maintainer with access to the Cloudflare account that holds `openwaters.io`. Do the first two before the first deploy: until the routes exist, the rule's exemption only covers paths R2 answers with 404.

1. **The tokens.** Create the Worker `stillwell-site` in the Cloudflare dashboard from any starter, so that tokens can be limited to it; the first deploy replaces its code. Then create two Cloudflare API tokens, each with the Workers role Editor limited to `stillwell-site`, not the legacy Workers Scripts permission. Production's also has Zone, Workers Routes, Write for the `openwaters.io` zone, which adding the routes needs; put it in a GitHub environment `site`, limited to `main`, as `CLOUDFLARE_API_TOKEN`. The preview token has no zone permission, so a pull request can't change the zone's routes; put it in an environment `site-preview`, with required reviewers, as `CLOUDFLARE_API_TOKEN`. Approve a preview once its pull request's changes to `site/` and the workflow look right. The account's ID is the repository variable `CLOUDFLARE_ACCOUNT_ID` that CI's Worker deploys use. Until an environment holds a token, its deploy is skipped.
2. **The User-Agent rule.** The WAF rule that refuses requests to stillwell.openwaters.io without a project's User-Agent runs before the Worker, so it would refuse a browser opening a page. Exclude the routed paths in `wrangler.jsonc` from it by adding `and not (http.request.uri.path eq "/" or starts_with(http.request.uri.path, "/docs") or starts_with(http.request.uri.path, "/query") or starts_with(http.request.uri.path, "/sources/") or starts_with(http.request.uri.path, "/data/") or starts_with(http.request.uri.path, "/reports/") or starts_with(http.request.uri.path, "/_astro/") or starts_with(http.request.uri.path, "/pagefind/") or starts_with(http.request.uri.path, "/sitemap"))` to its expression, and change it with the routes.
3. **The first deploy.** With the tokens and the rule in place, the merge of the site's change to `main` deploys it and adds the routes in `wrangler.jsonc`. Then run the Reports workflow, which publishes the reports; the Site run after it deploys the site with them.
4. **The old address.** Run the Pages redirect workflow once the site answers at stillwell.openwaters.io.

Then `curl -A "my-app/1.0 (you@example.org)" https://stillwell.openwaters.io/` returns the home page, and `https://stillwell.openwaters.io/stations.parquet` the store's file.

To take the site down, delete the `stillwell-site` Worker: its routes go with it, and R2 answers every path again. Reverting this site's code alone leaves the last deployed Worker answering its routes.

## Design

The Open Waters theme lives in `src/styles/custom.css`, including light and dark colors for charts. `SiteHeader.astro` and `SiteFooter.astro` retain Starlight’s search, theme control, and documentation pagination. Typography uses Starlight’s default system fonts.

The homepage’s `Home.astro` reads its coverage summary from the published store. It shows coverage statistics and a query example, with a link to the getting-started guide. `LevelChart.astro` displays records on station pages. That component loads when visible, redraws on resize, and provides a paginated table of observed values. Check the homepage, a source, a station, and the query editor at desktop and mobile widths in both themes when changing shared styles.
