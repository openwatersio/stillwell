# Station datums from the store's own fits

Each station's `datums`, `chart_datum` and `frame` as `stations.parquet` holds them, beside what a publish builds from the store's source lists, fit files and measured links ([`withDatums`](../../src/datums.ts)). [`scripts/datums-check.ts`](../../scripts/datums-check.ts) writes this page from the store, and [datums-from-fits.csv](datums-from-fits.csv) beside it: a row for each offset a station has in the published file and not in the build (`lost`), a row for each station whose chart datum has another name or none (`chart datum`), with its offset under each name, a row for each chart datum that keeps its name and moves by more than 50 cm (`moved`), and a row for each station whose fit gives no set because its mean level moved, its datums are out of order or they stand over half a meter from its source's own (`no set`), and a row for each station refused a set that stands over half a meter from its agency's chart datum (`refused`).

Of 32010 stations in both the published file and the build (32010 published, 32010 built; 0 only published, 0 only built), 18598 have a fit with constants that read their epochs as they are now, and 6314 take their set of tidal datums from it; 1893 have an offset carried from a linked series. 2337 offsets at 1202 stations are in the published file and not in the build, and the chart datum of 2531 stations has another name or none. 7508 stations keep their chart datum's name, and its offset moves by a median of 0.4 cm, a 90th percentile of 8.0 cm and at most 357.5 cm. In 4 built sets a datum is out of order (LAT above MLLW or MLW, or HAT below MHHW or MHW): coops/8571359, coops/8653244, coops/8655133, coops/9469146. 0 stations have a chart datum with no offset in `datums`. 4347 stations have a chart datum as their agency publishes it (`official_chart_datum_offset_m`).

## Fits that give no set

Stations whose fit has constants and gives them no set, by the reason.

| Reason | Stations |
| --- | --- |
| no observed datums | 633 |
| neither tidal nor on the coast | 11307 |
| its datums are out of order | 328 |
| its datums stand over half a meter from its source's own | 4 |
| reduced before the station's epochs changed | 30 |
| its mean level moved between the years its fit read and its observed datums | 12 |

## Sets

