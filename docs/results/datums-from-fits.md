# Station datums from the store's own fits

Each station's `datums`, `chart_datum` and `frame` as `stations.parquet` holds them, beside what a publish builds from the store's source lists, fit files and measured links ([`withDatums`](../../src/datums.ts)). [`scripts/datums-check.ts`](../../scripts/datums-check.ts) writes this page from the store, and [datums-from-fits.csv](datums-from-fits.csv) beside it: a row for each offset a station has in the published file and not in the build (`lost`), a row for each station whose chart datum has another name or none (`chart datum`), with its offset under each name, a row for each chart datum that keeps its name and moves by more than 50 cm (`moved`), and a row for each station refused a linked series' set or tidal chart datum by its own last year of levels (`refused`), a row for each station whose fit gives no set because its mean level moved, its datums are out of order or they stand over half a meter from its source's own (`no set`), and a row for each station refused a set that stands over half a meter from its agency's chart datum (`refused`).

Of 32321 stations in both the published file and the build (32321 published, 32321 built; 0 only published, 0 only built), 20797 have a fit with constants that read their epochs as they are now, and 6273 take their set of tidal datums from it; 1966 have an offset carried from a linked series. 332 offsets at 28 stations are in the published file and not in the build, and the chart datum of 22 stations has another name or none. 9490 stations keep their chart datum's name, and its offset moves by a median of 0.0 cm, a 90th percentile of 0.0 cm and at most 5.4 cm. In 5 built sets a datum is out of order (LAT above MLLW or MLW, or HAT below MHHW or MHW): coops/8571359, coops/8653244, coops/8655133, coops/9469146, gesla/snow_hill-8571359-usa-noaa. 0 stations have a chart datum with no offset in `datums`. 4677 stations have a chart datum as their agency publishes it (`official_chart_datum_offset_m`).

## Fits that give no set

Stations whose fit has constants and gives them no set, by the reason.

| Reason | Stations |
| --- | --- |
| no observed datums | 633 |
| its mean sea level stands over 0.5 m from the station's last year of levels | 58 |
| neither tidal nor on the coast | 13510 |
| its datums are out of order | 308 |
| reduced before the station's epochs changed | 31 |
| its datums stand over half a meter from its source's own | 3 |
| its mean level moved between the years its fit read and its observed datums | 12 |

A linked series' set or its agency's tidal chart datum is not carried to 21 stations, since its mean sea level stands over 0.5 m from the station's last year of levels. The CSV lists them.

## Sets

Where each station's set of tidal datums comes from, before and after, by source. `none` is a station with no tidal datum.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | none | none | 13515 |
| gesla | fit | fit | 3544 |
| eccc | none | none | 2517 |
| gesla | none | none | 2309 |
| coops | source | source | 1796 |
| usace | none | none | 1338 |
| gesla | computed | computed | 788 |
| coops | none | none | 759 |
| rws | none | none | 586 |
| uhslc | fit | fit | 571 |
| pegelonline | none | none | 562 |
| usgs | fit | fit | 445 |
| coops | fit | fit | 369 |
| cmems | fit | fit | 355 |
| cmems | none | none | 342 |
| crms | none | none | 327 |
| iwls | none | none | 308 |
| uhslc | none | none | 129 |
| pegelonline | fit | fit | 126 |
| jodc | fit | fit | 124 |
| crms | fit | fit | 117 |
| bsh | computed | computed | 96 |
| rws | fit | fit | 94 |
| refmar | fit | fit | 91 |
| cmems | computed | computed | 90 |
| jma | fit | fit | 87 |
| refmar | none | none | 77 |
| bsh | none | none | 75 |
| dmi | fit | fit | 75 |
| unam | none | none | 54 |
| ea | computed | computed | 44 |
| bodc | computed | computed | 40 |
| uhslc | computed | computed | 40 |
| smhi | fit | fit | 38 |
| dwr | computed | computed | 37 |
| sfwmd | fit | fit | 36 |
| cdec | fit | fit | 32 |
| ispra | fit | fit | 32 |
| bom | fit | fit | 31 |
| smhi | none | none | 31 |
| kartverket | fit | fit | 28 |
| usgs | computed | computed | 27 |
| dmi | none | none | 24 |
| marine-institute | fit | fit | 19 |
| dwr | fit | fit | 17 |
| gesla | computed | none | 16 |
| linz | fit | fit | 16 |
| usace | fit | fit | 15 |
| imas-tasmania | none | none | 14 |
| rws | computed | computed | 14 |
| cco | fit | fit | 11 |
| dwr | none | none | 11 |
| cdec | none | none | 6 |
| sfwmd | none | none | 6 |
| kartverket | source | source | 5 |
| coops | computed | computed | 4 |
| eccc-wateroffice | none | none | 4 |
| linz | none | none | 4 |
| pegelonline | computed | computed | 4 |
| refmar | computed | computed | 4 |
| usace | computed | computed | 4 |
| cco | none | none | 3 |
| ea | none | none | 3 |
| ispra | computed | computed | 3 |
| jma | none | none | 3 |
| usgs | computed | none | 3 |
| bodc | none | none | 2 |
| cdec | computed | computed | 2 |
| coops | fit | source | 2 |
| marine-institute | computed | computed | 2 |
| marine-institute | source | source | 2 |
| smhi | computed | computed | 2 |
| bsh | computed | none | 1 |
| cco | computed | computed | 1 |
| cdec | computed | none | 1 |
| crms | computed | computed | 1 |
| ispra | none | none | 1 |
| jodc | computed | none | 1 |
| jodc | none | none | 1 |
| linz | fit | none | 1 |
| marine-institute | none | none | 1 |
| pegelonline | fit | none | 1 |
| refmar | fit | computed | 1 |
| sfwmd | computed | computed | 1 |
| uhslc | computed | none | 1 |
| usace | fit | none | 1 |

