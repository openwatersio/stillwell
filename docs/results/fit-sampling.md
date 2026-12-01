# Which values a fit reads

The results of [the test of which values a fit reads](../fit-sampling-test.md), which names the ways, the scores and the rule. [`scripts/fit-sampling.ts`](../../scripts/fit-sampling.ts) writes this page from fits by the store's own fit code (@slackwater/engine@1.0.0-beta.17, method 3) of final values read from the store. A filtered or averaged way is shown by its corrected constants (`+c`), and `pugh` also as agencies run it, uncorrected.

## 5 years before the held-out year

51 gauges.

### Against `hour`
Each way's scores less `hour`'s on the held-out year, over the gauges both were fitted at. "Lower" and "higher" count the gauges whose full-rate residual variance differs from `hour`'s by twice its standard error over 30-day blocks.

| Way | Gauges | Full-rate RMS, mm | Lower | Higher | Best and worst gauge, mm | Hourly RMS, mm | Turn time RMS, min | Turn height RMS, mm | Curve from `hour`, mm RMS |
|---|---|---|---|---|---|---|---|---|---|
| `nearest` | 51 | −0.01 ± 0.01 | 5 | 0 | −0.28, +0.16 | −0.01 ± 0.01 | −0.04 ± 0.02 | −0.01 ± 0.02 | 0.88 |
| `pugh` | 51 | +0.27 ± 0.11 | 12 | 15 | −0.58, +4.46 | +0.27 ± 0.11 | +0.11 ± 0.09 | +0.11 ± 0.06 | 2.69 |
| `pugh+c` | 51 | +0.12 ± 0.05 | 12 | 10 | −0.14, +2.28 | +0.12 ± 0.05 | +0.02 ± 0.04 | +0.01 ± 0.04 | 2.03 |
| `butter+c` | 51 | +0.02 ± 0.02 | 13 | 3 | −0.22, +0.55 | +0.02 ± 0.02 | −0.04 ± 0.03 | −0.00 ± 0.04 | 2.30 |
| `godin+c` | 51 | +0.01 ± 0.02 | 14 | 4 | −0.25, +0.79 | +0.00 ± 0.02 | −0.05 ± 0.02 | −0.00 ± 0.04 | 1.79 |
| `mean60+c` | 51 | −0.01 ± 0.01 | 16 | 2 | −0.21, +0.49 | −0.01 ± 0.01 | −0.04 ± 0.03 | −0.03 ± 0.04 | 1.46 |
| `pick30` | 51 | −0.04 ± 0.01 | 18 | 0 | −0.44, +0.15 | −0.04 ± 0.01 | −0.06 ± 0.03 | −0.04 ± 0.02 | 1.55 |
| `mean30+c` | 51 | −0.05 ± 0.01 | 23 | 2 | −0.43, +0.21 | −0.05 ± 0.01 | −0.04 ± 0.02 | −0.01 ± 0.02 | 1.69 |
| `native` | 51 | −0.05 ± 0.01 | 21 | 2 | −0.43, +0.17 | −0.05 ± 0.01 | −0.04 ± 0.03 | −0.04 ± 0.03 | 1.79 |

### What each way fits
Medians over the gauges. Hours are the UTC hours of the window with a value fitted, as a share of `nearest`'s. A corrected way's dropped lines are those whose filter response is under 0.2.

| Way | Values fitted | Hours | Lines kept | Lines a correction drops | Seconds a fit | Peak memory, MB |
|---|---|---|---|---|---|---|
| `hour` | 43,766 | 99.9% (least 98.2%) | 125 |  | 11 | 912 |
| `nearest` | 43,812 | 100.0% (least 100.0%) | 125 |  | 11 | 1126 |
| `pugh` | 43,729 | 99.8% (least 95.7%) | 143 | 0 (most 15) | 13 | 1128 |
| `butter` | 43,620 | 99.5% (least 90.9%) | 145 | 0 (most 0) | 13 | 1130 |
| `godin` | 43,774 | 99.9% (least 98.3%) | 145 | 0 (most 0) | 13 | 1161 |
| `mean60` | 43,788 | 100.0% (least 99.1%) | 142 | 0 (most 0) | 12 | 1161 |
| `pick30` | 87,603 | 100.0% (least 99.9%) | 142 |  | 26 | 1298 |
| `mean30` | 87,564 | 100.0% (least 92.4%) | 152 | 0 (most 0) | 27 | 1339 |
| `native` | 437,752 | 100.0% (least 100.0%) | 151 | 0 (most 0) | 135 | 1716 |

