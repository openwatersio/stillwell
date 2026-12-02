# Station datums from the store's own fits

Each station's `datums`, `chart_datum` and `frame` as `stations.parquet` holds them, beside what a publish builds from the store's source lists, fit files and measured links ([`withDatums`](../../src/datums.ts)). [`scripts/datums-check.ts`](../../scripts/datums-check.ts) writes this page from the store, and [datums-from-fits.csv](datums-from-fits.csv) beside it: a row for each offset a station has in the published file and not in the build (`lost`), a row for each station whose chart datum has another name or none (`chart datum`), with its offset under each name, a row for each chart datum that keeps its name and moves by more than 50 cm (`moved`), and a row for each station whose fit gives no set because its mean level moved or its datums are out of order (`no set`).

Of 29469 stations in both the published file and the build (29469 published, 29469 built), 6780 have a fit with constants that read their epochs as they are now, and 3521 take their set of tidal datums from it; 3638 have an offset carried from a linked series. 4636 offsets at 2098 stations are in the published file and not in the build, and the chart datum of 6384 stations has another name or none. 3507 stations keep their chart datum's name, and its offset moves by a median of 1.4 cm, a 90th percentile of 8.5 cm and at most 466.2 cm. In 4 built sets a datum is out of order (LAT above MLLW or MLW, or HAT below MHHW or MHW): coops/8571359, coops/8653244, coops/8655133, coops/9469146. 0 stations have a chart datum with no offset in `datums`.

## Fits that give no set

Stations whose fit has constants and gives them no set, by the reason.

| Reason | Stations |
| --- | --- |
| no observed datums | 330 |
| its mean level moved between the years its fit read and its observed datums | 15 |
| neither tidal nor on the coast | 2079 |
| its datums are out of order | 122 |
| no datums reduced from its fit | 713 |

## Sets

Where each station's set of tidal datums comes from, before and after, by source. `none` is a station with no tidal datum.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | none | none | 13458 |
| gesla | none | none | 1994 |
| gesla | slackwater-database | computed | 1847 |
| coops | source | source | 1793 |
| usace | none | none | 1340 |
| gesla | slackwater-database | none | 1238 |
| gesla | computed | computed | 749 |
| coops | none | none | 700 |
| gesla | slackwater-database | fit | 673 |
| rws | none | none | 594 |
| uhslc | computed | fit | 550 |
| pegelonline | none | none | 546 |
| coops | source | fit | 366 |
| usgs | computed | fit | 355 |
| crms | none | none | 318 |
| cmems | none | none | 313 |
| cmems | computed | fit | 246 |
| crms | none | fit | 111 |
| cmems | none | fit | 110 |
| pegelonline | computed | fit | 109 |
| uhslc | none | none | 100 |
| jodc | computed | fit | 97 |
| usgs | none | fit | 97 |
| refmar | computed | fit | 85 |
| bsh | computed | computed | 83 |
| rws | none | fit | 81 |
| usgs | computed | none | 77 |
| bsh | none | none | 75 |
| refmar | none | none | 75 |
| jma | none | fit | 74 |
| dmi | none | fit | 72 |
| gesla | computed | none | 62 |
| coops | computed | none | 60 |
| cmems | computed | none | 59 |
| uhslc | computed | none | 58 |
| cmems | computed | computed | 56 |
| unam | none | none | 54 |
| gesla | none | fit | 42 |
| ea | computed | computed | 39 |
| dwr | computed | fit | 38 |
| bodc | computed | computed | 36 |
| gesla | computed | fit | 36 |
| smhi | computed | fit | 35 |
| cdec | computed | fit | 32 |
| ispra | computed | fit | 30 |
| kartverket | slackwater-database | fit | 28 |
| jodc | none | fit | 27 |
| bom | computed | fit | 25 |
| smhi | computed | none | 25 |
| dmi | none | none | 24 |
| sfwmd | none | fit | 24 |
| uhslc | none | fit | 21 |
| marine-institute | computed | fit | 19 |
| pegelonline | computed | none | 19 |
| pegelonline | none | fit | 18 |
| gesla | none | computed | 16 |
| usace | none | fit | 14 |
| bsh | none | computed | 13 |
| jma | computed | fit | 13 |
| sfwmd | computed | fit | 12 |
| uhslc | computed | computed | 12 |
| cco | computed | fit | 11 |
| rws | computed | fit | 11 |
| crms | computed | none | 10 |
| dwr | none | none | 10 |
| linz | computed | fit | 10 |
| smhi | none | none | 8 |
| linz | none | fit | 7 |
| rws | none | computed | 7 |
| bom | none | fit | 6 |
| coops | computed | fit | 6 |
| crms | computed | fit | 6 |
| dwr | none | fit | 6 |
| sfwmd | none | none | 6 |
| ea | none | none | 5 |
| kartverket | slackwater-database | source | 5 |
| refmar | computed | none | 5 |
| refmar | none | fit | 5 |
| cdec | computed | none | 4 |
| linz | none | none | 4 |
| cco | computed | none | 3 |
| cmems | none | computed | 3 |
| coops | computed | computed | 3 |
| dmi | computed | fit | 3 |
| dwr | computed | none | 3 |
| ispra | computed | none | 3 |
| jma | none | none | 3 |
| refmar | computed | computed | 3 |
| smhi | none | fit | 3 |
| bodc | computed | none | 2 |
| bodc | none | computed | 2 |
| bodc | none | none | 2 |
| cdec | none | fit | 2 |
| cdec | none | none | 2 |
| coops | none | fit | 2 |
| ea | computed | none | 2 |
| ispra | none | fit | 2 |
| jodc | computed | none | 2 |
| marine-institute | source | source | 2 |
| usace | computed | computed | 2 |
| usgs | computed | computed | 2 |
| bsh | computed | none | 1 |
| cco | computed | computed | 1 |
| cdec | computed | computed | 1 |
| ea | none | computed | 1 |
| ispra | computed | computed | 1 |
| marine-institute | computed | computed | 1 |
| marine-institute | computed | none | 1 |
| marine-institute | computed | source | 1 |
| pegelonline | computed | computed | 1 |
| rws | computed | none | 1 |
| sfwmd | computed | none | 1 |
| usace | computed | fit | 1 |
| usace | computed | none | 1 |

