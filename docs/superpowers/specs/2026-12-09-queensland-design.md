# Queensland tide gauges source

A Stillwell source for the Queensland Government's tide and storm-tide gauges. It polls the state's combined seven-day feed for every site the feed lists, and backfills each gauge from Maritime Safety Queensland's yearly archives where one exists. It resolves [#261](https://github.com/openwatersio/stillwell/issues/261) (MSQ) and [#262](https://github.com/openwatersio/stillwell/issues/262) (the Coastal Data System storm-tide sites) together.

## Why

The feed keeps only seven days and nothing upstream archives the storm-tide-only sites, so every week not polled is lost for good. Starting now builds their record. The port gauges also have yearly archives, which give history and the originator series for about 27 GESLA records at Queensland gauges, and an independent reference for BOM's Queensland gauges ([#240](https://github.com/openwatersio/stillwell/issues/240)).

## Goals

- Poll every site in the combined feed hourly, so the record of every Queensland gauge grows from the day this merges.
- Backfill each gauge from MSQ's archived interval recordings that a script can reach.
- One station per physical gauge within this source, with history and live values in the same files.
- Credit the State of Queensland under CC BY 4.0 on every station.

## Non-goals

- The source's predictions and residuals. The feed carries both, but only for seven days; storing them is a later change.
- MSQ's 1-minute live text files on `opendata.tmr.qld.gov.au`. They cover a handful of the same gauges the feed carries at 10 minutes, and the archives are 10-minute too.
- The archive years hosted on `www.tmr.qld.gov.au`, which refuse scripted requests. A question to MSQ asks for a route; the adapter reaches them once one exists.
- Hand-written links to BOM's or GESLA's records. Level matching (`matches`) and the existing `same_as` machinery make those.

## Anti-goals

- A station whose values are on an unconfirmed datum published as if they were on LAT. Bad data is worse than no data (CONTRIBUTING, Rigor).
- Two stations in this source for one gauge, one from the feed and one from the archive.

## Constraints

- Adding a source touches only `src/sources/<id>/`, its registry entries, tests and fixtures (CONTRIBUTING, Where facts live).
- `data.qld.gov.au` serves its HTML pages behind a bot challenge (HTTP 202, empty body). The CKAN API (`/api/3/action/package_show`, `package_search`) and each resource's `/download/` URL work from a script; the download redirects with a 302 to `ckan-opendata-attachments-prod` on the same host.
- A station's files keep one datum; the adapter throws rather than return values in another.
- Tests use recorded responses in `test/fixtures/`, never live calls.

## What upstream serves

Checked on 2026-12-09.

- **Combined feed:** `https://apps.des.qld.gov.au/data-sets/storm-tides/tide-7dayopdata.csv`, no key, about 5 MB. First line `Tide Data provided @ 19:45hrs on 09-12-2026`, then the header `Site, Seconds, DateTime, Water Level, Prediction, Residual, Latitude, Longitude`, then 10-minute rows for seven days for about 59 sites, `-99.000` where a value is missing. Some sites send `-99.000` for the whole window (abellpoint, goldcoast, iama, stpauls, tuan); one (karumba) has two rows at each time. The Coastal Data System's `stdtide-7dayopdata.csv` ([#262](https://github.com/openwatersio/stillwell/issues/262)) is a subset of this file with the same format. Catalogue entry: `coastal-data-system-near-real-time-storm-tide-data`, CC BY 4.0.
- **Feed time:** the environment department says `DateTime` and `Seconds` are both AEST (UTC+10, no daylight saving), so `Seconds` is not Unix time.
- **Feed datum:** the department says all its sites are on Queensland Port Datum. At Mooloolaba the feed agrees with MSQ's own 1-minute file, which states `Water Level in m LAT`, at a median of 3 mm over 988 shared times.
- **Archives:** 64 CKAN datasets named `<gauge>-tide-gauge-archived-interval-recordings`, all from Transport and Main Roads, CC BY 4.0, one resource per year or per range of years. Resources on `www.data.qld.gov.au` (CSV, mostly 2020 onward) download; those on `www.tmr.qld.gov.au` (older years, often multi-year files) return 403. Many data.qld resources are also in the CKAN datastore.
- **Archive file:** a header of `key =,value` lines giving `Tidal Station Number` (e.g. `101023`), `Tidal Station Name`, position to the minute, `Time Zone =,1000E`, `Station Datum =,LOWEST ASTRONOMICAL TIDE`, the datum the readings are referred to and its height above station datum, `Number of valid readings`, first and last reading; then `Date, Time, Ind, Reading` rows (`01/01/2025 , 00:00 ,  9 ,   1.244`). `Ind` is the reading type: 9 interval, 1 high water, -1 low water, 0 slack. Missing readings are left out (Tangalooma 2025: 16,959 of a possible 52,560).

