# Station datums from the store's own fits

Each station's `datums`, `chart_datum` and `frame` as `stations.parquet` holds them, beside what a publish builds from the store's source lists, fit files and measured links ([`withDatums`](../../src/datums.ts)). [`scripts/datums-check.ts`](../../scripts/datums-check.ts) writes this page from the store, and [datums-from-fits.csv](datums-from-fits.csv) beside it: a row for each offset a station has in the published file and not in the build (`lost`), a row for each station whose chart datum has another name or none (`chart datum`), with its offset under each name, a row for each chart datum that keeps its name and moves by more than 50 cm (`moved`), and a row for each station whose fit gives no set because its mean level moved, its datums are out of order or they stand over half a meter from its source's own (`no set`), and a row for each station refused a set that stands over half a meter from its agency's chart datum (`refused`).

Of 29477 stations in both the published file and the build (29477 published, 29477 built; 0 only published, 0 only built), 7948 have a fit with constants that read their epochs as they are now, and 5167 take their set of tidal datums from it; 2464 have an offset carried from a linked series. 3432 offsets at 1631 stations are in the published file and not in the build, and the chart datum of 2869 stations has another name or none. 7103 stations keep their chart datum's name, and its offset moves by a median of 0.3 cm, a 90th percentile of 8.0 cm and at most 319.0 cm. In 4 built sets a datum is out of order (LAT above MLLW or MLW, or HAT below MHHW or MHW): coops/8571359, coops/8653244, coops/8655133, coops/9469146. 0 stations have a chart datum with no offset in `datums`. 4359 stations have a chart datum as their agency publishes it (`official_chart_datum_offset_m`).

## Fits that give no set

Stations whose fit has constants and gives them no set, by the reason.

| Reason | Stations |
| --- | --- |
| no observed datums | 466 |
| neither tidal nor on the coast | 2082 |
| its datums are out of order | 123 |
| its datums stand over half a meter from its source's own | 4 |
| its mean level moved between the years its fit read and its observed datums | 12 |
| no datums reduced from its fit | 93 |
| reduced from another fit than the station has now | 1 |

## Sets

Where each station's set of tidal datums comes from, before and after, by source. `none` is a station with no tidal datum.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | none | none | 13458 |
| gesla | slackwater-database | fit | 2173 |
| gesla | none | none | 1921 |
| coops | source | source | 1796 |
| usace | none | none | 1340 |
| gesla | slackwater-database | none | 826 |
| gesla | slackwater-database | computed | 759 |
| gesla | computed | computed | 715 |
| coops | none | none | 700 |
| rws | none | none | 587 |
| uhslc | computed | fit | 549 |
| pegelonline | none | none | 546 |
| coops | source | fit | 363 |
| usgs | computed | fit | 355 |
| crms | none | none | 318 |
| cmems | none | none | 311 |
| cmems | computed | fit | 246 |
| gesla | none | fit | 128 |
| crms | none | fit | 111 |
| cmems | none | fit | 110 |
| pegelonline | computed | fit | 109 |
| uhslc | none | none | 101 |
| gesla | computed | fit | 97 |
| jodc | computed | fit | 97 |
| usgs | none | fit | 97 |
| refmar | computed | fit | 85 |
| bsh | computed | computed | 83 |
| rws | none | fit | 81 |
| bsh | none | none | 75 |
| refmar | none | none | 75 |
| jma | none | fit | 74 |
| usgs | computed | none | 73 |
| dmi | none | fit | 72 |
| cmems | computed | computed | 59 |
| coops | computed | none | 59 |
| cmems | computed | none | 56 |
| unam | none | none | 54 |
| uhslc | computed | none | 47 |
| ea | computed | computed | 40 |
| dwr | computed | fit | 38 |
| bodc | computed | computed | 37 |
| gesla | computed | none | 35 |
| smhi | computed | fit | 35 |
| cdec | computed | fit | 32 |
| ispra | computed | fit | 30 |
| jodc | none | fit | 29 |
| kartverket | slackwater-database | fit | 28 |
| bom | computed | fit | 25 |
| smhi | computed | none | 25 |
| dmi | none | none | 24 |
| sfwmd | none | fit | 24 |
| uhslc | computed | computed | 23 |
| uhslc | none | fit | 21 |
| marine-institute | computed | fit | 19 |
| pegelonline | computed | none | 19 |
| dwr | none | none | 18 |
| pegelonline | none | fit | 18 |
| rws | none | computed | 14 |
| usace | none | fit | 14 |
| bsh | none | computed | 13 |
| jma | computed | fit | 13 |
| sfwmd | computed | fit | 12 |
| cco | computed | fit | 11 |
| rws | computed | fit | 11 |
| crms | computed | none | 10 |
| linz | computed | fit | 10 |
| smhi | none | none | 8 |
| linz | none | fit | 7 |
| bom | none | fit | 6 |
| coops | computed | fit | 6 |
| crms | computed | fit | 6 |
| dwr | none | fit | 6 |
| sfwmd | none | none | 6 |
| usgs | computed | computed | 6 |
| cmems | none | computed | 5 |
| ea | none | none | 5 |
| kartverket | slackwater-database | source | 5 |
| refmar | computed | none | 5 |
| refmar | none | fit | 5 |
| coops | computed | computed | 4 |
| linz | none | none | 4 |
| cco | computed | none | 3 |
| cdec | none | fit | 3 |
| dmi | computed | fit | 3 |
| gesla | none | computed | 3 |
| ispra | computed | none | 3 |
| jma | none | none | 3 |
| refmar | computed | computed | 3 |
| smhi | none | fit | 3 |
| bodc | none | computed | 2 |
| bodc | none | none | 2 |
| cdec | computed | computed | 2 |
| cdec | computed | none | 2 |
| cdec | none | none | 2 |
| coops | none | fit | 2 |
| dwr | computed | none | 2 |
| ispra | none | fit | 2 |
| marine-institute | source | source | 2 |
| usace | computed | computed | 2 |
| bodc | computed | none | 1 |
| bsh | computed | none | 1 |
| cco | computed | computed | 1 |
| dwr | computed | computed | 1 |
| ea | computed | none | 1 |
| ea | none | computed | 1 |
| ispra | computed | computed | 1 |
| marine-institute | computed | computed | 1 |
| marine-institute | computed | none | 1 |
| marine-institute | computed | source | 1 |
| pegelonline | computed | computed | 1 |
| rws | computed | computed | 1 |
| sfwmd | computed | none | 1 |
| usace | computed | fit | 1 |
| usace | computed | none | 1 |

