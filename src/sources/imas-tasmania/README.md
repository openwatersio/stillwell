# IMAS Tasmania Tide Monitoring Project

The [Tasmania Tide Monitoring Project](https://doi.org/10.25959/GEFX-FV62) archive holds measured water levels from temporary gauges in the Derwent and Huon estuaries, Georges Bay, and Macquarie Harbour. The records span November 2020 to November 2022. The files' site IDs identify the deployments.

## Data included

- **Levels:** The archive's `WL_AHD` column is observed stage in metres, reduced from pressure. The archive also contains separate predicted and residual columns.

## Processing and revisions

- **Datum:** AHD-TAS83, documented in §2.3.8 of the [technical report](https://data.imas.utas.edu.au/attachments/f41b5349-1251-4f89-aaf3-46e12d692f1e/Tas_Tide_Monitoring_Project_30Jun2023.pdf). IMAS surveyed both Burns Bay deployments and reduced them to the same reference. The report cautions about survey uncertainty at Tinderbox, in the Huon Estuary, and in Macquarie Harbour. No independent observations at the same gauges tied to AHD-TAS83 were available to check the archive's datum.
- **Clock:** The report specifies six-minute samples in fixed Australian Eastern Standard Time (UTC+10), including summer. Geilston Bay and Tinderbox align within ten minutes in summer and winter with the [TICON-4 Hobart prediction](https://github.com/openwatersio/slackwater-database/blob/main/data/ticon/hobart-61220-aus-bom.json). Other Derwent and Huon gauges differ from Hobart in tidal phase. Comparisons with Spring Bay show varying lags across Georges Bay, and Burnie correlates poorly with Macquarie Harbour. These regional comparisons leave the absolute clocks of those gauges unresolved. The IMAS archive and WFS agree at Old Beach.
- **Flags:** The source publishes no per-value flags. `NaN` marks a gap. Stillwell applies its own quality checks to the finite values. This is a fixed release, so there is no preliminary-to-final revision window.

## Known limitations

- **Macquarie Heads:** The [Tasmania NRE station inventory](https://nre.tas.gov.au/Documents/NRE%20RTI%20017%20-%202025-26.pdf#page=58) lists a separate gauge at Macquarie Heads. Its overlapping observations could help resolve the peak in erratum `imas-tasmania-macquarie-heads-peak`. No public series from that gauge was located.

## Running ingest

The adapter reuses one checksummed archive per process. Failed downloads can be retried. A changed archive, unexpected entry name, malformed row, or break in the six-minute grid fails ingestion. Each reported endpoint must match the corresponding first or last row. Missing observations remain as `NaN` slots. A final line terminator is allowed. Blank rows fail the file. The canary reads one day from Old Beach in that release.

```sh
npm run ingest -- stations imas-tasmania
npm run ingest -- backfill imas-tasmania all 2020 2023 --with-inactive
npm run ingest -- compact imas-tasmania --rebuild-bounds
npm run ingest -- analyze imas-tasmania --requalify
npm run ingest -- publish
```
