# Queensland Tide Gauges Source Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `qld` source that polls Queensland's combined seven-day tide feed for every site and backfills each gauge from MSQ's yearly archives.

**Architecture:** One adapter directory, `src/sources/qld/`, split into a feed parser, an archive parser, a CKAN catalogue reader, a committed feed-site-to-archive table and the `Source` that joins them. Every HTTP call goes through `getText`/`getJson` from `src/http.ts`, so tests replace the transport with recorded fixtures.

**Tech Stack:** TypeScript on Node (`node --test`), the store's existing `Source` interface (`src/schema.ts`).

**Spec:** `docs/superpowers/specs/2026-12-09-queensland-design.md`

## Global Constraints

- Source ID `qld`; name "Queensland Government tide gauges"; attribution `© State of Queensland`; license `{ id: "CC-BY-4.0", name: "Creative Commons Attribution 4.0", url: "https://creativecommons.org/licenses/by/4.0/", commercial_use: true, redistribution: true }`.
- Contact `{ email: "tides@msq.qld.gov.au", url: "https://www.msq.qld.gov.au/Tides" }`, with a comment citing the MSQ tides page.
- `hourly: true`, `finalizes: true`; no `settles_after_months`.
- Feed: `https://apps.des.qld.gov.au/data-sets/storm-tides/tide-7dayopdata.csv`, header `Site, Seconds, DateTime, Water Level, Prediction, Residual, Latitude, Longitude`, `-99.000` is missing.
- Both feed and archive times are UTC+10 year-round: UTC = local − 10 h.
- Interval 600 s for every station (`interval_s: 600`), `country_code: "AU"`, `min_interval_s: 3600`.
- Station datum `LAT` where a mapped MSQ archive states LAT; `QPD` otherwise.
- Archive rows kept only where `Ind` is `9`. An archive whose readings aren't referred to LOWEST ASTRONOMICAL TIDE at `0.000` throws.
- Feed values flag `preliminary`; archive values flag `good`.
- Adding a source touches only `src/sources/qld/`, its two registry lines in `src/sources/index.ts`, `test/qld.test.ts` and `test/fixtures/qld-*` (CONTRIBUTING, Where facts live).
- Prose follows CONTRIBUTING's Writing section and `docs/contributing/sources.md` (Source READMEs): no hard wraps, nothing dated, no counts that change.

## Review Focus

1. **A feed site sending `-99.000` for its whole window** (abellpoint, goldcoast, iama, stpauls, tuan): it is still listed and polled, and `recent` returns an empty array for it, not an error. Test in Task 1.
2. **A site with two rows at one time** (karumba): `recent` returns an `Error` for that station only, and every other station's values still come back. Test in Task 5.
3. **An archive year hosted on `www.tmr.qld.gov.au`:** `observations` throws naming the URL rather than returning `[]`, so a backfill never records the year as empty. Test in Task 5.
4. **Times across midnight and year ends:** `01/01/2025 , 00:00` local is `2024-12-31T14:00:00Z`; the archive for 2025 therefore answers a request for the last 10 hours of 2024. `observations` reads the next year's file when the request's end, in local time, falls in it. Test in Task 2 and Task 5.
5. **A feed header that changes** (column renamed or reordered): parsing throws naming the header, never misreads a column. Test in Task 1.

---

### Task 1: Feed parser

**Files:**
- Create: `src/sources/qld/feed.ts`
- Create: `test/fixtures/qld-feed.csv` (cut from a real feed: the produced-at line, the header, and a day of rows for `mooloolaba`, `bananabank`, `goldcoast` (all `-99.000`) and `karumba` (two rows per time))
- Test: `test/qld.test.ts`

**Interfaces:**
- Produces: `FEED_URL: string`; `interface FeedSite { site: string; lat: number; lon: number; rows: { time: number; level: number }[]; repeated: boolean }`; `parseFeed(text: string): Map<string, FeedSite>`.

- [ ] **Step 1: Write the failing tests** in `test/qld.test.ts`:
  - `parseFeed reads sites in UTC`: from the fixture, `mooloolaba`'s first row `2026-12-02T00:00` is `Date.parse("2026-12-01T14:00:00Z")`; lat/lon equal `-26.6843`, `153.1334`.
  - `parseFeed drops missing values`: `goldcoast` is in the map with `rows.length === 0`.
  - `parseFeed marks repeated times`: `karumba.repeated === true`; `mooloolaba.repeated === false`.
  - `parseFeed refuses another header`: swapping `Prediction` and `Residual` in the header throws an error whose message includes `header`.
