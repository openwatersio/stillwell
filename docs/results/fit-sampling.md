# Which values a fit reads

The results of [the test of which values a fit reads](../fit-sampling-test.md), which names the ways, the scores and the rule. [`scripts/fit-sampling.ts`](../../scripts/fit-sampling.ts) writes this page from fits by the store's own fit code (@slackwater/engine@1.0.0-beta.17, method 4) of final values read from the store. A filtered or averaged way is shown by its corrected constants (`+c`), and `pugh` also as agencies run it, uncorrected.

## 5 years before the held-out year

54 gauges.

### Against `hour`
Each way's scores less `hour`'s on the held-out year, over the gauges both were fitted at. "Lower" and "higher" count the gauges whose full-rate residual variance differs from `hour`'s by twice its standard error over 30-day blocks.

| Way | Gauges | Full-rate RMS, mm | Lower | Higher | Best and worst gauge, mm | Hourly RMS, mm | Turn time RMS, min | Turn height RMS, mm | Curve from `hour`, mm RMS |
|---|---|---|---|---|---|---|---|---|---|
| `nearest` | 54 | −0.00 ± 0.01 | 6 | 1 | −0.20, +0.15 | −0.00 ± 0.01 | −0.04 ± 0.02 | −0.02 ± 0.01 | 0.64 |
| `pugh` | 54 | +0.25 ± 0.10 | 12 | 15 | −0.58, +4.47 | +0.25 ± 0.10 | +0.10 ± 0.08 | +0.10 ± 0.06 | 2.80 |
| `pugh+c` | 54 | +0.11 ± 0.05 | 12 | 11 | −0.25, +2.28 | +0.11 ± 0.05 | +0.02 ± 0.04 | +0.01 ± 0.04 | 2.17 |
| `butter+c` | 54 | +0.03 ± 0.02 | 13 | 3 | −0.22, +0.55 | +0.03 ± 0.02 | −0.02 ± 0.03 | +0.01 ± 0.04 | 2.39 |
| `godin+c` | 54 | +0.00 ± 0.02 | 14 | 4 | −0.25, +0.79 | +0.00 ± 0.02 | −0.05 ± 0.02 | −0.01 ± 0.04 | 1.82 |
| `mean60+c` | 54 | −0.01 ± 0.01 | 16 | 2 | −0.21, +0.49 | −0.01 ± 0.01 | −0.03 ± 0.03 | −0.03 ± 0.04 | 1.53 |
| `pick30` | 54 | −0.04 ± 0.01 | 17 | 1 | −0.44, +0.17 | −0.04 ± 0.01 | −0.06 ± 0.02 | −0.04 ± 0.02 | 1.56 |
| `mean30+c` | 54 | −0.04 ± 0.01 | 23 | 3 | −0.43, +0.21 | −0.04 ± 0.01 | −0.03 ± 0.02 | −0.01 ± 0.02 | 1.73 |
| `native` | 54 | −0.05 ± 0.01 | 21 | 3 | −0.43, +0.17 | −0.05 ± 0.01 | −0.02 ± 0.03 | −0.04 ± 0.03 | 1.80 |

### What each way fits
Medians over the gauges. Hours are the UTC hours of the window with a value fitted, as a share of `nearest`'s. A corrected way's dropped lines are those whose filter response is under 0.2.

| Way | Values fitted | Hours | Lines kept | Lines a correction drops | Seconds a fit | Peak memory, MB |
|---|---|---|---|---|---|---|
| `hour` | 43,765 | 99.9% (least 92.3%) | 125 |  | 11 | 917 |
| `nearest` | 43,809 | 100.0% (least 100.0%) | 125 |  | 11 | 1143 |
| `pugh` | 43,729 | 99.8% (least 90.2%) | 143 | 0 (most 15) | 13 | 1143 |
| `butter` | 43,617 | 99.5% (least 84.9%) | 145 | 0 (most 0) | 13 | 1189 |
| `godin` | 43,769 | 99.9% (least 94.8%) | 145 | 0 (most 0) | 13 | 1197 |
| `mean60` | 43,787 | 100.0% (least 96.7%) | 142 | 0 (most 0) | 13 | 1204 |
| `pick30` | 87,588 | 100.0% (least 99.6%) | 140 |  | 24 | 1417 |
| `mean30` | 87,557 | 100.0% (least 92.4%) | 152 | 0 (most 0) | 27 | 1458 |
| `native` | 437,640 | 100.0% (least 100.0%) | 151 | 0 (most 0) | 127 | 1798 |

Memory is the process's peak when each fit ended, and the ways run in this order, so a way's figure is at least the largest before it.

### Each gauge
Full-rate RMS of `hour` on the held-out year, in mm, and each way's less it. "Fast" is the RMS of the held-out record above twelve cycles a day, once the tide is out.

