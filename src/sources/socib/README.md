# SOCIB (`socib`)

Sea levels at the tide gauges [SOCIB](https://www.socib.es/) runs in the Balearic Islands, from its Zenodo release [Sea Level Balearic Islands (In situ)](https://doi.org/10.5281/zenodo.19466980) and the monthly files of its public [THREDDS catalog](https://thredds.socib.es/thredds/catalog.html).

## Data included

- **Stations:** each gauge is `socib/<code>`, by the platform code SOCIB's data API gives it. Pollensa's pressure gauge and the radar gauge that replaced it are one station.
- **Levels:** one a minute. The gauges at Sa Rapita, Porto Cristo and Colonia Sant Pere, and Pollensa's first, measure water pressure, corrected for the air's. The others are radar.
- **Release:** Sant Antoni and Sa Rapita come from the release for as long as it holds sound readings, and from the monthly files after that. The other gauges come from the monthly files alone.
- **Times:** UTC.

## Processing and revisions

- **Datum:** `geoid`, the only name SOCIB gives its reference. It names no geoid model or height system, so the levels convert to no other datum and can't be compared between gauges. SOCIB reports no change of zero. The epochs' offsets are estimates from Puertos del Estado's gauges at Alcúdia and Palma, except Sant Antoni's, which SOCIB's own two versions give. Smaller steps than 3 cm aren't split.
- **Clock:** the times agree with Copernicus Marine's relay of the same gauges, and with predictions for Puertos del Estado's gauges to about 20 minutes. The tide is only a few centimeters, so a smaller error wouldn't show.
- **Flags:** SOCIB's checks are automatic. 1 (good) and 2 (probably good) are `good`, 3 (probably bad) is `suspect`, 4 (bad) and 6 (spike) are `bad`, 0 (no check) is `preliminary`, and 9 (missing) is a gap, even where the file holds a level beside it.
- **Freshness and revisions:** SOCIB updates its files through the day. The store reads them once a month, along with last year's, since SOCIB changes months it has published, mostly within seven months of the year's end. It has also rewritten whole records years later, which only a backfill would bring in. A year's values count as final 12 months after it ends, a figure decided here.

## Known limitations

- **Withdrawn years:** SOCIB's catalog has no files for Andratx's first gauge, or for the early years of Porto Cristo and Colonia Sant Pere. Copernicus Marine relays part of them.
- **Silent gauges:** Pollensa's monthly files have stopped, though SOCIB's data API lists the gauge as current. Sa Rapita's newest hold only missing minutes, and so did most of Colonia Sant Pere's before it stopped.

## Running ingest

- **Access:** no account. The THREDDS server's robots.txt allows the catalog and the plain file downloads (`fileServer`) and closes OPeNDAP and the subset services, so the adapter asks only for the first two, a second apart. Zenodo's closes its records API, so the refresh reads the release's versions from DataCite.
- **Data API:** `api.socib.es` answers its station list to anyone and its data only with a registered user's key, which isn't used here.
- **Release:** the two netCDF-4 files are read at the byte offsets of their compressed chunks, which hold only for the file each checksum pins. For a new version, take the offsets again with h5py's `get_chunk_info`, and compare the levels with the monthly files before changing where each takes over.
- **Monthly files:** netCDF-3, about 2 MB a gauge and month, with time an unlimited dimension in the newer ones and a fixed one in the older. A file with other units, without its flags or its last records, or for a position over about 200 m away fails its year.
- **List refresh:** a new release version, or a gauge directory that appears or goes, is reported under the refresh's reviews and fails the canary.
- **Schedule:** each monthly list refresh is followed by a backfill of the active gauges' unsettled years.

```bash
npm run ingest -- stations socib
npm run ingest -- backfill socib all 2011 2027 --with-inactive
npm run ingest -- compact socib --rebuild-bounds
npm run ingest -- publish
```
