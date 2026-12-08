# Canadian Hydrographic Service Integrated Water Level System

## Data included

- **Stations:** The CHS catalogue supplies Canadian gauges with an official observed water-level series owned by CHS. Stillwell checks the station metadata and uses only gauges whose station page identifies chart datum. The original station code keeps its leading zero.
- **Datum:** IWLS serves water levels in metres on the station's chart datum. Add the station's published offset in metres to a level on CD. For Victoria Harbour, IWLS and the [CHS station table](https://www.tides.gc.ca/en/stations/07120) give −1.71 m to CGVD2013. [Benchmark 87C9766](https://www.tides.gc.ca/en/stations/07120/benchmark/6079ab27d8f10d07cbbec644) confirms that the geodetic height is lower than the CD height, within 0.03 m of that conversion.
- **Time:** The adapter requests hourly samples inside each observed series' published holdings. The [IWLS API schema](https://api-iwls.dfo-mpo.gc.ca/v3/api-docs) specifies ISO 8601 UTC and a maximum 31-day span at hourly resolution.

## Processing and revisions

- **Flags:** The [CHS web service](https://www.tides.gc.ca/en/web-services-offered-canadian-hydrographic-service) defines codes 1 (good), 2 (not evaluated) and 3 (suspect). A reviewed code 1 becomes good. Code 2 and an unreviewed code 1 remain preliminary. Code 3 becomes suspect, and unknown codes are bad.
- **Refresh:** Monthly refetches the two most recent complete months for active gauges. It also checks a third of the gauges each month for preliminary observations up to three years back, so each gauge gets that check once a quarter. Older revisions need a manual refetch. A partial response keeps existing observations missing from the response. A null returned for a specific time fails that station-year and names the reading for investigation. A rerun that reaches the same null also fails. Rerun a missed quarterly shard within the same month.

## Known limitations

- **Coverage:** IWLS holdings can be much shorter than the historical MEDS archive. The live pilot checked hourly timestamps, CHS station codes, chart datum, published holdings, and store readback at eight gauges. An independent set of readings from the same sensors was unavailable. MEDS, GESLA and UHSLC mirror CHS records where they overlap. A comparison with MEDS needs an overlapping export for the same gauge.
- **Datum evidence:** New gauges need a chart datum statement on the public source page. A previously listed gauge whose statement has disappeared stops refresh or backfill until its datum can be verified again. A known gauge with an unrecognized water body and no tidal classification also stops the refresh. Changed series identifiers and material geodetic offset changes start a new datum epoch, subject to the store's normal holds. Backfill cannot fill the old epoch through the replacement series.

## Running ingest

Run `node scripts/ingest.ts stations iwls` for the station list, then `node scripts/ingest.ts backfill iwls 07120 <start> <end>` for Victoria Harbour or replace its code with the required gauges. Stillwell applies section 10 of the [CHS licence](https://tides.gc.ca/en/licence-agreement) to its public research publication of hourly observations standardized to the store's quality flags and format. The project records the use as non-commercial and excludes it from the commercial-use API. Section 3 restricts third-party transfers and section 10 requires a prominent notice on non-commercial, non-navigational derivative products.

The source page, catalogue and gauge pages carry the notice. The site excludes IWLS from free-form browser SQL. Observation year files and IWLS fit files written by this build carry the same notice, licence URL and credit in their Parquet metadata. Keep the notice prominent when exporting or making a derivative product.

Requests in a process start at least 2.1 seconds apart, within the [CHS limits](https://www.tides.gc.ca/en/web-services-offered-canadian-hydrographic-service#toc2) of 30 per minute and three per second. Run one IWLS ingestion process per IP at a time. IWLS responses bypass the shared HTTP disk cache.

Before publishing IWLS level files, verify that Publish has recorded explicit eligibility in the catalogue and that the restricted site is deployed. The site workflow runs again after Publish. A site rollback must preserve the restriction. Older browser bundles can still read public objects directly.

When deploying the relay licence correction, check that the migration republished the affected stations. Purge the affected API range caches, including last-good copies, or allow their one-day retention to expire, then verify that the affected endpoints return 451. If the project rolls back the code, keep the licence correction in the rollback build or disable the Monthly workflow and cancel any queued or running list refreshes until the correction can be restored. After rolling forward, re-enable Monthly and dispatch it with `sources` set to `uhslc gesla` and `refetch` off. Repeat the cache and endpoint checks after it publishes. The one-time migration does not rerun.

Regularly check the CHS website for licence notices. If CHS objects, stop pending and active IWLS jobs and block new dispatches. Add an IWLS `withheld` rule for the affected codes, or every code for a source-wide withdrawal. Follow the [withholding procedure](../../../docs/contributing/sources.md#withheld-stations) with `withhold iwls --accept-withheld` for a source-wide rule. For a full withdrawal, finish withholding and pair pruning in the original store before removing the source from the registry. Delete the remaining IWLS prefix, including its old station list and snapshots, then republish the catalogue. Review affected UHSLC and GESLA copies separately. Check raw object URLs, the catalogue, derived files, caches, exports, and backups after removal. If CHS terminates the agreement, destroy the project's copies subject to it within 15 days of termination. The [CHS licence](https://tides.gc.ca/en/licence-agreement) sets the conditions.
