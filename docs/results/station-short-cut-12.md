# Short records: results

Written by `scripts/station-short.ts`. 121 gauges with a 19-year window. The last 1, 2 and 5 years of the window are fitted alone and scored on the 5 years after it: RMS of the tidal-band residual, in millimeters. "Catalog" chooses from every catalog line under the naming rules, with a ratio of 12. "Long set" takes the lines the 19 years keep under the same rule and fits those the short window separates, with no cut. "0.9" asks for 0.9 of a cycle of separation and not a whole one. The 19-year fit itself scores a mean 55.6 mm with a median 181 lines. The code has had no review.

## 1 year

| Arm | Lines (median) | Years after (mean) | Less the 19-year fit |
| --- | --- | --- | --- |
| 79 | 41 | 65.0 | +10.1 |
| 79, 0.9 | 43 | 63.4 | +8.6 |
| catalog | 80 | 60.7 | +5.9 |
| catalog, 0.9 | 80 | 58.9 | +4.0 |
| long set | 150 | 60.7 | +5.8 |
| long set, 0.9 | 162 | 58.7 | +3.9 |

| Difference | Gauges | Mean | SE | Better by 0.5 | Worse by 0.5 |
| --- | --- | --- | --- | --- | --- |
| 79, 0.9 less 79 | 118 | −1.57 | 0.45 | 45 | 1 |
| catalog less 79 | 118 | −4.27 | 0.93 | 56 | 16 |
| catalog, 0.9 less 79 | 118 | −6.12 | 1.22 | 75 | 13 |
| long set less 79 | 118 | −4.29 | 0.82 | 66 | 6 |
| long set, 0.9 less 79 | 118 | −6.28 | 1.12 | 82 | 5 |
| long set less catalog | 118 | −0.02 | 0.18 | 28 | 17 |
| long set, 0.9 less catalog, 0.9 | 118 | −0.16 | 0.22 | 31 | 17 |
| catalog, 0.9 less 79, 0.9 | 118 | −4.55 | 0.97 | 56 | 14 |

Worse than the 79 by half a millimeter or more under "catalog": BAYONNE BOUCAU (`refmar/94`, +4.9), Balboa (`uhslc/302`, +2.7), Prince Rupert (`uhslc/540`, +2.6), Zanzibar (`uhslc/151`, +2.0), Townsville (`uhslc/334`, +1.7), Callao (`uhslc/093`, +1.2), Port Louis (`uhslc/103`, +1.2), Unalaska (`coops/9462620`, +1.2), Wellington (`uhslc/071`, +1.1), Spring Bay (`uhslc/335`, +1.0), POINTE DES GALETS (`refmar/110`, +0.8), La Coruna (`uhslc/830`, +0.8), Valparaiso (`uhslc/081`, +0.8), Papeete (`uhslc/015`, +0.8), Kwajalein, Marshall Islands (`coops/1820000`, +0.7), Fort Denison, Sydney (`uhslc/333`, +0.6).

Worse than the 79 by half a millimeter or more under "catalog, 0.9": Balboa (`uhslc/302`, +25.8), Zanzibar (`uhslc/151`, +2.0), Townsville (`uhslc/334`, +1.7), Callao (`uhslc/093`, +1.2), Port Louis (`uhslc/103`, +1.2), Unalaska (`coops/9462620`, +1.2), Valparaiso (`uhslc/081`, +1.1), Wellington (`uhslc/071`, +1.1), Spring Bay (`uhslc/335`, +1.0), La Coruna (`uhslc/830`, +0.8), Papeete (`uhslc/015`, +0.8), Kwajalein, Marshall Islands (`coops/1820000`, +0.7), Fort Denison, Sydney (`uhslc/333`, +0.6).

## 2 years

| Arm | Lines (median) | Years after (mean) | Less the 19-year fit |
| --- | --- | --- | --- |
| 79 | 45 | 63.3 | +7.9 |
| 79, 0.9 | 45 | 63.3 | +7.9 |
| catalog | 90 | 58.8 | +3.4 |
| catalog, 0.9 | 90 | 58.8 | +3.4 |
| long set | 163 | 58.6 | +3.2 |
| long set, 0.9 | 163 | 58.6 | +3.2 |