Memory is the process's peak when each fit ended, and the ways run in this order, so a way's figure is at least the largest before it.

### Each gauge
Full-rate RMS of `hour` on the held-out year, in mm, and each way's less it. "Fast" is the RMS of the held-out record above twelve cycles a day, once the tide is out.

| Gauge | In the set for | Interval, min | Held out | Fast, mm | `hour`, mm | `nearest` | `pugh` | `pugh+c` | `butter+c` | `godin+c` | `mean60+c` | `pick30` | `mean30+c` | `native` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `coops/1612340` Honolulu | calibration | 6 | 2025 | 6.1 | 23.4 | −0.01 | +0.02 | −0.02 | +0.25 | +0.02 | +0.01 | +0.00 | +0.02 | +0.02 |
| `coops/1820000` Kwajalein, Marshall Islands | calibration | 6 | 2025 | 9.1 | 25.1 | −0.00 | −0.09 | +0.00 | +0.07 | −0.00 | +0.00 | −0.01 | −0.02 | −0.02 |
| `coops/1770000` Pago Pago, American Samoa | calibration | 6 | 2025 | 8.6 | 18.9 | +0.16 | −0.18 | −0.07 | −0.07 | −0.08 | +0.00 | +0.15 | +0.14 | +0.15 |
| `coops/8410140` Eastport | calibration | 6 | 2025 | 7.5 | 79.1 | +0.00 | +0.26 | +0.29 | +0.17 | +0.19 | −0.05 | −0.05 | −0.05 | −0.06 |
| `coops/8443970` Boston | calibration | 6 | 2025 | 10.1 | 60.6 | −0.01 | −0.02 | −0.02 | −0.03 | +0.02 | +0.00 | +0.00 | −0.01 | −0.01 |
| `coops/8518750` The Battery | calibration | 6 | 2025 | 5.9 | 73.3 | −0.00 | +0.03 | −0.02 | +0.05 | +0.01 | −0.01 | −0.02 | −0.02 | −0.02 |
| `coops/8545240` Philadelphia | calibration | 6 | 2025 | 8.5 | 96.7 | +0.01 | +0.39 | +0.26 | +0.18 | +0.02 | +0.00 | −0.01 | −0.02 | −0.02 |
| `coops/8574680` Baltimore | calibration | 6 | 2025 | 3.4 | 77.7 | −0.00 | −0.04 | −0.03 | +0.26 | −0.02 | −0.02 | −0.00 | −0.01 | −0.00 |
| `coops/8638610` Sewells Point | calibration | 6 | 2025 | 4.4 | 44.9 | +0.00 | −0.01 | −0.00 | −0.04 | +0.00 | +0.00 | −0.00 | −0.00 | −0.00 |
| `coops/8665530` Charleston | calibration | 6 | 2025 | 6.5 | 56.7 | −0.01 | −0.03 | −0.02 | −0.03 | −0.01 | −0.02 | −0.02 | −0.03 | −0.03 |
| `coops/8724580` Key West | calibration | 6 | 2025 | 5.0 | 19.8 | +0.00 | −0.06 | −0.10 | −0.08 | −0.10 | −0.10 | −0.11 | −0.10 | −0.10 |
| `coops/8729840` Pensacola | calibration | 6 | 2025 | 3.8 | 29.2 | −0.01 | −0.01 | −0.00 | +0.02 | −0.02 | −0.01 | −0.02 | −0.01 | −0.02 |
| `coops/8761724` Grand Isle | calibration | 6 | 2025 | 5.6 | 28.2 | −0.03 | −0.01 | −0.02 | −0.04 | −0.02 | −0.02 | −0.02 | −0.03 | −0.02 |
| `coops/8771450` Galveston Pier 21 | calibration | 6 | 2025 | 9.2 | 49.7 | +0.00 | −0.05 | −0.05 | −0.03 | −0.04 | −0.04 | −0.01 | −0.03 | −0.03 |
| `coops/9410170` San Diego | calibration | 6 | 2025 | 12.0 | 20.5 | −0.01 | −0.08 | −0.08 | −0.09 | −0.08 | −0.10 | −0.05 | −0.11 | −0.11 |
| `coops/9435380` South Beach | calibration | 6 | 2025 | 7.9 | 29.2 | −0.00 | −0.12 | +0.06 | +0.08 | +0.05 | −0.02 | −0.02 | −0.03 | −0.02 |
| `coops/9449880` Friday Harbor | calibration | 6 | 2025 | 5.0 | 40.6 | −0.00 | +0.10 | +0.02 | +0.02 | +0.01 | +0.01 | +0.01 | +0.01 | +0.01 |
| `coops/9455920` Anchorage | calibration | 6 | 2025 | 25.9 | 115.7 | −0.02 | +4.46 | +2.28 | +0.03 | −0.25 | −0.21 | −0.34 | −0.43 | −0.38 |
| `coops/9462620` Unalaska | calibration | 6 | 2025 | 14.4 | 37.1 | −0.01 | −0.12 | −0.07 | −0.09 | −0.12 | −0.13 | −0.04 | −0.14 | −0.14 |
| `coops/9751639` Charlotte Amalie | calibration | 6 | 2025 | 10.0 | 16.4 | +0.00 | −0.00 | −0.00 | −0.00 | −0.02 | +0.00 | +0.01 | −0.01 | −0.01 |
| `coops/9419750` Crescent City | harbor seiche | 6 | 2025 | 29.0 | 36.7 | −0.00 | −0.05 | −0.06 | −0.05 | −0.05 | −0.05 | −0.02 | −0.05 | −0.05 |
| `coops/1617760` Hilo, Hilo Bay, Kuhio Bay | harbor seiche | 6 | 2025 | 10.6 | 20.2 | +0.00 | +0.01 | −0.07 | −0.07 | −0.07 | −0.07 | −0.02 | −0.07 | −0.07 |
| `coops/9413450` Monterey | harbor seiche | 6 | 2025 | 11.2 | 18.6 | −0.01 | −0.04 | +0.00 | +0.02 | +0.01 | +0.01 | −0.03 | +0.02 | +0.01 |
| `coops/8658120` Wilmington | river overtides | 6 | 2025 | 4.7 | 56.8 | +0.01 | +0.12 | −0.02 | −0.01 | −0.01 | −0.02 | −0.00 | −0.01 | −0.01 |
| `coops/9063063` Cleveland | lake, no tide | 6 | 2025 | 12.9 | 39.4 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 | +0.00 |
| `pegelonline/5990020` CUXHAVEN STEUBENHÖFT | 1-minute, overtides | 1 | 2024 | 7.3 | 161.4 | −0.01 | +0.43 | +0.04 | −0.03 | −0.03 | −0.04 | −0.04 | −0.05 | −0.04 |
| `pegelonline/5952050` HAMBURG ST. PAULI | 1-minute, river overtides | 1 | 2024 | 15.3 | 195.2 | +0.02 | +1.51 | +0.59 | +0.13 | +0.11 | +0.09 | −0.03 | −0.01 | −0.01 |
| `pegelonline/9510070` HELGOLAND BINNENHAFEN | 1-minute | 1 | 2024 | 12.0 | 130.9 | +0.00 | +0.08 | −0.01 | −0.03 | −0.02 | −0.02 | −0.01 | −0.02 | −0.02 |
| `pegelonline/3970010` EMDEN NEUE SEESCHLEUSE | 1-minute, overtides | 1 | 2024 | 14.0 | 179.6 | −0.00 | +0.67 | +0.08 | −0.05 | −0.09 | −0.07 | −0.05 | −0.07 | −0.04 |
| `pegelonline/9640015` WARNEMÜNDE | 1-minute, tide under 10 cm | 1 | 2024 | 5.2 | 88.1 | −0.00 | −0.01 | −0.01 | −0.02 | −0.00 | −0.00 | −0.01 | −0.01 | −0.01 |
| `linz/WLGT` Wellington | 1-minute, harbor seiche | 1 | 2025 | 15.9 | 43.7 | −0.01 | −0.16 | −0.13 | −0.14 | −0.11 | −0.11 | −0.03 | −0.13 | −0.14 |
| `linz/OTAT` Port Chalmers | 1-minute | 1 | 2025 | 7.1 | 32.7 | +0.00 | −0.21 | −0.08 | −0.08 | −0.01 | −0.01 | −0.00 | −0.02 | −0.04 |
| `linz/NAPT` Napier | 1-minute, harbor seiche | 1 | 2025 | 30.0 | 49.0 | −0.04 | −0.11 | −0.14 | −0.19 | −0.13 | −0.13 | −0.14 | −0.13 | −0.13 |
| `linz/TAUT` Tauranga | 1-minute | 1 | 2025 | 9.9 | 34.9 | −0.02 | −0.58 | −0.03 | −0.03 | −0.01 | −0.01 | −0.01 | −0.01 | −0.03 |
| `refmar/3` BREST | 1-minute | 10 | 2025 | 10.2 | 44.4 | −0.00 | −0.18 | −0.06 | −0.06 | −0.03 | −0.04 | −0.04 | −0.04 | −0.05 |
| `refmar/4` LE HAVRE | 1-minute, overtides | 10 | 2025 | 21.3 | 75.4 | +0.04 | +1.74 | +0.15 | +0.08 | −0.01 | −0.00 | −0.02 | −0.06 | −0.03 |
| `refmar/37` SAINT-NAZAIRE | 1-minute, river overtides | 10 | 2025 | 8.6 | 56.1 | +0.00 | +0.56 | +0.42 | +0.27 | +0.27 | +0.26 | +0.11 | +0.21 | +0.17 |
| `refmar/524` MARSEILLE | 1-minute, tide under 10 cm | 10 | 2024 | 11.9 | 31.1 | −0.00 | −0.03 | −0.04 | −0.03 | −0.01 | −0.01 | −0.01 | −0.01 | −0.01 |
| `rws/hoekvanholland` Hoek van Holland | 10-minute means | 10 | 2025 | 11.2 | 102.1 | −0.08 | +1.61 | +0.70 | −0.11 | −0.09 | +0.01 | −0.19 | −0.18 | −0.18 |
| `rws/vlissingen` Vlissingen | 10-minute means | 10 | 2025 | 10.6 | 110.8 | −0.02 | +1.83 | +0.69 | −0.00 | −0.04 | −0.02 | −0.09 | −0.09 | −0.08 |
| `rws/delfzijl` Delfzijl | 10-minute means, overtides | 10 | 2025 | 18.2 | 135.9 | −0.28 | +0.57 | +0.10 | −0.22 | +0.03 | −0.17 | −0.44 | −0.37 | −0.43 |
| `rws/harlingen.waddenzee` Harlingen, Waddenzee | 10-minute means, overtides | 10 | 2025 | 6.8 | 119.1 | +0.01 | +0.12 | +0.00 | −0.04 | +0.00 | −0.00 | −0.01 | −0.01 | −0.02 |
| `kartverket/OSL` Oslo | 10-minute, filtered by the source | 10 | 2024 | 2.1 | 78.9 | −0.13 | +0.00 | +0.00 | −0.16 | +0.00 | −0.00 | −0.13 | −0.13 | −0.13 |
| `kartverket/BGO` Bergen | 10-minute, filtered by the source | 10 | 2024 | 2.3 | 40.2 | −0.00 | +0.06 | −0.00 | −0.02 | −0.01 | −0.02 | −0.02 | −0.02 | −0.02 |
| `kartverket/TOS` Tromsø | 10-minute, filtered by the source | 10 | 2024 | 5.3 | 35.8 | +0.00 | −0.06 | +0.01 | +0.00 | −0.01 | −0.00 | −0.03 | −0.03 | −0.03 |
| `marine-institute/galway-port` Galway Port | 5- and 6-minute | 5 | 2023 | 17.1 | 70.3 | +0.01 | +0.39 | +0.06 | −0.07 | −0.01 | −0.05 | −0.08 | −0.11 | −0.09 |
| `marine-institute/dublin-port` Dublin Port | 5- and 6-minute | 5 | 2018 | 20.9 | 69.3 | +0.00 | −0.12 | +0.08 | −0.03 | −0.00 | −0.01 | −0.05 | −0.05 | −0.05 |
| `usgs/01037050` Penobscot River at Bangor, Maine | 15-minute, river overtides | 6 | 2025 | 27.6 | 160.9 | −0.06 | +0.24 | +0.59 | +0.36 | +0.79 | +0.49 | +0.01 | +0.10 | −0.01 |
| `usgs/021989773` SAVANNAH RIVER AT USACE DOCK, AT SAVANNAH, GA | 15-minute, river overtides | 15 | 2025 | 12.0 | 88.0 | −0.04 | +0.31 | +0.12 | +0.30 | +0.12 | +0.08 | +0.02 | +0.02 | −0.05 |
| `cco/89` Herne Bay | 10-minute | 10 | 2025 | 5.9 | 129.6 | −0.09 | +0.76 | +0.74 | +0.55 | +0.18 | −0.05 | −0.08 | −0.07 | −0.08 |
| `cco/102` Port Isaac | 10-minute | 10 | 2025 | 19.5 | 56.7 | −0.00 | −0.07 | −0.02 | +0.09 | −0.01 | −0.00 | −0.13 | −0.12 | −0.10 |

