# Queensland Government tide gauges (`qld`)

Water levels from the Queensland Government's tide and storm-tide gauges: Maritime Safety Queensland's port gauges and the Coastal Data System's estuary and island sites. The store polls the state's combined [seven-day feed](https://www.data.qld.gov.au/dataset/coastal-data-system-near-real-time-storm-tide-data) and backfills each MSQ gauge from its yearly archive, the "archived interval recordings" in the [Queensland open data portal](https://www.data.qld.gov.au/dataset?q=%22archived+interval+recordings%22).

## Data included

- **Stations:** each site in the feed is `qld/<site>`, the feed's own name for it, such as `qld/mooloolaba` or `qld/bananabank`, with the name the state's tide and storm-tide site pages give it. A site that is an MSQ gauge keeps that ID when the feed stops carrying it. An MSQ gauge the feed has never carried, such as Lizard Island or Port Office Brisbane River, is `qld/<dataset>`, named for its archive, and is inactive; where that name is a feed site's, as Karumba's, MSQ's station number follows it, as in `qld/karumba-071004a`. Each MSQ gauge carries MSQ's station number as `msq_number`.
- **Levels:** every 10 minutes, in meters. The feed sends `-99.000` for a missing value, which the store leaves out. Some sites send it for every time. A feed row with an empty or unreadable level, position or time refuses its site's values until the row leaves the seven-day feed, and other sites read on; a site none of whose rows read fails the station list refresh, which keeps the list it had; an archive row whose time doesn't exist or is listed twice with two values fails that archive year.

## Processing and revisions

- **Times:** both the feed and the archives are in Australian Eastern Standard Time, UTC+10, all year, which the store converts to UTC. The feed's `Seconds` column is the Unix time of `DateTime` read in AEST, and a row where the two disagree refuses its site. Times repeated in an archive with the same value, as a day of Townsville's 2020 file is (erratum `qld-townsville-2020-day-listed-twice`), are read once.
- **Datum:** MSQ's archives refer every reading to Lowest Astronomical Tide, so the sites paired with an MSQ gauge are on `LAT`. A site is paired where its name and position agree with the archive's, and its feed values agree with a harmonic fit to the archive. The environment department gives Queensland Port Datum for every site; at Mooloolaba the feed agrees with MSQ's own LAT values. Elsewhere it needn't: at Thursday Island, Karumba, Weipa and four other sites named for an MSQ gauge, the feed sits 0.1 to 1.5 m from a fit to the gauge's archive, so those sites aren't paired. At a site not paired, nothing ties the feed's datum to LAT, so its levels are on `QPD` and convert to no other datum, and the MSQ gauge's archive is a station of its own.
- **Flags:** neither the feed nor the archives flag values. Feed values are `preliminary`, archive values `good`, and Stillwell's QC applies to both.
- **When values become final:** MSQ publishes each year's archive early in the next year, and a backfill replaces that year's polled values month by month, in UTC. The archives leave out readings they don't count as valid, so a polled value missing from the archive goes with it (question `qld-archive-gaps`). The last 10 hours of a UTC year fall in the next local year, so a backfill leaves December out until the next year's file is out, which keeps a paired site's polled values and leaves the year unfinished for a later backfill. Once the year after that has passed without a file too, the gauge's archive has stopped, and its last December is read as the archive has it. A site paired with no archive keeps its polled values as they are: a backfill returns nothing for it.

## Known limitations

- **Earlier years:** each gauge's archive years before about 2020 are hosted on `www.tmr.qld.gov.au`, which refuses scripted requests, so the store's record of most MSQ gauges starts there; the catalogue's archived copies of those files refuse scripts too. Brisbane Bar's 1996 to 2014 files, on the catalogue's own host, are bare `DDMMYYYYHHMM level` lines with no header to state a datum or time zone, and fail (erratum `qld-brisbane-bar-years-without-header`). Hourly archive files, and files of earlier gauges at the same place under another station number, aren't read. Of a one-minute file, such as Mackay's for 2020, the store keeps the readings at 10-minute marks.
- **Independent checks:** BOM's own gauges at Cape Ferguson and Rosslyn Bay (`bom/995`, `bom/996`) are the only other originator's records of these gauges in the store. A `pair-check` of each against MSQ's archive for 2024 and 2025 found its best lag at 0 minutes, with an RMS difference of 1.9 to 2.3 cm. A `clock-check` of eight paired gauges' 2025 archives against TICON records of BOM's copies found their best lag at 0 minutes, except South Trees, at −10 minutes against Gladstone's record 8 km away. Other records of these gauges, such as BOM's copies of Brisbane Bar, Bundaberg and Townsville, are the same gauges' data passed on, and only show that a clock hasn't changed. The feed has no independent record: its pairs rest on the fit `sites.ts` describes, and the datum of the other sites on the department's word.
- **Archive-only gauges:** they're inactive, so neither the poller nor a backfill of preliminary values reads them; a new year of their archives comes in with a backfill run `--with-inactive`.

## Running ingest

- **Requests:** the feed is one 5 MB file for every site, read once an hour. The catalogue search lists every archive, and each archive year is one file of about 2 MB, or up to 20 MB for a one-minute year. Neither publishes request limits.
- **Backfill:** each archive year the catalogue's own host serves, for every station with an archive, the archive-only ones included:

  ```bash
  node scripts/ingest.ts stations qld
  node scripts/ingest.ts backfill qld all 2020 2027 --with-inactive
  ```

  A year on `www.tmr.qld.gov.au` fails rather than reading as empty, as do Tangalooma's 2020 file (erratum `qld-tangalooma-2020-holds-shorncliffe`) and Brisbane Bar's headerless years.

- **Pairs:** `sites.ts` lists the feed sites paired with MSQ archives, the evidence for each, and the sites the fit left out. A site added there needs its feed week compared with a fit to a year of the archive in its pull request. A paired gauge whose archive comes to hold another station number fails the station list and its backfill until its pair is checked again.
- **Station list:** an archive-only gauge whose newest file can't be read is left out of a refresh, with a warning, and keeps its place in the list as inactive. A new feed site named like an archive-only gauge fails the refresh until `NAMES` in `sites.ts` lists it.
