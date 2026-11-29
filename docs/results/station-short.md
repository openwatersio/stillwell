# Short records: results

Written by `scripts/station-short.ts`. 121 gauges with a 19-year window. The last 1, 2 and 5 years of the window are fitted alone and scored on the 5 years after it: RMS of the tidal-band residual, in millimeters. "Catalog" chooses from every catalog line under the naming rules, with a ratio of 2. "Long set" takes the lines the 19 years keep under the same rule and fits those the short window separates, with no cut. "0.9" asks for 0.9 of a cycle of separation and not a whole one. The 19-year fit itself scores a mean 55.6 mm with a median 260 lines. The code has had no review.

## 1 year

| Arm | Lines (median) | Years after (mean) | Less the 19-year fit |
| --- | --- | --- | --- |
| 79 | 57 | 64.9 | +10.1 |
| 79, 0.9 | 62 | 63.3 | +8.5 |
| catalog | 170 | 60.9 | +6.1 |
| catalog, 0.9 | 183 | 59.2 | +4.4 |
| long set | 207 | 61.2 | +6.4 |
| long set, 0.9 | 227 | 59.3 | +4.5 |

| Difference | Gauges | Mean | SE | Better by 0.5 | Worse by 0.5 |
| --- | --- | --- | --- | --- | --- |
| 79, 0.9 less 79 | 118 | −1.62 | 0.46 | 46 | 1 |
| catalog less 79 | 118 | −3.97 | 0.92 | 48 | 20 |
| catalog, 0.9 less 79 | 118 | −5.72 | 1.21 | 70 | 18 |
| long set less 79 | 118 | −3.75 | 0.80 | 50 | 9 |
| long set, 0.9 less 79 | 118 | −5.61 | 1.09 | 70 | 8 |
| long set less catalog | 118 | +0.23 | 0.19 | 22 | 17 |
| long set, 0.9 less catalog, 0.9 | 118 | +0.11 | 0.23 | 23 | 16 |
| catalog, 0.9 less 79, 0.9 | 118 | −4.10 | 0.96 | 49 | 20 |

Worse than the 79 by half a millimeter or more under "catalog": BAYONNE BOUCAU (`refmar/94`, +5.9), Balboa (`uhslc/302`, +2.9), Zanzibar (`uhslc/151`, +2.7), Prince Rupert (`uhslc/540`, +2.6), Townsville (`uhslc/334`, +2.4), Port Louis (`uhslc/103`, +2.0), POINTE DES GALETS (`refmar/110`, +1.6), Wellington (`uhslc/071`, +1.5), Kwajalein, Marshall Islands (`coops/1820000`, +1.4), Callao (`uhslc/093`, +1.3), Valparaiso (`uhslc/081`, +1.3), Unalaska (`coops/9462620`, +1.3), Spring Bay (`uhslc/335`, +1.1), Kwajalein (`uhslc/055`, +1.1), La Coruna (`uhslc/830`, +1.0), Cocos (`uhslc/171`, +1.0), Papeete (`uhslc/015`, +1.0), Rarotonga (`uhslc/023`, +0.7), Fort Denison, Sydney (`uhslc/333`, +0.6), Honolulu (`coops/1612340`, +0.5).

Worse than the 79 by half a millimeter or more under "catalog, 0.9": Balboa (`uhslc/302`, +26.2), Zanzibar (`uhslc/151`, +2.7), Townsville (`uhslc/334`, +2.4), Port Louis (`uhslc/103`, +2.0), Valparaiso (`uhslc/081`, +1.6), Wellington (`uhslc/071`, +1.5), Kwajalein, Marshall Islands (`coops/1820000`, +1.4), Callao (`uhslc/093`, +1.3), Unalaska (`coops/9462620`, +1.3), Spring Bay (`uhslc/335`, +1.1), Kwajalein (`uhslc/055`, +1.1), La Coruna (`uhslc/830`, +1.0), Cocos (`uhslc/171`, +1.0), Papeete (`uhslc/015`, +1.0), POINTE DES GALETS (`refmar/110`, +0.8), Rarotonga (`uhslc/023`, +0.7), Fort Denison, Sydney (`uhslc/333`, +0.6), Honolulu (`coops/1612340`, +0.5).

## 2 years

| Arm | Lines (median) | Years after (mean) | Less the 19-year fit |
| --- | --- | --- | --- |
| 79 | 61 | 63.2 | +7.9 |
| 79, 0.9 | 61 | 63.2 | +7.9 |
| catalog | 180 | 58.7 | +3.4 |
| catalog, 0.9 | 180 | 58.7 | +3.4 |
| long set | 230 | 58.9 | +3.6 |
| long set, 0.9 | 230 | 58.9 | +3.6 |

