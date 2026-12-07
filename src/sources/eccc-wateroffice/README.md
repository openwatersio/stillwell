# Wateroffice

## Data included

The Wateroffice records contain instantaneous stages in metres and UTC. Each ends at the first stored reading of its linked MSC Datamart series. Alliston (`02ED101`) and Baxter (`02ED003`) use their own local `GAGE` zeros, Fort Erie (`02HA013`) uses International Great Lakes Datum (1955), and Rat Lake (`05TF004`) uses Churchill River Datum (Manitoba Hydro). The Wateroffice records are available through public Parquet downloads. [Wateroffice web service](https://wateroffice.ec.gc.ca/services/index_e.html) · [GeoMet station catalog](https://api.weather.gc.ca/collections/hydrometric-stations)

## Processing and revisions

- **Flags:** Final and approved readings with no adverse grade or qualifier are good. Provisional readings and unknown approvals or grades are preliminary. Ice, estimated, partial-day, dry and qualified readings are suspect. Unusable grade `-2` is bad. Stillwell stores the mapped source quality in `source_flag`. [Wateroffice quality codes](https://wateroffice.ec.gc.ca/contactus/faq_e.html)
- **Revisions:** Monthly refetches can update provisional readings through the Datamart handoff while Wateroffice still serves them. A refetch keeps existing readings omitted from the response. [Wateroffice retention](https://wateroffice.ec.gc.ca/services/index_e.html)

## Known limitations

The Wateroffice service serves up to 18 months of instantaneous history. Fetches pause for a gauge if GeoMet stops listing it in the verified datum. A shift of a gauge zero under the same label can go undetected. The bulk Unit Value Data archive is outside this ingest.

Wateroffice and Datamart agree at shared UTC timestamps near the handoff. The Alliston and Baxter stages also track each other in November 2026. Both comparisons use ECCC measurements. The conservation authority’s public monitoring series describe water quality, and public stage mirrors credit ECCC. The gauge zeros have no independent verification. [NVCA monitoring](https://www.nvca.on.ca/water-quality-monitoring/)

Fort Erie’s stage follows the independently operated NOAA gauge at Buffalo across 131 shared readings from December 5–7, 2026. Buffalo reports on IGLD 1985. The comparison checks changes in stage, and no offset between the gauges was verified. [NOAA Buffalo](https://tidesandcurrents.noaa.gov/stationhome.html?id=9063020) · [IGLD benchmark tables](https://www.co-ops.nos.noaa.gov/publications/Establishment_of_International_Great_Lakes_Datum_1985.pdf#page=25)

Rat Lake's Wateroffice window is after the 2012 datum change recorded in HYDAT. Manitoba Hydro publishes flow at the Notigi Control Structure. That flow series cannot verify Rat Lake's gauge zero. [HYDAT](https://wateroffice.ec.gc.ca/mainmenu/historical_data_index_e.html) · [Manitoba Hydro measurements](https://www.hydro.mb.ca/corporate/operations/water-levels/)

## Running ingest

The adapter requests recent instantaneous stage as Wateroffice parameter 46 in UTC, in chunks of up to 31 days. [Wateroffice web service](https://wateroffice.ec.gc.ca/services/index_e.html)