| Gauge | In the set for | Interval, min | Held out | Fast, mm | `hour`, mm | `nearest` | `pugh` | `pugh+c` | `butter+c` | `godin+c` | `mean60+c` | `pick30` | `mean30+c` | `native` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `coops/1612340` Honolulu | calibration | 6 | 2025 | 6.1 | 23.4 | +0.00 | +0.02 | −0.02 | +0.25 | +0.02 | +0.02 | +0.00 | +0.02 | +0.02 |
| `coops/1820000` Kwajalein, Marshall Islands | calibration | 6 | 2025 | 9.1 | 25.1 | +0.00 | −0.09 | +0.00 | +0.07 | −0.00 | +0.00 | −0.01 | −0.02 | −0.02 |
| `coops/1770000` Pago Pago, American Samoa | calibration | 6 | 2025 | 8.6 | 18.9 | +0.15 | −0.18 | −0.07 | −0.06 | −0.08 | +0.00 | +0.13 | +0.14 | +0.16 |
| `coops/8410140` Eastport | calibration | 6 | 2025 | 7.5 | 79.1 | +0.01 | +0.26 | +0.29 | +0.17 | +0.19 | −0.05 | −0.05 | −0.05 | −0.06 |
| `coops/8443970` Boston | calibration | 6 | 2025 | 10.1 | 60.6 | −0.01 | −0.02 | −0.02 | −0.03 | +0.02 | +0.00 | −0.01 | −0.01 | −0.01 |
| `coops/8518750` The Battery | calibration | 6 | 2025 | 5.9 | 73.3 | +0.00 | +0.03 | −0.02 | +0.05 | +0.01 | −0.01 | −0.01 | −0.02 | −0.02 |
| `coops/8545240` Philadelphia | calibration | 6 | 2025 | 8.5 | 96.7 | +0.01 | +0.39 | +0.25 | +0.18 | +0.02 | +0.00 | −0.01 | −0.02 | −0.02 |
| `coops/8574680` Baltimore | calibration | 6 | 2025 | 3.4 | 77.7 | −0.00 | −0.04 | −0.03 | +0.26 | −0.02 | −0.02 | −0.01 | −0.01 | −0.00 |
| `coops/8638610` Sewells Point | calibration | 6 | 2025 | 4.4 | 44.9 | −0.01 | −0.01 | −0.00 | −0.04 | +0.00 | +0.00 | +0.00 | −0.00 | −0.00 |
| `coops/8665530` Charleston | calibration | 6 | 2025 | 6.5 | 56.7 | −0.01 | −0.03 | −0.02 | −0.03 | −0.01 | −0.02 | −0.02 | −0.03 | −0.03 |
| `coops/8724580` Key West | calibration | 6 | 2025 | 5.0 | 19.8 | +0.00 | −0.06 | −0.10 | −0.08 | −0.10 | −0.10 | −0.11 | −0.10 | −0.10 |
| `coops/8729840` Pensacola | calibration | 6 | 2025 | 3.8 | 29.2 | −0.01 | −0.01 | −0.00 | +0.02 | −0.02 | −0.01 | −0.01 | −0.01 | −0.02 |
| `coops/8761724` Grand Isle | calibration | 6 | 2025 | 5.6 | 28.2 | −0.02 | −0.01 | −0.02 | −0.04 | −0.02 | −0.02 | −0.02 | −0.03 | −0.02 |
| `coops/8771450` Galveston Pier 21 | calibration | 6 | 2025 | 9.2 | 49.7 | −0.00 | −0.05 | −0.05 | −0.03 | −0.04 | −0.04 | −0.01 | −0.03 | −0.03 |
| `coops/9410170` San Diego | calibration | 6 | 2025 | 12.0 | 20.5 | −0.01 | −0.08 | −0.08 | −0.09 | −0.08 | −0.10 | −0.05 | −0.11 | −0.11 |
| `coops/9435380` South Beach | calibration | 6 | 2025 | 7.9 | 29.2 | −0.00 | −0.12 | +0.06 | +0.08 | +0.05 | −0.02 | −0.02 | −0.03 | −0.02 |
| `coops/9449880` Friday Harbor | calibration | 6 | 2025 | 5.0 | 40.6 | −0.00 | +0.10 | +0.02 | +0.02 | +0.01 | +0.01 | +0.01 | +0.01 | +0.01 |
| `coops/9455920` Anchorage | calibration | 6 | 2025 | 25.9 | 115.7 | −0.01 | +4.47 | +2.28 | +0.03 | −0.25 | −0.21 | −0.34 | −0.43 | −0.38 |
| `coops/9462620` Unalaska | calibration | 6 | 2025 | 14.4 | 37.1 | −0.02 | −0.12 | −0.07 | −0.09 | −0.12 | −0.13 | −0.04 | −0.14 | −0.14 |
| `coops/9751639` Charlotte Amalie | calibration | 6 | 2025 | 10.0 | 16.4 | −0.00 | −0.00 | −0.00 | −0.00 | −0.02 | +0.00 | +0.00 | −0.01 | −0.01 |
| `coops/9419750` Crescent City | harbor seiche | 6 | 2025 | 29.0 | 36.7 | +0.00 | −0.05 | −0.05 | −0.05 | −0.05 | −0.05 | −0.02 | −0.05 | −0.05 |
| `coops/1617760` Hilo, Hilo Bay, Kuhio Bay | harbor seiche | 6 | 2025 | 10.6 | 20.2 | +0.00 | +0.01 | −0.07 | −0.07 | −0.07 | −0.07 | −0.03 | −0.07 | −0.07 |
| `coops/9413450` Monterey | harbor seiche | 6 | 2025 | 11.2 | 18.6 | −0.00 | −0.04 | +0.00 | +0.02 | +0.01 | +0.01 | −0.03 | +0.02 | +0.01 |
| `coops/8658120` Wilmington | river overtides | 6 | 2025 | 4.7 | 56.8 | +0.01 | +0.12 | −0.02 | −0.01 | −0.01 | −0.02 | −0.00 | −0.01 | −0.01 |
| `coops/9063063` Cleveland | lake, no tide | 6 | 2025 | 12.9 | 39.4 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 |
| `pegelonline/5990020` CUXHAVEN STEUBENHÖFT | 1-minute, overtides | 1 | 2024 | 7.3 | 161.4 | −0.02 | +0.43 | +0.04 | −0.03 | −0.03 | −0.04 | −0.04 | −0.05 | −0.04 |
| `pegelonline/5952050` HAMBURG ST. PAULI | 1-minute, river overtides | 1 | 2024 | 15.3 | 195.2 | +0.00 | +1.51 | +0.59 | +0.13 | +0.11 | +0.09 | −0.03 | −0.01 | −0.01 |
| `pegelonline/9510070` HELGOLAND BINNENHAFEN | 1-minute | 1 | 2024 | 12.0 | 130.9 | +0.00 | +0.08 | −0.01 | −0.03 | −0.02 | −0.02 | −0.01 | −0.02 | −0.02 |
| `pegelonline/3970010` EMDEN NEUE SEESCHLEUSE | 1-minute, overtides | 1 | 2024 | 14.0 | 179.6 | +0.00 | +0.67 | +0.08 | −0.05 | −0.09 | −0.07 | −0.05 | −0.06 | −0.04 |
| `pegelonline/9640015` WARNEMÜNDE | 1-minute, tide under 10 cm | 1 | 2024 | 5.2 | 88.1 | +0.00 | −0.01 | −0.01 | −0.02 | −0.00 | −0.00 | −0.00 | −0.01 | −0.01 |
| `linz/WLGT` Wellington | 1-minute, harbor seiche | 1 | 2025 | 15.9 | 43.4 | −0.01 | −0.16 | −0.13 | −0.14 | −0.11 | −0.11 | −0.03 | −0.13 | −0.13 |
| `linz/OTAT` Port Chalmers | 1-minute | 1 | 2025 | 7.1 | 32.7 | +0.00 | −0.21 | −0.08 | −0.08 | −0.01 | −0.01 | −0.00 | −0.02 | −0.04 |
| `linz/NAPT` Napier | 1-minute, harbor seiche | 1 | 2025 | 30.0 | 49.0 | −0.04 | −0.11 | −0.14 | −0.19 | −0.13 | −0.13 | −0.13 | −0.13 | −0.13 |
| `linz/TAUT` Tauranga | 1-minute | 1 | 2025 | 9.9 | 34.9 | −0.02 | −0.58 | −0.03 | −0.03 | −0.01 | −0.01 | −0.01 | −0.01 | −0.03 |
| `refmar/3` BREST | 1-minute | 10 | 2025 | 10.2 | 44.4 | −0.00 | −0.18 | −0.06 | −0.06 | −0.03 | −0.04 | −0.04 | −0.04 | −0.05 |
| `refmar/4` LE HAVRE | 1-minute, overtides | 10 | 2025 | 21.3 | 75.6 | +0.07 | +1.75 | +0.15 | +0.07 | −0.01 | −0.00 | −0.03 | −0.06 | −0.03 |
| `refmar/37` SAINT-NAZAIRE | 1-minute, river overtides | 10 | 2025 | 8.6 | 56.1 | +0.00 | +0.56 | +0.42 | +0.27 | +0.27 | +0.26 | +0.11 | +0.21 | +0.17 |
| `refmar/524` MARSEILLE | 1-minute, tide under 10 cm | 10 | 2024 | 11.9 | 31.1 | −0.00 | −0.03 | −0.04 | −0.03 | −0.01 | −0.01 | −0.01 | −0.01 | −0.01 |
| `rws/hoekvanholland` Hoek van Holland | 10-minute means | 10 | 2025 | 11.2 | 102.2 | −0.01 | +1.61 | +0.69 | −0.11 | −0.09 | +0.01 | −0.19 | −0.19 | −0.19 |
| `rws/vlissingen` Vlissingen | 10-minute means | 10 | 2025 | 10.6 | 110.8 | −0.02 | +1.83 | +0.70 | −0.00 | −0.04 | −0.02 | −0.08 | −0.09 | −0.08 |
| `rws/delfzijl` Delfzijl | 10-minute means, overtides | 10 | 2025 | 18.2 | 135.8 | −0.00 | +0.57 | +0.10 | −0.22 | +0.03 | −0.17 | −0.44 | −0.37 | −0.43 |
| `rws/harlingen.waddenzee` Harlingen, Waddenzee | 10-minute means, overtides | 10 | 2025 | 6.8 | 119.1 | +0.00 | +0.12 | +0.00 | −0.04 | +0.00 | −0.00 | −0.01 | −0.01 | −0.02 |
| `kartverket/OSL` Oslo | 10-minute, filtered by the source | 10 | 2024 | 2.1 | 78.9 | +0.00 | +0.00 | +0.00 | −0.16 | +0.00 | −0.00 | −0.13 | −0.13 | −0.13 |
| `kartverket/BGO` Bergen | 10-minute, filtered by the source | 10 | 2024 | 2.3 | 40.2 | −0.00 | +0.06 | −0.00 | −0.02 | −0.01 | −0.02 | −0.02 | −0.02 | −0.02 |
| `kartverket/TOS` Tromsø | 10-minute, filtered by the source | 10 | 2024 | 5.3 | 35.8 | +0.00 | −0.05 | +0.01 | +0.00 | −0.01 | −0.00 | −0.03 | −0.03 | −0.03 |
| `ispra/trieste` Trieste | 10-minute, seiche | 10 | 2021 | 7.5 | 70.2 | −0.20 | −0.26 | −0.25 | +0.49 | −0.11 | +0.15 | +0.17 | +0.17 | −0.06 |
| `ispra/venezia` Venezia | 10-minute, seiche | 10 | 2021 | 10.6 | 64.8 | +0.00 | +0.01 | +0.00 | +0.02 | +0.01 | +0.01 | +0.02 | +0.01 | +0.01 |
| `marine-institute/galway-port` Galway Port | 5- and 6-minute | 5 | 2023 | 17.1 | 70.3 | +0.02 | +0.39 | +0.05 | −0.07 | −0.01 | −0.05 | −0.08 | −0.11 | −0.09 |
| `marine-institute/dublin-port` Dublin Port | 5- and 6-minute | 5 | 2018 | 20.9 | 69.4 | +0.00 | −0.12 | +0.08 | −0.03 | −0.00 | −0.01 | −0.05 | −0.05 | −0.05 |
| `usgs/01037050` Penobscot River at Bangor, Maine | 15-minute, river overtides | 6 | 2025 | 27.6 | 160.9 | +0.00 | +0.24 | +0.59 | +0.36 | +0.79 | +0.49 | −0.10 | +0.10 | −0.00 |
| `usgs/021989773` SAVANNAH RIVER AT USACE DOCK, AT SAVANNAH, GA | 15-minute, river overtides | 15 | 2025 | 12.0 | 88.0 | −0.02 | +0.31 | +0.12 | +0.30 | +0.12 | +0.08 | +0.02 | +0.02 | −0.05 |
| `dmi/25149` Esbjerg Havn I | 10-minute | 10 | 2024 | 10.6 | 136.1 | −0.04 | −0.00 | −0.00 | +0.02 | −0.02 | −0.01 | −0.03 | −0.03 | −0.01 |
| `cco/89` Herne Bay | 10-minute | 10 | 2025 | 5.9 | 129.5 | −0.05 | +0.75 | +0.74 | +0.55 | +0.17 | −0.05 | −0.08 | −0.07 | −0.08 |
| `cco/102` Port Isaac | 10-minute | 10 | 2025 | 19.5 | 56.7 | −0.00 | −0.06 | −0.01 | +0.09 | −0.01 | −0.00 | −0.12 | −0.12 | −0.10 |

