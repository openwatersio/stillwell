# Checks

## TICON inventory

```bash
npm run ticon:inventory
```

Reads a slackwater-database checkout (`TIDE_DATABASE`, default `../slackwater-database`) and the store's station lists (`STILLWELL_STORE`, default the public bucket over HTTPS, so a local store needs every public source refreshed; restricted sources are left out), and writes the TICON inventory to `reports/` (`STILLWELL_REPORTS`): the store series for each TICON record's originator, where there is one, for every record slackwater-database ships, and how far along each one is. The Reports workflow writes it each night, from slackwater-database at the version this repository installs, and the [inventory page](https://stillwell.openwaters.io/reports/ticon-inventory/) shows it. Nothing in the store pipeline reads it.

## Clock check

```bash
npm run clock-check -- 2020 uhslc/329=hong_kong-329-hkg-uhslc_fd uhslc/057=honolulu-1612340-usa-noaa
```

Cross-correlates a year of each station's levels, or the dates given as `<start>/<end>` in place of the year for a source that keeps less (the EA's readings API keeps 30 days), fetched through its adapter with the station as the store's list has it (`STILLWELL_STORE`, default the public bucket, or the adapter's own list when the store has none), against the prediction from a record's constants in a slackwater-database checkout (`TIDE_DATABASE`, default `../slackwater-database`): a TICON record by its name, or a record of another dataset there that holds harmonic constituents, such as `dmi/30357`, at lags of up to 3 hours in 10-minute steps, and prints a Markdown table of the best lag. It exits nonzero when a series fits best 30 minutes or more off, or has fewer than 30 days of values to check (or, for a range shorter than a month, values on fewer than all but one of its days, as for SMN's 5), which is how local time labeled UTC, or Hong Kong's early stamps, show up. A positive lag means the stamps run late. A record fitted to the same series, or a copy of it, only shows a clock that changed since, so check against constants fitted to another originator's observations of the gauge where there are any. The semidiurnal tide repeats every 12.42 hours, so a 12-hour error, such as New Zealand or Fiji local time labeled UTC, looks like a lag of under half an hour there; the K1 column, from K1's phase in a fit of the year against the record's, shows it, and fails the check at 3 hours or more. Values spanning under 183 days are too short to fit K1, so it shows `no K1`, and a lag of 20 minutes or more fails, since that's where a 12-hour error shows.

## Pair check

```bash
npm run pair-check -- 2025 coops/8725520=sfwmd/VALI75
```

Compares two records of one gauge from different originators, which is the independent clock check wherever the store holds one: a TICON record fitted to the same series, or a copy of the source's own data in an aggregator's records, shows only that a clock hasn't changed. It reads a year of each station's `good` and `preliminary` levels from the latest datum epoch that holds part of the year, within its span (a station with more than one epoch in the year is noted), reads the second series at each of the first's times shifted by lags of up to 3 hours in 10-minute steps (interpolating between readings 20 minutes apart or less, so where either series has sparser readings, such as hourly values, only lags that land on one of them are tried), and prints the RMS of the difference at the best lag and at zero, the number of lags it could try, and the mean difference. Where both stations name a datum, or one names the other's, it also prints how far the mean is from the offset between them, which checks the datum, though a bare `NAVD88` or `NGVD29` names more than one realization, so a difference of a few centimeters can be the realization rather than a fault. A positive lag means the first series' stamps run late, as in the clock check. A lag counts when its RMS, with the mean removed, is under three quarters of the zero-lag RMS and at least 0.5 cm lower, and the command then exits nonzero, as it does for a pair with under 200 shared readings or files it can't read, which it marks `not checked` or `not read`. A pair under 2 mm RMS at zero lag is marked `same values`: one record's values held twice say nothing about either clock, though two sensors could agree that closely at a still gauge, so look at where the second record comes from. The mean is removed first, so a pair a constant apart is marked too, and its mean column says by how much. Nearby gauges on a tide can fit best at the tide's travel time, and river gauges at a lag that has nothing to do with a clock, so read a lag with the gauges' positions.