## Datums

For each name: stations with an offset before, stations with one after, and for those with both the median, the 90th percentile and the most it moved, in cm.

| Datum | Before | After | Moved, median | 90th percentile | Most |
| --- | --- | --- | --- | --- | --- |
| `AHD` | 11 | 11 | 0.0 | 0.0 | 0.0 |
| `ALLW` | 0 | 6276 |  |  |  |
| `AOD` | 40 | 40 | 0.0 | 0.0 | 0.0 |
| `CD` | 289 | 409 | 0.0 | 0.0 | 4.7 |
| `DANGER1950` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `DTL` | 2090 | 2377 | 0.0 | 0.0 | 0.0 |
| `DVR90` | 0 | 53 |  |  |  |
| `EPF52` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `HAT` | 1241 | 7744 | 0.0 | 13.9 | 39.9 |
| `HHWLT` | 0 | 6277 |  |  |  |
| `IGLD` | 147 | 147 | 0.0 | 0.0 | 0.0 |
| `IGN66` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN69` | 59 | 59 | 0.0 | 0.0 | 0.0 |
| `IGN78` | 4 | 4 | 0.0 | 0.0 | 0.0 |
| `IGN87` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN88` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN89` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN92` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `LAT` | 8150 | 7750 | 2.1 | 11.5 | 319.6 |
| `LLWLT` | 222 | 6277 | 2.3 | 8.1 | 19.5 |
| `LMSL` | 20 | 20 | 0.0 | 0.0 | 0.0 |
| `LWD` | 115 | 115 | 0.0 | 0.0 | 0.0 |
| `LWRP` | 13 | 13 | 0.0 | 0.0 | 0.0 |
| `MHHW` | 2116 | 8681 | 0.0 | 8.0 | 28.0 |
| `MHW` | 2116 | 8681 | 0.0 | 8.2 | 29.0 |
| `MHWS` | 0 | 6276 |  |  |  |
| `MLLW` | 4898 | 8661 | 0.0 | 7.6 | 319.0 |
| `MLW` | 2096 | 8661 | 0.0 | 7.9 | 46.5 |
| `MLWS` | 235 | 6276 | 1.2 | 6.5 | 21.2 |
| `MSL` | 9041 | 8706 | 0.0 | 5.6 | 315.9 |
| `MTL` | 2096 | 8661 | 0.0 | 7.4 | 36.6 |
| `NAVD88` | 10622 | 10622 | 0.0 | 0.0 | 0.0 |
| `NGG77` | 3 | 3 | 0.0 | 0.0 | 0.0 |
| `NGNC` | 8 | 8 | 0.0 | 0.0 | 0.0 |
| `NGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `NGVD29` | 1198 | 1198 | 0.0 | 0.0 | 0.0 |
| `NGWF` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `NHN` | 740 | 740 | 0.0 | 0.0 | 0.0 |
| `NLLW` | 350 | 6276 | 1.2 | 6.4 | 98.7 |
| `NN` | 38 | 38 | 0.0 | 0.0 | 0.0 |
| `NN2000` | 32 | 32 | 0.0 | 0.0 | 0.0 |
| `PNP` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `PRVD02` | 110 | 110 | 0.0 | 0.0 | 0.0 |
| `RGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `RH2000` | 0 | 142 |  |  |  |
| `Shom53` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `SKN` | 384 | 394 | 0.0 | 0.0 | 0.0 |
| `TLT` | 30 | 6277 | 2.1 | 4.2 | 5.4 |
| `ZH` | 287 | 393 | 0.0 | 0.0 | 0.1 |