- [ ] **Step 2: Run** `node --test test/qld.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `parseFeed(text: string): Map<string, FeedSite>`** in `src/sources/qld/feed.ts`. Skip the first (produced-at) line; compare the trimmed header fields with the constraint's columns exactly; take `DateTime`, not `Seconds`, for the time (`Seconds` is local, not Unix); a value equal to `-99` after `Number()` is missing. A site's position is its first row's.
- [ ] **Step 4: Run** `node --test test/qld.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git add src/sources/qld/feed.ts test/qld.test.ts test/fixtures/qld-feed.csv && git commit -m "Read Queensland's seven-day tide feed"`

### Task 2: Archive parser

**Files:**
- Create: `src/sources/qld/archive.ts`
- Create: `test/fixtures/qld-tangalooma-2025.csv` (the real file's header through `Date , Time ,Ind , Reading`, plus its first 20 and last 5 rows, with `Number of valid readings` edited to 25)
- Test: `test/qld.test.ts`

**Interfaces:**
- Produces: `interface Archive { number: string; name: string; lat: number; lon: number; rows: { time: number; level: number }[] }`; `parseArchive(text: string): Archive`.

- [ ] **Step 1: Write the failing tests:**
  - `parseArchive reads the header`: `number === "101023"`, `name === "TANGALOOMA JETTY"`, `lat` ≈ `-(27 + 10/60)`, `lon` ≈ `153 + 22/60`.
  - `parseArchive converts local time`: first row is `{ time: Date.parse("2024-12-31T14:00:00Z"), level: 1.244 }`.
  - `parseArchive keeps interval readings only`: a fixture copy with one row's `Ind` set to `1` returns one row fewer.
  - `parseArchive refuses another reference`: replacing `=,0.000 ,` on the "following height" line with `=,0.150 ,` throws; replacing `Time Zone =,1000E` with `0930E` throws.
  - `parseArchive checks the count`: a fixture with one row removed throws an error mentioning `valid readings`.
- [ ] **Step 2: Run** `node --test test/qld.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement `parseArchive(text: string): Archive`** in `src/sources/qld/archive.ts`. Header lines are `key =,value`; match keys by their trimmed text before `=`. Require `Time Zone` `1000E`, `Readings in this file are referred to` `LOWEST ASTRONOMICAL TIDE DATUM`, the following height `0.000`, `Data Class` `INTERVAL`, interval `10`; row count of `Ind` 9 plus other `Ind` rows equals `Number of valid readings`.
- [ ] **Step 4: Run** `node --test test/qld.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git add src/sources/qld/archive.ts test/qld.test.ts test/fixtures/qld-tangalooma-2025.csv && git commit -m "Read MSQ's archived interval recordings"`

### Task 3: Archive catalogue