### The fold
`native` keeps a line above twelve cycles a day at 28 of the 54 gauges it was fitted at:
- `coops/8410140` Eastport: 5MSN14 1.0 mm, 5MNK14 0.4 mm, 6MS14 1.2 mm
- `coops/8443970` Boston: 5MSN14 0.5 mm, 6MS14 0.4 mm
- `coops/8518750` The Battery: 5MSN14 1.1 mm, 5MNK14 0.4 mm, 6MS14 1.2 mm
- `coops/8545240` Philadelphia: 5MSN14 1.2 mm, 5MNK14 1.1 mm, 6MS14 1.1 mm
- `coops/8638610` Sewells Point: 5MSN14 0.3 mm, 6MS14 0.2 mm
- `coops/8665530` Charleston: 5MSN14 0.3 mm, 6MS14 0.3 mm
- `coops/8724580` Key West: 5MSN14 0.3 mm, 5MNK14 0.2 mm, 6MS14 0.3 mm
- `coops/9455920` Anchorage: 5MSN14 8.8 mm, 5MNK14 1.8 mm, 6MS14 8.6 mm
- `coops/9751639` Charlotte Amalie: 5MSN14 0.2 mm, 6MS14 0.1 mm
- `coops/9419750` Crescent City: 5MSN14 0.2 mm
- `pegelonline/5990020` CUXHAVEN STEUBENHÖFT: 5MSN14 1.7 mm, 6MS14 1.6 mm
- `pegelonline/5952050` HAMBURG ST. PAULI: 5MSN14 5.7 mm, 6MS14 5.7 mm
- `pegelonline/9510070` HELGOLAND BINNENHAFEN: 5MSN14 0.8 mm, 6MS14 0.7 mm
- `pegelonline/3970010` EMDEN NEUE SEESCHLEUSE: 5MSN14 2.8 mm, 6MS14 2.7 mm
- `linz/NAPT` Napier: 6MS14 0.7 mm
- `linz/TAUT` Tauranga: 5MSN14 0.5 mm, 6MS14 0.5 mm
- `refmar/3` BREST: 5MSN14 0.3 mm, 6MS14 0.3 mm
- `refmar/4` LE HAVRE: 5MSN14 2.5 mm, 6MS14 2.5 mm
- `refmar/37` SAINT-NAZAIRE: 5MSN14 0.4 mm, 6MS14 0.3 mm
- `rws/hoekvanholland` Hoek van Holland: 5MSN14 5.7 mm, 5MNK14 1.3 mm, 6MS14 5.3 mm
- `rws/vlissingen` Vlissingen: 5MSN14 4.9 mm, 5MNK14 1.1 mm, 6MS14 4.8 mm
- `rws/delfzijl` Delfzijl: 5MSN14 4.9 mm, 5MNK14 1.1 mm, 6MS14 4.9 mm
- `rws/harlingen.waddenzee` Harlingen, Waddenzee: 5MSN14 1.3 mm, 6MS14 1.4 mm
- `kartverket/TOS` Tromsø: 5MSN14 1.6 mm, 5MNK14 0.4 mm, 6MS14 1.4 mm
- `marine-institute/galway-port` Galway Port: 5MSN14 3.0 mm, 6MS14 2.3 mm
- `marine-institute/dublin-port` Dublin Port: 5MSN14 0.9 mm, 6MS14 0.9 mm
- `usgs/01037050` Penobscot River at Bangor, Maine: 5MSN14 2.0 mm
- `cco/89` Herne Bay: 6MS14 0.4 mm