The candidate pairs are in `matches.parquet` (`a`, `b`, and the `rms_m` and `lag_h` of their hourly levels) and in each station's `same_as`. A pair under `DIFFER_M` (3 cm, in [`src/matches.ts`](../../src/matches.ts)) RMS is near enough to one gauge for a clock to show. A pair whose hourly levels agree only at a whole-hour lag, or a linked pair of which one copies the other, also has `reading_months`, `reading_unmeasured`, `reading_confirmed`, `reading_on_time`, `reading_lags`, `reading_slots_of`, `reading_share` and `reading_share_zero`, its readings compared month by month and slot by slot of the hour ([Stations](../stations.md#gauges-in-more-than-one-source)). `checks.parquet` carries them on a shifted pair's `levels_shifted` row; a linked copy's are only in `matches.parquet`. They tell which pairs are worth a `pair-check`, and the USACE relay erratum takes its stations from them (`relaysOffset` in [`src/matches.ts`](../../src/matches.ts)). The pair check, a year of each record at 10-minute lags, is the separate comparison to test one of those stations by, though a relay 5 or 15 minutes off falls between its steps. List a source's pairs with another source's records in DuckDB, and take the year from the pair's `until`:

```sql
SELECT a, b, year(until - INTERVAL 1 DAY) AS year
FROM read_parquet('https://stillwell.openwaters.io/matches.parquet')
WHERE (a LIKE 'coops/%') <> (b LIKE 'coops/%') AND months >= 6 AND rms_m < 0.03;
```

A pair is independent when the two records come from different agencies. An aggregator's record takes its originator from its institution, contributor or name suffix, and a record that copies the source's own data doesn't count. Records of one agency's gauges that the agency itself passes to another, such as a data service's copy of its gauge, don't count either.

## Cross-station checks

```bash
npm run cross-check -- 53.2,6.5,55.3,9.2 2000 2027 pegelonline,gesla
```

Reads hourly values (the value within 10 minutes of each hour, `flag` good or preliminary) for every station with levels in a box (`minLat,minLon,maxLat,maxLon`), between two years with the second exclusive, from the sources named or all of them, leaving out stations whose `kind` is `river` or `lake`. It reads the store at `STILLWELL_STORE`, the public bucket by default, or a local directory (not `s3://`), caches each series in `.cache/cross-check/<store>/`, a directory per store, and reads a station again when its `first`, `last` or epoch span changes (delete the directory to read it all again, such as after a `requalify`), and prints a Markdown report for a person to judge. With `--findings <file.json> --region <name>` it also writes what it found as JSON ([`src/findings.ts`](../../src/findings.ts)) for the errata report. It changes nothing in the store. It reads every datum epoch's files but a held one's, each within its epoch's span, as `matches` does, with no offset between epochs, so a step at an epoch's start can show as one. The report lists the stations left out: with under 60 days of values, or with values but too few near the hour, such as GESLA's WSV records of hourly means, stamped at the half hour. Those records' years are checked only through PEGELONLINE's copy of the gauge. Stations linked by `same_as` count as one gauge, represented by the `preferred` one where it has values here, otherwise the longest; years only another copy holds are left out of the checks that use one station per gauge. Every station is timed, compared with its copies and checked for steps; the copied-month check and the neighbors for steps use one station per gauge. It looks for errors that QC of one station at a time can't see:

- **Months holding another gauge's data.** Every pair of gauges with 6 or more months in common, month by month: same-hour correlation and the RMS of their difference once the month's mean difference is removed. A month counts when it is under 3 cm RMS and a quarter of the pair's usual RMS, and, for a pair that usually agrees within 3 cm, identical to 2 mm. Pairs that usually agree within a centimeter are listed as gauges `same_as` may be missing, and not checked for copies.
- **Copies of one gauge that disagree.** Each pair of a gauge's stations, month by month, where the RMS reaches 3 cm.
- **Tide timing.** A harmonic fit of the station's whole span (the leading 40 constituents of the standard set, without long-period ones), then the least squares coefficient of the semidiurnal and diurnal bands' time derivatives in observed minus predicted, for each 15-day window. It reports runs of two or more windows that depart from the station's median by 8 minutes or four times its scatter, whichever is more. A clock error moves both bands by the same minutes. Lags past about half an hour come out smaller than they are. Stations with under 6 windows, or whose scatter is over 20 minutes and so have too little tide to time, are listed and skipped, and the diurnal band is left blank where its tide is under 5 cm.
- **Level steps.** Daily means from 20 or more hours, each station less its 4 nearest gauges within 150 km, and a step where the medians of the 30 daily values either side, spanning at most 120 days, differ by 8 cm or more and by three times the spread of the values about them. A step counts for the station when two or more neighbors show it within 5 days with the same sign, and more of them do than don't among those with the values to show it. Stations with fewer than 2 such gauges are listed and skipped.

