# Canadian Tides and Water Levels Data Archive

## Data included

- **Stations:** Canadian gauges whose MEDS station number, position, chart datum and digital archive dates were checked against the corresponding GESLA record. Gauges with unresolved GESLA quality warnings are omitted.
- **Datum:** The CSV gives heights in metres relative to chart datum (CD) and timestamps in UTC.
- **Citation:** Cite the original station link and include the actual date the extract was obtained, as requested by [MEDS](https://medsweb.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/index-eng.html).

## Processing and revisions

- **Flags:** The [archive](https://www.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/twl-mne/index-eng.htm) quality-controls hourly observations and adjusts them when the reference datum changes. The hourly CSV carries no per-reading flag. Stillwell reads the source values as good and applies its own quality checks.

## Known limitations

- **Coverage:** The digital inventory lists date ranges by gauge, with gaps between some ranges. The archive can trail the live water-level service by years, and [IWLS](../iwls/README.md) carries the recent record. Nothing refetches the archive after a gauge's first backfill.
- **Independent check:** GESLA's and UHSLC's records of these gauges are copies of the MEDS record, and IWLS serves the same sensors, so none is an independent reference. GESLA's copies hold the same values at every hour of the year checked at each gauge.

## Running ingest

Run `node scripts/ingest.ts stations meds`, then backfill from the Ingest workflow with `chain`, as `backfill meds all 1896 <next year>` ([Running ingest](../../../docs/contributing/ingest.md)). The adapter makes one request per backfill year.

The archive selects dates by the station's local calendar even for a UTC export. Stillwell requests an extra day at each edge and trims to the requested UTC window. Downloads start at least 1.5 seconds apart. The adapter checks the full MEDS download notice before requesting a CSV. Each CSV must identify the expected station, chart datum, UTC and metres before the adapter accepts its observations. A row that exactly repeats the one before it is skipped (erratum `meds-repeated-hours`). Any other repeated or out-of-order time fails the file.

Maintainers can use the [withholding procedure](../../../docs/contributing/sources.md#withheld-stations) to remove affected records if CHS objects. Stop ingest first, cover the affected relay records as well, and check caches, copies and derived files separately from the published Parquet. The MEDS archive presents its own non-commercial terms on the download result.