How far each way's constants are from `native`'s, as the RMS over gauges of the vector difference summed in quadrature over the lines either keeps in each species, in mm:

| Way | Species 1 | Species 2 | Species 4 | Species 6 | Species 8 | Species 10 | Species 12 | All |
|---|---|---|---|---|---|---|---|---|
| `hour` | 1.20 | 1.92 | 1.51 | 1.01 | 1.02 | 0.76 | 1.05 | 4.63 |
| `nearest` | 1.41 | 1.93 | 1.27 | 1.02 | 0.96 | 0.73 | 1.04 | 4.55 |
| `pugh` | 2.24 | 3.93 | 1.86 | 1.67 | 5.91 | 7.85 | 7.64 | 13.95 |
| `pugh+c` | 2.24 | 2.96 | 1.65 | 0.82 | 0.78 | 1.38 | 8.30 | 9.92 |
| `butter+c` | 2.70 | 3.60 | 1.52 | 0.80 | 0.60 | 0.55 | 1.37 | 6.02 |
| `godin+c` | 1.35 | 2.44 | 1.09 | 0.78 | 0.84 | 0.81 | 1.74 | 4.89 |
| `mean60+c` | 1.63 | 1.90 | 1.20 | 0.88 | 0.56 | 0.58 | 1.14 | 4.44 |
| `pick30` | 1.37 | 0.78 | 0.65 | 0.58 | 0.50 | 0.43 | 0.43 | 2.12 |
| `mean30+c` | 1.61 | 0.69 | 0.52 | 0.48 | 0.35 | 0.30 | 0.49 | 2.05 |