Gauges whose daily mean follows river flow, a sluice or a canal's management (in the German Bight the Eider, the Kiel Canal, the Leda and the tidal Ems) step against every neighbor, so their steps need a look at the gauge before they count.

The Monthly workflow's `cross-check` job runs the checks after each full refresh of the station lists, on the 2nd or dispatched with no `sources`, over this year and the five before in each region its matrix names, each a box and the sources to read there. Each region's report is in the run's summary and an artifact; a region that fails to read its values reports nothing, and its job can be rerun. Many GESLA records end before the window or partway through it, so it holds only their last years, and a station whose first datum epoch ended before the window, which is all the checks read, is listed rather than checked. Add a region as a matrix entry in [`.github/workflows/monthly.yml`](../../.github/workflows/monthly.yml).

The report's copies of one gauge that disagree and its pairs that `same_as` doesn't link aren't findings; read them in the region's report.

Each region's job also writes its findings to `findings.json` in its artifact, with the run and its time, and the Errata check workflow lists those nothing settles in the errata report ([`scripts/errata-report.ts`](../../scripts/errata-report.ts)), which the [errata runbook](errata-runbook.md) works. A finding changes nothing in the store. It is one of four kinds:

- `offset`: a step and the next one back the other way by about as much, the two adding to less than a quarter of the larger (`offsets` in [`src/findings.ts`](../../src/findings.ts)), within 400 days, as a span the levels sat off, widened by 15 days at each end since the steps' days come from 30-day medians.
- `clock`: a run of tide-timing windows, from the first window's start to the last one's end.
- `step`: a step no other undoes within 400 days in the years checked, 15 days either side of its day: a change of zero, which a datum epoch answers, or an offset that runs past the years checked.
- `copied`: consecutive months a pair of gauges agree far better than usual, one holding the other's data.

