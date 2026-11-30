# Researcher information plan

Rough plan for improving Stillwell's website for researchers and government agencies, based on a comparison with GESLA, UHSLC, Copernicus Marine and NOAA CO-OPS on November 29, 2026. Priorities reflect the consequences of misunderstanding the data, followed by reproducibility and ease of access. These are proposals for discussion, not approved implementation tasks.

The evaluation compared the current site source, including station pages and source notes, with the services below. Existing documentation already covers units, UTC, schemas, quality checks, datum conversions, licensing, linked stations, errata and file access. Most additions belong on station pages, source pages or focused guides. Keep the homepage concise; this plan does not restore its map.

The original evaluation contained fifteen items. This plan consolidates citation with reproducibility, and record selection with analysis methods, into thirteen areas.

## 1. Meaning of quality flags

**Partial. Highest priority because filters determine which observations enter an analysis.**

`good` is Stillwell's interpretation: the source has not flagged a problem and the value passes Stillwell's applicable QC gates. It does not imply that the source performed QC, manually reviewed the observation or finalized its record. Keep the name; clarify the distinction between this assessment and processing maturity.

Proposed work:

- Put that definition beside the flag scale and station chart legend.
- Explain that `source_flag` is normalized onto Stillwell's scale, not a preserved native code.
- Audit filter descriptions for claims that `good` necessarily means source-checked or verified. A strict flag filter cannot establish that when a source's unchecked values map to `good`.
- Use existing source notes and finalization metadata to describe review status separately. Do not introduce a new quality scale without a demonstrated need.