### NOAA's constants
At the 24 CO-OPS gauges, the RMS over NOAA's constituents faster than Mf of the vector difference between a way's constant and NOAA's, a line the way doesn't keep counting as zero. NOAA analyzed other years, so the differences hold the tide's change and the method's as well; what matters here is how they move between ways.

| Way | Mean, mm | Less `hour`'s, mm | Gauges further from NOAA by 1 mm or more | Nearer by 1 mm or more |
|---|---|---|---|---|
| `hour` | 6.62 |  | 0 | 0 |
| `nearest` | 6.62 | +0.00 | 0 | 0 |
| `pugh` | 6.61 | −0.01 | 0 | 0 |
| `pugh+c` | 6.62 | +0.01 | 0 | 0 |
| `butter+c` | 6.62 | +0.00 | 0 | 0 |
| `godin+c` | 6.62 | +0.00 | 0 | 0 |
| `mean60+c` | 6.62 | +0.00 | 0 | 0 |
| `pick30` | 6.62 | −0.00 | 0 | 0 |
| `mean30+c` | 6.62 | −0.00 | 0 | 0 |
| `native` | 6.61 | −0.00 | 0 | 0 |

### The rule over 5 years

1. `hour` reads nothing from a record stamped off the hour, so it isn't chosen. Every other way reads such a record.
2. Among the hourly ways left by rule 3, none is better than another. The rule gives turn times one margin, 1 minute of RMS at a tenth of the gauges; the mean and the "higher at none" margins are taken here as half a minute.
3. `pugh` reads 90.2% of `nearest`'s hours at one gauge, and is not better than `nearest` by rule 2. `pugh+c` reads 90.2% of `nearest`'s hours at one gauge and drops up to 15 lines, and is not better than `nearest` by rule 2. `butter+c` reads 84.9% of `nearest`'s hours at one gauge, and is not better than `nearest` by rule 2. `godin+c` reads 94.8% of `nearest`'s hours at one gauge, and is not better than `nearest` by rule 2. `mean60+c` reads 96.7% of `nearest`'s hours at one gauge, and is not better than `nearest` by rule 2. `mean30+c` reads 92.4% of `nearest`'s hours at one gauge, and is not better than `nearest` by rule 2.
4. `pick30` is not better than `nearest`. `native` is not better than `nearest`.
5. Left, with none better than another: `nearest`. `nearest` changes the fewest stored fits, since it reads the value on the hour wherever a record has one, so it is the way chosen.
6. No way left is further from NOAA's constants than `hour` by 1 mm or more at a quarter of the 24 CO-OPS gauges compared. NOAA publishes no constants for `coops/9063063`.

