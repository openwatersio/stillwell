# The per-station search across stations: results

Written by `scripts/station-test.ts`. 121 gauges, 121 with a 19-year window and 5 years after it, 110 with one 5 years earlier and 10 years after it. Errors are the RMS of the tidal-band residual on the years after a window, in millimeters. A free line must be 3 cycles over the record from every catalog line in the fit. The code has had no review.

## A. The arms

Means over gauges of each arm's error on the years after the latest window, and of its paired difference from the arm before it and from the standard fit, with the standard error over gauges.

| Arm | Lines (median) | Years after | Diurnal | Semidiurnal | Third-diurnal and up |
| --- | --- | --- | --- | --- | --- |
| standard | 71 | 61.6 | 24.4 | 28.3 | 24.7 |
| one pass | 260 | 55.6 | 23.9 | 24.0 | 17.9 |
| peaks | 134 | 55.7 | 23.8 | 24.1 | 18.0 |
| peaks and free | 173 | 55.5 | 23.7 | 24.4 | 17.4 |

| Difference | Gauges | Mean | SE | Better by 0.5 | Worse by 0.5 | Diurnal | Semidiurnal | Third-diurnal and up |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| one pass less standard | 121 | −5.98 | 1.08 | 74 | 1 | −0.56 | −4.34 | −6.81 |
| peaks less standard | 121 | −5.84 | 1.07 | 73 | 0 | −0.65 | −4.21 | −6.65 |
| peaks less one pass | 121 | +0.14 | 0.06 | 3 | 10 | −0.08 | +0.13 | +0.16 |
| peaks and free less standard | 121 | −6.03 | 1.17 | 77 | 8 | −0.77 | −3.97 | −7.33 |
| peaks and free less peaks | 121 | −0.20 | 0.18 | 25 | 15 | −0.12 | +0.24 | −0.68 |
| peaks and free less one pass | 121 | −0.06 | 0.21 | 21 | 16 | −0.20 | +0.36 | −0.52 |

## B. Horizon

Each arm's gain over the standard fit 1 to 5 and 6 to 10 years after the earlier window, means over the gauges with both. The criterion: the later gain is at least half the earlier.

| Arm | Gauges | Gain, years 1 to 5 | Gain, years 6 to 10 | Later less earlier | SE | Share kept | Criterion |
| --- | --- | --- | --- | --- | --- | --- | --- |
| one pass | 110 | 5.17 | 5.47 | +0.30 | 0.10 | 106% | passed |
| peaks | 110 | 5.09 | 5.36 | +0.27 | 0.10 | 105% | passed |
| peaks and free | 110 | 5.48 | 5.78 | +0.30 | 0.12 | 105% | passed |

The standard fit's own error: 55.8 mm at 1 to 5 years and 57.5 mm at 6 to 10, over the same gauges.

## C. Two windows

The share of the added lines' amplitude squared that is in lines both of a gauge's windows select, the windows being 5 years apart. The criterion: 80% or more.

| Lines | Gauges | Mean share | Lowest | Gauges at 80% or more | Criterion |
| --- | --- | --- | --- | --- | --- |
| Catalog names | 105 | 96% | 34% | 101 | failed |
| Free lines | 107 | 76% | 0% | 72 | failed |

## D. Kinds of station

- **Open coast with a small tide.** At most 10 lines added and a change on the years after within 0.3 mm.

| Gauge | Catalog lines added | Free lines | Standard | Peaks | Peaks and free | Criterion |
| --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) | 4 | 19 | 21.9 | 21.9 | 23.1 | failed |
| Kwajalein (`uhslc/055`) | 4 | 12 | 26.8 | 26.8 | 26.8 | failed |

- **No gauge worse than the one-pass catalog arm by more than 0.5 mm.** With free lines, 16 of 121 gauges are: failed. With catalog names alone, 10 are: failed.
- **Decoys.** 200 of 8712 decoys over these windows had a free line fitted on them, 2.3%: failed at 2%.

| Worse than the one-pass arm with free lines | By (mm) | Catalog names alone |
| --- | --- | --- |
| NANTES (`refmar/399`) | +12.08 | +4.71 |
| LE PELLERIN (`refmar/398`) | +7.52 | +4.04 |
| La Coruna (`uhslc/830`) | +6.41 | +0.05 |
| Balboa (`uhslc/302`) | +4.15 | +0.26 |
| Faraday (`uhslc/700`) | +2.45 | +0.13 |
| CORDEMAIS (`refmar/397`) | +1.64 | +1.49 |
| Valparaiso (`uhslc/081`) | +1.53 | +0.02 |
| Kushimoto (`uhslc/353`) | +1.33 | +0.04 |
| Honolulu (`coops/1612340`) | +1.25 | +0.05 |
| Pago Pago, American Samoa (`coops/1770000`) | +0.94 | +0.05 |
| Churchill (`uhslc/274`) | +0.78 | +0.07 |
| Callao (`uhslc/093`) | +0.71 | −0.00 |
| Kelang (`uhslc/140a`) | +0.66 | −0.52 |
| Papeete (`uhslc/015`) | +0.64 | +0.11 |
| Ko Lak (`uhslc/328`) | +0.64 | −0.04 |
| Broome (`uhslc/166`) | +0.64 | −0.15 |

## Each gauge

The latest window. Errors on the years after, lines added, lines over the bar in the standard fit's residual and in the final fit's, and the seconds the search took on one core.