### The fold
`native` keeps a line above twelve cycles a day at 28 of the 51 gauges it was fitted at:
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
| `hour` | 1.22 | 1.95 | 1.53 | 0.96 | 1.03 | 0.75 | 1.06 | 4.70 |
| `nearest` | 1.25 | 1.60 | 1.05 | 0.95 | 0.95 | 0.72 | 1.04 | 4.36 |
| `pugh` | 1.73 | 4.02 | 1.90 | 1.71 | 6.07 | 8.07 | 7.86 | 14.24 |
| `pugh+c` | 1.72 | 3.02 | 1.68 | 0.82 | 0.79 | 1.41 | 8.53 | 10.07 |
| `butter+c` | 2.14 | 3.69 | 1.54 | 0.78 | 0.61 | 0.55 | 1.40 | 5.89 |
| `godin+c` | 1.37 | 2.36 | 1.12 | 0.77 | 0.85 | 0.81 | 1.79 | 4.91 |
| `mean60+c` | 1.04 | 1.87 | 1.24 | 0.87 | 0.56 | 0.57 | 1.16 | 4.31 |
| `pick30` | 0.54 | 0.79 | 0.59 | 0.57 | 0.51 | 0.42 | 0.44 | 1.68 |
| `mean30+c` | 1.01 | 0.44 | 0.48 | 0.38 | 0.35 | 0.28 | 0.50 | 1.47 |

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
2. Among the hourly ways, none is better than another.
3. `pugh` reads 95.7% of `nearest`'s hours at one gauge, and is not better than `nearest` by rule 2. `pugh+c` reads 95.7% of `nearest`'s hours at one gauge and drops up to 15 lines, and is not better than `nearest` by rule 2. `butter+c` reads 90.9% of `nearest`'s hours at one gauge, and is not better than `nearest` by rule 2.
4. `pick30` is not better than `nearest` or `godin+c` or `mean60+c`. `mean30+c` is not better than `nearest` or `godin+c` or `mean60+c`. `native` is not better than `nearest` or `godin+c` or `mean60+c`.
5. Standing, with none better than another: `nearest`, `godin+c`, `mean60+c`. `nearest` changes the fewest stored fits, since it reads the value on the hour wherever a record has one.