## 19 years before the held-out year

20 gauges.

### Against `hour`
Each way's scores less `hour`'s on the held-out year, over the gauges both were fitted at. "Lower" and "higher" count the gauges whose full-rate residual variance differs from `hour`'s by twice its standard error over 30-day blocks.

| Way | Gauges | Full-rate RMS, mm | Lower | Higher | Best and worst gauge, mm | Hourly RMS, mm | Turn time RMS, min | Turn height RMS, mm | Curve from `hour`, mm RMS |
|---|---|---|---|---|---|---|---|---|---|
| `nearest` | 20 | −0.01 ± 0.00 | 4 | 1 | −0.05, +0.03 | −0.01 ± 0.00 | −0.03 ± 0.03 | −0.01 ± 0.01 | 0.66 |
| `godin+c` | 20 | −0.01 ± 0.01 | 2 | 1 | −0.07, +0.07 | −0.01 ± 0.01 | −0.09 ± 0.05 | +0.01 ± 0.01 | 0.89 |
| `mean60+c` | 20 | −0.00 ± 0.01 | 4 | 1 | −0.06, +0.08 | −0.00 ± 0.01 | −0.09 ± 0.05 | +0.03 ± 0.02 | 0.76 |
| `pick30` | 20 | −0.02 ± 0.01 | 4 | 2 | −0.23, +0.02 | −0.02 ± 0.01 | −0.03 ± 0.03 | +0.00 ± 0.01 | 0.74 |

### What each way fits
Medians over the gauges. Hours are the UTC hours of the window with a value fitted, as a share of `nearest`'s. A corrected way's dropped lines are those whose filter response is under 0.2.

| Way | Values fitted | Hours | Lines kept | Lines a correction drops | Seconds a fit | Peak memory, MB |
|---|---|---|---|---|---|---|
| `hour` | 165,605 | 99.7% (least 99.2%) | 164 |  | 57 | 1714 |
| `nearest` | 166,053 | 100.0% (least 100.0%) | 169 |  | 59 | 1855 |
| `godin` | 165,838 | 99.8% (least 99.5%) | 175 | 0 (most 0) | 58 | 1874 |
| `mean60` | 165,944 | 99.9% (least 99.7%) | 182 | 0 (most 0) | 60 | 1883 |
| `pick30` | 332,014 | 100.0% (least 100.0%) | 181 |  | 157 | 2045 |