| Gauge | Fitted | standard | one pass | peaks | peaks and free | Catalog lines added | Free lines | Standing before | after | Decoys fitted | Seconds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) | 2002 to 2020 | 21.9 | 21.8 | 21.9 | 23.1 | 4 | 19 | 27 | 6 | 1 | 23 |
| Kwajalein, Marshall Islands (`coops/1820000`) | 2002 to 2020 | 25.0 | 24.9 | 24.9 | 24.9 | 5 | 11 | 16 | 3 | 1 | 16 |
| Pago Pago, American Samoa (`coops/1770000`) | 2002 to 2020 | 18.1 | 17.9 | 17.9 | 18.8 | 7 | 14 | 24 | 6 | 2 | 17 |
| Eastport (`coops/8410140`) | 2002 to 2020 | 80.6 | 69.9 | 69.7 | 69.0 | 123 | 112 | 251 | 52 | 2 | 55 |
| Boston (`coops/8443970`) | 2002 to 2020 | 59.8 | 56.5 | 56.5 | 56.5 | 87 | 43 | 133 | 16 | 2 | 33 |
| The Battery (`coops/8518750`) | 2002 to 2020 | 71.0 | 70.1 | 70.1 | 69.8 | 74 | 52 | 142 | 20 | 0 | 31 |
| Philadelphia (`coops/8545240`) | 2002 to 2020 | 106.5 | 98.0 | 97.7 | 96.8 | 131 | 190 | 357 | 67 | 0 | 75 |
| Baltimore (`coops/8574680`) | 2002 to 2020 | 77.8 | 77.7 | 77.7 | 77.8 | 20 | 2 | 22 | 0 | 0 | 14 |
| Sewells Point (`coops/8638610`) | 2002 to 2020 | 44.5 | 44.4 | 44.4 | 44.3 | 37 | 22 | 59 | 1 | 1 | 17 |
| Charleston (`coops/8665530`) | 2002 to 2020 | 57.8 | 56.4 | 56.7 | 56.4 | 56 | 27 | 82 | 6 | 0 | 26 |
| Key West (`coops/8724580`) | 2002 to 2020 | 20.8 | 20.4 | 20.5 | 20.4 | 67 | 32 | 109 | 16 | 0 | 19 |
| Pensacola (`coops/8729840`) | 2002 to 2020 | 30.8 | 30.3 | 30.1 | 29.4 | 20 | 16 | 40 | 10 | 1 | 15 |
| Grand Isle (`coops/8761724`) | 2002 to 2020 | 28.9 | 28.8 | 28.8 | 28.8 | 7 | 5 | 14 | 4 | 0 | 16 |
| Galveston Pier 21 (`coops/8771450`) | 2002 to 2020 | 49.0 | 48.6 | 48.6 | 48.5 | 13 | 6 | 21 | 3 | 0 | 15 |
| San Diego (`coops/9410170`) | 2002 to 2020 | 18.7 | 17.3 | 17.4 | 17.1 | 36 | 35 | 85 | 19 | 2 | 24 |
| South Beach (`coops/9435380`) | 2002 to 2020 | 32.8 | 30.6 | 30.7 | 30.5 | 78 | 69 | 151 | 13 | 1 | 36 |
| Friday Harbor (`coops/9449880`) | 2002 to 2020 | 43.4 | 39.6 | 39.2 | 38.4 | 109 | 128 | 238 | 12 | 3 | 54 |
| Anchorage (`coops/9455920`) | 2002 to 2020 | 209.3 | 131.1 | 129.6 | 114.3 | 199 | 690 | 721 | 332 | 6 | 714 |
| Unalaska (`coops/9462620`) | 2002 to 2020 | 34.3 | 33.7 | 33.7 | 34.0 | 35 | 39 | 78 | 13 | 5 | 25 |
| Charlotte Amalie (`coops/9751639`) | 2002 to 2020 | 16.0 | 15.8 | 15.9 | 15.9 | 2 | 2 | 5 | 2 | 0 | 17 |
| Ålesund (`kartverket/AES`) | 2001 to 2019 | 48.4 | 47.9 | 47.9 | 47.9 | 83 | 38 | 123 | 9 | 0 | 25 |
| Andenes (`kartverket/ANX`) | 2001 to 2019 | 33.2 | 32.9 | 32.9 | 32.9 | 58 | 30 | 97 | 16 | 2 | 35 |
| Bergen (`kartverket/BGO`) | 2001 to 2019 | 38.5 | 37.7 | 37.8 | 37.7 | 110 | 41 | 143 | 8 | 0 | 34 |
| Bodø (`kartverket/BOO`) | 2001 to 2019 | 49.2 | 48.5 | 48.6 | 48.5 | 56 | 22 | 81 | 6 | 3 | 24 |
| Harstad (`kartverket/HAR`) | 2001 to 2019 | 32.3 | 31.8 | 31.8 | 31.7 | 85 | 38 | 128 | 12 | 3 | 34 |
| Heimsjøen (`kartverket/HEI`) | 2001 to 2019 | 40.4 | 39.8 | 39.9 | 39.8 | 79 | 34 | 124 | 17 | 1 | 29 |
| Hammerfest (`kartverket/HFT`) | 2001 to 2019 | 34.1 | 33.3 | 33.3 | 33.2 | 93 | 33 | 137 | 19 | 2 | 33 |
| Helgeroa (`kartverket/HRO`) | 2001 to 2019 | 64.7 | 63.7 | 63.9 | 63.9 | 48 | 12 | 61 | 4 | 0 | 19 |
| Honningsvåg (`kartverket/HVG`) | 2001 to 2019 | 32.8 | 32.0 | 32.0 | 32.0 | 85 | 30 | 125 | 16 | 1 | 29 |
| Kabelvåg (`kartverket/KAB`) | 2001 to 2019 | 53.8 | 52.9 | 53.0 | 52.9 | 75 | 31 | 103 | 8 | 2 | 28 |
| Kristiansund (`kartverket/KSU`) | 2001 to 2019 | 40.9 | 40.5 | 40.5 | 40.5 | 70 | 30 | 101 | 9 | 3 | 28 |
| Måløy (`kartverket/MAY`) | 2001 to 2019 | 42.6 | 42.3 | 42.4 | 42.3 | 69 | 29 | 105 | 11 | 2 | 27 |
| Narvik (`kartverket/NVK`) | 2001 to 2019 | 58.0 | 56.1 | 56.3 | 56.1 | 93 | 41 | 134 | 8 | 3 | 33 |
| Ny-Ålesund (`kartverket/NYA`) | 2001 to 2019 | 25.6 | 25.4 | 25.4 | 25.4 | 55 | 23 | 90 | 14 | 0 | 25 |
| Oscarsborg (`kartverket/OSC`) | 2001 to 2019 | 71.6 | 70.3 | 70.4 | 70.4 | 48 | 11 | 62 | 4 | 0 | 19 |
| Rørvik (`kartverket/RVK`) | 2001 to 2019 | 42.7 | 42.2 | 42.3 | 42.2 | 88 | 33 | 127 | 15 | 3 | 31 |
| Stavanger (`kartverket/SVG`) | 2001 to 2019 | 44.1 | 42.2 | 42.3 | 42.3 | 115 | 38 | 149 | 7 | 0 | 35 |
| Tromsø (`kartverket/TOS`) | 2001 to 2019 | 34.5 | 32.7 | 32.7 | 32.6 | 129 | 66 | 224 | 51 | 3 | 70 |
| Trondheim (`kartverket/TRD`) | 2001 to 2019 | 45.8 | 44.5 | 44.6 | 44.4 | 78 | 36 | 117 | 10 | 2 | 29 |
| Tregde (`kartverket/TRG`) | 2001 to 2019 | 55.0 | 54.4 | 54.5 | 54.5 | 50 | 16 | 73 | 10 | 0 | 17 |
| Vardø (`kartverket/VAW`) | 2001 to 2019 | 36.4 | 35.3 | 35.4 | 35.2 | 63 | 30 | 99 | 13 | 1 | 31 |
| Viker (`kartverket/VIK`) | 2001 to 2019 | 64.8 | 63.7 | 63.9 | 63.8 | 64 | 16 | 78 | 3 | 0 | 28 |
| Vlissingen (`rws/vlissingen`) | 2001 to 2019 | 162.5 | 133.3 | 134.0 | 132.5 | 159 | 144 | 295 | 63 | 0 | 70 |
| Hoek van Holland (`rws/hoekvanholland`) | 2001 to 2019 | 144.3 | 123.5 | 124.1 | 122.9 | 152 | 125 | 264 | 45 | 0 | 91 |
| IJmuiden, buitenhaven (`rws/ijmuiden.buitenhaven`) | 2001 to 2019 | 150.4 | 130.4 | 131.2 | 130.1 | 129 | 81 | 189 | 25 | 0 | 66 |
| Den Helder, Marsdiep (`rws/denhelder.marsdiep`) | 2001 to 2019 | 129.4 | 114.9 | 115.5 | 114.7 | 141 | 84 | 181 | 20 | 0 | 71 |
| Harlingen, Waddenzee (`rws/harlingen.waddenzee`) | 2001 to 2019 | 151.1 | 134.4 | 134.9 | 133.8 | 154 | 149 | 244 | 36 | 0 | 67 |
| BORKUM FISCHERBALJE (`pegelonline/9340020`) | 2001 to 2019 | 141.1 | 128.1 | 128.6 | 128.0 | 139 | 94 | 251 | 41 | 0 | 52 |
| HELGOLAND BINNENHAFEN (`pegelonline/9510070`) | 2001 to 2019 | 137.4 | 127.6 | 128.0 | 127.6 | 123 | 41 | 170 | 13 | 0 | 37 |
| CUXHAVEN STEUBENHÖFT (`pegelonline/5990020`) | 2001 to 2019 | 178.0 | 159.5 | 160.2 | 159.1 | 140 | 102 | 254 | 31 | 0 | 52 |
| HUSUM (`pegelonline/9530020`) | 2001 to 2019 | 218.9 | 194.1 | 195.0 | 193.6 | 113 | 48 | 160 | 7 | 0 | 37 |
| HAMBURG ST. PAULI (`pegelonline/5952050`) | 2001 to 2019 | 286.4 | 250.4 | 250.7 | 246.6 | 172 | 292 | 560 | 153 | 1 | 121 |
| Faraday (`uhslc/700`) | 1995 to 2013 | 50.8 | 50.6 | 50.7 | 53.1 | 14 | 54 | 65 | 23 | 6 | 27 |
| Wellington (`uhslc/071`) | 1998 to 2016 | 36.5 | 36.1 | 36.1 | 35.0 | 46 | 55 | 102 | 6 | 3 | 27 |
| Spring Bay (`uhslc/335`) | 1998 to 2016 | 24.7 | 24.4 | 24.4 | 24.5 | 28 | 69 | 103 | 12 | 3 | 30 |
| Fort Denison, Sydney (`uhslc/333`) | 1998 to 2016 | 20.2 | 19.8 | 19.8 | 19.7 | 46 | 58 | 107 | 9 | 0 | 28 |
| Brisbane (`uhslc/331`) | 1998 to 2016 | 34.9 | 31.5 | 31.6 | 31.3 | 120 | 126 | 259 | 30 | 1 | 56 |
| Fremantle (`uhslc/175`) | 1998 to 2016 | 31.1 | 30.8 | 30.8 | 30.5 | 41 | 43 | 83 | 3 | 0 | 25 |
| Darwin (`uhslc/168`) | 1998 to 2016 | 70.3 | 54.5 | 54.2 | 52.3 | 167 | 511 | 669 | 61 | 7 | 339 |
| Broome (`uhslc/166`) | 1998 to 2016 | 62.1 | 48.8 | 48.6 | 49.4 | 150 | 139 | 255 | 20 | 1 | 98 |
| Port Hedland (`uhslc/169`) | 1998 to 2016 | 47.1 | 40.5 | 40.6 | 40.2 | 125 | 117 | 226 | 10 | 3 | 78 |
| Townsville (`uhslc/334`) | 1998 to 2016 | 36.8 | 34.4 | 34.7 | 34.5 | 97 | 64 | 168 | 18 | 1 | 37 |
| Booby Island (`uhslc/336`) | 1998 to 2016 | 59.3 | 51.3 | 50.4 | 49.0 | 129 | 248 | 366 | 28 | 4 | 133 |
| Wyndham (`uhslc/165a`) | 1998 to 2016 | 122.1 | 80.1 | 79.7 | 72.6 | 202 | 669 | 838 | 144 | 7 | 516 |
| Valparaiso (`uhslc/081`) | 1995 to 2013 | 29.3 | 29.2 | 29.2 | 30.7 | 9 | 60 | 57 | 21 | 9 | 31 |
| Puerto Montt (`uhslc/684`) | 1995 to 2013 | 73.9 | 67.5 | 67.2 | 66.6 | 68 | 36 | 118 | 22 | 0 | 30 |
| Callao (`uhslc/093`) | 1998 to 2016 | 13.6 | 13.5 | 13.5 | 14.3 | 5 | 5 | 11 | 2 | 3 | 17 |
| Papeete (`uhslc/015`) | 1998 to 2016 | 18.2 | 18.0 | 18.1 | 18.7 | 5 | 24 | 34 | 13 | 3 | 21 |
| Rarotonga (`uhslc/023`) | 1998 to 2016 | 14.2 | 14.2 | 14.2 | 14.3 | 8 | 13 | 24 | 5 | 1 | 19 |
| Port Louis (`uhslc/103`) | 1998 to 2016 | 25.8 | 25.7 | 25.7 | 26.0 | 5 | 6 | 12 | 2 | 3 | 14 |
| Zanzibar (`uhslc/151`) | 1998 to 2016 | 28.0 | 26.2 | 26.6 | 26.1 | 26 | 32 | 63 | 10 | 0 | 22 |
| Lamu (`uhslc/149`) | 1998 to 2016 | 28.9 | 25.9 | 25.9 | 25.8 | 110 | 100 | 208 | 18 | 1 | 47 |
| Cocos (`uhslc/171`) | 1998 to 2016 | 17.3 | 17.1 | 17.1 | 17.1 | 9 | 5 | 16 | 3 | 0 | 15 |
| Manila (`uhslc/370`) | 1998 to 2016 | 26.9 | 25.3 | 25.4 | 25.4 | 11 | 11 | 29 | 8 | 2 | 15 |
| Ko Lak (`uhslc/328`) | 1996 to 2014 | 49.9 | 48.8 | 48.7 | 49.4 | 25 | 10 | 44 | 10 | 0 | 12 |
| Geting (`uhslc/326a`) | 1994 to 2012 | 48.3 | 46.7 | 46.6 | 46.2 | 34 | 25 | 57 | 4 | 2 | 23 |
| Kuantan (`uhslc/322a`) | 1996 to 2014 | 51.9 | 48.2 | 48.4 | 48.5 | 54 | 34 | 88 | 5 | 3 | 26 |
| Kelang (`uhslc/140a`) | 1998 to 2016 | 135.8 | 128.1 | 127.5 | 128.7 | 134 | 78 | 199 | 24 | 2 | 44 |
| Tanjong Pagar (`uhslc/699`) | 1998 to 2016 | 45.8 | 41.6 | 41.4 | 39.7 | 130 | 171 | 285 | 15 | 5 | 71 |
| Quarry Bay (`uhslc/329`) | 1998 to 2016 | 53.5 | 49.1 | 49.3 | 49.5 | 80 | 53 | 152 | 26 | 6 | 22 |
| Kota Kinabalu (`uhslc/386a`) | 1998 to 2016 | 26.2 | 24.4 | 24.3 | 24.2 | 16 | 16 | 38 | 11 | 2 | 19 |
| Sandakan (`uhslc/389a`) | 1998 to 2016 | 34.8 | 29.8 | 30.1 | 29.7 | 89 | 104 | 191 | 17 | 4 | 59 |
| Naha (`uhslc/355`) | 1998 to 2016 | 17.3 | 16.8 | 16.8 | 16.7 | 37 | 22 | 63 | 8 | 1 | 26 |
| Nagasaki (`uhslc/362`) | 1998 to 2016 | 28.5 | 27.6 | 27.7 | 27.6 | 60 | 40 | 107 | 11 | 1 | 26 |
| Kushimoto (`uhslc/353`) | 1998 to 2016 | 32.1 | 32.0 | 32.1 | 33.3 | 17 | 87 | 98 | 23 | 9 | 34 |
| Toyama (`uhslc/349`) | 1998 to 2016 | 22.4 | 22.3 | 22.3 | 22.3 | 14 | 15 | 32 | 3 | 0 | 13 |
| Hakodate (`uhslc/364`) | 1998 to 2016 | 24.2 | 23.9 | 23.9 | 23.8 | 34 | 62 | 95 | 3 | 5 | 29 |
| Wakkanai (`uhslc/360`) | 1998 to 2016 | 28.5 | 28.2 | 28.3 | 28.2 | 36 | 33 | 72 | 4 | 1 | 24 |
| Abashiri (`uhslc/347`) | 1998 to 2016 | 23.6 | 23.1 | 23.2 | 22.9 | 49 | 59 | 117 | 13 | 3 | 29 |
| Ceuta (`uhslc/207`) | 1994 to 2012 | 26.8 | 26.1 | 26.2 | 26.1 | 32 | 18 | 52 | 4 | 2 | 21 |
| La Coruna (`uhslc/830`) | 1994 to 2012 | 75.9 | 75.8 | 75.9 | 82.3 | 14 | 35 | 42 | 13 | 4 | 22 |
| Ponta Delgada (`uhslc/211`) | 1998 to 2016 | 17.3 | 16.9 | 16.9 | 16.9 | 14 | 21 | 39 | 9 | 3 | 20 |
| St. John's (`uhslc/276`) | 1995 to 2013 | 70.0 | 69.8 | 69.8 | 69.9 | 15 | 10 | 25 | 2 | 1 | 19 |
| Churchill (`uhslc/274`) | 1995 to 2013 | 103.8 | 100.0 | 100.1 | 100.8 | 102 | 92 | 198 | 21 | 6 | 60 |
| Prudhoe Bay (`uhslc/579`) | 1998 to 2016 | 44.2 | 44.1 | 44.1 | 44.1 | 11 | 3 | 15 | 1 | 1 | 12 |
| Victoria (`uhslc/543a`) | 1995 to 2013 | 40.0 | 36.8 | 36.7 | 36.3 | 108 | 109 | 159 | 10 | 3 | 68 |
| Prince Rupert (`uhslc/540`) | 1995 to 2013 | 48.0 | 46.3 | 46.3 | 46.1 | 93 | 102 | 228 | 50 | 3 | 47 |
| Astoria (`uhslc/572a`) | 1998 to 2016 | 44.1 | 39.4 | 39.0 | 37.9 | 148 | 211 | 359 | 31 | 2 | 128 |
| Balboa (`uhslc/302`) | 1995 to 2013 | 141.3 | 140.4 | 140.6 | 144.5 | 32 | 26 | 54 | 10 | 4 | 42 |
| San Juan (`uhslc/245`) | 1998 to 2016 | 19.2 | 18.8 | 18.9 | 18.9 | 13 | 17 | 29 | 0 | 1 | 15 |
| Kwajalein (`uhslc/055`) | 1998 to 2016 | 26.8 | 26.8 | 26.8 | 26.8 | 4 | 12 | 15 | 2 | 0 | 19 |
| Wilmington (`uhslc/750a`) | 1998 to 2016 | 67.5 | 63.1 | 63.2 | 63.0 | 117 | 77 | 204 | 24 | 1 | 46 |
| BREST (`refmar/3`) | 1997 to 2015 | 49.2 | 43.3 | 43.2 | 42.7 | 113 | 57 | 179 | 23 | 2 | 39 |
| SAINT-MALO (`refmar/410`) | 1997 to 2015 | 116.2 | 78.9 | 78.9 | 77.2 | 103 | 64 | 185 | 29 | 0 | 39 |
| LE HAVRE (`refmar/4`) | 1997 to 2015 | 112.7 | 72.9 | 73.0 | 72.6 | 170 | 96 | 281 | 43 | 1 | 60 |
| DUNKERQUE (`refmar/2`) | 1997 to 2015 | 135.7 | 111.5 | 111.9 | 111.3 | 152 | 98 | 264 | 37 | 0 | 56 |
| SAINT-NAZAIRE (`refmar/37`) | 1997 to 2015 | 69.3 | 59.8 | 59.9 | 59.2 | 105 | 63 | 148 | 11 | 1 | 37 |
| NANTES (`refmar/399`) | 1997 to 2015 | 227.0 | 185.7 | 190.4 | 197.8 | 161 | 213 | 368 | 97 | 0 | 129 |
| CORDEMAIS (`refmar/397`) | 1997 to 2015 | 144.6 | 112.8 | 114.3 | 114.4 | 135 | 119 | 230 | 48 | 0 | 77 |
| LE PELLERIN (`refmar/398`) | 1997 to 2015 | 188.0 | 151.4 | 155.4 | 158.9 | 150 | 166 | 280 | 73 | 1 | 75 |
| BAYONNE BOUCAU (`refmar/94`) | 1997 to 2015 | 57.0 | 57.6 | 57.5 | 57.0 | 101 | 107 | 244 | 76 | 1 | 42 |
| TOULON (`refmar/68`) | 1997 to 2015 | 19.6 | 19.5 | 19.5 | 19.5 | 5 | 1 | 9 | 3 | 0 | 13 |
| AJACCIO (`refmar/300`) | 1997 to 2015 | 17.0 | 17.0 | 17.0 | 17.0 | 8 | 4 | 14 | 2 | 2 | 12 |
| POINTE DES GALETS (`refmar/110`) | 1997 to 2015 | 26.8 | 26.8 | 26.7 | 26.9 | 3 | 10 | 15 | 4 | 0 | 17 |
| Ölands Norra Udde (`smhi/2083`) | 2002 to 2020 | 29.4 | 29.4 | 29.4 | 29.4 | 0 | 0 | 1 | 1 | 0 | 6 |
| Stockholm-Skeppsholmen (`smhi/2069`) | 2002 to 2020 | 29.4 | 29.4 | 29.4 | 29.4 | 0 | 3 | 3 | 0 | 0 | 9 |
| Kungsholmsfort (`smhi/2088`) | 2002 to 2020 | 53.0 | 53.0 | 53.0 | 53.0 | 0 | 0 | 0 | 0 | 0 | 6 |
| Ratan (`smhi/2056`) | 2002 to 2020 | 42.5 | 42.5 | 42.5 | 42.5 | 0 | 0 | 0 | 0 | 0 | 6 |
| Kalix-Storön (`smhi/2157`) | 2002 to 2020 | 53.8 | 53.8 | 53.8 | 53.8 | 0 | 0 | 0 | 0 | 0 | 6 |
| Smögen (`smhi/2111`) | 2002 to 2020 | 59.1 | 57.9 | 58.1 | 58.1 | 40 | 7 | 47 | 1 | 0 | 15 |
| Stenungsund (`smhi/2110`) | 2002 to 2020 | 63.7 | 62.7 | 63.0 | 63.1 | 31 | 12 | 44 | 1 | 0 | 13 |