A finding whose values a `flagged` or `dropped` erratum covers leaves the next run, since the checks read only good and preliminary values (see [Source errata](sources.md#source-errata)). Every other finding stays until an entry in [`src/cross-check-reviewed.ts`](../../src/cross-check-reviewed.ts) settles it: one of its kind and station, and for `copied` the same pair, at any record of the gauge `same_as` links among those the region reads, whose span holds the finding's, give or take 15 days at each end; an `offset` entry also settles a `step` inside it (`open` in [`src/findings.ts`](../../src/findings.ts)). The entry's reason says what the values show and how that was confirmed, naming the erratum where one answers it. That covers:

- an error a `kept` erratum answers, or one for another record of the gauge than the finding's station;
- a `corrected` erratum, a datum epoch included, since the checks read the values as the source served them, with no offset between epochs;
- real water a neighbor doesn't share, and a step at the start of a datum epoch the source declared, which get no erratum, since an erratum is a report of an error to the agency.

An erratum alone never settles a finding, since one for a different error can cover the same days.

## Evaluations

```bash
npm run evaluate:bsh
```

```bash
npm run evaluate:rws
```

Each writes `docs/results/<source>.json` and prints a Markdown table for the [HRoI evaluation](../hroi-evaluation.md). The RWS one downloads about 50 years of 10-minute data in total the first time, which takes 20–30 minutes.

## Fit calibration

```bash
STILLWELL_STORE=<copy> npm run calibrate:fits
```

Fits a fixed list of CO-OPS reference stations from the store and compares the constants with the ones NOAA publishes for the same gauges, into the [fit calibration](../results/fit-calibration.md) and its `docs/results/fit-calibration.json`. Run it again whenever a change to [`src/fit/`](../../src/fit/) or the engine could move a fit's constants, and commit both files. [`src/fit/calibration-stations.ts`](../../src/fit/calibration-stations.ts) holds the stations, why each is there and the years NOAA analyzed.

It reads a copy of the store in a local directory that `STILLWELL_STORE` names, refuses a URL and the checkout's own `data` by its path, and never writes to the store. The copy needs `coops/stations.parquet`, `coops/inventory.parquet` and, for each listed station, every year file the fits read, in each of its epochs' directories: NOAA's analysis years, the held-out year, the 19 years before it and the year before those. The script checks that each year file in the copy has a row in the copy's inventory with that file's version, and stops where one doesn't, before the fits and again after them, so a copy taken while the store was being written is used only where its inventory describes its files. A copy can also mark a station as being written. The reader refuses such a station, so the script drops the marker once that check has passed, and the report names the stations. Marked stations vote for no final year, so the run stops where the source's last year of final values would differ with their rows counted.

NOAA's constants come from the CO-OPS metadata API at each run, through the adapter's paced requests. NOAA's method and the predictions from NOAA's constants take the definitions the CO-OPS adapter gives the names NOAA defines otherwise than the engine's catalog (`HARMONIC_DEFINITIONS`). For a station whose constants hold such a name, the run also fetches five years of NOAA's own hourly predictions from the CO-OPS data API, and reads the line in them under each definition. Each station's entry pins NOAA's comment on its constants, which names the analysis years, and the run stops where the comment differs by a character, until the entry's years are set from the new one. It also stops on an answer that lacks one of NOAA's standard 37 constituents, names one twice, holds an amplitude under zero or a phase outside 0 to 360, or has another number of constituents than the station's entry expects, and where the store holds under two thirds of the hours of a year NOAA analyzed.

One station took from 6 to 27 minutes on one core with engine 1.0.0-beta.16, the longest at Anchorage, and the 20 a little over an hour at four at once; engine 1.0.0-beta.17 fitted about seven times faster ([the engine check](../results/fit-equivalence.md)), and 2.0.0 takes about 8% longer than that over 19 years. Each station is fitted on a worker thread with the memory limits the store's own fits have ([`src/fit/workers.ts`](../../src/fit/workers.ts)). `--concurrency` sets how many are fitted at once, four by default. Every run fits every station, so the report's stations share one engine, method and source's final year, and a run in which any station fails writes nothing. `--report` rewrites the Markdown from the JSON without fitting. A test fails while the JSON names another method, set of nodal corrections, list of lines, spelling, pinned station or definition of NOAA's than the code has, until the calibration is run again. It doesn't compare the engine's version, which the report names: after a release of the engine the report is of the earlier one until someone runs it again.

### Short gaps

```bash
STILLWELL_STORE=https://stillwell.openwaters.io npm run gap-check
```

Measures what the Godin filter's reading across gaps of up to `MAX_GAP_HOURS`, no denser than that many in `GAP_SPAN_HOURS` ([`src/fit/scores.ts`](../../src/fit/scores.ts)), does to the tidal-band RMS, into [its results](../results/gap-bridging.md): hours removed from six records and read across, and two records scored with and without the reading across their own gaps. It reads each station's good values on the hour from its first epoch's year file, and the constants the store publishes for it at the time, and writes nothing to the store. Run it again before a change to either bound, commit the page, and bring the figures [the fits' page](../fits.md#scores) and the `held_out` column's description quote from it up to date.

### Station datums

```bash
STILLWELL_STORE=https://stillwell.openwaters.io npm run datums-check
```

Compares every station's `datums`, `chart_datum` and `frame` in the published `stations.parquet` with what a publish builds now from the store's source lists, fit files and measured links ([`builtStations`](../../src/refresh.ts), [`src/datums.ts`](../../src/datums.ts)), into [its results](../results/datums-from-fits.md): where each station's set of tidal datums comes from, how far each datum moves, and the chart datums and frames that change. The CSV beside it has a row for each offset a station loses and each chart datum that changes. It reads the store and writes nothing to it, and takes about five minutes. Run it before a change to where datums come from or to the choice of chart datum ([`src/chart-datum`](../../src/chart-datum)), and commit both files.

### The candidate rule

```bash
STILLWELL_STORE=<copy> npm run evaluate:fit-rule -- --cache <dir> --extract
npm run --silent evaluate:fit-rule -- --cache <dir> --list | xargs -P 4 -n 1 npm run --silent evaluate:fit-rule -- --cache <dir> --gauge
npm run evaluate:fit-rule -- --cache <dir> --report
```

Runs [the test of the fit's candidate rule](../fit-rule-test.md): the store's own `fitSamples` on 121 gauges' records of 19, 5, 2 and 1 years, by the rule and from the first three lists at a ratio of 2, each scored on the five years after, into [its results](../results/fit-rule-test.md) and their JSON. Run it again before a change to the lines a fit starts from, the naming rules or the cut is merged, and commit both files. The first command reads each gauge's final levels as a fit reads them, one for each hour with how far from the hour it is stamped, from a local copy of the store into the cache directory, checking the copy as the calibration does. A gauge whose cache lacks the stamps (`series/<gauge>.i32`) is read again, and the engine check reads the same cache, so it needs them too. The second fits one gauge a process, four at a time, and keeps each gauge's result in the cache: a gauge took 5 to 25 minutes on one core with engine 1.0.0-beta.16, and its rule's fits took about a seventh of that with 1.0.0-beta.17 ([the engine check](../results/fit-equivalence.md)) and take about 8% longer than that with 2.0.0. The third writes the report from what the cache holds, and says whether every criterion passed. NOAA's constants for its gauges come from the CO-OPS metadata API.

### The values a fit reads

```bash
STILLWELL_STORE=https://stillwell.openwaters.io npm run evaluate:fit-sampling -- --cache <dir> --extract
npm run --silent evaluate:fit-sampling -- --cache <dir> --list | xargs -P 2 -n 1 npm run --silent evaluate:fit-sampling -- --cache <dir> --gauge
npm run --silent evaluate:fit-sampling -- --cache <dir> --list --years 19 --ways hour,nearest,godin,mean60,pick30 | xargs -P 2 -n 1 npm run --silent evaluate:fit-sampling -- --cache <dir> --years 19 --ways hour,nearest,godin,mean60,pick30 --gauge
npm run evaluate:fit-sampling -- --cache <dir> --report
```

Runs [the test of which values a fit reads](../fit-sampling-test.md) into [its results](../results/fit-sampling.md): each way of reading a record finer than hourly, fitted by `fitSamples` to the years before a held-out year and scored on that year at the record's own interval. Run it again before a change to which values `readSeries` takes for a fit, and commit the page. The first command reads every final value of each gauge's years from the store into the cache directory. The second fits one gauge a process over 5 years, every way, and the third the calibration's gauges over 19 years: a gauge of 6-minute values takes about 5 minutes over 5 years and peaks near 1.7 GB, and one of 1-minute values about 25 minutes and 2.6 GB. A gauge with a result in the cache isn't fitted again. The fourth writes the page, with the rule's verdict worked out from its numbers, and adds what `stamp-lag` printed where the cache holds it as `stamp-lag.md`.

```bash
npm run stamp-count -- --out <dir>
npm run stamp-count -- --report <dir>
```

Counts, for every year file of levels the inventories list, the hours that hold a good or preliminary value and how many of those have one on the hour or within 1, 5, 10 or 15 minutes of it, into [its results](../results/stamp-count.md). It reads two columns of each file from the public store, about 12 files a second, and a scan that stops goes on from the files its CSVs already hold.

```bash
npm run stamp-lag -- 2010 rws/petten.meetraai3=rws/petten.zuid
```

Measures how far the first record's stamps run from the second's of the same water, month by month, at lags of up to 30 minutes in steps of one, and prints the median month's lag. [Pair check](#pair-check) tests a clock that is wrong by 10 minutes or more; this one shows whether a stamp off the hour, or the stamp of a mean, is the time the level was at. A source's README records what it settles.

### Engine builds

```bash
npm run evaluate:fit-engine -- --cache <dir> --out <dir> --label reference --run
npm run evaluate:fit-engine -- --cache <dir> --out <dir> --label candidate --engine <package> --run
npm run evaluate:fit-engine -- --cache <dir> --out <dir> --compare reference candidate
```

Checks that another build of `@slackwater/engine` fits as the installed one does, before a change to the engine's arithmetic, such as its solver, is merged. It runs `fitSamples` on the records of every gauge in the candidate rule's [test results](../results/fit-rule-test.md), read from that test's cache, with each engine, and compares the two against the criteria in [`scripts/fit-equivalence.ts`](../../scripts/fit-equivalence.ts): the same constituents kept, amplitudes within 0.01 mm, phases within 0.01° and scores on the years after within 0.01 mm. The first command fits with the installed engine, the second with the package in `<package>` (a directory holding its `package.json` and `dist/`, such as an unpacked `npm pack`), one gauge a process, and each keeps its results in `<out>/<label>`, fitting again only the gauges another build, cut or `src/fit/` fitted. The third writes [the results](../results/fit-equivalence.md), with each length's timings, fails where either run lacks a gauge or a length the rule test fitted, fitted at another cut, or lost a value the other has, or where the rule test's scored years aren't the five after the cut, and refuses two runs of the same build or a run of more than one build or version of `src/fit/`. Commit them with the change.

### Kartverket

```bash
STILLWELL_STORE=<copy> npm run calibrate:kartverket
```

Fits Kartverket's gauges the way Kartverket analyzes them and compares the constants with the ones its tide API publishes, into the [Kartverket calibration](../results/kartverket-calibration.md) and its JSON. `GAUGES` in [`src/fit/kartverket-report.ts`](../../src/fit/kartverket-report.ts) holds the gauges. It reads a copy of the store as the calibration against NOAA does, with the same checks of the copy: `kartverket/stations.parquet`, `kartverket/inventory.parquet` and each gauge's year files from 1991 on. Kartverket's constants come from its API at each run, and the run stops where a gauge's constants are from another period than the one its gauges were chosen by, or name a constituent the engine's catalog doesn't have at that speed. `--concurrency` and `--report` work as they do there, and a test holds the checked-in Markdown to what its JSON renders to. The JSON records a digest of what is this comparison's alone, byte for byte: the script, the parser and the filter, with the gauges, limits and the fit's lines (`kartverketDigest` in [`src/fit/kartverket-report.ts`](../../src/fit/kartverket-report.ts)). A test fails when it isn't the code's, and the remedy is a rerun, never a digest set by hand. Code shared with the fits isn't in it, and neither is the engine's version: the report names the engine and `METHOD` it ran with, and describes those until it is run again.

## Published files

[`src/store/files.ts`](../../src/store/files.ts) defines every file the store publishes: its path, each column's DuckDB type, whether it can be null, a one-line description, and the sort order, with JSON Schemas for `sources.json` and `errata.json`. The writers in [`src/store/parquet.ts`](../../src/store/parquet.ts) take their columns and types from it, [`test/files.test.ts`](../../test/files.test.ts) writes each file and compares it with its definition, and publish writes it to the store as `datapackage.json`, `sources.schema.json` and `errata.schema.json`, which a merge that changes it does on its own ([Operations](operations.md#ingest-on-r2)). To add or change a column, change its definition there, and the docs that describe it. The site's reference pages render their schema tables from the published `datapackage.json`, so they follow at the site's deploy after that publish. The series files (`levels/`, `predictions/`, `extremes/`, `predicted-extremes/` and `recent/`, each under its source) are copied out of a scratch table in `parquet.ts` (`createTable`, `appendRows`, `copyOut`), and their readers and the `version` hash (`YEAR_STATS`) name its columns too, so a change to one of those columns needs them changed as well. A column older files lack is `optional`, so readers know to use `union_by_name`, and so the site's build accepts the definition before any file has the column. The weekly bucket check runs [`scripts/check-files.ts`](../../scripts/check-files.ts) against the public store, which also compares each source's constituent rows with the counts and digests in its fit rows. You can run it too:

```bash
node scripts/check-files.ts https://stillwell.openwaters.io
```
