# Wateroffice

## Data included

The Wateroffice records contain instantaneous stages in metres and UTC. Each ends at the first stored reading of its linked MSC Datamart series. Alliston and Baxter use their own local `GAGE` zeros, Fort Erie uses International Great Lakes Datum (1955), and Rat Lake uses Churchill River Datum (Manitoba Hydro). The Wateroffice records are available through public Parquet downloads. [Wateroffice web service](https://wateroffice.ec.gc.ca/services/index_e.html)

## Processing and revisions

- **Flags:** Final and approved readings with no adverse grade or qualifier are good. Provisional readings and unknown approvals or grades are preliminary. Ice, estimated, partial-day, dry and qualified readings are suspect. Unusable grade `-2` is bad. Stillwell stores the mapped source quality in `source_flag`. [Wateroffice quality codes](https://wateroffice.ec.gc.ca/contactus/faq_e.html)
- **Revisions:** Monthly refetches can update provisional readings through the Datamart handoff while Wateroffice still serves them. A refetch keeps existing readings omitted from the response. [Wateroffice retention](https://wateroffice.ec.gc.ca/services/index_e.html)

## Known limitations

The Wateroffice service serves up to 18 months of instantaneous history. Fetches pause for a gauge if GeoMet stops listing it in the verified datum. A shift of a gauge zero under the same label can go undetected. The bulk Unit Value Data archive is outside this ingest.

Wateroffice and Datamart agree at shared UTC timestamps near the handoff. Alliston’s November series also follows stages at the downstream Baxter gauge (`02ED003`). Both checks use ECCC measurements. The conservation authority’s public monitoring series describe water quality, and public Alliston stage mirrors credit ECCC. No independent stage series was found to verify Alliston’s gauge zero. [NVCA monitoring](https://www.nvca.on.ca/water-quality-monitoring/)

Fort Erie’s stage follows the independently operated NOAA gauge at Buffalo. The comparison checks how the levels move and leaves the vertical offset unverified. Rat Lake's Wateroffice window is after the station's 2012 datum change. [NOAA Buffalo](https://tidesandcurrents.noaa.gov/stationhome.html?id=9063020) · [Rat Lake datum history](https://github.com/openwatersio/stillwell/issues/191)

## Running ingest

The adapter requests recent instantaneous stage as Wateroffice parameter 46 in UTC, in chunks of up to 31 days. [Wateroffice web service](https://wateroffice.ec.gc.ca/services/index_e.html)
