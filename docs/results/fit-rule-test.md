# The test of the fit's candidate rule: results

Written by `scripts/fit-rule-test.ts` with @slackwater/engine@2.0.0 and method 4 of the fit. 121 gauges; 6 more of the list have no 19 years of final values with five after (`kartverket/MSU`, `kartverket/OSL`, `rws/rilland.bath`, `rws/delfzijl`, `refmar/524`, `refmar/339`). The criteria are in [the test](../fit-rule-test.md). The rule keeps a constituent at a ratio of 12; the 79 candidates are cut at 2. Errors are the RMS of the tidal-band residual on the five years after a record, in millimeters. A year after with under two thirds of its hours isn't scored: 109 gauges are scored on 5, 9 on 4, 3 on 3 years.

## 1. The gain

| Record | Gauges | Mean gain | SE | Measured beforehand (SE) | Criterion | Lines, the 79 (median) | the rule | Seconds a fit, the 79 (median) | the rule | the rule's longest |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 19 years | 121 | −5.90 | 1.07 | −5.92 (1.08) | passed | 71 | 177 | 30 | 136 | 309 |
| 5 years | 121 | −5.22 | 1.03 | −5.27 (1.04) | passed | 64 | 119 | 8 | 28 | 68 |
| 2 years | 119 | −4.50 | 0.93 | −4.53 (0.93) | passed | 59 | 87 | 4 | 10 | 28 |
| 1 year | 119 | −4.19 | 0.90 | −4.27 (0.93) | passed | 54 | 73 | 2 | 6 | 14 |

## 2. Harm

Gauges the rule leaves worse than the 79 by 0.5 mm or more.

| Record | Gauges worse | Beforehand | Allowed | Criterion | The gauges |
| --- | --- | --- | --- | --- | --- |
| 19 years | 0 | 0 | 1 | passed | none |
| 5 years | 4 | 4 | 6 | passed | BAYONNE BOUCAU (`refmar/94`, +2.5), Puerto Montt (`uhslc/684`, +1.9), Townsville (`uhslc/334`, +0.8), Wellington (`uhslc/071`, +0.6) |
| 2 years | 12 | 10 | 15 | passed | BAYONNE BOUCAU (`refmar/94`, +2.3), Prince Rupert (`uhslc/540`, +2.0), Townsville (`uhslc/334`, +1.3), Unalaska (`coops/9462620`, +1.3), Zanzibar (`uhslc/151`, +1.2), Balboa (`uhslc/302`, +0.9), Wellington (`uhslc/071`, +0.9), Spring Bay (`uhslc/335`, +0.9), Callao (`uhslc/093`, +0.7), Valparaiso (`uhslc/081`, +0.6), La Coruna (`uhslc/830`, +0.6), Vardø (`kartverket/VAW`, +0.6) |
| 1 year | 16 | 16 | 24 | passed | Balboa (`uhslc/302`, +2.8), Prince Rupert (`uhslc/540`, +2.8), Zanzibar (`uhslc/151`, +2.4), Townsville (`uhslc/334`, +2.1), Spring Bay (`uhslc/335`, +1.6), Callao (`uhslc/093`, +1.3), Fort Denison, Sydney (`uhslc/333`, +1.1), Wellington (`uhslc/071`, +1.1), Unalaska (`coops/9462620`, +1.0), Valparaiso (`uhslc/081`, +1.0), La Coruna (`uhslc/830`, +0.9), BAYONNE BOUCAU (`refmar/94`, +0.8), Kwajalein, Marshall Islands (`coops/1820000`, +0.7), Papeete (`uhslc/015`, +0.7), Ponta Delgada (`uhslc/211`, +0.6), Vardø (`kartverket/VAW`, +0.5) |

## 3. Against agencies' constants

The store's reference records come from @slackwater/database, whose tide records here are published by Canadian Hydrographic Service; Danish Meteorological Institute; Japan Coast Guard, Hydrographic and Oceanographic Department; Japan Meteorological Agency; Kartverket / Norwegian Mapping Authority, Hydrographic Service; TICON-4; Toitū Te Whenua Land Information New Zealand; US National Oceanic and Atmospheric Administration. None is Rijkswaterstaat or SHOM, so the criterion had no gauge to score and wasn't run: the rule is untested against those agencies' own constants.

## A further check: NOAA's constants

The criteria don't include this check. NOAA's published constants are scored for its gauges on the same five years as the 19-year fits, and the check fails where the rule's error is above NOAA's by 0.5 mm or more.

| Gauge | NOAA's constants | NOAA's error | The 79's | The rule's | The rule's less NOAA's | NOAA's that the fit lacks |
| --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) | 37 | 22.99 | 22.17 | 22.08 | −0.91 | 4 |
| Kwajalein, Marshall Islands (`coops/1820000`) | 37 | 26.63 | 25.16 | 25.01 | −1.62 | 0 |
| Pago Pago, American Samoa (`coops/1770000`) | 37 | 19.56 | 18.78 | 18.60 | −0.96 | 4 |
| Eastport (`coops/8410140`) | 37 | 100.92 | 79.65 | 68.88 | −32.04 | 1 |
| Boston (`coops/8443970`) | 37 | 67.09 | 59.92 | 56.73 | −10.36 | 1 |
| The Battery (`coops/8518750`) | 37 | 74.16 | 70.60 | 69.75 | −4.41 | 2 |
| Philadelphia (`coops/8545240`) | 37 | 116.57 | 105.96 | 97.33 | −19.24 | 5 |
| Baltimore (`coops/8574680`) | 37 | 78.16 | 77.86 | 77.76 | −0.40 | 0 |
| Sewells Point (`coops/8638610`) | 37 | 46.01 | 44.59 | 44.49 | −1.52 | 1 |
| Charleston (`coops/8665530`) | 37 | 63.85 | 57.69 | 56.27 | −7.57 | 0 |
| Key West (`coops/8724580`) | 37 | 20.98 | 20.46 | 20.12 | −0.86 | 1 |
| Pensacola (`coops/8729840`) | 37 | 30.76 | 31.08 | 30.67 | −0.09 | 0 |
| Grand Isle (`coops/8761724`) | 37 | 30.30 | 30.94 | 30.82 | +0.52 | R2, 2SM2 |
| Galveston Pier 21 (`coops/8771450`) | 37 | 50.83 | 50.68 | 50.37 | −0.46 | 1 |
| San Diego (`coops/9410170`) | 37 | 24.04 | 19.09 | 17.74 | −6.30 | 0 |
| South Beach (`coops/9435380`) | 37 | 36.97 | 33.05 | 30.92 | −6.05 | 0 |
| Friday Harbor (`coops/9449880`) | 37 | 55.23 | 43.49 | 39.60 | −15.62 | 1 |
| Anchorage (`coops/9455920`) | 120 | 184.21 | 216.05 | 139.38 | −44.83 | 7 |
| Unalaska (`coops/9462620`) | 37 | 37.76 | 34.68 | 34.12 | −3.63 | 2 |
| Charlotte Amalie (`coops/9751639`) | 37 | 16.83 | 15.91 | 15.77 | −1.07 | 0 |

The rule's error is above NOAA's by 0.5 mm or more at 1 of 20 gauges: Grand Isle (+0.52, where the 79 are +0.64). The check failed.

## Verdict

Criteria 1 and 2 passed. Criterion 3 had no gauge to score. The further check on NOAA's constants failed at 1 of 20 gauges.