| Difference | Gauges | Mean | SE | Better by 0.5 | Worse by 0.5 |
| --- | --- | --- | --- | --- | --- |
| 79, 0.9 less 79 | 119 | 0.00 | 0.00 | 0 | 0 |
| catalog less 79 | 119 | −4.53 | 0.93 | 58 | 10 |
| catalog, 0.9 less 79 | 119 | −4.53 | 0.93 | 58 | 10 |
| long set less 79 | 119 | −4.69 | 0.85 | 69 | 2 |
| long set, 0.9 less 79 | 119 | −4.69 | 0.85 | 69 | 2 |
| long set less catalog | 119 | −0.16 | 0.17 | 31 | 14 |
| long set, 0.9 less catalog, 0.9 | 119 | −0.16 | 0.17 | 31 | 14 |
| catalog, 0.9 less 79, 0.9 | 119 | −4.53 | 0.93 | 58 | 10 |

Worse than the 79 by half a millimeter or more under "catalog": BAYONNE BOUCAU (`refmar/94`, +3.0), Prince Rupert (`uhslc/540`, +2.0), Zanzibar (`uhslc/151`, +1.2), Unalaska (`coops/9462620`, +1.2), Townsville (`uhslc/334`, +1.1), Balboa (`uhslc/302`, +1.1), Wellington (`uhslc/071`, +0.8), Callao (`uhslc/093`, +0.8), Spring Bay (`uhslc/335`, +0.7), Valparaiso (`uhslc/081`, +0.5).

Worse than the 79 by half a millimeter or more under "catalog, 0.9": BAYONNE BOUCAU (`refmar/94`, +3.0), Prince Rupert (`uhslc/540`, +2.0), Zanzibar (`uhslc/151`, +1.2), Unalaska (`coops/9462620`, +1.2), Townsville (`uhslc/334`, +1.1), Balboa (`uhslc/302`, +1.1), Wellington (`uhslc/071`, +0.8), Callao (`uhslc/093`, +0.8), Spring Bay (`uhslc/335`, +0.7), Valparaiso (`uhslc/081`, +0.5).

## 5 years

| Arm | Lines (median) | Years after (mean) | Less the 19-year fit |
| --- | --- | --- | --- |
| 79 | 53 | 62.2 | +6.5 |
| 79, 0.9 | 53 | 62.2 | +6.5 |
| catalog | 128 | 56.9 | +1.3 |
| catalog, 0.9 | 128 | 56.9 | +1.3 |
| long set | 177 | 56.6 | +1.0 |
| long set, 0.9 | 177 | 56.6 | +1.0 |

| Difference | Gauges | Mean | SE | Better by 0.5 | Worse by 0.5 |
| --- | --- | --- | --- | --- | --- |
| 79, 0.9 less 79 | 121 | 0.00 | 0.00 | 0 | 0 |
| catalog less 79 | 121 | −5.27 | 1.04 | 65 | 4 |
| catalog, 0.9 less 79 | 121 | −5.27 | 1.04 | 65 | 4 |
| long set less 79 | 121 | −5.55 | 1.06 | 68 | 3 |
| long set, 0.9 less 79 | 121 | −5.55 | 1.06 | 68 | 3 |
| long set less catalog | 121 | −0.28 | 0.04 | 19 | 0 |
| long set, 0.9 less catalog, 0.9 | 121 | −0.28 | 0.04 | 19 | 0 |
| catalog, 0.9 less 79, 0.9 | 121 | −5.27 | 1.04 | 65 | 4 |

Worse than the 79 by half a millimeter or more under "catalog": Puerto Montt (`uhslc/684`, +3.4), BAYONNE BOUCAU (`refmar/94`, +2.5), Townsville (`uhslc/334`, +0.7), Wellington (`uhslc/071`, +0.6).

Worse than the 79 by half a millimeter or more under "catalog, 0.9": Puerto Montt (`uhslc/684`, +3.4), BAYONNE BOUCAU (`refmar/94`, +2.5), Townsville (`uhslc/334`, +0.7), Wellington (`uhslc/071`, +0.6).