Where each station's set of tidal datums comes from, before and after, by source. `none` is a station with no tidal datum.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | none | none | 13459 |
| gesla | slackwater-database | fit | 3242 |
| eccc | none | none | 2517 |
| gesla | none | none | 1864 |
| coops | source | source | 1796 |
| usace | none | none | 1339 |
| coops | none | none | 700 |
| gesla | computed | computed | 695 |
| rws | none | none | 587 |
| uhslc | computed | fit | 550 |
| pegelonline | none | none | 546 |
| gesla | slackwater-database | none | 458 |
| coops | source | fit | 363 |
| usgs | computed | fit | 355 |
| crms | none | none | 318 |
| cmems | none | none | 310 |
| cmems | computed | fit | 246 |
| gesla | none | fit | 187 |
| gesla | computed | fit | 133 |
| crms | none | fit | 111 |
| cmems | none | fit | 110 |
| pegelonline | computed | fit | 109 |
| usgs | none | fit | 100 |
| uhslc | none | none | 99 |
| jodc | computed | fit | 97 |
| refmar | computed | fit | 86 |
| bsh | computed | computed | 84 |
| rws | none | fit | 83 |
| bsh | none | none | 74 |
| jma | none | fit | 74 |
| refmar | none | none | 74 |
| dmi | none | fit | 72 |
| cmems | computed | computed | 67 |
| coops | computed | none | 59 |
| gesla | slackwater-database | computed | 58 |
| usgs | computed | none | 55 |
| unam | none | none | 54 |
| cmems | computed | none | 48 |
| ea | computed | computed | 41 |
| uhslc | computed | none | 39 |
| bodc | computed | computed | 38 |
| smhi | computed | fit | 35 |
| dwr | computed | computed | 34 |
| cdec | computed | fit | 32 |
| uhslc | computed | computed | 31 |
| ispra | computed | fit | 30 |
| jodc | none | fit | 29 |
| kartverket | slackwater-database | fit | 28 |
| bom | computed | fit | 25 |
| dmi | none | none | 24 |
| sfwmd | none | fit | 24 |
| smhi | computed | none | 23 |
| uhslc | none | fit | 22 |
| usgs | computed | computed | 21 |
| gesla | computed | none | 20 |
| marine-institute | computed | fit | 19 |
| pegelonline | none | fit | 18 |
| pegelonline | computed | none | 16 |
| usace | none | fit | 15 |
| imas-tasmania | none | none | 14 |
| bsh | none | computed | 13 |
| dwr | computed | fit | 13 |
| jma | computed | fit | 13 |
| rws | none | computed | 12 |
| sfwmd | computed | fit | 12 |
| cco | computed | fit | 11 |
| rws | computed | fit | 11 |
| dwr | none | none | 10 |
| linz | computed | fit | 10 |
| crms | computed | none | 9 |
| smhi | none | none | 8 |
| linz | none | fit | 7 |
| bom | none | fit | 6 |
| cmems | none | computed | 6 |
| coops | computed | fit | 6 |
| crms | computed | fit | 6 |
| refmar | none | fit | 6 |
| sfwmd | none | none | 6 |
| kartverket | slackwater-database | source | 5 |
| coops | computed | computed | 4 |
| dwr | computed | none | 4 |
| dwr | none | fit | 4 |
| ea | none | none | 4 |
| linz | none | none | 4 |
| pegelonline | computed | computed | 4 |
| refmar | computed | computed | 4 |
| bodc | none | computed | 3 |
| cco | computed | none | 3 |
| cdec | none | fit | 3 |
| dmi | computed | fit | 3 |
| ispra | computed | computed | 3 |
| jma | none | none | 3 |
| refmar | computed | none | 3 |
| smhi | none | fit | 3 |
| usace | computed | computed | 3 |
| cdec | computed | computed | 2 |
| cdec | computed | none | 2 |
| cdec | none | none | 2 |
| coops | none | fit | 2 |
| ea | none | computed | 2 |
| ispra | none | fit | 2 |
| marine-institute | computed | computed | 2 |
| smhi | computed | computed | 2 |
| bodc | none | none | 1 |
| bsh | computed | none | 1 |
| cco | computed | computed | 1 |
| crms | computed | computed | 1 |
| eccc-wateroffice | none | none | 1 |
| ispra | computed | none | 1 |
| marine-institute | computed | none | 1 |
| marine-institute | computed | source | 1 |
| marine-institute | source | source | 1 |
| rws | computed | computed | 1 |
| sfwmd | computed | computed | 1 |
| usace | computed | fit | 1 |

## Datums

For each name: stations with an offset before, stations with one after, and for those with both the median, the 90th percentile and the most it moved, in cm.