## Datums

For each name: stations with an offset before, stations with one after, and for those with both the median, the 90th percentile and the most it moved, in cm.

| Datum | Before | After | Moved, median | 90th percentile | Most |
| --- | --- | --- | --- | --- | --- |
| `AHD` | 11 | 11 | 0.0 | 0.0 | 0.0 |
| `ALLW` | 0 | 5733 |  |  |  |
| `AOD` | 40 | 40 | 0.0 | 0.0 | 0.0 |
| `CD` | 289 | 315 | 0.0 | 0.0 | 4.7 |
| `DANGER1950` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `DTL` | 2090 | 2376 | 0.0 | 0.0 | 0.0 |
| `EPF52` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `HAT` | 1241 | 7200 | 0.0 | 14.2 | 129.5 |
| `HHWLT` | 0 | 5734 |  |  |  |
| `IGLD` | 147 | 147 | 0.0 | 0.0 | 0.0 |
| `IGN66` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN69` | 59 | 59 | 0.0 | 0.0 | 0.0 |
| `IGN78` | 4 | 4 | 0.0 | 0.0 | 0.0 |
| `IGN87` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN88` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN89` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN92` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `LAT` | 8154 | 7203 | 2.1 | 11.7 | 466.2 |
| `LAT(marine-institute)` | 0 | 74 |  |  |  |
| `LLWLT` | 222 | 5734 | 2.3 | 8.1 | 19.5 |
| `LMSL` | 20 | 20 | 0.0 | 0.0 | 0.0 |
| `LWD` | 115 | 115 | 0.0 | 0.0 | 0.0 |
| `LWRP` | 13 | 13 | 0.0 | 0.0 | 0.0 |
| `MHHW` | 2116 | 8137 | 0.0 | 8.2 | 120.1 |
| `MHW` | 2116 | 8137 | 0.0 | 8.5 | 120.1 |
| `MHWS` | 0 | 5733 |  |  |  |
| `MLLW` | 4899 | 8117 | 0.0 | 7.9 | 319.0 |
| `MLLW(coops)` | 0 | 3091 |  |  |  |
| `MLW` | 2096 | 8117 | 0.0 | 7.9 | 127.3 |
| `MLWS` | 235 | 5733 | 1.2 | 6.5 | 21.2 |
| `MSL` | 9045 | 8157 | 0.0 | 6.3 | 462.7 |
| `MTL` | 2096 | 8117 | 0.0 | 8.1 | 123.8 |
| `NAVD88` | 10622 | 10622 | 0.0 | 0.0 | 0.0 |
| `NGG77` | 3 | 3 | 0.0 | 0.0 | 0.0 |
| `NGNC` | 8 | 8 | 0.0 | 0.0 | 0.0 |
| `NGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `NGVD29` | 1198 | 1198 | 0.0 | 0.0 | 0.0 |
| `NGWF` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `NHN` | 740 | 740 | 0.0 | 0.0 | 0.0 |
| `NLLW` | 352 | 5733 | 1.2 | 6.4 | 98.6 |
| `NN` | 38 | 38 | 0.0 | 0.0 | 0.0 |
| `NN2000` | 32 | 32 | 0.0 | 0.0 | 0.0 |
| `PNP` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `PRVD02` | 110 | 110 | 0.0 | 0.0 | 0.0 |
| `RGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `RH2000` | 0 | 71 |  |  |  |
| `Shom53` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `SKN` | 384 | 384 | 0.0 | 0.0 | 0.0 |
| `TLT` | 30 | 5734 | 2.0 | 4.2 | 5.4 |
| `ZH` | 287 | 295 | 0.0 | 0.0 | 0.1 |