## Approaches

1. **One Queensland source over the whole feed, archives where they exist.** Chosen. Every gauge the state publishes is polled from one file, and the record of the storm-tide-only sites starts now. Gauges that other sources also carry are linked by `same_as`, as for any other pair of sources, and a later adapter for a source that also lists them is credited through the same links.
2. **An `msq` source for the port gauges only,** with a second adapter for the storm-tide sites. Rejected: two adapters reading the same CSV, and the storm-tide sites wait for the second.
3. **MSQ's 1-minute text files as the live source.** Rejected: they cover only a handful of gauges, at a finer interval than the archives, so a station's files would mix intervals.

## Design

- **Source ID:** `qld`, named "Queensland Government tide gauges". Attribution "© State of Queensland", license `CC-BY-4.0`, `commercial_use: true`, `redistribution: true`. Contact: `tides@msq.qld.gov.au`, cited from MSQ's tides page.
- **Stations:** one per gauge. The `source_id` is the feed's site name, the feed's own key for the site (`qld/mooloolaba`, `qld/bananabank`), as ISPRA's stations take the name its files go by. An archive dataset with no feed site, such as Port Office Brisbane River or Lizard Island, is an inactive station with only its archive, its `source_id` the dataset's name without the `-tide-gauge-archived-interval-recordings` suffix (`qld/lizard-island`). The list joins the feed (name, position, which sites report) with the archive datasets found through `package_search`. A committed table in the adapter maps a feed site to its MSQ archive dataset and carries MSQ's station number (`011008A`) as a field of the station, not part of its ID. Should the feed later list an archive-only gauge, the table maps the feed's site name to that existing station, so the gauge keeps one ID.
- **Mapping a feed site to an archive:** the table holds a pair only where the names agree and the feed's position is within the archive header's one-minute precision of MSQ's. _My call:_ the feed and the archives share no days, so a pair is confirmed in the pull request by comparing each mapped gauge's feed values with a harmonic fit to its archive years: a mean offset over a few centimetres, or a lag over a few minutes, leaves the pair out of the table and the feed site becomes a station of its own.
- **Datum:** each station's datum is what its own evidence states. `LAT` where an MSQ archive header or live file states LAT. At a feed site with neither, the datum the environment department gave, Queensland Port Datum, under a datum code of its own (`QPD`), with a question to the department asking whether it is LAT at that site. _My call:_ the store doesn't wait on an answer (sources.md, Source errata), and a code of its own never presents an unconfirmed zero as LAT. Should the department confirm LAT at a site, the change carries the migration that relabels that station's files.
- **Archive datum line:** the header gives the datum the readings are referred to and its height above the station datum. The adapter accepts a file only where that reference is LAT at `0.000`, and throws otherwise. _My call:_ every file read so far has it, and a nonzero offset is a case to look at rather than apply blind.
- **Clock:** both the feed and the archives are UTC+10 year-round; the adapter subtracts ten hours.
- **Live:** `hourly: true`, with a `recent()` sweep that fetches the feed once and returns every station's rows, dropping `-99.000`. Rows repeated at one time for a site (karumba) are refused for that station rather than guessed between, with an erratum.
- **Backfill:** `observations()` reads the station's archive years that overlap the request through each resource's `/download/` URL, keeping `Ind` 9 rows only. A year on `www.tmr.qld.gov.au` is skipped and reported, not treated as empty. A station with no archive is `pollOnly`.
- **Flags:** feed values are `preliminary`; archive values are `good`. Neither source publishes flags; Stillwell's QC applies to both. `finalizes: true`: the archive for a year, published around February of the next, replaces the polled values month by month, the default, without `keepsStored`. _My call:_ the archive header counts its rows as "valid readings", which reads as MSQ having removed the rest, so a polled value the archive lacks goes too. The question to MSQ about the gaps confirms or overturns this; if MSQ says gaps are only missing data, the adapter sets `keepsStored`. The refetch schedule reads last year's archive once it's published.
- **Verification:** `clock-check` against TICON at the port gauges, `pair-check` against BOM's records of Cape Ferguson, Rosslyn Bay and Thursday Island, and a plot of a local run against the feed's own Prediction column.
## Open questions for the agencies

Each goes in the adapter's `questions`; the store does what the Design says meanwhile.

- **Environment department:** whether Queensland Port Datum is LAT at each storm-tide site with no MSQ archive.
- **MSQ:** a scripted route to the archive years on `www.tmr.qld.gov.au`, and whether gaps in the archives are readings removed in quality control.

## Left to the builder

- Parsing details, request retries and the canary probe.
- The station `kind` for each site (coastal or estuary), from the site and the existing `KINDS` rules.
- The exact refetch month for last year's archive.