## Offsets lost

Offsets in the published file and not in the build, by source, datum and where the published one came from.

| Source | Datum | Published from | Stations |
| --- | --- | --- | --- |
| gesla | LAT | slackwater-database | 828 |
| gesla | MSL | slackwater-database | 828 |
| gesla | MLLW | slackwater-database | 366 |
| coops | DTL | source | 362 |
| gesla | LLWLT | slackwater-database | 79 |
| usgs | LAT | computed | 73 |
| usgs | MLLW | computed | 73 |
| usgs | MSL | computed | 73 |
| gesla | LAT | computed | 63 |
| coops | LAT | computed | 61 |
| coops | MLLW | computed | 60 |
| coops | MSL | computed | 59 |
| cmems | MSL | computed | 58 |
| cmems | LAT | computed | 55 |
| coops | LAT | slackwater-database | 50 |
| uhslc | LAT | computed | 47 |
| uhslc | MSL | computed | 47 |
| gesla | MSL | computed | 37 |
| smhi | LAT | computed | 25 |
| smhi | MSL | computed | 25 |
| pegelonline | LAT | computed | 19 |
| pegelonline | MSL | computed | 19 |
| gesla | MLWS | slackwater-database | 12 |
| crms | LAT | computed | 10 |
| crms | MLLW | computed | 10 |
| crms | MSL | computed | 10 |
| gesla | NLLW | slackwater-database | 6 |
| uhslc | MLLW | computed | 6 |
| kartverket | LAT | slackwater-database | 5 |
| refmar | LAT | computed | 5 |
| refmar | MSL | computed | 5 |
| uhslc | MLWS | computed | 4 |
| cco | LAT | computed | 3 |
| cco | MSL | computed | 3 |
| ispra | LAT | computed | 3 |
| ispra | MLWS | computed | 3 |
| ispra | MSL | computed | 3 |
| cdec | LAT | computed | 2 |
| cdec | MLLW | computed | 2 |
| cdec | MSL | computed | 2 |
| cmems | MLWS | computed | 2 |
| dwr | LAT | computed | 2 |
| dwr | MLLW | computed | 2 |
| dwr | MSL | computed | 2 |
| gesla | MLLW | computed | 2 |
| gesla | ZH | computed | 2 |
| marine-institute | MSL | computed | 2 |
| bodc | LAT | computed | 1 |
| bodc | MSL | computed | 1 |
| bsh | LAT | computed | 1 |
| bsh | MSL | computed | 1 |
| cmems | ZH | computed | 1 |
| coops | ZH | computed | 1 |
| ea | LAT | computed | 1 |
| ea | MSL | computed | 1 |
| marine-institute | LAT | computed | 1 |
| sfwmd | LAT | computed | 1 |
| sfwmd | MLLW | computed | 1 |
| sfwmd | MSL | computed | 1 |
| uhslc | LLWLT | computed | 1 |
| uhslc | ZH | computed | 1 |
| usace | LAT | computed | 1 |
| usace | MLLW | computed | 1 |
| usace | MSL | computed | 1 |

## Chart datums