## Datums

For each name: stations with an offset before, stations with one after, and for those with both the median, the 90th percentile and the most it moved, in cm.

| Datum | Before | After | Moved, median | 90th percentile | Most |
| --- | --- | --- | --- | --- | --- |
| `AHD` | 11 | 11 | 0.0 | 0.0 | 0.0 |
| `ALLW` | 6816 | 6799 | 0.0 | 0.0 | 0.0 |
| `AOD` | 40 | 40 | 0.0 | 0.0 | 0.0 |
| `ARBI` | 7 | 7 | 0.0 | 0.0 | 0.0 |
| `CD` | 722 | 722 | 0.0 | 0.0 | 0.0 |
| `CGVD2013` | 74 | 74 | 0.0 | 0.0 | 0.0 |
| `CGVD28` | 235 | 235 | 0.0 | 0.0 | 0.0 |
| `DANGER1950` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `DPWD` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `DTL` | 2398 | 2390 | 0.0 | 0.0 | 0.0 |
| `DVR90` | 53 | 53 | 0.0 | 0.0 | 0.0 |
| `EPF52` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `GEOD` | 5 | 5 | 0.0 | 0.0 | 0.0 |
| `HAT` | 8307 | 8281 | 0.0 | 0.0 | 0.8 |
| `HHWLT` | 6819 | 6802 | 0.0 | 0.0 | 0.8 |
| `IGLD` | 147 | 147 | 0.0 | 0.0 | 0.0 |
| `IGLD1955` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGLD85` | 64 | 64 | 0.0 | 0.0 | 0.0 |
| `IGN66` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN69` | 59 | 59 | 0.0 | 0.0 | 0.0 |
| `IGN78` | 4 | 4 | 0.0 | 0.0 | 0.0 |
| `IGN87` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN88` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN89` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN92` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `LAT` | 8312 | 8286 | 0.0 | 0.0 | 4.0 |
| `LLWLT` | 6819 | 6802 | 0.0 | 0.0 | 0.2 |
| `LMSL` | 20 | 20 | 0.0 | 0.0 | 0.0 |
| `LWD` | 115 | 115 | 0.0 | 0.0 | 0.0 |
| `LWRP` | 13 | 13 | 0.0 | 0.0 | 0.0 |
| `MHHW` | 9244 | 9219 | 0.0 | 0.0 | 6.4 |
| `MHW` | 9244 | 9219 | 0.0 | 0.0 | 5.8 |
| `MHWS` | 6816 | 6799 | 0.0 | 0.0 | 0.0 |
| `MLLW` | 9224 | 9199 | 0.0 | 0.0 | 5.4 |
| `MLW` | 9224 | 9199 | 0.0 | 0.0 | 6.7 |
| `MLWS` | 6816 | 6799 | 0.0 | 0.0 | 0.0 |
| `MSL` | 9268 | 9242 | 0.0 | 0.0 | 6.7 |
| `MTL` | 9224 | 9199 | 0.0 | 0.0 | 6.2 |
| `NAD83_CSRS` | 166 | 166 | 0.0 | 0.0 | 0.0 |
| `NAVD88` | 10622 | 10622 | 0.0 | 0.0 | 0.0 |
| `NGG77` | 3 | 3 | 0.0 | 0.0 | 0.0 |
| `NGNC` | 8 | 8 | 0.0 | 0.0 | 0.0 |
| `NGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `NGVD29` | 1198 | 1198 | 0.0 | 0.0 | 0.0 |
| `NGWF` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `NHN` | 740 | 740 | 0.0 | 0.0 | 0.0 |
| `NLLW` | 6816 | 6799 | 0.0 | 0.0 | 0.0 |
| `NN` | 38 | 38 | 0.0 | 0.0 | 0.0 |
| `NN2000` | 32 | 32 | 0.0 | 0.0 | 0.0 |
| `PNP` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `PRVD02` | 110 | 110 | 0.0 | 0.0 | 0.0 |
| `RGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `RH2000` | 142 | 142 | 0.0 | 0.0 | 0.0 |
| `SD` | 26 | 26 | 0.0 | 0.0 | 0.0 |
| `Shom53` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `SKN` | 395 | 395 | 0.0 | 0.0 | 0.0 |
| `TLT` | 6819 | 6802 | 0.0 | 0.0 | 0.0 |
| `ZH` | 393 | 393 | 0.0 | 0.0 | 0.0 |

## Offsets lost

Offsets in the published file and not in the build, by source, datum and where the published one came from.

| Source | Datum | Published from | Stations |
| --- | --- | --- | --- |
| gesla | MSL | computed | 16 |
| gesla | HAT | computed | 15 |
| gesla | LAT | computed | 15 |
| gesla | MHHW | computed | 15 |
| gesla | MHW | computed | 15 |
| gesla | MLLW | computed | 15 |
| gesla | MLW | computed | 15 |
| gesla | MTL | computed | 15 |
| gesla | DTL | computed | 10 |
| gesla | ALLW | computed | 5 |
| gesla | HHWLT | computed | 5 |
| gesla | LLWLT | computed | 5 |
| gesla | MHWS | computed | 5 |
| gesla | MLWS | computed | 5 |
| gesla | NLLW | computed | 5 |
| gesla | TLT | computed | 5 |
| usgs | ALLW | computed | 3 |
| usgs | HAT | computed | 3 |
| usgs | HHWLT | computed | 3 |
| usgs | LAT | computed | 3 |
| usgs | LLWLT | computed | 3 |
| usgs | MHHW | computed | 3 |
| usgs | MHW | computed | 3 |
| usgs | MHWS | computed | 3 |
| usgs | MLLW | computed | 3 |
| usgs | MLW | computed | 3 |
| usgs | MLWS | computed | 3 |
| usgs | MSL | computed | 3 |
| usgs | MTL | computed | 3 |
| usgs | NLLW | computed | 3 |
| usgs | TLT | computed | 3 |
| coops | ALLW | fit | 2 |
| coops | HHWLT | fit | 2 |
| coops | LLWLT | fit | 2 |
| coops | MHWS | fit | 2 |
| coops | MLWS | fit | 2 |
| coops | NLLW | fit | 2 |
| coops | TLT | fit | 2 |
| bsh | ALLW | computed | 1 |
| bsh | HAT | computed | 1 |
| bsh | HHWLT | computed | 1 |
| bsh | LAT | computed | 1 |
| bsh | LLWLT | computed | 1 |
| bsh | MHHW | computed | 1 |
| bsh | MHW | computed | 1 |
| bsh | MHWS | computed | 1 |
| bsh | MLLW | computed | 1 |
| bsh | MLW | computed | 1 |
| bsh | MLWS | computed | 1 |
| bsh | MSL | computed | 1 |
| bsh | MTL | computed | 1 |
| bsh | NLLW | computed | 1 |
| bsh | TLT | computed | 1 |
| cdec | ALLW | computed | 1 |
| cdec | HAT | computed | 1 |
| cdec | HHWLT | computed | 1 |
| cdec | LAT | computed | 1 |
| cdec | LLWLT | computed | 1 |
| cdec | MHHW | computed | 1 |
| cdec | MHW | computed | 1 |
| cdec | MHWS | computed | 1 |
| cdec | MLLW | computed | 1 |
| cdec | MLW | computed | 1 |
| cdec | MLWS | computed | 1 |
| cdec | MSL | computed | 1 |
| cdec | MTL | computed | 1 |
| cdec | NLLW | computed | 1 |
| cdec | TLT | computed | 1 |
| coops | HAT | fit | 1 |
| coops | LAT | fit | 1 |
| jodc | ALLW | computed | 1 |
| jodc | HAT | computed | 1 |
| jodc | HHWLT | computed | 1 |
| jodc | LAT | computed | 1 |
| jodc | LLWLT | computed | 1 |
| jodc | MHHW | computed | 1 |
| jodc | MHW | computed | 1 |
| jodc | MHWS | computed | 1 |
| jodc | MLLW | computed | 1 |
| jodc | MLW | computed | 1 |
| jodc | MLWS | computed | 1 |
| jodc | MSL | computed | 1 |
| jodc | MTL | computed | 1 |
| jodc | NLLW | computed | 1 |
| jodc | TLT | computed | 1 |
| linz | ALLW | fit | 1 |
| linz | HAT | fit | 1 |
| linz | HHWLT | fit | 1 |
| linz | LAT | fit | 1 |
| linz | LLWLT | fit | 1 |
| linz | MHHW | fit | 1 |
| linz | MHW | fit | 1 |
| linz | MHWS | fit | 1 |
| linz | MLLW | fit | 1 |
| linz | MLW | fit | 1 |
| linz | MLWS | fit | 1 |
| linz | MSL | fit | 1 |
| linz | MTL | fit | 1 |
| linz | NLLW | fit | 1 |
| linz | TLT | fit | 1 |
| pegelonline | ALLW | fit | 1 |
| pegelonline | HAT | fit | 1 |
| pegelonline | HHWLT | fit | 1 |
| pegelonline | LAT | fit | 1 |
| pegelonline | LLWLT | fit | 1 |
| pegelonline | MHHW | fit | 1 |
| pegelonline | MHW | fit | 1 |
| pegelonline | MHWS | fit | 1 |
| pegelonline | MLLW | fit | 1 |
| pegelonline | MLW | fit | 1 |
| pegelonline | MLWS | fit | 1 |
| pegelonline | MSL | fit | 1 |
| pegelonline | MTL | fit | 1 |
| pegelonline | NLLW | fit | 1 |
| pegelonline | TLT | fit | 1 |
| uhslc | ALLW | computed | 1 |
| uhslc | HAT | computed | 1 |
| uhslc | HHWLT | computed | 1 |
| uhslc | LAT | computed | 1 |
| uhslc | LLWLT | computed | 1 |
| uhslc | MHHW | computed | 1 |
| uhslc | MHW | computed | 1 |
| uhslc | MHWS | computed | 1 |
| uhslc | MLLW | computed | 1 |
| uhslc | MLW | computed | 1 |
| uhslc | MLWS | computed | 1 |
| uhslc | MSL | computed | 1 |
| uhslc | MTL | computed | 1 |
| uhslc | NLLW | computed | 1 |
| uhslc | TLT | computed | 1 |
| usace | ALLW | fit | 1 |
| usace | HAT | fit | 1 |
| usace | HHWLT | fit | 1 |
| usace | LAT | fit | 1 |
| usace | LLWLT | fit | 1 |
| usace | MHHW | fit | 1 |
| usace | MHW | fit | 1 |
| usace | MHWS | fit | 1 |
| usace | MLLW | fit | 1 |
| usace | MLW | fit | 1 |
| usace | MLWS | fit | 1 |
| usace | MSL | fit | 1 |
| usace | MTL | fit | 1 |
| usace | NLLW | fit | 1 |
| usace | TLT | fit | 1 |

## Chart datums

Stations whose chart datum has another name or none, by source.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| gesla | MLLW | none | 12 |
| usgs | MLLW | none | 3 |
| gesla | LAT | none | 2 |
| cdec | MLLW | none | 1 |
| jodc | NLLW | none | 1 |
| linz | LAT | none | 1 |
| uhslc | LAT | none | 1 |
| usace | MLLW | none | 1 |

## Chart datums that moved

Stations whose chart datum keeps its name and moves by more than 50 cm: where its offset came from before and after, how far it and the station's mean sea level moved, and how far the chart datum stands below mean sea level before and after, in cm. A chart datum that moves with the mean level stands on another zero, and one that moves against it was reduced to another range.

| Station | Chart datum | From | Moved | MSL moved | Below MSL before | After |
| --- | --- | --- | --- | --- | --- | --- |

## Official chart datums

Stations with a chart datum as their agency publishes it, by source: how many, at how many the store's own offset to the chart datum is another value, as where the station's set is its fit's, and for those the median, the 90th percentile and the most the two stand apart, in cm.

| Source | Stations | Own differs | Apart, median | 90th percentile | Most |
| --- | --- | --- | --- | --- | --- |
| coops | 2096 | 360 | 9.3 | 18.7 | 46.8 |
| gesla | 1425 | 285 | 6.7 | 15.3 | 26.9 |
| iwls | 308 | 0 |  |  |  |
| cmems | 200 | 16 | 3.9 | 18.0 | 20.2 |
| bsh | 171 | 0 |  |  |  |
| uhslc | 123 | 102 | 7.4 | 13.5 | 26.9 |
| refmar | 104 | 0 |  |  |  |
| pegelonline | 89 | 0 |  |  |  |
| ea | 46 | 0 |  |  |  |
| bodc | 42 | 0 |  |  |  |
| kartverket | 33 | 0 |  |  |  |
| marine-institute | 20 | 18 | 3.5 | 12.1 | 20.2 |
| cco | 15 | 0 |  |  |  |
| linz | 4 | 0 |  |  |  |
| dwr | 1 | 1 | 16.0 | 16.0 | 16.0 |

## Frames

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | unknown | unknown | 13515 |
| gesla | gauge | gauge | 2992 |
| eccc | unknown | unknown | 2517 |
| gesla | unknown | unknown | 2415 |
| coops | source | source | 1736 |
| usace | unknown | unknown | 1338 |
| gesla | source | source | 1236 |
| coops | unknown | unknown | 825 |
| rws | unknown | unknown | 586 |
| pegelonline | unknown | unknown | 538 |
| uhslc | gauge | gauge | 536 |
| usgs | gauge | gauge | 445 |
| cmems | unknown | unknown | 417 |
| coops | gauge | gauge | 367 |
| crms | unknown | unknown | 327 |
| iwls | source | source | 308 |
| cmems | source | source | 215 |
| bsh | source | source | 171 |
| cmems | gauge | gauge | 155 |
| uhslc | unknown | unknown | 147 |
| pegelonline | source | source | 129 |
| jodc | gauge | gauge | 124 |
| crms | gauge | gauge | 117 |
| refmar | gauge | gauge | 99 |
| rws | gauge | gauge | 94 |
| jma | gauge | gauge | 87 |
| dmi | gauge | gauge | 79 |
| smhi | gauge | gauge | 64 |
| refmar | unknown | unknown | 58 |
| uhslc | source | source | 57 |
| unam | unknown | unknown | 54 |
| ea | source | source | 46 |
| dwr | source | source | 37 |
| sfwmd | gauge | gauge | 36 |
| cdec | gauge | gauge | 32 |
| bom | gauge | gauge | 31 |
| ispra | gauge | gauge | 31 |
| bodc | source | source | 28 |
| kartverket | gauge | gauge | 28 |
| usgs | source | source | 27 |
| pegelonline | gauge | gauge | 26 |
| dmi | unknown | unknown | 19 |
| marine-institute | gauge | gauge | 19 |
| dwr | gauge | gauge | 17 |
| refmar | source | source | 16 |
| usace | gauge | gauge | 15 |
| bodc | gauge | gauge | 14 |
| gesla | source | unknown | 14 |
| imas-tasmania | unknown | unknown | 14 |
| rws | source | source | 14 |
| linz | gauge | gauge | 13 |
| cco | gauge | gauge | 12 |
| dwr | unknown | unknown | 11 |
| smhi | source | source | 7 |
| cdec | unknown | unknown | 6 |
| sfwmd | unknown | unknown | 6 |
| kartverket | source | source | 5 |
| eccc-wateroffice | unknown | unknown | 4 |
| linz | source | source | 4 |
| marine-institute | source | source | 4 |
| usace | source | source | 4 |
| cco | source | source | 3 |
| ispra | source | source | 3 |
| jma | unknown | unknown | 3 |
| linz | unknown | unknown | 3 |
| usgs | source | unknown | 3 |
| cdec | source | source | 2 |
| coops | gauge | source | 2 |
| ispra | unknown | unknown | 2 |
| bsh | unknown | unknown | 1 |
| cdec | source | unknown | 1 |
| crms | source | source | 1 |
| dmi | source | source | 1 |
| ea | unknown | unknown | 1 |
| jodc | source | unknown | 1 |
| jodc | unknown | unknown | 1 |
| linz | gauge | unknown | 1 |
| marine-institute | unknown | unknown | 1 |
| sfwmd | source | source | 1 |
| uhslc | source | unknown | 1 |
| usace | gauge | unknown | 1 |