| Datum | Before | After | Moved, median | 90th percentile | Most |
| --- | --- | --- | --- | --- | --- |
| `AHD` | 11 | 11 | 0.0 | 0.0 | 0.0 |
| `ALLW` | 0 | 6781 |  |  |  |
| `AOD` | 40 | 40 | 0.0 | 0.0 | 0.0 |
| `CD` | 295 | 410 | 0.0 | 0.0 | 5.8 |
| `DANGER1950` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `DTL` | 2090 | 2375 | 0.0 | 0.0 | 0.0 |
| `DVR90` | 0 | 53 |  |  |  |
| `EPF52` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `HAT` | 1241 | 8248 | 0.0 | 13.9 | 39.9 |
| `HHWLT` | 0 | 6783 |  |  |  |
| `IGLD` | 147 | 147 | 0.0 | 0.0 | 0.0 |
| `IGN66` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN69` | 59 | 59 | 0.0 | 0.0 | 0.0 |
| `IGN78` | 4 | 4 | 0.0 | 0.0 | 0.0 |
| `IGN87` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN88` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `IGN89` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `IGN92` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `LAT` | 8160 | 8253 | 2.1 | 11.4 | 357.5 |
| `LLWLT` | 222 | 6783 | 2.3 | 8.4 | 36.0 |
| `LMSL` | 20 | 20 | 0.0 | 0.0 | 0.0 |
| `LWD` | 115 | 115 | 0.0 | 0.0 | 0.0 |
| `LWRP` | 13 | 13 | 0.0 | 0.0 | 0.0 |
| `MHHW` | 2116 | 9185 | 0.0 | 8.0 | 28.0 |
| `MHW` | 2116 | 9185 | 0.0 | 8.2 | 29.0 |
| `MHWS` | 0 | 6781 |  |  |  |
| `MLLW` | 4905 | 9165 | 0.0 | 7.1 | 319.0 |
| `MLW` | 2096 | 9165 | 0.0 | 7.9 | 46.5 |
| `MLWS` | 235 | 6781 | 1.4 | 6.6 | 21.2 |
| `MSL` | 9052 | 9209 | 0.0 | 5.5 | 354.7 |
| `MTL` | 2096 | 9165 | 0.0 | 7.4 | 36.6 |
| `NAVD88` | 10622 | 10622 | 0.0 | 0.0 | 0.0 |
| `NGG77` | 3 | 3 | 0.0 | 0.0 | 0.0 |
| `NGNC` | 8 | 8 | 0.0 | 0.0 | 0.0 |
| `NGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `NGVD29` | 1198 | 1198 | 0.0 | 0.0 | 0.0 |
| `NGWF` | 2 | 2 | 0.0 | 0.0 | 0.0 |
| `NHN` | 740 | 740 | 0.0 | 0.0 | 0.0 |
| `NLLW` | 350 | 6781 | 1.2 | 6.5 | 218.2 |
| `NN` | 38 | 38 | 0.0 | 0.0 | 0.0 |
| `NN2000` | 32 | 32 | 0.0 | 0.0 | 0.0 |
| `PNP` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `PRVD02` | 110 | 110 | 0.0 | 0.0 | 0.0 |
| `RGPF` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `RH2000` | 0 | 142 |  |  |  |
| `Shom53` | 1 | 1 | 0.0 | 0.0 | 0.0 |
| `SKN` | 385 | 395 | 0.0 | 0.0 | 0.0 |
| `TLT` | 30 | 6783 | 2.1 | 4.2 | 5.4 |
| `ZH` | 287 | 393 | 0.0 | 0.0 | 0.1 |

## Offsets lost

Offsets in the published file and not in the build, by source, datum and where the published one came from.

| Source | Datum | Published from | Stations |
| --- | --- | --- | --- |
| gesla | LAT | slackwater-database | 460 |
| gesla | MSL | slackwater-database | 460 |
| coops | DTL | source | 362 |
| gesla | MLLW | slackwater-database | 181 |
| gesla | LLWLT | slackwater-database | 65 |
| coops | LAT | computed | 61 |
| coops | MLLW | computed | 60 |
| coops | MSL | computed | 59 |
| usgs | LAT | computed | 55 |
| usgs | MLLW | computed | 55 |
| usgs | MSL | computed | 55 |
| cmems | MSL | computed | 50 |
| coops | LAT | slackwater-database | 50 |
| gesla | LAT | computed | 48 |
| cmems | LAT | computed | 47 |
| uhslc | LAT | computed | 39 |
| uhslc | MSL | computed | 39 |
| smhi | LAT | computed | 23 |
| smhi | MSL | computed | 23 |
| gesla | MSL | computed | 22 |
| pegelonline | LAT | computed | 16 |
| pegelonline | MSL | computed | 16 |
| crms | LAT | computed | 9 |
| crms | MLLW | computed | 9 |
| crms | MSL | computed | 9 |
| gesla | MLWS | slackwater-database | 5 |
| kartverket | LAT | slackwater-database | 5 |
| dwr | LAT | computed | 4 |
| dwr | MLLW | computed | 4 |
| dwr | MSL | computed | 4 |
| uhslc | MLLW | computed | 4 |
| uhslc | MLWS | computed | 4 |
| cco | LAT | computed | 3 |
| cco | MSL | computed | 3 |
| refmar | LAT | computed | 3 |
| refmar | MSL | computed | 3 |
| cdec | LAT | computed | 2 |
| cdec | MLLW | computed | 2 |
| cdec | MSL | computed | 2 |
| gesla | MLLW | computed | 2 |
| gesla | ZH | computed | 2 |
| marine-institute | MSL | computed | 2 |
| bsh | LAT | computed | 1 |
| bsh | MSL | computed | 1 |
| cmems | ZH | computed | 1 |
| coops | ZH | computed | 1 |
| gesla | NLLW | slackwater-database | 1 |
| ispra | LAT | computed | 1 |
| ispra | MLWS | computed | 1 |
| ispra | MSL | computed | 1 |
| marine-institute | LAT | computed | 1 |
| uhslc | ZH | computed | 1 |

## Chart datums

Stations whose chart datum has another name or none, by source.

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| gesla | MSL | none | 224 |
| gesla | MLLW | none | 182 |
| gesla | LAT | CD | 181 |
| gesla | LAT | ZH | 174 |
| gesla | none | LAT | 115 |
| crms | none | MLLW | 111 |
| usgs | none | MLLW | 100 |
| rws | none | LAT | 95 |
| gesla | LAT | none | 93 |
| gesla | LAT | SKN | 93 |
| cmems | MSL | none | 86 |
| cmems | none | LAT | 86 |
| jma | none | NLLW | 74 |
| cmems | LAT | ZH | 68 |
| gesla | LLWLT | none | 65 |
| gesla | MSL | RH2000 | 63 |
| smhi | MSL | RH2000 | 60 |
| coops | MLLW | none | 59 |
| usgs | MLLW | none | 55 |
| dmi | none | DVR90 | 51 |
| gesla | none | MLLW | 35 |
| uhslc | LAT | none | 33 |
| cmems | LAT | CD | 28 |
| gesla | MLWS | none | 28 |
| jodc | none | NLLW | 28 |
| pegelonline | MSL | NHN | 27 |
| dmi | none | LAT | 26 |
| gesla | none | NLLW | 26 |
| sfwmd | none | MLLW | 24 |
| gesla | LAT | MLLW | 18 |
| uhslc | MLWS | none | 16 |
| uhslc | none | LAT | 16 |
| usace | none | MLLW | 15 |
| cmems | LAT | SKN | 14 |
| pegelonline | none | NHN | 13 |
| uhslc | LAT | ZH | 13 |
| smhi | none | RH2000 | 11 |
| crms | MLLW | none | 9 |
| gesla | none | RH2000 | 8 |
| cmems | LAT | none | 7 |
| linz | none | LAT | 7 |
| uhslc | LAT | CD | 7 |
| gesla | MSL | SKN | 6 |
| bom | none | LAT | 5 |
| gesla | none | LLWLT | 5 |
| pegelonline | none | LAT | 5 |
| uhslc | MSL | none | 5 |
| dwr | MLLW | none | 4 |
| dwr | none | MLLW | 4 |
| uhslc | none | MLLW | 4 |
| cdec | none | MLLW | 3 |
| cmems | MSL | SKN | 3 |
| linz | LAT | CD | 3 |
| pegelonline | LAT | none | 3 |
| uhslc | MLLW | none | 3 |
| cdec | MLLW | none | 2 |
| cmems | none | MLWS | 2 |
| coops | LAT | none | 2 |
| dmi | MSL | DVR90 | 2 |
| gesla | MLLW | LAT | 2 |
| gesla | none | MLWS | 2 |
| pegelonline | MSL | none | 2 |
| refmar | LAT | none | 2 |
| refmar | none | LAT | 2 |
| uhslc | LAT | MLLW | 2 |
| uhslc | MLWS | LAT | 2 |
| bom | none | MLLW | 1 |
| gesla | MLLW | ZH | 1 |
| gesla | NLLW | none | 1 |
| ispra | MLWS | none | 1 |
| ispra | none | MLWS | 1 |
| jodc | none | LAT | 1 |
| linz | none | CD | 1 |
| marine-institute | LAT | none | 1 |
| uhslc | LAT | SKN | 1 |
| uhslc | MLLW | LAT | 1 |
| uhslc | none | LLWLT | 1 |
| uhslc | none | MLWS | 1 |

## Chart datums that moved

Stations whose chart datum keeps its name and moves by more than 50 cm: where its offset came from before and after, how far it and the station's mean sea level moved, and how far the chart datum stands below mean sea level before and after, in cm. A chart datum that moves with the mean level stands on another zero, and one that moves against it was reduced to another range.

| Station | Chart datum | From | Moved | MSL moved | Below MSL before | After |
| --- | --- | --- | --- | --- | --- | --- |
| cdec/NMR | MLLW | computed to fit | -105.3 | -109.0 | 41.7 | 45.4 |
| gesla/beaufort_river_at_beaufort_sc-2176603-usa-usgs | MLLW | slackwater-database to fit | -281.7 | -284.3 | 125.5 | 128.1 |
| gesla/boat_cove-rbct-nzl-ttw | LAT | slackwater-database to fit | 118.2 | 136.8 | 104.4 | 85.8 |
| gesla/calcasieu_river_at_cameron_la-8017118-usa-usgs | MLLW | slackwater-database to fit | 74.6 | 77.4 | 28.0 | 25.2 |
| gesla/cape_roberts-robt-nzl-ttw | LAT | slackwater-database to fit | 57.4 | 53.5 | 65.6 | 69.5 |
| gesla/half_tide_tug_harbour-h060010a-aus-bom | LAT | slackwater-database to fit | 53.2 | -3.6 | 269.5 | 326.3 |
| gesla/hirarako-0151-jpn-jodc_pahb | NLLW | slackwater-database to fit | -98.7 | -98.9 | 103.6 | 103.8 |
| gesla/korotiti_bay-gbit-nzl-ttw | LAT | slackwater-database to fit | -111.5 | 0.0 | 238.3 | 126.8 |
| gesla/lazarocardenas_flotador-15-mex-unam | LAT | slackwater-database to fit | -119.1 | -16.5 | 159.1 | 56.5 |
| gesla/liberty_island_at_approx_cntr_s_end-lib-usa-cdwr | MLLW | slackwater-database to fit | 233.0 | 227.4 | 61.7 | 67.3 |
| gesla/manila-370-phl-uhslc_fd | MLLW | slackwater-database to fit | -87.5 | -82.0 | 48.2 | 42.7 |
| gesla/matsumaeko-0121-jpn-jodc_pahb | NLLW | slackwater-database to fit | -83.3 | -83.8 | 22.2 | 22.7 |
| gesla/n_mokelumne_nr_walnut_grove_ca-11336685-usa-usgs | MLLW | slackwater-database to fit | -105.0 | -107.9 | 41.7 | 44.6 |
| gesla/puerto_angel-672-mex-unam_hist | LAT | slackwater-database to fit | 357.5 | 354.7 | 73.6 | 76.4 |
| gesla/puerto_vallarta-393-mex-unam_hist | LAT | slackwater-database to fit | 173.8 | 181.0 | 107.5 | 100.3 |
| gesla/rosslare-ros-irl-cmems | LAT | slackwater-database to fit | -58.0 | -5.7 | 158.9 | 106.6 |
| gesla/s_mokelumne_r_a_new_hope_br_nr_walnut_grove_ca-11336680-usa-usgs | MLLW | slackwater-database to computed | 319.0 | 315.9 | 42.1 | 45.2 |
| gesla/sims_bayou_at_houston_tx-8075500-usa-usgs | MLLW | slackwater-database to computed | 134.4 | 131.4 | 27.1 | 30.1 |
| gesla/socorro-090a-mex-uhslc_rq | LAT | slackwater-database to computed | -100.1 | -93.4 | 105.0 | 98.3 |
| gesla/soma-gs18-jpn-jodc_giaj | NLLW | slackwater-database to fit | -68.9 | -69.0 | 92.4 | 92.5 |
| gesla/thursday_island-h057022b-aus-bom | LAT | slackwater-database to fit | 52.0 | 0.0 | 138.1 | 190.1 |
| gesla/tomakomaihigashiko-0146-jpn-jodc_pahb | NLLW | slackwater-database to fit | -218.2 | -218.3 | 87.2 | 87.3 |
| gesla/tomakomainishiko-0136-jpn-jodc_pahb | NLLW | slackwater-database to fit | -216.3 | -216.5 | 87.7 | 87.9 |
| jodc/0112 | NLLW | computed to fit | -65.2 | -65.7 | 91.9 | 92.4 |
| jodc/0151 | NLLW | computed to fit | -98.6 | -98.9 | 103.6 | 103.9 |
| uhslc/370 | MLLW | computed to fit | -80.0 | -76.3 | 48.2 | 44.5 |
| usgs/08017118 | MLLW | computed to fit | 75.9 | 77.4 | 28.0 | 26.5 |
| usgs/11336680 | MLLW | computed to fit | 319.0 | 315.9 | 42.1 | 45.2 |
| usgs/11336685 | MLLW | computed to fit | -104.1 | -107.9 | 41.7 | 45.5 |

## Official chart datums

Stations with a chart datum as their agency publishes it, by source: how many, at how many the store's own offset to the chart datum is another value, as where the station's set is its fit's, and for those the median, the 90th percentile and the most the two stand apart, in cm.

| Source | Stations | Own differs | Apart, median | 90th percentile | Most |
| --- | --- | --- | --- | --- | --- |
| coops | 2096 | 362 | 9.3 | 18.6 | 46.8 |
| gesla | 1407 | 280 | 6.8 | 15.3 | 26.9 |
| cmems | 197 | 16 | 3.9 | 18.0 | 20.2 |
| bsh | 171 | 0 |  |  |  |
| uhslc | 123 | 102 | 7.4 | 13.5 | 26.9 |
| refmar | 104 | 0 |  |  |  |
| pegelonline | 89 | 0 |  |  |  |
| ea | 45 | 0 |  |  |  |
| bodc | 42 | 0 |  |  |  |
| kartverket | 33 | 0 |  |  |  |
| marine-institute | 20 | 18 | 3.5 | 11.2 | 20.2 |
| cco | 15 | 0 |  |  |  |
| linz | 4 | 0 |  |  |  |
| dwr | 1 | 1 | 16.0 | 16.0 | 16.0 |

## Frames

| Source | Before | After | Stations |
| --- | --- | --- | --- |
| usgs | unknown | unknown | 13459 |
| eccc | unknown | unknown | 2517 |
| gesla | unknown | unknown | 1857 |
| gesla | gauge | gauge | 1432 |
| usace | unknown | unknown | 1339 |
| gesla | source | gauge | 1325 |
| gesla | source | source | 942 |
| coops | gauge | source | 880 |
| coops | source | source | 855 |
| coops | unknown | unknown | 764 |
| rws | unknown | unknown | 587 |
| pegelonline | unknown | unknown | 533 |
| uhslc | source | gauge | 511 |
| gesla | gauge | unknown | 401 |
| usgs | source | gauge | 355 |
| coops | gauge | gauge | 354 |
| cmems | unknown | unknown | 328 |
| crms | unknown | unknown | 318 |
| gesla | unknown | gauge | 251 |
| gesla | gauge | source | 241 |
| cmems | source | source | 197 |
| gesla | source | unknown | 190 |
| bsh | source | source | 171 |
| pegelonline | source | source | 117 |
| crms | unknown | gauge | 111 |
| uhslc | unknown | unknown | 100 |
| usgs | unknown | gauge | 100 |
| cmems | unknown | gauge | 98 |
| refmar | source | gauge | 94 |
| cmems | source | unknown | 93 |
| jodc | source | gauge | 93 |
| rws | unknown | gauge | 84 |
| dmi | unknown | gauge | 76 |
| jma | unknown | gauge | 74 |
| coops | source | unknown | 61 |
| cmems | source | gauge | 60 |
| refmar | unknown | unknown | 56 |
| uhslc | source | unknown | 56 |
| usgs | source | unknown | 55 |
| smhi | source | gauge | 54 |
| unam | unknown | unknown | 54 |
| uhslc | source | source | 47 |
| ea | source | source | 45 |
| jodc | unknown | gauge | 33 |
| cdec | source | gauge | 32 |
| dwr | source | source | 32 |
| ispra | source | gauge | 29 |
| bodc | source | source | 28 |
| kartverket | gauge | gauge | 28 |
| uhslc | unknown | gauge | 26 |
| bom | source | gauge | 25 |
| sfwmd | unknown | gauge | 24 |
| usgs | source | source | 21 |
| pegelonline | source | gauge | 20 |
| dmi | unknown | unknown | 19 |
| marine-institute | source | gauge | 19 |
| gesla | unknown | source | 18 |
| coops | source | gauge | 15 |
| usace | unknown | gauge | 15 |
| bodc | source | gauge | 14 |
| imas-tasmania | unknown | unknown | 14 |
| dwr | source | gauge | 13 |
| jma | source | gauge | 13 |
| cco | source | gauge | 12 |
| pegelonline | unknown | source | 12 |
| rws | unknown | source | 12 |
| sfwmd | source | gauge | 12 |
| cmems | unknown | source | 11 |
| refmar | source | source | 11 |
| dwr | unknown | unknown | 10 |
| rws | source | gauge | 10 |
| smhi | unknown | gauge | 10 |
| crms | source | unknown | 9 |
| linz | source | gauge | 7 |
| linz | unknown | gauge | 7 |
| bom | unknown | gauge | 6 |
| crms | source | gauge | 6 |
| pegelonline | unknown | gauge | 6 |
| sfwmd | unknown | unknown | 6 |
| smhi | source | source | 6 |
| kartverket | gauge | source | 5 |
| pegelonline | source | unknown | 5 |
| refmar | unknown | gauge | 5 |
| refmar | unknown | source | 5 |
| dwr | source | unknown | 4 |
| dwr | unknown | gauge | 4 |
| marine-institute | source | source | 4 |
| cco | source | source | 3 |
| cdec | unknown | gauge | 3 |
| dmi | source | gauge | 3 |
| ispra | source | source | 3 |
| jma | unknown | unknown | 3 |
| linz | source | source | 3 |
| linz | unknown | unknown | 3 |
| usace | source | source | 3 |
| cdec | source | source | 2 |
| cdec | source | unknown | 2 |
| cdec | unknown | unknown | 2 |
| dwr | unknown | source | 2 |
| ea | unknown | unknown | 2 |
| ispra | unknown | gauge | 2 |
| refmar | source | unknown | 2 |
| bsh | unknown | unknown | 1 |
| coops | unknown | source | 1 |
| crms | source | source | 1 |
| dmi | unknown | source | 1 |
| eccc-wateroffice | unknown | unknown | 1 |
| ispra | source | unknown | 1 |
| ispra | unknown | unknown | 1 |
| linz | unknown | source | 1 |
| marine-institute | source | unknown | 1 |
| rws | source | source | 1 |
| sfwmd | source | source | 1 |
| smhi | unknown | source | 1 |
| uhslc | unknown | source | 1 |
| usace | source | gauge | 1 |