Stations whose chart datum has another name or none, by source.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| gesla | MLLW | none | 367 |
| gesla | LAT | none | 234 |
| gesla | MSL | none | 224 |
| gesla | LAT | CD | 181 |
| gesla | LAT | ZH | 174 |
| crms | none | MLLW | 111 |
| gesla | LAT | SKN | 101 |
| gesla | none | LAT | 100 |
| usgs | none | MLLW | 97 |
| rws | none | LAT | 95 |
| cmems | MSL | none | 86 |
| cmems | none | LAT | 86 |
| gesla | LLWLT | none | 79 |
| jma | none | NLLW | 74 |
| usgs | MLLW | none | 73 |
| cmems | LAT | ZH | 68 |
| gesla | MSL | RH2000 | 63 |
| smhi | MSL | RH2000 | 60 |
| coops | MLLW | none | 59 |
| dmi | none | DVR90 | 51 |
| uhslc | LAT | none | 38 |
| gesla | MLWS | none | 34 |
| cmems | LAT | CD | 32 |
| jodc | none | NLLW | 28 |
| pegelonline | MSL | NHN | 27 |
| dmi | none | LAT | 26 |
| sfwmd | none | MLLW | 24 |
| gesla | none | NLLW | 20 |
| gesla | LAT | MLLW | 18 |
| uhslc | MLWS | none | 16 |
| uhslc | none | LAT | 15 |
| cmems | LAT | SKN | 14 |
| usace | none | MLLW | 14 |
| pegelonline | none | NHN | 13 |
| uhslc | LAT | ZH | 13 |
| smhi | none | RH2000 | 11 |
| crms | MLLW | none | 10 |
| gesla | none | RH2000 | 8 |
| cmems | LAT | none | 7 |
| linz | none | LAT | 7 |
| uhslc | LAT | CD | 7 |
| dwr | none | MLLW | 6 |
| gesla | MSL | SKN | 6 |
| gesla | NLLW | none | 6 |
| bom | none | LAT | 5 |
| pegelonline | none | LAT | 5 |
| uhslc | MLLW | none | 5 |
| uhslc | MSL | none | 5 |
| gesla | none | LLWLT | 4 |
| gesla | none | MLLW | 4 |
| uhslc | none | MLLW | 4 |
| cdec | none | MLLW | 3 |
| cmems | MSL | SKN | 3 |
| ispra | MLWS | none | 3 |
| linz | LAT | CD | 3 |
| pegelonline | LAT | none | 3 |
| refmar | LAT | none | 3 |
| cdec | MLLW | none | 2 |
| cmems | MLWS | none | 2 |
| cmems | none | MLWS | 2 |
| coops | LAT | none | 2 |
| dmi | MSL | DVR90 | 2 |
| dwr | MLLW | none | 2 |
| gesla | MLLW | LAT | 2 |
| pegelonline | MSL | none | 2 |
| refmar | none | LAT | 2 |
| uhslc | LAT | MLLW | 2 |
| uhslc | MLWS | LAT | 2 |
| bom | none | MLLW | 1 |
| ea | LAT | CD | 1 |
| gesla | MLLW | ZH | 1 |
| ispra | none | MLWS | 1 |
| jodc | none | LAT | 1 |
| linz | none | CD | 1 |
| marine-institute | LAT | none | 1 |
| sfwmd | MLLW | none | 1 |
| uhslc | LAT | SKN | 1 |
| uhslc | LLWLT | none | 1 |
| uhslc | MLLW | LAT | 1 |
| uhslc | none | LLWLT | 1 |
| uhslc | none | MLWS | 1 |
| usace | MLLW | none | 1 |

## Official chart datums

Stations with a chart datum as their agency publishes it, by source: how many, at how many the store's own offset to the chart datum is another value, as where the station's set is its fit's, and for those the median, the 90th percentile and the most the two stand apart, in cm.

| Source | Stations | Own differs | Apart, median | 90th percentile | Most |
| --- | --- | --- | --- | --- | --- |
| coops | 2096 | 362 | 9.3 | 18.6 | 46.8 |
| gesla | 1413 | 276 | 6.6 | 15.0 | 26.9 |
| cmems | 195 | 15 | 3.6 | 18.0 | 20.2 |
| bsh | 171 | 0 |  |  |  |
| uhslc | 123 | 101 | 7.3 | 13.5 | 26.9 |
| refmar | 104 | 0 |  |  |  |
| pegelonline | 98 | 0 |  |  |  |
| ea | 45 | 0 |  |  |  |
| bodc | 42 | 0 |  |  |  |
| kartverket | 33 | 0 |  |  |  |
| marine-institute | 20 | 17 | 3.3 | 8.3 | 20.2 |
| cco | 15 | 0 |  |  |  |
| linz | 4 | 0 |  |  |  |

