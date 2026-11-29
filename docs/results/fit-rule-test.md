# The test of the fit's candidate rule: results

Written by `scripts/fit-rule-test.ts` with @slackwater/engine@1.0.0-beta.16 and method 2 of the fit. 121 gauges; 6 more of the list have no 19 years of final values with five after (`kartverket/MSU`, `kartverket/OSL`, `rws/rilland.bath`, `rws/delfzijl`, `refmar/524`, `refmar/339`). The criteria are in [the test](../fit-rule-test.md). The rule keeps a constituent at a ratio of 12; the 79 candidates are cut at 2. Errors are the RMS of the tidal-band residual on the five years after a record, in millimeters. A year after with under two thirds of its hours isn't scored: 109 gauges are scored on 5, 10 on 4, 2 on 3 years.

## 1. The gain

| Record | Gauges | Mean gain | SE | Measured beforehand (SE) | Criterion | Lines, the 79 (median) | the rule | Seconds a fit, the 79 (median) | the rule | the rule's longest |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 19 years | 121 | −5.95 | 1.09 | −5.92 (1.08) | passed | 71 | 178 | 106 | 515 | 1368 |
| 5 years | 121 | −5.29 | 1.05 | −5.27 (1.04) | passed | 64 | 121 | 27 | 88 | 341 |
| 2 years | 119 | −4.53 | 0.95 | −4.53 (0.93) | passed | 59 | 89 | 11 | 26 | 87 |
| 1 year | 118 | −4.25 | 0.92 | −4.27 (0.93) | passed | 54 | 76 | 6 | 12 | 38 |

## 2. Harm

Gauges the rule leaves worse than the 79 by 0.5 mm or more.

| Record | Gauges worse | Beforehand | Allowed | Criterion | The gauges |
| --- | --- | --- | --- | --- | --- |
| 19 years | 0 | 0 | 1 | passed | none |
| 5 years | 4 | 4 | 6 | passed | BAYONNE BOUCAU (`refmar/94`, +2.6), Puerto Montt (`uhslc/684`, +1.9), Townsville (`uhslc/334`, +0.8), Wellington (`uhslc/071`, +0.6) |
| 2 years | 12 | 10 | 15 | passed | BAYONNE BOUCAU (`refmar/94`, +2.2), Prince Rupert (`uhslc/540`, +2.1), Unalaska (`coops/9462620`, +1.3), Townsville (`uhslc/334`, +1.3), Zanzibar (`uhslc/151`, +1.2), Balboa (`uhslc/302`, +0.9), Wellington (`uhslc/071`, +0.9), Spring Bay (`uhslc/335`, +0.8), Callao (`uhslc/093`, +0.7), Valparaiso (`uhslc/081`, +0.6), La Coruna (`uhslc/830`, +0.6), Vardø (`kartverket/VAW`, +0.6) |
| 1 year | 15 | 16 | 24 | passed | Prince Rupert (`uhslc/540`, +2.8), Balboa (`uhslc/302`, +2.8), Zanzibar (`uhslc/151`, +2.5), Townsville (`uhslc/334`, +2.1), Spring Bay (`uhslc/335`, +1.6), Callao (`uhslc/093`, +1.3), Fort Denison, Sydney (`uhslc/333`, +1.1), Wellington (`uhslc/071`, +1.1), Unalaska (`coops/9462620`, +1.0), Valparaiso (`uhslc/081`, +0.9), La Coruna (`uhslc/830`, +0.9), Vardø (`kartverket/VAW`, +0.7), Kwajalein, Marshall Islands (`coops/1820000`, +0.7), Papeete (`uhslc/015`, +0.6), Ponta Delgada (`uhslc/211`, +0.5) |

## 3. Against agencies' constants

The store's reference records come from @slackwater/database, whose tide records here are published by Canadian Hydrographic Service; Danish Meteorological Institute; Japan Coast Guard, Hydrographic and Oceanographic Department; Japan Meteorological Agency; Kartverket / Norwegian Mapping Authority, Hydrographic Service; TICON-4; Toitū Te Whenua Land Information New Zealand; US National Oceanic and Atmospheric Administration. None is Rijkswaterstaat or SHOM, so the criterion had no gauge to score and wasn't run: the rule is untested against those agencies' own constants.

## A further check: NOAA's constants

The criteria don't include this check. NOAA's published constants are scored for its gauges on the same five years as the 19-year fits, and the check fails where the rule's error is above NOAA's by 0.5 mm or more.

| Gauge | NOAA's constants | NOAA's error | The 79's | The rule's | The rule's less NOAA's | NOAA's that the fit lacks |
| --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) | 37 | 22.86 | 22.03 | 21.94 | −0.92 | 4 |
| Kwajalein, Marshall Islands (`coops/1820000`) | 37 | 26.61 | 25.13 | 25.00 | −1.61 | 0 |
| Pago Pago, American Samoa (`coops/1770000`) | 37 | 18.92 | 18.11 | 17.94 | −0.99 | 4 |
| Eastport (`coops/8410140`) | 37 | 101.39 | 80.41 | 69.71 | −31.67 | 1 |
| Boston (`coops/8443970`) | 37 | 67.09 | 59.94 | 56.68 | −10.41 | 1 |
| The Battery (`coops/8518750`) | 37 | 74.49 | 70.93 | 70.09 | −4.40 | 2 |
| Philadelphia (`coops/8545240`) | 37 | 116.05 | 105.11 | 96.46 | −19.60 | 5 |
| Baltimore (`coops/8574680`) | 37 | 78.24 | 77.93 | 77.83 | −0.41 | 0 |
| Sewells Point (`coops/8638610`) | 37 | 45.94 | 44.53 | 44.43 | −1.51 | 1 |
| Charleston (`coops/8665530`) | 37 | 63.81 | 57.68 | 56.27 | −7.54 | 0 |
| Key West (`coops/8724580`) | 37 | 21.24 | 20.74 | 20.42 | −0.82 | 1 |
| Pensacola (`coops/8729840`) | 37 | 30.73 | 31.00 | 30.61 | −0.13 | 0 |
| Grand Isle (`coops/8761724`) | 37 | 28.17 | 28.84 | 28.72 | +0.55 | R2, 2SM2 |
| Galveston Pier 21 (`coops/8771450`) | 37 | 49.13 | 48.99 | 48.60 | −0.53 | 1 |
| San Diego (`coops/9410170`) | 37 | 23.74 | 18.72 | 17.32 | −6.42 | 0 |
| South Beach (`coops/9435380`) | 37 | 36.97 | 33.05 | 30.89 | −6.08 | 0 |
| Friday Harbor (`coops/9449880`) | 37 | 55.32 | 43.53 | 39.68 | −15.65 | 1 |
| Anchorage (`coops/9455920`) | 120 | 179.09 | 210.37 | 131.88 | −47.21 | 7 |
| Unalaska (`coops/9462620`) | 37 | 37.47 | 34.33 | 33.78 | −3.69 | 2 |
| Charlotte Amalie (`coops/9751639`) | 37 | 16.84 | 15.92 | 15.77 | −1.06 | 0 |

The rule's error is above NOAA's by 0.5 mm or more at 1 of 20 gauges: Grand Isle (+0.55, where the 79 are +0.67). The check failed.

## Verdict

Criteria 1 and 2 passed. Criterion 3 had no gauge to score. The further check on NOAA's constants failed at 1 of 20 gauges.