Accepted and implemented November 30, 2026: retain `good`, clarify its meaning in the QC guide and station chart legend, explain the normalized `source_flag`, and remove the claim that `flag <= 1` guarantees source review. No flag values or processing behavior change. GESLA's separate unchecked and correct codes and NOAA's verification status illustrate why the distinction matters ([GESLA format](https://gesla787883612.wordpress.com/format/), [NOAA response fields](https://api.tidesandcurrents.noaa.gov/api/prod/responseHelp.html)).

## 2. Choosing records and calculating statistics

**Partial.** Add practical guidance for recent conditions, tidal analysis, extremes, long-term change and comparisons between gauges. Explain sampling changes, completeness, interpolation, datum continuity and the implications of QC filters.

Review existing monthly-average examples: a sample average can weight periods unevenly when cadence changes. Demonstrate an appropriate aggregation method and report coverage. Explain why hourly and finer-resolution maxima differ. Describe observed minus predicted levels as a residual and explain its possible contributors rather than treating it as an isolated weather signal.

Implemented November 30, 2026: the observations reference now averages hourly means into monthly summaries, reports represented and expected hours and coverage, includes empty months, and explains partial hours, QC selection, datum epochs and the limitations of extrema. No automatic completeness cutoff is imposed. Broader record-selection guidance remains proposed. References: [UHSLC station explorer](https://uhslc.soest.hawaii.edu/stations/) and [NOAA product definitions](https://api.tidesandcurrents.noaa.gov/api/prod/).

## 3. Freshness and processing status

**Partial; source notes already contain much of the information.** Show the latest observation time, refresh/receipt time where known, expected upstream delay, Stillwell refresh frequency and revision behavior together. Distinguish polling frequency from observation age and unexpected staleness from expected publication delays.

Prefer a compact station/source summary backed by existing metadata. Do not imply a historical receipt time where none was recorded. References: [UHSLC data streams](https://uhslc.soest.hawaii.edu/datainfo/) and [Copernicus product description](https://data.marine.copernicus.eu/product/INSITU_GLO_PHYBGCWAV_DISCRETE_MYNRT_013_030/description).

Implemented November 30, 2026: station pages show the catalog's latest observation timestamp and age, whether the station is polled hourly, source finalization behavior and a link to the source's refresh/revision notes. The text explains catalog lag and page caching. Prediction-only stations and missing timestamps are explicit. Last successful polling times and automatic staleness warnings remain deferred until reliable published metadata supports them; non-hourly schedules and upstream delays remain in each source's notes.

## 4. Usable coverage and gaps

**Partial.** Year files, hours represented, flag counts and missing-year metadata already exist. Make it easier to assess coverage for a study period after applying a QC filter. Distinguish missing observations from history not yet loaded; identify long gaps and cadence changes. Define every completeness denominator. First and last dates do not establish continuity.

Implemented November 30, 2026: station pages list each stored year and epoch, hours represented, full-calendar-year hours and coverage, and counts for all five quality flags. Backfill years are shown separately, with unknown status preserved. Coverage includes all flags and partial hours; current years and partial epochs use the full-year denominator. Detailed within-year gaps and filtered-hour coverage remain future work. Reference: [NOAA completeness definitions](https://api.tidesandcurrents.noaa.gov/api/prod/responseHelp.html).

## 5. Differences from the upstream dataset

**Partial; detailed source notes already exist.** Give each source a concise reader-facing summary of its upstream product/release, included products, exclusions, transformations, sampling, overlapping-feed behavior and revision limits. Keep operational commands separate from the information a data user needs.

Summaries should derive from each source's own metadata and notes, not duplicate source-specific facts in shared guides. Implemented November 30, 2026: all 27 source READMEs group Data included, Processing and revisions, and Known limitations under the source page’s About the data heading. Existing content and operational instructions are preserved; Running ingest remains hidden from the public page. Copernicus’s public section also includes its monthly refresh window. References: [GESLA assembly](https://gesla787883612.wordpress.com/assembly/) and [Copernicus Product User Manual](https://documentation.marine.copernicus.eu/PUM/CMEMS-INS-PUM-013-030-036.pdf).

## 6. Citation and reproducibility

**Partial.** Upstream credits, file versions, ETags and local-copy instructions exist. Add a standard Stillwell citation and an explicit explanation of what users must save to reproduce an analysis: resolved station IDs, data files, metadata, datum offsets, errata, versions and query. Explain whether superseded files are retrievable; an access date alone is not a recoverable snapshot.

Coordinate with the existing [implementation plan](plan.md), which proposes quarterly snapshots with a Zenodo DOI. Do not present planned deposits as available. Provide a citation without a DOI until one exists, and distinguish citing Stillwell from required upstream attribution.

References: [GESLA release archive](https://gesla787883612.wordpress.com/downloads/), [UHSLC citation](https://uhslc.soest.hawaii.edu/datainfo/) and [Copernicus citation guidance](https://help.marine.copernicus.eu/en/articles/4444611-citing-copernicus-marine-products-and-services).

## 7. Accuracy and validation evidence

**Partial.** QC methods and some independent source comparisons are documented. Make evidence accessible with its method, period and limits. Distinguish storage resolution, measurement accuracy, timing uncertainty and datum uncertainty. Explicitly identify unknown uncertainty rather than supplying a universal accuracy claim.

Start with links and summaries of existing evidence. A standardized validation report is a separate capability. Reference: [Copernicus Quality Information Document](https://documentation.marine.copernicus.eu/QUID/CMEMS-INS-QUID-013-030-036.pdf).

## 8. Instrument and station history

**Largely missing from station presentation.** Where available, link to authoritative instrument descriptions, relocations, benchmark surveys, installation history, external identifiers and provider quality-assessment files. Existing datum epochs, linked records and errata remain the foundation.

Begin with specific documentation links rather than importing every maintenance record. References: [NOAA metadata API](https://api.tidesandcurrents.noaa.gov/mdapi/prod/) and [UHSLC station explorer](https://uhslc.soest.hawaii.edu/stations/).

## 9. Relative sea level and land motion

**Missing as a clear user explanation.** Explain that a tide-gauge trend is relative to its land-based reference; datum consistency does not establish land stability, and a datum offset is not a vertical-land-motion correction. Link to appropriate provider or GNSS information when available.

Place this in datum and analysis guidance. Reference: [UHSLC FAQ](https://uhslc.soest.hawaii.edu/datainfo/).

## 10. Dataset changes and incidents

**Partial.** Errata explain known problems but do not constitute a chronological account of changes. Propose a simple log of consequential corrections, QC changes, ingestion interruptions and required re-downloads, identifying affected stations and periods.

Keep changing status in a maintained log or issues rather than durable guides. Reference: [Copernicus notifications](https://data.marine.copernicus.eu/product/INSITU_GLO_PHYBGCWAV_DISCRETE_MYNRT_013_030/notifications).

## 11. Access and troubleshooting reference

**Partial.** Consolidate existing User-Agent, missing-file, caching and concurrent-rewrite instructions. Document actual retry/concurrency recommendations, schema-change policy and service commitments where established. Explain how absent data differs from access failure.

Describe the Parquet store's behavior; do not import NOAA's API limits. Reference: [NOAA API documentation](https://api.tidesandcurrents.noaa.gov/api/prod/).

## 12. Direct downloads and inventory

**Partial; includes new interface capabilities.** Consider a station table with year, datum epoch, coverage and a Download Parquet link, alongside metadata and citation. CSV export or NetCDF interoperability should follow demonstrated demand.

A dedicated station finder is optional future discovery work, not a requirement to restore the homepage map. References: [GESLA downloads](https://gesla787883612.wordpress.com/downloads/) and [UHSLC station downloads](https://uhslc.soest.hawaii.edu/stations/).

## 13. Stewardship and reporting problems

**Partial.** Open Waters and upstream contacts are identified. Add an obvious route for reporting a Stillwell data problem, explain when to contact the original provider, and state who maintains the project. Ask reports to include station, period, datum, file URL and a concrete example.

This is inexpensive and can be done earlier despite its lower scientific priority. Reference: [GESLA contact](https://gesla787883612.wordpress.com/contact/).

## Review sequence

Discuss the areas in the numbered order. For each, agree on the problem, minimum useful change, location and whether it needs documentation, presentation or new data capabilities. Record accepted decisions here before implementation. Area 1 currently retains the word `good` and focuses on distinguishing Stillwell's QC assessment from source review status.
