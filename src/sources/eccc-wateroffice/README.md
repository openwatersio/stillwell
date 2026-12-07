# Wateroffice

## Data included

This series holds instantaneous Wateroffice stages in metres and UTC for the Nottawasaga River near Alliston (`02ED101`). It ends at the first stored reading of the linked MSC Datamart series. Both report stage relative to the gauge's local `GAGE` zero. The Wateroffice record is available through public Parquet downloads. [Wateroffice web service](https://wateroffice.ec.gc.ca/services/index_e.html)

## Processing and revisions

- **Flags:** Final and approved readings with no adverse grade or qualifier are good. Provisional readings and unknown approvals or grades are preliminary. Ice, estimated, partial-day, dry and qualified readings are suspect. Unusable grade `-2` is bad. Stillwell stores the mapped source quality in `source_flag`. [Wateroffice quality codes](https://wateroffice.ec.gc.ca/contactus/faq_e.html)
- **Revisions:** Monthly refetches can update provisional readings through the Datamart handoff while Wateroffice still serves them. A refetch keeps existing readings omitted from the response. [Wateroffice retention](https://wateroffice.ec.gc.ca/services/index_e.html)

## Known limitations

The Wateroffice service serves up to 18 months of instantaneous history. Fetches pause if GeoMet stops listing Alliston in its assumed datum. A shift of the gauge zero under the same label can go undetected. The bulk Unit Value Data archive is outside this ingest.

Wateroffice and Datamart agree at shared UTC timestamps near the handoff. Alliston’s November series also follows stages at the downstream Baxter gauge (`02ED003`). Both checks use ECCC measurements. The conservation authority’s public monitoring series describe water quality, and public Alliston stage mirrors credit ECCC. No independent stage series was found to verify Alliston’s gauge zero. [NVCA monitoring](https://www.nvca.on.ca/water-quality-monitoring/)

## Running ingest

The adapter requests recent instantaneous stage as Wateroffice parameter 46 in UTC, in chunks of up to 31 days. [Wateroffice web service](https://wateroffice.ec.gc.ca/services/index_e.html)