Memory is the process's peak when each fit ended, and the ways run in this order, so a way's figure is at least the largest before it.

### Each gauge
Full-rate RMS of `hour` on the held-out year, in mm, and each way's less it. "Fast" is the RMS of the held-out record above twelve cycles a day, once the tide is out.

| Gauge | In the set for | Interval, min | Held out | Fast, mm | `hour`, mm | `nearest` | `godin+c` | `mean60+c` | `pick30` |
|---|---|---|---|---|---|---|---|---|---|
| `coops/1612340` Honolulu | calibration | 6 | 2025 | 6.1 | 23.2 | −0.00 | +0.02 | +0.02 | +0.02 |
| `coops/1820000` Kwajalein, Marshall Islands | calibration | 6 | 2025 | 9.1 | 24.4 | −0.00 | −0.00 | −0.01 | −0.00 |
| `coops/1770000` Pago Pago, American Samoa | calibration | 6 | 2025 | 8.6 | 17.3 | −0.00 | +0.02 | +0.03 | +0.00 |
| `coops/8410140` Eastport | calibration | 6 | 2025 | 7.6 | 68.5 | −0.05 | −0.05 | −0.06 | −0.08 |
| `coops/8443970` Boston | calibration | 6 | 2025 | 10.1 | 57.0 | −0.00 | −0.07 | −0.01 | +0.01 |
| `coops/8518750` The Battery | calibration | 6 | 2025 | 6.0 | 71.5 | −0.00 | −0.00 | −0.00 | −0.01 |
| `coops/8545240` Philadelphia | calibration | 6 | 2025 | 8.5 | 97.9 | −0.01 | +0.07 | +0.08 | −0.05 |
| `coops/8574680` Baltimore | calibration | 6 | 2025 | 3.4 | 77.4 | +0.00 | −0.01 | −0.01 | −0.00 |
| `coops/8638610` Sewells Point | calibration | 6 | 2025 | 4.4 | 44.2 | −0.00 | +0.00 | −0.00 | −0.00 |
| `coops/8665530` Charleston | calibration | 6 | 2025 | 6.5 | 54.1 | −0.01 | −0.02 | −0.03 | −0.03 |
| `coops/8724580` Key West | calibration | 6 | 2025 | 5.0 | 19.7 | −0.00 | −0.01 | +0.00 | −0.01 |
| `coops/8729840` Pensacola | calibration | 6 | 2025 | 3.8 | 30.2 | +0.03 | +0.00 | +0.01 | +0.02 |
| `coops/8761724` Grand Isle | calibration | 6 | 2025 | 5.6 | 28.5 | +0.01 | +0.01 | +0.01 | +0.00 |
| `coops/8771450` Galveston Pier 21 | calibration | 6 | 2025 | 9.2 | 49.5 | −0.00 | −0.01 | −0.01 | −0.00 |
| `coops/9410170` San Diego | calibration | 6 | 2025 | 12.0 | 18.2 | −0.01 | −0.02 | −0.02 | −0.01 |
| `coops/9435380` South Beach | calibration | 6 | 2025 | 7.9 | 29.3 | −0.02 | −0.02 | −0.02 | −0.03 |
| `coops/9449880` Friday Harbor | calibration | 6 | 2025 | 5.0 | 40.2 | −0.00 | −0.01 | −0.00 | −0.00 |
| `coops/9455920` Anchorage | calibration | 6 | 2025 | 26.4 | 122.2 | −0.01 | −0.03 | −0.04 | −0.23 |
| `coops/9462620` Unalaska | calibration | 6 | 2025 | 14.4 | 34.1 | −0.04 | +0.02 | −0.04 | −0.04 |
| `coops/9751639` Charlotte Amalie | calibration | 6 | 2025 | 10.0 | 16.3 | +0.01 | −0.02 | −0.01 | −0.01 |

### NOAA's constants
At the 20 CO-OPS gauges, the RMS over NOAA's constituents faster than Mf of the vector difference between a way's constant and NOAA's, a line the way doesn't keep counting as zero. NOAA analyzed other years, so the differences hold the tide's change and the method's as well; what matters here is how they move between ways.

| Way | Mean, mm | Less `hour`'s, mm | Gauges further from NOAA by 1 mm or more | Nearer by 1 mm or more |
|---|---|---|---|---|
| `hour` | 6.64 |  | 0 | 0 |
| `nearest` | 6.64 | +0.00 | 0 | 0 |
| `godin+c` | 6.64 | +0.00 | 0 | 0 |
| `mean60+c` | 6.64 | −0.00 | 0 | 0 |
| `pick30` | 6.64 | −0.00 | 0 | 0 |

