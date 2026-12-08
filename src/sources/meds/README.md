# Canadian Tides and Water Levels Data Archive

## Data included

- **Stations:** The checked-in sample covers 24 gauges. It contains historical hourly observations from Canadian gauges whose MEDS station number, position, chart datum and digital archive dates were checked against the corresponding GESLA record.
- **Datum:** The CSV gives heights in metres relative to chart datum (CD) and timestamps in UTC.
- **Citation:** Cite the original station link and include the actual date the extract was obtained, as requested by [MEDS](https://medsweb.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/index-eng.html).

## Processing and revisions

- **Flags:** The [archive](https://www.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/twl-mne/index-eng.htm) quality-controls hourly observations and adjusts them when the reference datum changes. The hourly CSV carries no per-reading flag. Stillwell reads the source values as good and applies its own quality checks.

## Known limitations

- **Coverage:** The digital inventory lists date ranges by gauge, with gaps between some ranges. The archive can trail the live water-level service by years. The station list includes gauges whose recorded datum and archive date bounds agree with the corresponding GESLA record. Gauges with unresolved GESLA quality warnings are omitted.
- **Clock:** Victoria Harbour agrees with the historical fit from the MEDS record. That fit and the UHSLC relay share the original gauge record.

## Archive access is paused

Stillwell ingests Canadian gauges through [IWLS](../iwls/README.md) while this MEDS adapter stays out of the registry and scheduled jobs.

The archive selects dates by the station's local calendar even for a UTC export. Stillwell requests an extra day at each edge and trims to the requested UTC window. Downloads start at least 1.5 seconds apart. The adapter checks the full MEDS download notice before requesting a CSV. Each CSV must identify the expected station, chart datum, UTC and metres before the adapter accepts its observations.

Maintainers can use the [withholding procedure](../../../docs/contributing/sources.md#withheld-stations) to remove affected records if CHS objects. Stop ingest first, cover the affected relay records as well, and check caches, copies and derived files separately from the published Parquet. The [IWLS licence](https://tides.gc.ca/en/licence-agreement) has a separate 15-day deadline to destroy copies after formal termination. The MEDS archive presents its own non-commercial terms on the download result.
