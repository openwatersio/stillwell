# Queensland Government tide gauges (`qld`)

Water levels from the Queensland Government's tide and storm-tide gauges: Maritime Safety Queensland's port gauges and the Coastal Data System's estuary and island sites. The store polls the state's combined [seven-day feed](https://www.data.qld.gov.au/dataset/coastal-data-system-near-real-time-storm-tide-data) and backfills each MSQ gauge from its yearly archive, the "archived interval recordings" in the [Queensland open data portal](https://www.data.qld.gov.au/dataset?q=%22archived+interval+recordings%22).

## Data included

- **Stations:** each site in the feed is `qld/<site>`, the feed's own name for it, such as `qld/mooloolaba` or `qld/bananabank`, with the name the state's tide and storm-tide site pages give it. A site that is an MSQ gauge keeps that ID when the feed stops carrying it. An MSQ gauge the feed has never carried, such as Lizard Island or Port Office Brisbane River, is `qld/<dataset>`, named for its archive, and is inactive. Each MSQ gauge carries MSQ's station number as `msq_number`.
- **Levels:** every 10 minutes, in meters. The feed sends `-99.000` for a missing value, which the store leaves out. Some sites send it for every time.

## Processing and revisions

- **Times:** both the feed and the archives are in Australian Eastern Standard Time, UTC+10, all year, which the store converts to UTC. The feed's `Seconds` column counts local time, so the store reads `DateTime`.
- **Datum:** MSQ's archives refer every reading to Lowest Astronomical Tide, so the sites paired with an MSQ gauge are on `LAT`. A site is paired where its name and position agree with the archive's, and its feed values agree with a harmonic fit to the archive. The environment department gives Queensland Port Datum for every site; at Mooloolaba the feed agrees with MSQ's own LAT values. At a site MSQ doesn't archive, nothing ties that datum to LAT, so its levels are on `QPD` and convert to no other datum.
- **Flags:** neither the feed nor the archives flag values. Feed values are `preliminary`, archive values `good`, and Stillwell's QC applies to both.
- **When values become final:** MSQ publishes each year's archive early in the next year, and it replaces that year's polled values month by month. The archives leave out readings they don't count as valid, so a polled value missing from the archive goes with it. A site MSQ doesn't archive keeps its polled values as they are.

## Known limitations

- **Earlier years:** each gauge's archive years before about 2020 are hosted on `www.tmr.qld.gov.au`, which refuses scripted requests, so the store's record of most MSQ gauges starts there. Hourly archive files, and files of earlier gauges at the same place under another station number, aren't read.
- **Independent checks:** the BOM gauges at Cape Ferguson, Rosslyn Bay and Thursday Island are the only other originator's records of these gauges in the store.

## Running ingest

- **Requests:** the feed is one 5 MB file for every site, read once an hour. The catalogue search lists every archive, and each archive year is one file of up to 2 MB. Neither publishes request limits.
- **Pairs:** `sites.ts` lists the feed sites paired with MSQ archives and the evidence for each. A site added there needs its feed values compared with a fit to the archive in its pull request.