### The rule over 19 years

1. `hour` reads nothing from a record stamped off the hour, so it isn't chosen. Every other way reads such a record.
2. Among the hourly ways left by rule 3, none is better than another. The rule gives turn times one margin, 1 minute of RMS at a tenth of the gauges; the mean and the "higher at none" margins are taken here as half a minute.
3. No way drops a line or reads under 98% of `nearest`'s hours.
4. `pick30` is not better than each of `nearest`, `godin+c`, `mean60+c`.
5. Left, with none better than another: `nearest`, `godin+c`, `mean60+c`. `nearest` changes the fewest stored fits, since it reads the value on the hour wherever a record has one, so it is the way chosen.
6. No way left is further from NOAA's constants than `hour` by 1 mm or more at a quarter of the 20 CO-OPS gauges compared.

## Gauges left out

Chosen for the set and without the record the test needs:

- `bodc/iom`: under two thirds of the hours of the 5 years before 2025
- `bodc/hol`: no year with 90% of its hours final

## Where a stamp sits

A fit reads a value as the level at its stamp. [`scripts/stamp-lag.ts`](../../scripts/stamp-lag.ts) measures, month by month, the lag at which one record best matches another of the same water. A positive lag means the first record's stamps run late. Each source's README says what its rows show.

| Year | First | Second | Months | Lag, min | Least and most | RMS at the lag, mm | Each month's lag, min |
|---|---|---|---|---|---|---|---|
| 2026 | `ea/E70039` | `bodc/low` | 2 | 0.0 | -0.0 to 0.0 | 0.0 | 1: 0.0, 2: -0.0 |
| 2026 | `ea/E70739` | `bodc/abe` | 4 | 0.0 | -0.0 to 0.0 | 0.0 | 1: -0.0, 2: 0.0, 8: 0.0, 9: 0.0 |
| 2026 | `ea/E70139-anglian` | `bodc/liv` | 1 | -0.0 | -0.0 to -0.0 | 0.0 | 2: -0.0 |
| 2026 | `ea/E70539` | `bodc/hol` | 5 | 0.0 | -0.1 to 0.3 | 5.2 | 1: 0.3, 4: -0.1, 5: 0.0, 6: 0.0, 7: -0.0 |
| 2026 | `ea/E71439` | `bodc/har` | 4 | 0.1 | 0.0 to 0.8 | 29.6 | 1: 0.0, 4: 0.1, 5: 0.1, 6: 0.8 |
| 2010 | `rws/petten.meetraai3` | `rws/petten.zuid` | 9 | -0.0 | -6.4 to 0.4 | 20.4 | 1: 0.0, 2: -0.1, 3: -0.3, 4: -5.4, 5: -6.4, 9: 0.4, 10: -0.0, 11: -0.0, 12: 0.0 |
| 2010 | `rws/petten.meetraai6` | `rws/petten.zuid` | 9 | -1.1 | -7.3 to -0.9 | 37.5 | 1: -0.9, 2: -1.0, 3: -1.2, 4: -6.2, 5: -7.3, 9: -1.0, 10: -1.1, 11: -1.2, 12: -0.9 |
| 2010 | `rws/petten.meetraai7` | `rws/petten.zuid` | 9 | -1.0 | -6.3 to 2.2 | 192.4 | 1: -0.2, 2: -2.1, 3: -1.2, 4: -6.3, 5: -5.2, 9: -0.9, 10: -1.0, 11: 2.2, 12: 2.2 |
| 2010 | `rws/petten.meetraai17` | `rws/petten.zuid` | 9 | -0.8 | -7.4 to -0.6 | 15.5 | 1: -0.7, 2: -0.7, 3: -0.8, 4: -6.0, 5: -7.4, 9: -0.7, 10: -0.8, 11: -0.6, 12: -1.0 |
| 2010 | `rws/petten.meetraai18` | `rws/petten.zuid` | 9 | -1.2 | -7.4 to -0.9 | 20.2 | 1: -1.0, 2: -1.1, 3: -1.2, 4: -6.3, 5: -7.4, 9: -0.9, 10: -1.1, 11: -1.3, 12: -1.3 |
| 2009 | `rws/petten.meetraai3` | `rws/petten.zuid` | 7 | 0.1 | 0.0 to 0.1 | 7.0 | 1: 0.1, 2: 0.1, 3: 0.1, 4: 0.1, 10: 0.0, 11: 0.1, 12: 0.1 |

## What values on the hour leave out

[Where values sit against the hour](stamp-count.md) counts, for every year file in the store, the hours with a value, those with one on the hour, and the stations with none on the hour in any year.