## Offsets lost

Offsets in the published file and not in the build, by source, datum and where the published one came from.

| Source | Datum | Published from | Stations |
| --- | --- | --- | --- |
| gesla | MSL | slackwater-database | 1244 |
| gesla | LAT | slackwater-database | 1240 |
| gesla | MLLW | slackwater-database | 565 |
| coops | DTL | source | 365 |
| gesla | LLWLT | slackwater-database | 123 |
| gesla | LAT | computed | 90 |
| usgs | LAT | computed | 77 |
| usgs | MLLW | computed | 77 |
| usgs | MSL | computed | 77 |
| gesla | MSL | computed | 63 |
| coops | LAT | computed | 62 |
| cmems | MSL | computed | 60 |
| coops | MLLW | computed | 60 |
| coops | MSL | computed | 60 |
| cmems | LAT | computed | 58 |
| uhslc | LAT | computed | 58 |
| uhslc | MSL | computed | 58 |
| coops | LAT | slackwater-database | 50 |
| smhi | LAT | computed | 25 |
| smhi | MSL | computed | 25 |
| gesla | NLLW | slackwater-database | 21 |
| pegelonline | LAT | computed | 19 |
| pegelonline | MSL | computed | 19 |
| gesla | MLWS | slackwater-database | 15 |
| crms | LAT | computed | 10 |
| crms | MLLW | computed | 10 |
| crms | MSL | computed | 10 |
| uhslc | MLLW | computed | 7 |
| kartverket | LAT | slackwater-database | 5 |
| refmar | LAT | computed | 5 |
| refmar | MSL | computed | 5 |
| cdec | LAT | computed | 4 |
| cdec | MLLW | computed | 4 |
| cdec | MSL | computed | 4 |
| uhslc | MLWS | computed | 4 |
| cco | LAT | computed | 3 |
| cco | MSL | computed | 3 |
| dwr | LAT | computed | 3 |
| dwr | MLLW | computed | 3 |
| dwr | MSL | computed | 3 |
| gesla | MLLW | computed | 3 |
| ispra | LAT | computed | 3 |
| ispra | MLWS | computed | 3 |
| ispra | MSL | computed | 3 |
| bodc | LAT | computed | 2 |
| bodc | MSL | computed | 2 |
| cmems | MLWS | computed | 2 |
| ea | LAT | computed | 2 |
| ea | MSL | computed | 2 |
| jodc | LAT | computed | 2 |
| jodc | MSL | computed | 2 |
| jodc | NLLW | computed | 2 |
| marine-institute | MSL | computed | 2 |
| bsh | LAT | computed | 1 |
| bsh | MSL | computed | 1 |
| marine-institute | LAT | computed | 1 |
| rws | LAT | computed | 1 |
| rws | MSL | computed | 1 |
| sfwmd | LAT | computed | 1 |
| sfwmd | MLLW | computed | 1 |
| sfwmd | MSL | computed | 1 |
| uhslc | LLWLT | computed | 1 |
| usace | LAT | computed | 1 |
| usace | MLLW | computed | 1 |
| usace | MSL | computed | 1 |

## Chart datums

