# The test of the fit's candidate rule: results

Written by `scripts/fit-rule-test.ts` with @slackwater/engine@1.0.0-beta.16. 121 gauges. The criteria are in [the test](../fit-rule-test.md). The rule keeps a constituent at a ratio of 12; the 79 candidates are cut at 2. Errors are the RMS of the tidal-band residual on the five years after a record, in millimeters.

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

Neither the store's reference records nor the reference database they come from hold constants published by Rijkswaterstaat or by SHOM for REFMAR's gauges, so no such comparison can be made. NOAA's published constants are scored here for its gauges, on the same five years as the 19-year fit by the rule.

| Gauge | NOAA's constants | NOAA's error | The rule's | Difference | NOAA's that the fit lacks |
| --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) | 37 | 22.9 | 21.9 | −0.9 | 5 |
| Kwajalein, Marshall Islands (`coops/1820000`) | 37 | 26.6 | 25.0 | −1.6 | 2 |
| Pago Pago, American Samoa (`coops/1770000`) | 37 | 18.9 | 17.9 | −1.0 | 5 |
| Eastport (`coops/8410140`) | 37 | 101.4 | 69.7 | −31.7 | 3 |
| Boston (`coops/8443970`) | 37 | 67.1 | 56.7 | −10.4 | 3 |
| The Battery (`coops/8518750`) | 37 | 74.5 | 70.1 | −4.4 | 4 |
| Philadelphia (`coops/8545240`) | 37 | 116.1 | 96.5 | −19.6 | 7 |
| Baltimore (`coops/8574680`) | 37 | 78.2 | 77.8 | −0.4 | 2 |
| Sewells Point (`coops/8638610`) | 37 | 45.9 | 44.4 | −1.5 | 3 |
| Charleston (`coops/8665530`) | 37 | 63.8 | 56.3 | −7.5 | 2 |
| Key West (`coops/8724580`) | 37 | 21.2 | 20.4 | −0.8 | 3 |
| Pensacola (`coops/8729840`) | 37 | 30.7 | 30.6 | −0.1 | 2 |
| Grand Isle (`coops/8761724`) | 37 | 28.2 | 28.7 | +0.5 | R2, 2SM2, 2MK3 |
| Galveston Pier 21 (`coops/8771450`) | 37 | 49.1 | 48.6 | −0.5 | 3 |
| San Diego (`coops/9410170`) | 37 | 23.7 | 17.3 | −6.4 | 2 |
| South Beach (`coops/9435380`) | 37 | 37.0 | 30.9 | −6.1 | 2 |
| Friday Harbor (`coops/9449880`) | 37 | 55.3 | 39.7 | −15.6 | 3 |
| Anchorage (`coops/9455920`) | 120 | 179.3 | 131.9 | −47.4 | 25 |
| Unalaska (`coops/9462620`) | 37 | 37.5 | 33.8 | −3.7 | 4 |
| Charlotte Amalie (`coops/9751639`) | 37 | 16.8 | 15.8 | −1.1 | 1 |

The rule's error is above NOAA's by 0.5 mm or more at 1 of 20 gauges: failed.

## Verdict

1 of 9 criteria failed.