## 19 years before the held-out year

20 gauges.

### Against `hour`
Each way's scores less `hour`'s on the held-out year, over the gauges both were fitted at. "Lower" and "higher" count the gauges whose full-rate residual variance differs from `hour`'s by twice its standard error over 30-day blocks.

| Way | Gauges | Full-rate RMS, mm | Lower | Higher | Best and worst gauge, mm | Hourly RMS, mm | Turn time RMS, min | Turn height RMS, mm | Curve from `hour`, mm RMS |
|---|---|---|---|---|---|---|---|---|---|
| `nearest` | 20 | −0.01 ± 0.00 | 4 | 1 | −0.05, +0.03 | −0.01 ± 0.00 | −0.05 ± 0.03 | −0.00 ± 0.01 | 0.70 |
| `godin+c` | 20 | −0.01 ± 0.01 | 2 | 1 | −0.07, +0.07 | −0.01 ± 0.01 | −0.09 ± 0.05 | +0.01 ± 0.01 | 0.89 |
| `mean60+c` | 20 | −0.00 ± 0.01 | 4 | 1 | −0.06, +0.08 | −0.00 ± 0.01 | −0.09 ± 0.05 | +0.03 ± 0.02 | 0.76 |
| `pick30` | 20 | −0.02 ± 0.01 | 4 | 2 | −0.24, +0.02 | −0.02 ± 0.01 | −0.07 ± 0.05 | −0.00 ± 0.01 | 0.75 |

