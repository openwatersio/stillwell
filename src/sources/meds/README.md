# Canadian Tides and Water Levels Data Archive

## Data included

- **Stations:** Canadian gauges whose MEDS station number, position, chart datum and digital archive dates were checked against the corresponding GESLA record. Gauges with unresolved GESLA quality warnings are omitted.
- **Datum:** The CSV gives heights in metres relative to chart datum (CD) and timestamps in UTC.
- **Citation:** Cite the original station link and include the actual date the extract was obtained, as requested by [MEDS](https://medsweb.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/index-eng.html).

## Processing and revisions

- **Flags:** The [archive](https://www.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/twl-mne/index-eng.htm) quality-controls hourly observations and adjusts them when the reference datum changes. The hourly CSV carries no per-reading flag. Stillwell reads the source values as good and applies its own quality checks.
- **When values count as final:** MEDS states no revision window. The archive adds a gauge's observations a calendar year at a time, at most active gauges a year or two after the year ends; Halifax's inventory ends in 2014. A harmonic fit reads a year once it ended 24 months ago (`settles_after_months`), a figure decided here from that lag. The Monthly run reads active gauges' years again until then, and an active gauge whose inventory ends earlier from its last listed year. A revision MEDS makes to a year the Monthly run no longer reads reaches the store only through a backfill run by hand. Observations it adds inside a gap the inventory lists come with a backfill of a year a listed range also reaches; a gap of whole years needs the gauge's `coverage` in `catalog.json` to include them first.

## Known limitations

- **Coverage:** The digital inventory lists date ranges by gauge, with gaps between some ranges. [IWLS](../iwls/README.md) carries the recent record of the same gauges.
- **Independent check:** GESLA's and UHSLC's records of these gauges are copies of the MEDS record, and IWLS serves the same sensors, so none is an independent reference. GESLA's copies hold the same levels as MEDS at every hour of one year checked at each gauge.

## Running ingest

The archive's first backfill runs as a migration. To read years again that the store already holds, run `backfill meds <gauges or all> <first year> <next year> --refetch` from the Ingest workflow, without `chain`, which refuses `--refetch`, and in pieces that fit one run ([Running ingest](../../../docs/contributing/ingest.md)). Without `--with-inactive`, `all` reads only the active gauges.

Each year a gauge's inventory covers takes two requests, the form and its CSV, at least 1.5 seconds apart. A year inside a gap in the inventory takes none; a year after an active gauge's last listed day takes the form request, and the CSV request too when MEDS has data for it. The archive selects dates by the station's local calendar even for a UTC export. Stillwell requests an extra day at each edge and trims to the requested UTC window. The adapter checks the full MEDS download notice before requesting a CSV. Each CSV must identify the expected station, chart datum, UTC and metres, once each, and be as long as the size its download link gives, before the adapter accepts its observations. On the stations and days of erratum `meds-repeated-hours`, a row that exactly repeats the one before it is skipped. Any other repeated or out-of-order time fails the file.

Maintainers can use the [withholding procedure](../../../docs/contributing/sources.md#withheld-stations) to remove affected records if CHS objects. Stop ingest first, cover the affected relay records as well, and check caches, copies and derived files separately from the published Parquet. The MEDS archive presents its own non-commercial terms on the download result.
