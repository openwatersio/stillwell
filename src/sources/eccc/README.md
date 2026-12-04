# Environment and Climate Change Canada

## Data included

The adapter reads observed river and lake stages in metres. The [MSC GeoMet station catalog](https://api.weather.gc.ca/collections/hydrometric-stations) supplies the station identifier, location, reporting status and declared datum. A new station needs a declared datum before the store can add it. If the catalog stops declaring a datum for an existing station, the station's history stays in place and fetches pause. ECCC’s assumed datum is the gauge’s local zero, stored as `GAGE`. International Great Lakes Datum (1985) is `IGLD`.

The [corrected Unit Value Data archive](https://collaboration.cmc.ec.gc.ca/cmc/hydrometrics/www/UnitValueData/) supplies historical instantaneous stages with a UTC column in each file. The [Wateroffice web service](https://wateroffice.ec.gc.ca/services/index_e.html) supplies recent history through parameter `46`, with UTC request times and up to 18 months of data. The adapter splits Wateroffice requests into at most 31 days. [Datamart’s hourly provincial CSV](https://eccc-msc.github.io/open-data/msc-data/obs_hydrometric/readme_hydrometric-datamart_en/) supplies the live snapshot. Its timestamps carry the station’s standard-time offset.

## Processing and revisions

- **Flags:** The archive’s [grading guide](https://collaboration.cmc.ec.gc.ca/cmc/hydrometrics/www/UnitValueData/UnitValueData_Disclaimer.pdf) identifies unusable grades and grades for ice, estimates, partial days and dry periods. The adapter maps those to `bad` and `suspect`, respectively, and retains those flags when an overlapping history response has a less restrictive flag. Among in-range readings at the same timestamp, an approved level takes precedence and either feed can contribute an adverse grade. An out-of-range level contributes neither approval nor grade to an in-range reading. Other historical readings are `good` when approved and `preliminary` when provisional or when the grade is unrecognized. Datamart code 4 is approved. Other codes remain preliminary, including codes the format guide does not define. Datamart reserves its Grade and Symbol columns for future use. An absent snapshot reading leaves the stored live value in place. Invalid CSV records or invalid numeric values count as fetch errors.

## Known limitations

The [Datamart licence](https://eccc-msc.github.io/open-data/licence/readme_en/) permits commercial use and redistribution with attribution. [Wateroffice’s disclaimer](https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=01BD009) permits copying with credit and reserves raw-data resale. The archive’s disclaimer describes quality and coverage. Redistribution terms for the separate bulk archive remain unconfirmed, so the adapter is excluded from public scheduling.

The series do not identify the vertical reference at each observation. The [Water Survey of Canada stage correction manual](https://publications.gc.ca/collections/collection_2022/eccc/En37-557-2022-eng.pdf#page=26) applies datum adjustments to stage data from their effective date and records them in HYDEX station descriptions and annual publication remarks. The current catalog alone cannot establish historical datum continuity or catch a reference change between catalog refreshes. Gauge-local stages retain their own zero, and there are no verified links to other feeds. HYDAT daily and monthly means are separate products.

The archive and Wateroffice agree at matching UTC times for the sampled Alliston readings. The nearby Baxter gauge followed the same trend on its own gauge zero. Independent datum and clock checks for IGLD, geodetic and tidal-river stations are pending.

## Running ingest

Use a disposable local store for validation while archive terms and datum coverage are open. With `STILLWELL_RESTRICTED_STORE` set to that local store, run `node scripts/ingest.ts stations eccc`, then `node scripts/ingest.ts backfill eccc 02ED101 2011 2012 --concurrency 1`. The archive reader holds one decompressed station file in memory and may redownload it when stations are interleaved, so use one backfill worker for local tests.
