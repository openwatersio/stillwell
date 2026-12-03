# BODC (`bodc`)

Quality-controlled sea levels every 15 minutes from the UK National Tide Gauge Network, which the Environment Agency owns and BODC processes as part of the National Tidal and Sea Level Facility. They come from BODC's [ERDDAP](https://erddap.bodc.ac.uk/erddap/index.html), a dataset per gauge titled "Processed values of sea level from tide gauge station …".

## Data included

- **Stations:** each gauge is `bodc/<code>`, with BODC's port code, which starts its dataset's ID, such as `LER_ukcff_4109_001`. Names come from the dataset's title. Avonmouth, Felixstowe, Moray Firth and Port Ellen, which the network has had, have no dataset and aren't listed. Every gauge is listed active, since BODC's months arrive late rather than because a gauge stopped.
- **Levels:** meters, from the channel that holds BODC's processed series. Each dataset holds every sensor's channel, up to 13, all labeled "unspecified datum", and marks none as the processed one (erratum `bodc-erddap-channels`). [Channels](#channels) says how it's chosen.

### Channels

Each gauge reads the channel that matches GESLA's copy of BODC's processed files within 1.5 mm, month by month. Where that copy says nothing, because it ends on 30 April 2026 or ERDDAP lacked the months it holds, the channel is the one BODC's site history of the gauge, linked from its dataset, names. Where neither names another, the channel before is read on. Both of Hinkley Point's histories and the copy are thin: its radar is also read in 2023 and 2024, which neither holds as processed, since no other channel has values then and it sits on the zero of CMEMS's record of the gauge. `ASLVBG02` is the channel at 26 of the 42 gauges throughout. The rest are in `CHANNELS` in [`index.ts`](index.ts):

| Gauge                                                                                          | Channels read                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Barmouth, Bournemouth, Cromer, Fishguard, Harwich, Immingham, Kinlochbervie, Newport, Portbury | `ASLVBG02`, then the radar, `ASLVRADR`, from September 2025                                                                               |
| Holyhead, Sheerness, Tobermory, Weymouth                                                       | `ASLVBG02`, then `ASLVBG01` from September 2025                                                                                           |
| Ullapool                                                                                       | `ASLVBG02`, then `ASLVRADR` from May 2026                                                                                                 |
| Leith                                                                                          | `ASLVBG01`, then `ASLVBG02` from September 2025                                                                                           |
| Hinkley Point                                                                                  | `ASLVTD01` in April 2022 and January to June 2025, `ASLVRADR` in 2023, 2024 and from July 2025; the two never both hold values in a month |

A change of channel opens no datum epoch. Every channel the store reads is BODC's chart datum series, and where two sensors' readings are compared before a move they differ by amounts that vary with the level and from month to month rather than by a moved zero: Harwich's bubbler less its radar is about 6 cm at 1 m above chart datum and nothing at 4 m, Kinlochbervie's is a median -5.5 cm, Cromer's +2.6 cm, and Holyhead's and Leith's two channels agree within a median 2 mm. No single offset would convert one to the other.

No other originator records these gauges: the EA owns the network, and CMEMS carries its readings. The checks of the channels read are GESLA's copy of BODC's own files and the EA's readings, whose clock they share, and for Holyhead a neighbor's tide (errata `ea-holyhead-2026-january` and `bodc-holyhead-2026-january-18`).

## Processing and revisions

- **Times:** UTC, rounded to the minute (erratum `bodc-erddap-times`). At 15 gauges, BODC's values and the EA's readings of the same gauges fall on the same quarter hours a constant apart, so neither clock is shifted against the other.
- **Datum:** `CD`, Admiralty Chart Datum, the datum of BODC's processed files. `datums.AOD` is chart datum's height relative to ordnance datum, from [NTSLF's table](https://ntslf.org/tides/datum): Ordnance Datum Newlyn in Great Britain, the local ordnance datum at Lerwick, Stornoway, St Mary's, Port Erin and St Helier, and Belfast's in Northern Ireland, as the EA's mAOD readings use. Where the EA publishes the sensor BODC's processed series reads, the EA's readings less BODC's equal the table to the centimeter, but for Cromer from April 2026 ([Known limitations](#known-limitations)). At Lerwick, Portrush and Ullapool the two don't hold one constant apart. Harwich and Portbury aren't in the table and have no offset. Ullapool's zero moved with no change of datum marked, so its record is split into datum epochs, as is CMEMS's copy (errata `bodc-ullapool-2017-zero` and `cmems-ullapool-2017-zero`). Millport reads about 9.5 cm high against its earlier record from September 2023 (erratum `bodc-millport-2023-zero`).
- **Flags:** each value's qualifier, quoted as `''` or `'M'`. Blank is `good`, `M` (improbable) `suspect` and `T` (interpolated) `interpolated`. `N` (null) and missing values are dropped. Any other letter is `suspect`. An `M` value within a millimeter of 0 is `bad`, in both `flag` and `source_flag`: BODC writes 0 or −0.001 m every quarter hour where a gauge has no reading, as at Bournemouth to August 2025, Fishguard from 2023 to August 2025 and through Portbury's record but for 6 to 11 March 2024. A few readings that close to 0 and flagged `M`, such as the low waters of Aberdeen's faulty sensor in March 2025 (erratum `cmems-aberdeen-2025-low-readings`), are `bad` too. BODC marks whole months improbable at times, such as Lerwick's from November 2025 to February 2026, and nearly every value at Bangor, Mumbles and Portbury, and most at Barmouth, Bournemouth and Fishguard before September 2025.
- **Freshness:** BODC publishes each month weeks to months after it ends, and adds months, fills gaps and changes flags later still, so no station is polled hourly. Each month the store reads every station's last three calendar years again.

## Known limitations

- **Archive coverage:** ERDDAP holds less than BODC's processed files (erratum `bodc-erddap-gaps`).
- **Radar outside the processed series:** ERDDAP's radar channel has readings, many flagged good, at Bournemouth and Fishguard from 2023 to August 2025, and in months of 2023 to 2025 at Barmouth and Immingham, where BODC's processed files hold placeholders or nothing. The store doesn't read them: some at Immingham in April and June 2024 are meters off.
- **Channel moves:** nothing in a dataset says which channel is processed. The weekly canary (`bodc-channels`, [`history.ts`](history.ts)) fails when a gauge's site history has no table of channels, has a row whose period isn't a year or that names no channel (an early year's "N/A" passes, never the latest's), or names other channels for its latest year than the ones read, so a move to a channel the year didn't have is found once BODC writes it there, and the months read before then need a refetch. The canary doesn't read the months, so a move back to a channel already read that year, or another month for a move, isn't found until a later year's row shows it.
- **Offsets against the EA from April 2026:** BODC's processed levels less the EA's readings were compared at the 36 gauges where the two hold one constant apart both in November 2025 to February 2026 and from April 2026. At 34 the constant is the same to the millimeter. At two it changes on 31 March 2026:

  | Gauge                 | BODC less EA through 31 March | From April | Change dated                                     |
  | --------------------- | ----------------------------- | ---------- | ------------------------------------------------ |
  | Cromer (`ea/E71239`)  | 2.750 m                       | 2.800 m    | between 09:00 and 09:15 UTC on 31 March          |
  | Harwich (`ea/E71439`) | 2.020 m                       | 2.010 m    | after 09:30 UTC on 31 March, by 08:00 on 8 April |

  Which side moved can't be told. Cromer less Lowestoft, in the EA's readings, falls about 6 cm at the change, where BODC's processed Cromer less the EA's Lowestoft doesn't, though April to September less November to March stayed within 2 cm in BODC's Cromer less Lowestoft in 2009 to 2017. Against Immingham and Whitby it is BODC's Cromer that rises about 7 cm and the EA's that holds, with a looser seasonal record. A step fitted to either series at 09:15 is within the noise of the tide. Neither series has a datum epoch there (question `bodc-april-2026-offsets`).

## Running ingest

- **Limits:** ERDDAP publishes none. Requests start at least a second apart, one per calendar year and processed channel; a year of one gauge is about 35,000 rows. A query with no matching rows answers 404 with "Your query produced no matching results" in the body, read as no values; any other 404 fails. Nothing is cached, since BODC adds months to a year, and may fill its gaps, late.
- **Datasets:** since the number after the port code isn't documented, each fetch looks the dataset up by code from one `allDatasets` query of every dataset whose ID has `_ukcff_`, once a run. The refresh reports GESLA's links to the four gauges with no dataset as dropped.

### Backfill

From nothing, through the Ingest workflow, the finished years first, then the current year on its own, since end years are exclusive and a year still under way is fetched whole on every run:

```bash
node scripts/ingest.ts backfill bodc all 2022 2026
```

```bash
node scripts/ingest.ts backfill bodc all 2026 2027
```

That's 42 gauges at up to five years each, about 230 requests, a few minutes.

### Scheduled runs

The Monthly workflow refreshes the list on the 2nd with every other source's. Compact daily skips the source until its list is in the store. BODC isn't hourly, so nothing else brings its new months: Monthly's refetch on the 9th reads every station's last three years again with `--refetch` (`backfill bodc all <two years ago> <next year> --refetch`), finished years included, so months that arrive up to two years late, filled gaps and changed flags all reach the store. `finalizes` is what puts BODC in the refetch. That's about 142 requests a month, one per gauge, year and processed channel.
