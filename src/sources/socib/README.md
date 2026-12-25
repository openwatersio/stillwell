# SOCIB (`socib`)

Sea levels at the tide gauges [SOCIB](https://www.socib.es/) runs in the Balearic Islands, from its Zenodo release [Sea Level Balearic Islands (In situ)](https://doi.org/10.5281/zenodo.19466980) and the monthly files of its public [THREDDS catalog](https://thredds.socib.es/thredds/catalog.html).

## Data included

- **Stations:** each gauge is `socib/<code>`, by the platform code SOCIB's data API gives it. Pollensa's pressure gauge and the radar gauge that replaced it are one station.
- **Levels:** one a minute. The gauges at Sa Rapita, Porto Cristo and Colonia Sant Pere, and Pollensa's first, measure water pressure, corrected for the air's. The others are radar.
- **Release:** Sant Antoni and Sa Rapita come from the release for as long as it holds sound readings, and from the monthly files after that. Up to there the monthly files hold a level at every minute the release does. The other gauges come from the monthly files alone.
- **Times:** UTC, as both kinds of file state: the release counts days from `1950-01-01T00:00:00Z`, and each monthly file gives its coverage at `+00:00`.

## Processing and revisions

- **Datum:** `geoid`, the only name SOCIB gives its reference. It names no geoid model or height system, so the levels convert to no other datum and can't be compared between gauges. SOCIB reports no change of zero. The epochs' offsets are estimates from Puertos del Estado's gauges at Alcúdia and Palma, except Sant Antoni's, which SOCIB's own two versions give. Smaller steps than 3 cm aren't split. The gauges at Ibiza and Formentera aren't used, since the sea there and at Mallorca can stand 5 cm or more apart for months.
- **Clock:** `clock-check` against predictions from TICON's constants for Puertos del Estado's gauges at Alcúdia, Palma, Ibiza and Formentera puts every gauge within about 20 minutes. The nearest of them is in another harbor and the tide is only a few centimeters, so a smaller error wouldn't show. Copernicus Marine's relay carries the same times, but it copies SOCIB, so it confirms nothing.
- **Flags:** SOCIB's checks are automatic. 1 (good) and 2 (probably good) are `good`, 3 (probably bad) is `suspect`, 4 (bad) and 6 (spike) are `bad`, 0 (no check) is `preliminary`, and 9 (missing) is a gap, even where the file holds a level beside it. All three radar gauges' records were searched for levels meters off among ordinary ones, which the errata flag at Andratx and Pollensa. Sant Antoni's has none.
- **Freshness and revisions:** SOCIB updates its files through the day. The store reads them once a month, along with last year's, since SOCIB changes months it has published, mostly within seven months of the year's end. It has also rewritten whole records years later, which only a backfill would bring in. A year's values count as final 12 months after it ends, a figure decided here.

## Known limitations

- **Instrument files:** SOCIB also lists a directory for each instrument, some from a gauge at Son Blanc in Menorca that has no sea level files. They hold raw pressures and no sea level, so they aren't stored.
- **Withdrawn years:** SOCIB's catalog has no files for Andratx's first gauge, or for the early years of Porto Cristo and Colonia Sant Pere. Copernicus Marine relays part of them.

## Running ingest

- **Access:** no account. The THREDDS server's robots.txt allows the catalog and the plain file downloads (`fileServer`) and closes OPeNDAP and the subset services, so the adapter asks only for the first two, a second apart. Zenodo's closes its records API, so the refresh reads the release's versions from DataCite.
- **Data API:** `api.socib.es` answers its station list to anyone and its data only with a registered user's key, which isn't used here.
- **Release:** the two netCDF-4 files are read at the byte offsets of their compressed chunks, which hold only for the file each checksum pins. For a new version, take the offsets again with h5py's `get_chunk_info`, and compare the levels with the monthly files before changing where each takes over.
- **Monthly files:** netCDF-3, about 2 MB a gauge and month, with time an unlimited dimension in the newer ones and a fixed one in the older. A file with other units, a time out of order or outside the month in its name, without its flags or its last records, or for a position over about 200 m away fails its year, and so does a catalog with an entry that gives no path or date. Only a file cut short is asked for again.
- **Overlapping files:** where two deployments' files hold the same minute, the one that runs later in the month stands. The overlaps found hold equal levels, except 99 minutes at Pollensa on 28 September 2022 that differ by a centimeter or so. Files that end together and differ fail the year.
- **List refresh:** a new release version, or a gauge directory that appears or goes, is reported under the refresh's reviews and fails the canary. A listing of either that can't be read is a warning in the refresh and also fails the canary.
- **Schedule:** each monthly list refresh is followed by a backfill of every gauge's unsettled years, silent gauges included, since SOCIB can change their files too.

```bash
npm run ingest -- stations socib
npm run ingest -- backfill socib all 2011 $(($(date -u +%Y) + 1)) --with-inactive
npm run ingest -- compact socib --rebuild-bounds
npm run ingest -- publish
```