### What each way fits
Medians over the gauges. Hours are the UTC hours of the window with a value fitted, as a share of `nearest`'s. A corrected way's dropped lines are those whose filter response is under 0.2.

| Way | Values fitted | Hours | Lines kept | Lines a correction drops | Seconds a fit | Peak memory, MB |
|---|---|---|---|---|---|---|
| `hour` | 165,605 | 99.7% (least 99.2%) | 164 |  | 57 | 1692 |
| `nearest` | 166,054 | 100.0% (least 100.0%) | 167 |  | 59 | 1852 |
| `godin` | 165,838 | 99.8% (least 99.5%) | 175 | 0 (most 0) | 59 | 1852 |
| `mean60` | 165,944 | 99.9% (least 99.7%) | 182 | 0 (most 0) | 60 | 1884 |
| `pick30` | 332,015 | 100.0% (least 100.0%) | 178 |  | 156 | 2002 |

Memory is the process's peak when each fit ended, and the ways run in this order, so a way's figure is at least the largest before it.

### Each gauge
Full-rate RMS of `hour` on the held-out year, in mm, and each way's less it. "Fast" is the RMS of the held-out record above twelve cycles a day, once the tide is out.

| Gauge | In the set for | Interval, min | Held out | Fast, mm | `hour`, mm | `nearest` | `godin+c` | `mean60+c` | `pick30` |
|---|---|---|---|---|---|---|---|---|---|
| `coops/1612340` Honolulu | calibration | 6 | 2025 | 6.1 | 23.2 | −0.00 | +0.02 | +0.02 | +0.02 |
| `coops/1820000` Kwajalein, Marshall Islands | calibration | 6 | 2025 | 9.1 | 24.4 | −0.00 | −0.00 | −0.01 | −0.00 |
| `coops/1770000` Pago Pago, American Samoa | calibration | 6 | 2025 | 8.6 | 17.3 | −0.00 | +0.02 | +0.02 | +0.00 |
| `coops/8410140` Eastport | calibration | 6 | 2025 | 7.6 | 68.5 | −0.05 | −0.05 | −0.06 | −0.08 |
| `coops/8443970` Boston | calibration | 6 | 2025 | 10.1 | 57.0 | +0.00 | −0.07 | −0.01 | +0.01 |
| `coops/8518750` The Battery | calibration | 6 | 2025 | 6.0 | 71.5 | −0.00 | −0.00 | −0.00 | −0.01 |
| `coops/8545240` Philadelphia | calibration | 6 | 2025 | 8.5 | 97.8 | −0.01 | +0.07 | +0.08 | −0.05 |
| `coops/8574680` Baltimore | calibration | 6 | 2025 | 3.4 | 77.4 | +0.00 | −0.01 | −0.01 | +0.00 |
| `coops/8638610` Sewells Point | calibration | 6 | 2025 | 4.4 | 44.2 | +0.00 | +0.00 | −0.00 | −0.00 |
| `coops/8665530` Charleston | calibration | 6 | 2025 | 6.5 | 54.1 | −0.01 | −0.02 | −0.03 | −0.03 |
| `coops/8724580` Key West | calibration | 6 | 2025 | 5.0 | 19.7 | −0.01 | −0.01 | +0.00 | −0.01 |
| `coops/8729840` Pensacola | calibration | 6 | 2025 | 3.8 | 30.2 | +0.03 | +0.00 | +0.01 | +0.02 |
| `coops/8761724` Grand Isle | calibration | 6 | 2025 | 5.6 | 28.5 | +0.01 | +0.01 | +0.01 | +0.00 |
| `coops/8771450` Galveston Pier 21 | calibration | 6 | 2025 | 9.2 | 49.5 | −0.00 | −0.01 | −0.01 | −0.00 |
| `coops/9410170` San Diego | calibration | 6 | 2025 | 12.0 | 18.2 | −0.01 | −0.02 | −0.02 | −0.01 |
| `coops/9435380` South Beach | calibration | 6 | 2025 | 7.9 | 29.3 | −0.02 | −0.02 | −0.02 | −0.03 |
| `coops/9449880` Friday Harbor | calibration | 6 | 2025 | 5.0 | 40.2 | −0.00 | −0.01 | −0.00 | −0.00 |
| `coops/9455920` Anchorage | calibration | 6 | 2025 | 26.4 | 122.2 | −0.02 | −0.03 | −0.04 | −0.24 |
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
2. Among the hourly ways, none is better than another.
3. No filter drops a line or reads under 98% of `nearest`'s hours.
4. `pick30` is not better than `nearest` or `godin+c` or `mean60+c`.
5. Standing, with none better than another: `nearest`, `godin+c`, `mean60+c`. `nearest` changes the fewest stored fits, since it reads the value on the hour wherever a record has one.