## The earlier window

Errors 1 to 5 and 6 to 10 years after.

| Gauge | Fitted | standard: 1 to 5 | 6 to 10 | one pass: 1 to 5 | 6 to 10 | peaks: 1 to 5 | 6 to 10 | peaks and free: 1 to 5 | 6 to 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) | 1997 to 2015 | 23.7 | 22.1 | 23.7 | 21.9 | 23.7 | 22.0 | 23.7 | 22.2 |
| Kwajalein, Marshall Islands (`coops/1820000`) | 1997 to 2015 | 27.0 | 25.0 | 26.9 | 24.9 | 26.9 | 24.9 | 27.0 | 24.9 |
| Pago Pago, American Samoa (`coops/1770000`) | 1997 to 2015 | 20.9 | 18.1 | 20.8 | 17.9 | 20.8 | 18.0 | 20.6 | 18.6 |
| Eastport (`coops/8410140`) | 1997 to 2015 | 79.8 | 81.5 | 71.2 | 71.0 | 71.3 | 70.9 | 70.8 | 70.3 |
| Boston (`coops/8443970`) | 1997 to 2015 | 64.5 | 59.8 | 61.7 | 56.5 | 61.8 | 56.5 | 61.7 | 56.4 |
| The Battery (`coops/8518750`) | 1997 to 2015 | 74.5 | 71.3 | 73.5 | 70.4 | 73.6 | 70.4 | 73.4 | 70.1 |
| Philadelphia (`coops/8545240`) | 1997 to 2015 | 106.0 | 108.8 | 97.6 | 100.6 | 97.9 | 100.3 | 97.2 | 99.5 |
| Baltimore (`coops/8574680`) | 1997 to 2015 | 80.4 | 77.8 | 80.2 | 77.7 | 80.3 | 77.7 | 80.3 | 77.7 |
| Sewells Point (`coops/8638610`) | 1997 to 2015 | 47.0 | 44.5 | 46.9 | 44.4 | 46.9 | 44.4 | 46.9 | 44.4 |
| Charleston (`coops/8665530`) | 1997 to 2015 | 60.7 | 57.9 | 59.2 | 56.5 | 59.4 | 56.7 | 59.2 | 56.6 |
| Key West (`coops/8724580`) | 1997 to 2015 | 21.1 | 20.9 | 20.7 | 20.6 | 20.7 | 20.6 | 20.7 | 20.5 |
| Pensacola (`coops/8729840`) | 1997 to 2015 | 30.8 | 32.0 | 30.3 | 31.5 | 30.2 | 31.4 | 30.3 | 31.2 |
| Grand Isle (`coops/8761724`) | 1997 to 2015 | 28.5 | 29.5 | 28.2 | 29.4 | 28.2 | 29.4 | 28.2 | 29.4 |
| Galveston Pier 21 (`coops/8771450`) | 1997 to 2015 | 50.8 | 49.1 | 50.4 | 48.7 | 50.3 | 48.7 | 50.3 | 48.6 |
| San Diego (`coops/9410170`) | 1997 to 2015 | 18.0 | 18.8 | 17.1 | 17.4 | 17.1 | 17.5 | 17.0 | 17.3 |
| South Beach (`coops/9435380`) | 1997 to 2015 | 30.7 | 33.0 | 29.2 | 30.8 | 29.3 | 31.0 | 29.1 | 30.7 |
| Friday Harbor (`coops/9449880`) | 1997 to 2015 | 42.1 | 43.5 | 39.6 | 39.6 | 39.4 | 39.3 | 38.7 | 38.9 |
| Anchorage (`coops/9455920`) | 1997 to 2015 | 199.9 | 216.0 | 124.5 | 141.9 | 123.7 | 140.6 | 113.0 | 132.5 |
| Unalaska (`coops/9462620`) | 1997 to 2015 | 31.5 | 34.4 | 31.1 | 33.8 | 31.1 | 33.8 | 31.2 | 34.0 |
| Charlotte Amalie (`coops/9751639`) | 1997 to 2015 | 16.4 | 16.0 | 16.2 | 15.9 | 16.3 | 16.0 | 16.3 | 16.0 |
| Ålesund (`kartverket/AES`) | 1996 to 2014 | 47.1 | 48.4 | 46.4 | 48.0 | 46.5 | 48.0 | 46.4 | 48.0 |
| Andenes (`kartverket/ANX`) | 1996 to 2014 | 32.3 | 33.2 | 31.9 | 32.9 | 31.9 | 32.9 | 31.8 | 32.9 |
| Bergen (`kartverket/BGO`) | 1996 to 2014 | 37.2 | 38.5 | 36.3 | 37.7 | 36.4 | 37.8 | 36.4 | 37.8 |
| Bodø (`kartverket/BOO`) | 1996 to 2014 | 48.0 | 49.2 | 47.2 | 48.6 | 47.2 | 48.6 | 47.2 | 48.6 |
| Harstad (`kartverket/HAR`) | 1996 to 2014 | 31.4 | 32.4 | 30.5 | 31.9 | 30.5 | 31.9 | 30.5 | 31.8 |
| Heimsjøen (`kartverket/HEI`) | 1996 to 2014 | 38.8 | 40.5 | 38.1 | 39.9 | 38.1 | 40.0 | 38.1 | 39.9 |
| Hammerfest (`kartverket/HFT`) | 1996 to 2014 | 31.9 | 34.1 | 31.1 | 33.4 | 31.1 | 33.4 | 31.0 | 33.3 |
| Helgeroa (`kartverket/HRO`) | 1996 to 2014 | 63.1 | 64.7 | 62.7 | 63.7 | 62.7 | 63.8 | 62.7 | 63.8 |
| Honningsvåg (`kartverket/HVG`) | 1996 to 2014 | 31.2 | 32.9 | 30.4 | 32.1 | 30.4 | 32.2 | 30.3 | 32.1 |
| Kabelvåg (`kartverket/KAB`) | 1996 to 2014 | 51.2 | 53.9 | 50.1 | 53.0 | 50.1 | 53.1 | 50.0 | 53.0 |
| Kristiansund (`kartverket/KSU`) | 1996 to 2014 | 39.4 | 40.9 | 38.8 | 40.6 | 38.8 | 40.6 | 38.8 | 40.6 |
| Måløy (`kartverket/MAY`) | 1996 to 2014 | 40.9 | 42.7 | 40.4 | 42.4 | 40.5 | 42.4 | 40.4 | 42.4 |
| Narvik (`kartverket/NVK`) | 1996 to 2014 | 56.5 | 58.0 | 54.3 | 56.2 | 54.3 | 56.3 | 54.2 | 56.2 |
| Ny-Ålesund (`kartverket/NYA`) | 1996 to 2014 | 24.8 | 25.6 | 24.4 | 25.4 | 24.4 | 25.4 | 24.4 | 25.4 |
| Oscarsborg (`kartverket/OSC`) | 1996 to 2014 | 70.9 | 71.6 | 70.1 | 70.2 | 70.2 | 70.3 | 70.2 | 70.3 |
| Rørvik (`kartverket/RVK`) | 1996 to 2014 | 41.5 | 42.8 | 40.9 | 42.3 | 40.9 | 42.4 | 40.8 | 42.3 |
| Stavanger (`kartverket/SVG`) | 1996 to 2014 | 44.3 | 44.1 | 42.3 | 42.2 | 42.4 | 42.3 | 42.3 | 42.3 |
| Tromsø (`kartverket/TOS`) | 1996 to 2014 | 33.0 | 34.6 | 31.1 | 32.8 | 31.1 | 32.9 | 31.0 | 32.9 |
| Trondheim (`kartverket/TRD`) | 1996 to 2014 | 44.1 | 45.9 | 42.6 | 44.6 | 42.7 | 44.7 | 42.4 | 44.6 |
| Tregde (`kartverket/TRG`) | 1996 to 2014 | 54.5 | 55.0 | 54.2 | 54.4 | 54.2 | 54.4 | 54.2 | 54.4 |
| Vardø (`kartverket/VAW`) | 1996 to 2014 | 35.1 | 36.5 | 34.1 | 35.5 | 34.1 | 35.6 | 34.1 | 35.5 |
| Viker (`kartverket/VIK`) | 1996 to 2014 | 64.6 | 64.8 | 64.0 | 63.6 | 64.1 | 63.8 | 64.1 | 63.8 |
| Vlissingen (`rws/vlissingen`) | 1996 to 2014 | 156.2 | 162.0 | 131.1 | 133.0 | 131.5 | 133.4 | 130.6 | 132.9 |
| Hoek van Holland (`rws/hoekvanholland`) | 1996 to 2014 | 140.4 | 144.5 | 121.4 | 123.9 | 121.7 | 124.5 | 121.0 | 124.0 |
| IJmuiden, buitenhaven (`rws/ijmuiden.buitenhaven`) | 1996 to 2014 | 146.9 | 150.5 | 128.6 | 130.5 | 128.9 | 131.2 | 128.3 | 130.5 |
| Den Helder, Marsdiep (`rws/denhelder.marsdiep`) | 1996 to 2014 | 127.3 | 129.5 | 114.0 | 115.1 | 114.2 | 115.7 | 113.9 | 115.2 |
| Harlingen, Waddenzee (`rws/harlingen.waddenzee`) | 1996 to 2014 | 144.1 | 151.6 | 131.1 | 135.2 | 131.4 | 135.6 | 130.9 | 135.0 |
| Faraday (`uhslc/700`) | 1990 to 2008 | 46.3 | 50.8 | 45.7 | 50.6 | 45.8 | 50.7 | 48.2 | 53.4 |
| Wellington (`uhslc/071`) | 1993 to 2011 | 37.3 | 36.4 | 36.8 | 36.0 | 36.9 | 36.1 | 36.0 | 35.1 |
| Spring Bay (`uhslc/335`) | 1993 to 2011 | 26.2 | 25.7 | 25.8 | 25.5 | 25.8 | 25.5 | 25.7 | 25.4 |
| Fort Denison, Sydney (`uhslc/333`) | 1993 to 2011 | 21.6 | 20.8 | 21.1 | 20.4 | 21.1 | 20.4 | 21.2 | 20.5 |
| Brisbane (`uhslc/331`) | 1993 to 2011 | 33.8 | 34.9 | 30.9 | 31.6 | 31.0 | 31.7 | 31.0 | 32.1 |
| Fremantle (`uhslc/175`) | 1993 to 2011 | 29.7 | 31.2 | 29.1 | 30.9 | 29.1 | 31.0 | 28.8 | 30.7 |
| Darwin (`uhslc/168`) | 1993 to 2011 | 66.9 | 70.5 | 51.0 | 54.9 | 50.8 | 54.6 | 47.8 | 51.4 |
| Broome (`uhslc/166`) | 1993 to 2011 | 60.2 | 61.6 | 48.7 | 48.2 | 48.7 | 48.1 | 46.9 | 47.0 |
| Port Hedland (`uhslc/169`) | 1993 to 2011 | 46.6 | 46.9 | 40.0 | 40.4 | 40.0 | 40.4 | 39.4 | 40.1 |
| Townsville (`uhslc/334`) | 1993 to 2011 | 37.9 | 37.1 | 35.4 | 34.8 | 35.9 | 34.8 | 35.3 | 34.6 |
| Booby Island (`uhslc/336`) | 1993 to 2011 | 66.2 | 62.4 | 59.0 | 54.9 | 58.3 | 54.0 | 56.5 | 52.4 |
| Wyndham (`uhslc/165a`) | 1993 to 2011 | 127.8 | 123.9 | 94.2 | 82.9 | 93.5 | 82.4 | 85.1 | 71.3 |
| Valparaiso (`uhslc/081`) | 1990 to 2008 | 37.0 | 29.1 | 36.7 | 29.0 | 36.8 | 29.1 | 36.6 | 29.5 |
| Puerto Montt (`uhslc/684`) | 1990 to 2008 | 98.1 | 86.5 | 90.4 | 81.3 | 92.0 | 82.3 | 92.0 | 77.4 |
| Callao (`uhslc/093`) | 1993 to 2011 | 14.9 | 13.5 | 14.7 | 13.4 | 14.8 | 13.4 | 15.0 | 14.0 |
| Papeete (`uhslc/015`) | 1993 to 2011 | 21.6 | 18.2 | 21.6 | 18.1 | 21.6 | 18.1 | 23.2 | 18.2 |
| Rarotonga (`uhslc/023`) | 1993 to 2011 | 13.7 | 14.2 | 13.6 | 14.2 | 13.6 | 14.2 | 13.6 | 14.1 |
| Port Louis (`uhslc/103`) | 1993 to 2011 | 25.4 | 26.1 | 25.2 | 26.1 | 25.3 | 26.1 | 25.3 | 26.1 |
| Zanzibar (`uhslc/151`) | 1993 to 2011 | 28.1 | 28.0 | 26.1 | 26.3 | 26.3 | 26.5 | 26.0 | 26.5 |
| Cocos (`uhslc/171`) | 1993 to 2011 | 18.7 | 17.3 | 18.2 | 17.1 | 18.2 | 17.1 | 18.2 | 17.1 |
| Manila (`uhslc/370`) | 1993 to 2011 | 26.0 | 27.8 | 25.6 | 26.2 | 25.7 | 26.3 | 25.7 | 28.8 |
| Ko Lak (`uhslc/328`) | 1991 to 2009 | 65.1 | 48.6 | 64.5 | 47.4 | 64.4 | 47.4 | 64.4 | 47.3 |
| Kuantan (`uhslc/322a`) | 1991 to 2009 | 51.0 | 52.8 | 46.9 | 49.2 | 46.8 | 49.4 | 46.2 | 48.6 |
| Kelang (`uhslc/140a`) | 1993 to 2011 | 98.8 | 135.6 | 91.3 | 128.3 | 91.0 | 127.5 | 91.5 | 126.7 |
| Tanjong Pagar (`uhslc/699`) | 1993 to 2011 | 45.7 | 45.9 | 42.0 | 41.7 | 41.9 | 41.5 | 40.0 | 39.7 |
| Quarry Bay (`uhslc/329`) | 1993 to 2011 | 50.7 | 53.8 | 47.4 | 49.5 | 47.5 | 49.7 | 47.7 | 49.6 |
| Kota Kinabalu (`uhslc/386a`) | 1993 to 2011 | 25.3 | 26.3 | 24.6 | 24.4 | 24.6 | 24.3 | 24.5 | 24.1 |
| Sandakan (`uhslc/389a`) | 1993 to 2011 | 33.3 | 34.7 | 29.7 | 29.8 | 29.6 | 29.7 | 28.8 | 28.5 |
| Naha (`uhslc/355`) | 1993 to 2011 | 18.5 | 17.3 | 18.2 | 16.8 | 18.2 | 16.9 | 18.0 | 16.8 |
| Nagasaki (`uhslc/362`) | 1993 to 2011 | 26.9 | 30.7 | 26.1 | 29.9 | 26.2 | 29.9 | 26.0 | 29.9 |
| Kushimoto (`uhslc/353`) | 1993 to 2011 | 29.1 | 33.9 | 29.0 | 33.8 | 29.0 | 33.8 | 29.4 | 34.4 |
| Toyama (`uhslc/349`) | 1993 to 2011 | 21.3 | 22.5 | 21.2 | 22.4 | 21.3 | 22.5 | 21.2 | 22.5 |
| Hakodate (`uhslc/364`) | 1993 to 2011 | 24.7 | 24.2 | 24.4 | 23.9 | 24.4 | 23.9 | 24.3 | 23.8 |
| Wakkanai (`uhslc/360`) | 1993 to 2011 | 28.8 | 28.7 | 28.6 | 28.4 | 28.6 | 28.4 | 28.5 | 28.3 |
| Abashiri (`uhslc/347`) | 1993 to 2011 | 25.5 | 23.8 | 24.9 | 23.3 | 24.9 | 23.3 | 24.8 | 23.2 |
| Ponta Delgada (`uhslc/211`) | 1993 to 2011 | 16.6 | 18.3 | 16.4 | 18.0 | 16.3 | 18.0 | 16.5 | 18.3 |
| St. John's (`uhslc/276`) | 1990 to 2008 | 63.8 | 70.0 | 63.4 | 69.8 | 63.6 | 69.9 | 63.6 | 69.9 |
| Churchill (`uhslc/274`) | 1990 to 2008 | 82.8 | 116.7 | 78.4 | 113.6 | 78.5 | 113.6 | 79.1 | 112.2 |
| Prudhoe Bay (`uhslc/579`) | 1993 to 2011 | 40.8 | 44.2 | 40.7 | 44.1 | 40.7 | 44.1 | 40.7 | 44.1 |
| Victoria (`uhslc/543a`) | 1990 to 2008 | 39.8 | 40.0 | 36.4 | 36.8 | 36.5 | 36.8 | 36.0 | 36.4 |
| Prince Rupert (`uhslc/540`) | 1990 to 2008 | 50.2 | 47.3 | 48.6 | 45.6 | 48.9 | 45.9 | 48.8 | 45.7 |
| Astoria (`uhslc/572a`) | 1993 to 2011 | 42.7 | 45.2 | 38.0 | 40.8 | 37.4 | 40.4 | 36.4 | 39.4 |
| Balboa (`uhslc/302`) | 1990 to 2008 | 98.0 | 139.0 | 97.1 | 138.0 | 97.2 | 138.3 | 101.2 | 139.9 |
| San Juan (`uhslc/245`) | 1993 to 2011 | 17.5 | 19.2 | 17.4 | 18.8 | 17.4 | 19.0 | 17.4 | 19.0 |
| Kwajalein (`uhslc/055`) | 1993 to 2011 | 25.2 | 26.7 | 25.1 | 26.6 | 25.2 | 26.7 | 25.2 | 26.7 |
| Wilmington (`uhslc/750a`) | 1993 to 2011 | 62.9 | 71.4 | 59.4 | 67.5 | 59.4 | 67.7 | 59.3 | 67.6 |
| BREST (`refmar/3`) | 1992 to 2010 | 47.7 | 49.1 | 41.8 | 43.2 | 41.8 | 43.1 | 41.2 | 42.7 |
| SAINT-MALO (`refmar/410`) | 1992 to 2010 | 113.4 | 116.1 | 77.3 | 79.2 | 77.7 | 79.4 | 75.7 | 77.7 |
| LE HAVRE (`refmar/4`) | 1992 to 2010 | 111.3 | 112.5 | 72.3 | 73.0 | 72.4 | 73.1 | 71.4 | 72.2 |
| DUNKERQUE (`refmar/2`) | 1992 to 2010 | 139.9 | 136.1 | 117.3 | 112.2 | 117.9 | 112.8 | 117.6 | 112.9 |
| SAINT-NAZAIRE (`refmar/37`) | 1992 to 2010 | 66.5 | 69.3 | 57.0 | 60.0 | 57.0 | 60.1 | 56.3 | 59.4 |
| NANTES (`refmar/399`) | 1992 to 2010 | 227.4 | 230.5 | 190.8 | 190.7 | 191.7 | 193.6 | 188.6 | 191.4 |
| CORDEMAIS (`refmar/397`) | 1992 to 2010 | 145.2 | 144.9 | 116.2 | 113.3 | 116.9 | 114.7 | 114.8 | 113.1 |
| LE PELLERIN (`refmar/398`) | 1992 to 2010 | 186.8 | 188.7 | 152.0 | 152.9 | 153.1 | 155.7 | 151.2 | 154.0 |
| BAYONNE BOUCAU (`refmar/94`) | 1992 to 2010 | 50.5 | 55.8 | 50.0 | 56.0 | 50.5 | 56.1 | 50.9 | 55.7 |
| TOULON (`refmar/68`) | 1992 to 2010 | 19.2 | 20.0 | 19.1 | 20.0 | 19.2 | 20.0 | 19.2 | 20.0 |
| Ölands Norra Udde (`smhi/2083`) | 1997 to 2015 | 29.1 | 29.4 | 29.1 | 29.4 | 29.1 | 29.4 | 29.1 | 29.4 |
| Stockholm-Skeppsholmen (`smhi/2069`) | 1997 to 2015 | 28.7 | 29.4 | 28.7 | 29.4 | 28.7 | 29.4 | 28.7 | 29.4 |
| Kungsholmsfort (`smhi/2088`) | 1997 to 2015 | 51.8 | 52.9 | 51.9 | 52.9 | 51.8 | 52.9 | 51.8 | 52.9 |
| Ratan (`smhi/2056`) | 1997 to 2015 | 42.6 | 42.5 | 42.6 | 42.5 | 42.6 | 42.5 | 42.6 | 42.5 |
| Kalix-Storön (`smhi/2157`) | 1997 to 2015 | 54.9 | 53.9 | 55.0 | 53.9 | 54.9 | 53.9 | 54.9 | 53.9 |
| Smögen (`smhi/2111`) | 1997 to 2015 | 60.9 | 59.2 | 60.4 | 58.1 | 60.5 | 58.3 | 60.5 | 58.3 |
| Stenungsund (`smhi/2110`) | 1997 to 2015 | 65.8 | 63.7 | 65.4 | 62.8 | 65.4 | 63.1 | 65.5 | 63.3 |
