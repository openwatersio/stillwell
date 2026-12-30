# IMGW-PIB (`imgw`)

Water levels at Poland's gauges on the Baltic coast and the Szczecin and Vistula lagoons, run by the Institute of Meteorology and Water Management (IMGW-PIB). Recent levels come from its [hydro API](https://danepubliczne.imgw.pl/apiinfo) and history from the telemetry files in its [Datastore](https://danepubliczne.imgw.pl/pl/datastore).

## Data included

- **Stations:** the gauges whose water (`rzeka`) the API gives as the Baltic, one of its gulfs or one of the two lagoons, as `imgw/<id>` with IMGW's nine-digit ID (`imgw/154180120` for Gdynia). A lagoon gauge has no `kind`. Gauges on the rivers behind them, some of which the sea also reaches, aren't included.
- **Levels:** one every 10 minutes in the archive, in centimeters to a tenth, stored as meters. From May 2015 they are whole centimeters.
- **History:** from 2008 at the long-running gauges, when IMGW approved its telemetry for use. Nowy Świat's two gauges and Dębki start in 2023, and Łebsko and Krynica Morska in 2024. Nowe Batorowo, which the archive's station list calls Nowakowo, has no levels in 2023.

## Processing and revisions

- **Times:** UTC. The archive's description says so, with no change for summer time, and the API's newest stamps match UTC. Świnoujście's levels fit PEGELONLINE's Koserow, 24 km away on Germany's coast, within 30 minutes in every winter since 2008. That rules out Polish local time there, an hour ahead of UTC in winter. The other gauges have no independent record nearby. Each keeps the same lag to its neighbors in winter and summer, apart from Osłonka (erratum `imgw-oslonka-lag`), so none follows summer time alone. These gauges have almost no tide, so the comparisons rest on weather and can't show an error of a few minutes.
- **Datum:** `ZERO`, each gauge's own zero, about 5 m below mean sea level. IMGW publishes the zero's height without saying what it is measured from, so levels convert to no other datum. The station's `gauge_zero_m` holds that height as published. Łebsko has none, so a move of its zero would go unseen. A change in a gauge's published height opens a datum epoch. So would a change of IMGW's height system, at every gauge at once, although no zero had moved. A refresh stops for approval before it opens that many.
- **Accuracy:** no independent record of these gauges' heights exists in the store. Copernicus Marine relays Ustka and Władysławowo, and its values are IMGW's own with the published height added. Neighboring gauges drift against each other by a few centimeters over the years, with no change in the published heights.
- **Flags:** every level is `preliminary`. IMGW checks the archive's levels in a first pass, automatic and manual, calls them operational, and sends no quality code with them. The API's may be unchecked.
- **When values count as final:** IMGW marks no level final and states no revision window. It has issued some months' files again years later. A harmonic fit reads a year once it ended 12 months ago (`settles_after_months`), a figure decided here, neither measured nor stated by IMGW. The monthly run reads a year again until then.
- **Freshness:** the API brings one new level about every half hour, about 15 minutes after it was measured. The two levels between come with the archive's file for the month, in the middle of the next month. The store adds that file one to two months after the month ends.

## Known limitations

- **Frozen levels:** the lagoon gauges sometimes repeat one level for days, mostly under ice. The store's quality checks flag those levels `suspect`.
- **Harbor waves:** Łeba's and Władysławowo's levels often jump by 10 to 30 cm within 10 minutes in rough weather, so a single level there can be far from the mean.

## Running ingest

- **Limits:** IMGW publishes none. The API's answer for every station is about 550 KB, and a month's archive about 15 MB for all of Poland. Archive requests start at least two seconds apart.
- **API:** `https://danepubliczne.imgw.pl/api/data/hydro` gives each station's latest level only (`stan_wody`, in centimeters, at `stan_wody_data_pomiaru`). One request serves a poll of every gauge. A gauge whose published zero has moved gets no live levels until a list refresh whose reply gives the gauge's whole entry. One whose zero is missing gets none until the API gives it again. The archive fills in those levels later.
- **Station list:** a gauge the reply leaves out, or gives with no position, no zero where the list has one, or a value that can't be read, keeps its stored entry with a warning. That refresh doesn't count as seeing its zero, so if the zero has moved by the next reply, the old epoch ends at the last refresh that did see it. With no stored list, any such gauge fails the refresh, and so does any gauge with no zero except Łebsko.
- **Archive:** `https://danepubliczne.imgw.pl/pl/datastore/getfiledown/Arch/Telemetria/Hydro/<year>/Hydro_<year>-<month>.zip`, where `B00020S_<year>_<month>.csv` holds the water levels: station, parameter, UTC time and centimeters. `opis_1.1.txt` in the Datastore's `/Arch/Telemetria/Hydro` folder describes it. Files to May 2024 end each row with a semicolon, and the early ones use a decimal comma. 999 marks a missing or wrong level. Any row that can't be read fails the month, whichever gauge it's for, and so do a gauge's rows that aren't together. A file is taken as cut short, and fails, where its last row has no line end, it has no row from the month's last day, or it ends with a gauge the store takes, since every whole file ends with one it leaves out. A file cut between gauges in some other way lacks whole gauges, and a backfill keeps the stored month of those. The zip's checksum catches a damaged download.
- **Missing months:** the archive answers for a month it doesn't have with a 200 and a page titled "404 Not Found". That is taken as unpublished for two months after the month ends, and as an error later.
- **Memory:** a backfill reads each month's file once and holds the levels of every gauge the store takes, so ask for `all` rather than one station at a time. The whole backfill peaks at about 2.7 GB of memory.
- **New gauges:** to take another one, add its ID to `GAUGES` in [`index.ts`](index.ts) where the API gives its `rzeka` as the Baltic, a gulf or a lagoon, then backfill it.

### Backfill

From nothing, about 3.4 GB in 227 files:

```bash
node scripts/ingest.ts stations imgw
node scripts/ingest.ts backfill imgw all 2008 2028 --with-inactive
node scripts/ingest.ts compact imgw --rebuild-bounds
node scripts/ingest.ts publish
```

### Scheduled runs

The poller reads the API. Monthly refreshes the list on the 2nd and then reads again, for every gauge, from January of last year to the start of last month, which also fills in the levels the API skipped. January's and February's runs start a year earlier. It reads stopped gauges too, whose last months IMGW can still issue again. A month IMGW issues again after that needs a backfill by hand with `--refetch`. The local cache keeps a month that ended over a year ago, so set `STILLWELL_CACHE` to an empty directory for that run. The workflows keep no cache.