## Gauges left out

Chosen for the set and without the record the test needs:

- `ispra/trieste`: no year with 90% of its hours final
- `ispra/venezia`: no year with 90% of its hours final
- `bodc/iom`: under two thirds of the hours of the 5 years before 2025
- `bodc/hol`: no year with 90% of its hours final
- `dmi/25149`: no year with 90% of its hours final

## Where a stamp sits

A fit reads a value as the level at its stamp. [`scripts/stamp-lag.ts`](../../scripts/stamp-lag.ts) measures, month by month, the lag at which one record best matches another of the same water. A positive lag means the first record's stamps run late.

The Environment Agency's 15-minute means are BODC's values of the same gauges, stamp for stamp, so they are stamped as BODC's are: at Lowestoft, Aberdeen and Liverpool the two are 0.0 mm apart at no lag in 2026, and at Holyhead 5 mm. The Petten transects, stamped 5 minutes past each 10, fit the gauge beside them in 2010 at a lag of 0 to −1.2 minutes in the median month, so their stamps are the times of their levels; one month of each pair reads 6 to 7 minutes early.

| First | Second | Months | Lag, min | Least and most | RMS at the lag, mm |
|---|---|---|---|---|---|
| `ea/E70039` | `bodc/low` | 2 | 0.0 | -0.0 to 0.0 | 0.0 |
| `ea/E70739` | `bodc/abe` | 4 | 0.0 | -0.0 to 0.0 | 0.0 |
| `ea/E70139-anglian` | `bodc/liv` | 1 | -0.0 | -0.0 to -0.0 | 0.0 |
| `ea/E70539` | `bodc/hol` | 5 | 0.0 | -0.1 to 0.3 | 5.2 |
| `rws/petten.meetraai3` | `rws/petten.zuid` | 9 | -0.0 | -6.4 to 0.4 | 20.4 |
| `rws/petten.meetraai6` | `rws/petten.zuid` | 9 | -1.1 | -7.3 to -0.9 | 37.5 |
| `rws/petten.meetraai7` | `rws/petten.zuid` | 9 | -1.0 | -6.3 to 2.2 | 192.4 |
| `rws/petten.meetraai17` | `rws/petten.zuid` | 9 | -0.8 | -7.4 to -0.6 | 15.5 |
| `rws/petten.meetraai18` | `rws/petten.zuid` | 9 | -1.2 | -7.4 to -0.9 | 20.2 |

