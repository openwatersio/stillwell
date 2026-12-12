# Environment and Climate Change Canada

## Data included

The adapter collects observed river and lake stages in metres from [MSC Datamart’s hourly provincial snapshots](https://eccc-msc.github.io/open-data/msc-data/obs_hydrometric/readme_hydrometric-datamart_en/). The [MSC GeoMet station catalog](https://api.weather.gc.ca/collections/hydrometric-stations) supplies station metadata and the declared vertical reference. Datamart timestamps carry the station’s standard-time offset and the adapter stores the corresponding UTC instants. ECCC’s assumed datum is the gauge’s local zero, stored as `GAGE`. International Great Lakes Datum (1985) is `IGLD`.

## Processing and revisions

- **Flags:** Datamart code 4 is approved. Other codes are preliminary, including codes the format guide does not define. Datamart reserves its Grade and Symbol columns for future use. An omitted snapshot reading leaves the stored value in place. A malformed timestamp or level fails the affected station. A malformed CSV record fails the province.
- **When values count as final:** Stillwell treats a year as settled for fitting one month after it ends. This is a Stillwell decision based on the hourly feed retaining only the preceding two complete days and the current partial day. The [live poll](../../../docs/contributing/poller.md) fills gaps from each available snapshot and accepts revisions in the last 12 hours. Readings no longer in the snapshot after an outage can be missing from the stored series.

## Known limitations

Datamart coverage starts when polling begins. Selected gauges also have linked [Wateroffice histories](../eccc-wateroffice/README.md). The bulk Unit Value Data archive is outside this ingest. The [Water Survey of Canada stage correction manual](https://publications.gc.ca/collections/collection_2022/eccc/En37-557-2022-eng.pdf#page=26) documents dated adjustments to the operating datum. The current station catalog gives the latest declared reference. A new station requires a declared datum, and each poll checks the current GeoMet label and pauses if it is missing or differs from the stored datum. If GeoMet is unavailable, collection pauses and keeps what the store already has. Datamart does not carry a datum field, so a change to a local zero under the same label can go undetected. Gauge-local stages retain their own zero.

Alliston’s Datamart stages and UTC timestamps agree with Wateroffice. Emerson’s stages follow the trend at the independently operated USGS gauge at Pembina. The gauges have different local zeros. These comparisons leave absolute datum and tidal-clock agreement unverified.

## Running ingest

For a local check, run `node scripts/ingest.ts stations eccc` with a disposable `STILLWELL_STORE`. The hourly poller collects Datamart readings and daily compaction folds them into year files. The Monthly station refresh updates the list.