## Frames

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | unknown | unknown | 13458 |
| gesla | unknown | unknown | 1920 |
| usace | unknown | unknown | 1340 |
| gesla | source | source | 1186 |
| gesla | gauge | gauge | 918 |
| gesla | source | gauge | 906 |
| coops | gauge | source | 880 |
| coops | source | source | 855 |
| coops | unknown | unknown | 764 |
| rws | unknown | unknown | 587 |
| gesla | gauge | source | 586 |
| gesla | gauge | unknown | 570 |
| pegelonline | unknown | unknown | 532 |
| uhslc | source | gauge | 510 |
| gesla | source | unknown | 365 |
| usgs | source | gauge | 355 |
| coops | gauge | gauge | 354 |
| cmems | unknown | unknown | 329 |
| crms | unknown | unknown | 318 |
| cmems | source | source | 194 |
| gesla | unknown | gauge | 175 |
| bsh | source | source | 171 |
| pegelonline | source | source | 126 |
| crms | unknown | gauge | 111 |
| uhslc | unknown | unknown | 102 |
| cmems | unknown | gauge | 98 |
| usgs | unknown | gauge | 97 |
| cmems | source | unknown | 95 |
| jodc | source | gauge | 93 |
| refmar | source | gauge | 92 |
| rws | unknown | gauge | 82 |
| dmi | unknown | gauge | 76 |
| jma | unknown | gauge | 74 |
| usgs | source | unknown | 73 |
| uhslc | source | unknown | 64 |
| coops | source | unknown | 61 |
| cmems | source | gauge | 60 |
| refmar | unknown | unknown | 56 |
| smhi | source | gauge | 54 |
| unam | unknown | unknown | 54 |
| ea | source | source | 45 |
| uhslc | source | source | 39 |
| dwr | source | gauge | 37 |
| jodc | unknown | gauge | 33 |
| cdec | source | gauge | 32 |
| gesla | unknown | source | 31 |
| ispra | source | gauge | 29 |
| bodc | source | source | 28 |
| kartverket | gauge | gauge | 28 |
| bom | source | gauge | 25 |
| uhslc | unknown | gauge | 25 |
| sfwmd | unknown | gauge | 24 |
| dmi | unknown | unknown | 19 |
| marine-institute | source | gauge | 19 |
| dwr | unknown | unknown | 18 |
| coops | source | gauge | 15 |
| bodc | source | gauge | 14 |
| rws | unknown | source | 14 |
| usace | unknown | gauge | 14 |
| jma | source | gauge | 13 |
| cco | source | gauge | 12 |
| pegelonline | source | gauge | 12 |
| pegelonline | unknown | source | 12 |
| refmar | source | source | 12 |
| sfwmd | source | gauge | 12 |
| cmems | unknown | source | 11 |
| crms | source | unknown | 10 |
| rws | source | gauge | 10 |
| smhi | unknown | gauge | 10 |
| dwr | unknown | gauge | 7 |
| linz | source | gauge | 7 |
| linz | unknown | gauge | 7 |
| bom | unknown | gauge | 6 |
| crms | source | gauge | 6 |
| pegelonline | unknown | gauge | 6 |
| sfwmd | unknown | unknown | 6 |
| smhi | source | source | 6 |
| usgs | source | source | 6 |
| kartverket | gauge | source | 5 |
| pegelonline | source | unknown | 5 |
| refmar | unknown | gauge | 5 |
| refmar | unknown | source | 5 |
| marine-institute | source | source | 4 |
| cco | source | source | 3 |
| cdec | unknown | gauge | 3 |
| dmi | source | gauge | 3 |
| ispra | source | unknown | 3 |
| jma | unknown | unknown | 3 |
| linz | source | source | 3 |
| linz | unknown | unknown | 3 |
| refmar | source | unknown | 3 |
| cdec | source | source | 2 |
| cdec | source | unknown | 2 |
| cdec | unknown | unknown | 2 |
| dwr | source | unknown | 2 |
| ea | unknown | unknown | 2 |
| ispra | unknown | gauge | 2 |
| usace | source | source | 2 |
| bsh | unknown | unknown | 1 |
| coops | unknown | source | 1 |
| dmi | unknown | source | 1 |
| dwr | source | source | 1 |
| ispra | source | source | 1 |
| ispra | unknown | unknown | 1 |
| linz | unknown | source | 1 |
| marine-institute | source | unknown | 1 |
| rws | source | source | 1 |
| sfwmd | source | unknown | 1 |
| smhi | unknown | source | 1 |
| uhslc | unknown | source | 1 |
| usace | source | gauge | 1 |
| usace | source | unknown | 1 |
