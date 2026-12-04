# IMAS Tasmania Tide Monitoring Project

The [Tasmania Tide Monitoring Project](https://doi.org/10.25959/GEFX-FV62) archive holds measured water levels from temporary gauges in the Derwent and Huon estuaries, Georges Bay, and Macquarie Harbour. The records span November 2020 to November 2022. The files' site IDs identify the deployments.

## Data included

- **Levels:** The archive's `WL_AHD` column is observed stage in metres, reduced from pressure. The archive also contains separate predicted and residual columns.

## Processing and revisions

- **Datum:** AHD-TAS83, documented in §2.3.8 of the [technical report](https://data.imas.utas.edu.au/attachments/f41b5349-1251-4f89-aaf3-46e12d692f1e/Tas_Tide_Monitoring_Project_30Jun2023.pdf). Table 4 lists the surveyed marks, including the St Helens mark absent from its CSV. At Burns Bay, the project surveyed both deployments and reduced them to the same reference.
- **Clock:** Six-minute samples in fixed Australian Eastern Standard Time (UTC+10), including summer, as documented in §§2.2.5 and 2.3.8. Geilston Bay and Tinderbox align at zero lag with the independent [Bureau of Meteorology Hobart series in GESLA](https://uhslc.soest.hawaii.edu/erddap/tabledap/global_hourly_gesla.html) in January 2021. The archive and WFS agree at Old Beach.
- **Flags:** The source publishes no per-value flags. `NaN` marks a gap. Stillwell applies its own quality checks to the finite values. This is a fixed release, so there is no preliminary-to-final revision window.

## Known limitations

- **Survey:** The technical report cautions that survey discrepancies affect comparisons between stations, especially at Tinderbox, the Huon Estuary, and Macquarie Harbour.
- **Macquarie Heads:** Four archived values on 28 July 2021 exceed the 1.207 m maximum in Table 15, with a peak of 1.287 m. Stillwell retains the levels and flags the interval from 03:54 UTC to before 07:12 UTC as suspect pending clarification from IMAS.
- **Overlap:** The nearest GESLA gauges are separate deployments. The [Tasmania NRE station inventory](https://nre.tas.gov.au/Documents/NRE%20RTI%20017%20-%202025-26.pdf#page=58) lists a separate gauge at Macquarie Heads. Overlapping observations from that gauge were unavailable for comparison.

## Running ingest

The adapter reuses one checksummed archive per process. Network failures can be retried. A changed archive, missing column, malformed timestamp, or malformed observed level fails the fetch. The canary reads one day from Old Beach in that release.

```sh
npm run ingest -- stations imas-tasmania
npm run ingest -- backfill imas-tasmania all 2020 2023 --with-inactive
npm run ingest -- compact imas-tasmania --rebuild-bounds
npm run ingest -- publish
```