**Files:**
- Create: `src/sources/qld/catalogue.ts`
- Create: `test/fixtures/qld-package-search.json` (a real `package_search?q="archived interval recordings"&rows=1000` response trimmed to the Tangalooma Jetty, Bundaberg and Lizard Island datasets, keeping `name`, `title`, `organization.title` and each resource's `name`, `format`, `url`)
- Test: `test/qld.test.ts`

**Interfaces:**
- Produces: `CATALOGUE_URL: string` (`https://www.data.qld.gov.au/api/3/action/package_search?q=%22archived+interval+recordings%22&rows=1000`); `interface Dataset { name: string; slug: string; title: string; years: Map<number, string>; blocked: Map<number, string> }` where `slug` is `name` without `-tide-gauge-archived-interval-recordings`, `years` maps a year to a fetchable URL and `blocked` maps a year to a `www.tmr.qld.gov.au` URL; `datasets(): Promise<Dataset[]>`.

- [ ] **Step 1: Write the failing tests:**
  - `datasets reads years`: Tangalooma's `years` has 2017 to 2025, each a `www.data.qld.gov.au/.../download/` URL; `blocked` is empty.
  - `datasets separates tmr-hosted years`: Bundaberg's `blocked` holds 2015 to 2019 and every year of `1996-2000`, `2001-2010` and `2011-2014` (each multi-year resource fills every year of its range with the same URL); `years` holds 2020 to 2025; the `Description…` resources are in neither.
  - `datasets keeps only TMR's datasets`: a dataset in the fixture whose `organization.title` isn't `Transport and Main Roads` is left out.
  - `datasets slugs`: Lizard Island's `slug === "lizard-island"`.
- [ ] **Step 2: Run** `node --test test/qld.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `datasets()`** with `getJson(CATALOGUE_URL, { fresh: true })`. A resource name starts with a year (`2025 — …`, `2024—…`, leading spaces allowed) or a range (`1996-2000—…`); anything else is skipped. Throw if `result.count` exceeds the rows returned.
- [ ] **Step 4: Run** `node --test test/qld.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git add src/sources/qld/catalogue.ts test/qld.test.ts test/fixtures/qld-package-search.json && git commit -m "List MSQ's archive years from the Queensland catalogue"`

### Task 4: Feed-site-to-archive table

**Files:**
- Create: `src/sources/qld/sites.ts`
- Test: `test/qld.test.ts`

**Interfaces:**
- Produces: `SITES: Record<string, { dataset: string; number: string; note: string }>`, keyed by feed site name, `dataset` a CKAN dataset name, `number` MSQ's station number from that dataset's archive header, `note` the evidence for the pair.

- [ ] **Step 1: Build the candidate pairs** with a scratch script (not committed) that reads the live feed and, for each TMR dataset, its newest data.qld-hosted archive header. A pair is a candidate where the names agree (allowing the feed's abbreviations, e.g. `capeferg`, `portalma`, `mackaynew`) and the feed position is within 2 km of the header's. Feed sites with no candidate get no entry. Record each pair's distance in `note`.
- [ ] **Step 2: Write the failing tests:**
  - `SITES maps each dataset once`: no two entries share a `dataset`.
  - `SITES maps Tangalooma`: `SITES.tangalooma` is `{ dataset: "tangalooma-jetty-tide-gauge-archived-interval-recordings", number: "101023", … }`.
  - `SITES leaves storm-tide-only sites out`: `bananabank`, `birkdale`, `rabybay` have no entry.
- [ ] **Step 3: Write `src/sources/qld/sites.ts`** from Step 1's pairs, with a comment stating the rule and that Task 6's fit comparison confirms each pair.
- [ ] **Step 4: Run** `node --test test/qld.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git add src/sources/qld/sites.ts test/qld.test.ts && git commit -m "Pair Queensland feed sites with MSQ's archives"`

### Task 5: The `qld` source

**Files:**
- Create: `src/sources/qld/index.ts`, `src/sources/qld/errata.ts`, `src/sources/qld/canary.ts`, `src/sources/qld/README.md`
- Modify: `src/sources/index.ts` (import `source as qld` and `qldErrata`, add each to its list beside the others)
- Test: `test/qld.test.ts`

**Interfaces:**
- Consumes: `FEED_URL`, `parseFeed` (Task 1); `parseArchive` (Task 2); `datasets`, `Dataset` (Task 3); `SITES` (Task 4).
- Produces: `export const source: Source` with `metadata`, `stations()`, `recent()`, `observations()`, `pollOnly()`. Listed stations carry `msq_number: string | null` and `dataset: string | null` beside the `Station` fields.

- [ ] **Step 1: Write the failing tests**, each replacing the transport with the fixtures (`setTransport`, restored with `t.after`):
  - `stations lists feed sites and archive-only gauges`: `qld/tangalooma` has `datum "LAT"`, `msq_number "101023"`, `status "active"`, `live true`; `qld/bananabank` has `datum "QPD"`, `msq_number null`; `qld/lizard-island` has `status "inactive"`, `live false`, `datum "LAT"`, position from its newest archive header; `qld/goldcoast` is listed, `active`, `live true`.
  - `recent returns each site's window`: for `[qld/mooloolaba, qld/goldcoast, qld/karumba]` over the fixture's day, mooloolaba's rows all have `flag: Flag.preliminary` and lie in `[start, end)`; goldcoast's value is `[]`; karumba's value is an `Error`.
  - `observations reads archive years`: `qld/tangalooma` over `[2024-12-31T14:00Z, 2025-01-01T00:00Z)` asks for the 2025 file and returns its rows in range, each `flag: Flag.good`.
  - `observations refuses tmr-hosted years`: `qld/bundaberg` over 2019 throws an error whose message includes `www.tmr.qld.gov.au`.
  - `pollOnly`: true for `qld/bananabank`, false for `qld/tangalooma`.
- [ ] **Step 2: Run** `node --test test/qld.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `src/sources/qld/index.ts`** with the Global Constraints' metadata. `stations()` reads the feed and `datasets()` once; an archive-only gauge's name, position and number come from its newest fetchable archive header. `observations()` throws if `station.datum` isn't `LAT`, and fetches each local-time year the request touches. Leave `kind` null except where `src/kinds.ts` decides it.
- [ ] **Step 4: Write `errata.ts`** (`export default { errata: [...], questions: [...] } satisfies ErrataFile`):
  - erratum `qld-karumba-two-series`, `stations: ["qld/karumba"]`, `handling: "refused"`, error: the feed sends two values at each time for the site; response: the store refuses the site's feed values until the two are told apart; `check` asserts the store holds no feed values for it.
  - question `qld-storm-tide-datum`, to the environment department, `stations` every station with datum `QPD`: whether Queensland Port Datum is LAT at the site; `meanwhile`: levels kept under `QPD`.
  - question `qld-archive-route`, `stations: "every station"`: a scripted route to archive years on `www.tmr.qld.gov.au`; `meanwhile`: those years are not fetched.
  - question `qld-archive-gaps`: whether readings missing from the archives were removed in quality control; `meanwhile`: the archive replaces polled values, and a polled value the archive lacks is dropped.
- [ ] **Step 5: Write `canary.ts`**: a probe that lists stations, finds `qld/mooloolaba`, and runs `recent` on it over the last day, `recorded: false`.
- [ ] **Step 6: Write `README.md`** per `docs/contributing/sources.md` (Source READMEs): Data included (stations by feed site name, archive-only gauges, levels at 10 minutes), Processing and revisions (clock UTC+10 from both agencies; datum LAT from MSQ's archives and QPD elsewhere, with the Mooloolaba feed-against-MSQ agreement as the check; no source flags; the archive replacing polled values), Known limits (archive years on `www.tmr.qld.gov.au` unreachable), Running ingest.
- [ ] **Step 7: Register** in `src/sources/index.ts`.
- [ ] **Step 8: Run** `npm test`. Expected: PASS, including `test/readme.test.ts`, `test/facts.test.ts` and the errata and canary checks.
- [ ] **Step 9: Run** `npx tsc --noEmit` (or the repo's `npm run check`, whichever CONTRIBUTING's Commands names). Expected: no errors.
- [ ] **Step 10: Commit** `git add src/sources/qld src/sources/index.ts test/qld.test.ts test/fixtures/qld-* && git commit -m "Add Queensland's tide gauges as a source"`

### Task 6: Local run and read-back

**Files:** none committed; results go in the pull request.

- [ ] **Step 1:** With a local store (CONTRIBUTING, Getting started), run `node scripts/ingest.ts stations qld`. Expected: about 59 feed stations and about 20 archive-only ones, no errors.
- [ ] **Step 2:** `node scripts/ingest.ts backfill qld all 2020 2027` then `compact qld --rebuild-bounds`. Expected: `qld/tangalooma` has 2020 to 2025 files on LAT; the tmr-hosted years are reported, not written.
- [ ] **Step 3:** Run the poller pass for `qld` (docs/contributing/poller.md). Expected: every active station but karumba gets this week's values.
- [ ] **Step 4:** Confirm each `SITES` pair: fit the gauge's archive years (`ingest fit` per docs/contributing/checks.md), predict this week, and compare with the polled values. Expected: mean offset within 0.03 m and lag within 5 minutes. Drop any pair that fails from `SITES`, commit, and say so in the pull request.
- [ ] **Step 5:** Run `clock-check` on the port gauges and `pair-check` against BOM's Cape Ferguson, Rosslyn Bay and Thursday Island (docs/contributing/checks.md). Record the results for the pull request.

### Task 7: Review and pull request

- [ ] **Step 1:** Run the `openwaters:openwaters-review` skill on the branch.
- [ ] **Step 2:** Open the pull request with the `openwaters:pr-writing` skill, closing #261 and #262, with Task 6's results and the review section.