Stations whose chart datum has another name or none, by source.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| coops | MLLW | MLLW(coops) | 2096 |
| gesla | MLLW | MLLW(coops) | 879 |
| gesla | MLLW | none | 567 |
| gesla | LAT | none | 406 |
| gesla | MSL | none | 224 |
| gesla | LAT | CD | 181 |
| gesla | LAT | ZH | 175 |
| gesla | LLWLT | none | 123 |
| crms | none | MLLW | 111 |
| gesla | LAT | SKN | 101 |
| uhslc | MLLW | MLLW(coops) | 100 |
| usgs | none | MLLW | 97 |
| rws | none | LAT | 88 |
| cmems | MSL | none | 86 |
| cmems | none | LAT | 84 |
| usgs | MLLW | none | 77 |
| jma | none | NLLW | 74 |
| cmems | LAT | ZH | 68 |
| gesla | MSL | RH2000 | 63 |
| smhi | MSL | RH2000 | 60 |
| coops | MLLW | none | 59 |
| dmi | none | DVR90 | 51 |
| gesla | none | LAT | 50 |
| uhslc | LAT | none | 48 |
| gesla | LAT | LAT(marine-institute) | 37 |
| gesla | MLWS | none | 35 |
| cmems | LAT | CD | 32 |
| pegelonline | MSL | NHN | 27 |
| dmi | none | LAT | 26 |
| jodc | none | NLLW | 26 |
| sfwmd | none | MLLW | 24 |
| gesla | NLLW | none | 21 |
| marine-institute | LAT | LAT(marine-institute) | 20 |
| uhslc | MLWS | none | 16 |
| cmems | LAT | LAT(marine-institute) | 15 |
| uhslc | none | LAT | 15 |
| cmems | LAT | SKN | 14 |
| usace | none | MLLW | 14 |
| gesla | LAT | MLLW(coops) | 13 |
| pegelonline | none | NHN | 13 |
| uhslc | LAT | ZH | 13 |
| smhi | none | RH2000 | 11 |
| crms | MLLW | none | 10 |
| cmems | LAT | none | 8 |
| gesla | none | RH2000 | 8 |
| linz | none | LAT | 7 |
| uhslc | LAT | CD | 7 |
| dwr | none | MLLW | 6 |
| gesla | MSL | SKN | 6 |
| uhslc | MLLW | none | 6 |
| bom | none | LAT | 5 |
| pegelonline | none | LAT | 5 |
| uhslc | MSL | none | 5 |
| cdec | MLLW | none | 4 |
| uhslc | none | MLLW | 4 |
| cmems | MSL | SKN | 3 |
| dwr | MLLW | none | 3 |
| gesla | LAT | MLLW | 3 |
| gesla | none | LLWLT | 3 |
| ispra | MLWS | none | 3 |
| linz | LAT | CD | 3 |
| pegelonline | LAT | none | 3 |
| refmar | LAT | none | 3 |
| cdec | none | MLLW | 2 |
| cmems | MLWS | none | 2 |
| cmems | none | MLWS | 2 |
| coops | LAT | none | 2 |
| dmi | MSL | DVR90 | 2 |
| gesla | none | NLLW | 2 |
| jodc | NLLW | none | 2 |
| pegelonline | MSL | none | 2 |
| refmar | none | LAT | 2 |
| uhslc | LAT | LAT(marine-institute) | 2 |
| uhslc | MLWS | LAT | 2 |
| bom | none | MLLW | 1 |
| cmems | MLLW | MLLW(coops) | 1 |
| ea | LAT | CD | 1 |
| gesla | MLLW | ZH | 1 |
| ispra | none | MLWS | 1 |
| jodc | none | LAT | 1 |
| linz | none | CD | 1 |
| marine-institute | LAT | none | 1 |
| rws | LAT | none | 1 |
| sfwmd | MLLW | none | 1 |
| uhslc | LAT | MLLW | 1 |
| uhslc | LAT | SKN | 1 |
| uhslc | LLWLT | none | 1 |
| uhslc | MLLW | LAT | 1 |
| uhslc | none | LLWLT | 1 |
| uhslc | none | MLWS | 1 |
| usace | MLLW | none | 1 |