| Difference | Gauges | Mean | SE | Better by 0.5 | Worse by 0.5 |
| --- | --- | --- | --- | --- | --- |
| 79, 0.9 less 79 | 119 | 0.00 | 0.00 | 0 | 0 |
| catalog less 79 | 119 | −4.46 | 0.93 | 55 | 14 |
| catalog, 0.9 less 79 | 119 | −4.46 | 0.93 | 55 | 14 |
| long set less 79 | 119 | −4.26 | 0.83 | 55 | 3 |
| long set, 0.9 less 79 | 119 | −4.26 | 0.83 | 55 | 3 |
| long set less catalog | 119 | +0.20 | 0.19 | 21 | 21 |
| long set, 0.9 less catalog, 0.9 | 119 | +0.20 | 0.19 | 21 | 21 |
| catalog, 0.9 less 79, 0.9 | 119 | −4.46 | 0.93 | 55 | 14 |

Worse than the 79 by half a millimeter or more under "catalog": BAYONNE BOUCAU (`refmar/94`, +3.1), Prince Rupert (`uhslc/540`, +2.0), Zanzibar (`uhslc/151`, +1.5), Port Louis (`uhslc/103`, +1.5), Unalaska (`coops/9462620`, +1.2), Townsville (`uhslc/334`, +1.2), Balboa (`uhslc/302`, +1.1), Wellington (`uhslc/071`, +0.9), Callao (`uhslc/093`, +0.9), Spring Bay (`uhslc/335`, +0.7), POINTE DES GALETS (`refmar/110`, +0.7), Valparaiso (`uhslc/081`, +0.7), La Coruna (`uhslc/830`, +0.6), Kwajalein, Marshall Islands (`coops/1820000`, +0.5).

Worse than the 79 by half a millimeter or more under "catalog, 0.9": BAYONNE BOUCAU (`refmar/94`, +3.1), Prince Rupert (`uhslc/540`, +2.0), Zanzibar (`uhslc/151`, +1.5), Port Louis (`uhslc/103`, +1.5), Unalaska (`coops/9462620`, +1.2), Townsville (`uhslc/334`, +1.2), Balboa (`uhslc/302`, +1.1), Wellington (`uhslc/071`, +0.9), Callao (`uhslc/093`, +0.9), Spring Bay (`uhslc/335`, +0.7), POINTE DES GALETS (`refmar/110`, +0.7), Valparaiso (`uhslc/081`, +0.7), La Coruna (`uhslc/830`, +0.6), Kwajalein, Marshall Islands (`coops/1820000`, +0.5).

## 5 years

| Arm | Lines (median) | Years after (mean) | Less the 19-year fit |
| --- | --- | --- | --- |
| 79 | 65 | 62.1 | +6.5 |
| 79, 0.9 | 65 | 62.1 | +6.5 |
| catalog | 224 | 56.9 | +1.3 |
| catalog, 0.9 | 224 | 56.9 | +1.3 |
| long set | 255 | 56.7 | +1.2 |
| long set, 0.9 | 255 | 56.7 | +1.2 |

| Difference | Gauges | Mean | SE | Better by 0.5 | Worse by 0.5 |
| --- | --- | --- | --- | --- | --- |
| 79, 0.9 less 79 | 121 | 0.00 | 0.00 | 0 | 0 |
| catalog less 79 | 121 | −5.26 | 1.03 | 64 | 5 |
| catalog, 0.9 less 79 | 121 | −5.26 | 1.03 | 64 | 5 |
| long set less 79 | 121 | −5.39 | 1.05 | 67 | 4 |
| long set, 0.9 less 79 | 121 | −5.39 | 1.05 | 67 | 4 |
| long set less catalog | 121 | −0.13 | 0.03 | 7 | 0 |
| long set, 0.9 less catalog, 0.9 | 121 | −0.13 | 0.03 | 7 | 0 |
| catalog, 0.9 less 79, 0.9 | 121 | −5.26 | 1.03 | 64 | 5 |

Worse than the 79 by half a millimeter or more under "catalog": BAYONNE BOUCAU (`refmar/94`, +2.9), Puerto Montt (`uhslc/684`, +0.8), Wellington (`uhslc/071`, +0.6), Callao (`uhslc/093`, +0.5), Townsville (`uhslc/334`, +0.5).

Worse than the 79 by half a millimeter or more under "catalog, 0.9": BAYONNE BOUCAU (`refmar/94`, +2.9), Puerto Montt (`uhslc/684`, +0.8), Wellington (`uhslc/071`, +0.6), Callao (`uhslc/093`, +0.5), Townsville (`uhslc/334`, +0.5).