## Frames

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | unknown | unknown | 13458 |
| gesla | unknown | unknown | 1997 |
| gesla | source | source | 1721 |
| usace | unknown | unknown | 1340 |
| coops | gauge | source | 1235 |
| gesla | gauge | source | 1076 |
| coops | source | source | 863 |
| gesla | gauge | unknown | 783 |
| coops | unknown | unknown | 764 |
| rws | unknown | unknown | 594 |
| gesla | source | unknown | 580 |
| pegelonline | unknown | unknown | 532 |
| uhslc | source | gauge | 411 |
| usgs | source | gauge | 355 |
| cmems | unknown | unknown | 332 |
| crms | unknown | unknown | 318 |
| gesla | gauge | gauge | 215 |
| cmems | source | source | 207 |
| bsh | source | source | 171 |
| gesla | source | gauge | 156 |
| uhslc | source | source | 128 |
| pegelonline | source | source | 126 |
| crms | unknown | gauge | 111 |
| uhslc | unknown | unknown | 101 |
| cmems | unknown | gauge | 98 |
| usgs | unknown | gauge | 97 |
| cmems | source | unknown | 95 |
| jodc | source | gauge | 93 |
| refmar | source | gauge | 92 |
| rws | unknown | gauge | 82 |
| usgs | source | unknown | 77 |
| dmi | unknown | gauge | 76 |
| uhslc | source | unknown | 75 |
| gesla | unknown | source | 74 |
| jma | unknown | gauge | 74 |
| coops | source | unknown | 61 |
| refmar | unknown | unknown | 56 |
| gesla | unknown | gauge | 55 |
| smhi | source | gauge | 54 |
| unam | unknown | unknown | 54 |
| cmems | source | gauge | 47 |
| ea | source | source | 45 |
| dwr | source | gauge | 37 |
| cdec | source | gauge | 32 |
| jodc | unknown | gauge | 31 |
| ispra | source | gauge | 29 |
| bodc | source | source | 28 |
| kartverket | gauge | gauge | 28 |
| bom | source | gauge | 25 |
| uhslc | unknown | gauge | 25 |
| sfwmd | unknown | gauge | 24 |
| marine-institute | source | source | 21 |
| dmi | unknown | unknown | 19 |
| bodc | source | gauge | 14 |
| usace | unknown | gauge | 14 |
| jma | source | gauge | 13 |
| cco | source | gauge | 12 |
| pegelonline | source | gauge | 12 |
| pegelonline | unknown | source | 12 |
| refmar | source | source | 12 |
| sfwmd | source | gauge | 12 |
| crms | source | unknown | 10 |
| dwr | unknown | unknown | 10 |
| rws | source | gauge | 10 |
| smhi | unknown | gauge | 10 |
| cmems | unknown | source | 8 |
| dwr | unknown | gauge | 7 |
| linz | source | gauge | 7 |
| linz | unknown | gauge | 7 |
| rws | unknown | source | 7 |
| bom | unknown | gauge | 6 |
| coops | source | gauge | 6 |
| crms | source | gauge | 6 |
| pegelonline | unknown | gauge | 6 |
| sfwmd | unknown | unknown | 6 |
| smhi | source | source | 6 |
| kartverket | gauge | source | 5 |
| pegelonline | source | unknown | 5 |
| refmar | unknown | gauge | 5 |
| refmar | unknown | source | 5 |
| cdec | source | unknown | 4 |
| cco | source | source | 3 |
| dmi | source | gauge | 3 |
| dwr | source | unknown | 3 |
| ispra | source | unknown | 3 |
| jma | unknown | unknown | 3 |
| linz | source | source | 3 |
| linz | unknown | unknown | 3 |
| refmar | source | unknown | 3 |
| cdec | unknown | gauge | 2 |
| cdec | unknown | unknown | 2 |
| ea | unknown | unknown | 2 |
| ispra | unknown | gauge | 2 |
| jodc | source | unknown | 2 |
| marine-institute | source | gauge | 2 |
| usace | source | source | 2 |
| usgs | source | source | 2 |
| bsh | unknown | unknown | 1 |
| cdec | source | source | 1 |
| coops | unknown | source | 1 |
| dmi | unknown | source | 1 |
| ispra | source | source | 1 |
| ispra | unknown | unknown | 1 |
| linz | unknown | source | 1 |
| marine-institute | source | unknown | 1 |
| rws | source | unknown | 1 |
| sfwmd | source | unknown | 1 |
| smhi | unknown | source | 1 |
| uhslc | unknown | source | 1 |
| usace | source | gauge | 1 |
| usace | source | unknown | 1 |
