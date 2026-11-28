# Finding Anchorage's missing constituents: results

Written by `scripts/station-lines.ts` for `coops/9455920`. Amplitudes and errors are in millimeters.

## The record and the standard fit

- **Fitted years.** 2002 to 2020: 165309 hourly final values, 99.2% of the hours.
- **Years after.** 2021, 2022, 2023, 2024, 2025, which no fit here reads.
- **Standard fit.** The store's 79 candidates and its selection: 77 kept. Left out: M1 (not separated from NO1), 2MK3 (not separated from MO3).
- **Errors.** RMS of the tidal-band residual, 194.8 mm over the fitted years and 209.3 mm over the years after.

## How a line is found

- **Spectrum.** The fitted years' residual, less its slow part (a Godin filter), under a Hann taper, from 0.5 cycles a day up. One bin is 0.00216°/h.
- **Continuum.** The running median of the power over 0.04 cycles a day either side, over ln 2.
- **Bar.** A line stands where its bin's power is 14.4 times the continuum or more and no less than its neighbors'. White noise put through the same taper and continuum has any bin that high in 5% of spectra. A bin within two of a stronger line, or one the stronger lines' leakage could fill, isn't counted.
- **Naming.** A line is given the catalog's name nearest its frequency within one bin, if the record separates that name from every line in the fit by a whole cycle. Of names at one frequency the order is the candidates, NOAA's 59 compounds, the catalog's other lines that aren't compounds, then compounds of the fewest waves; the name trials below test the others.
- **Lines the catalog doesn't name.** Once no line can be named, each one left is fitted free: a line of constant amplitude, with no nodal correction, at the frequency the astronomical arguments τ, s, h, p and N′ give nearest it, if the record separates that frequency from every line in the fit and it is 3 cycles over the record or more from every catalog line in it, which leaves a constituent's nodal sidelines to its correction.
- **The cut.** Every fit drops a line whose ratio is under 2, as the store's does.

![The residual's spectrum after the standard fit](station-lines/anchorage-clear-3-standard.svg)

## Passes

Each row is the fit before the pass's additions, and the lines of its residual by what the pass does with them.

| Pass | Stage | Lines | Fitted years, RMS (mm) | Years after, RMS (mm) | High and low water height (mm) | time (min) | Lines over the bar | named and added | fitted free | on a fitted line | left | Dropped by the ratio |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | catalog | 77 | 194.8 | 209.3 | 278.0 | 10.5 | 721 | 171 | 0 | 13 | 537 | none |
| 2 | catalog | 248 | 114.5 | 131.2 | 208.7 | 6.0 | 807 | 28 | 0 | 21 | 758 | none |
| 3 | catalog | 276 | 113.1 | 129.6 | 207.5 | 5.9 | 787 | 0 | 0 | 20 | 767 | none |
| 4 | free | 276 | 113.1 | 129.6 | 207.5 | 5.9 | 787 | 0 | 518 | 20 | 249 | none |
| 5 | free | 794 | 94.1 | 114.6 | 194.3 | 4.8 | 478 | 4 | 141 | 22 | 311 | none |
| 6 | free | 939 | 93.5 | 114.3 | 193.7 | 4.8 | 354 | 0 | 23 | 19 | 312 | none |
| 7 | free | 962 | 93.5 | 114.3 | 193.9 | 4.8 | 340 | 0 | 8 | 20 | 312 | none |
| 8 | free | 970 | 93.5 | 114.3 | 193.9 | 4.7 | 332 | 0 | 0 | 20 | 312 | none |

### Pass 1: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 116.9523 | eighth-diurnal | 66.3 | 6663 | **3MS8**, added |  | M8 | +1.0158 | +460.4 |
| 27.8861 | semidiurnal | 65.7 | 2001 | **2MK2**, added | NLK2, O2 | 2N2 | −0.0092 | −4.2 |
| 29.5380 | semidiurnal | 47.0 | 738 | **NKM2**, added |  | 3L2 | +0.0049 | +2.2 |
| 26.9523 | semidiurnal | 45.4 | 1282 | **MLN2S2**, added | 3M2S2, 3MS2 | eps2 | −0.4715 | −213.7 |
| 42.3827 | third-diurnal | 40.3 | 3010 | **NO3**, added |  | MO3 | −0.5444 | −246.7 |
| 56.9523 | quarter-diurnal | 39.4 | 2053 | **3MS4**, added |  | N4 | +0.0729 | +33.0 |
| 88.5126 | sixth-diurnal | 35.1 | 2383 | **MSL6**, added | 3MSN6 | 2MK6 | +0.4623 | +209.5 |
| 145.9364 | tenth-diurnal | 35.0 | 3978 | **4MS10**, added |  | M8 | +30.0000 | +13596.8 |
| 85.9365 | sixth-diurnal | 33.7 | 2397 | **2MLNS6**, added | 4MS6 | 2MN6 | −0.4715 | −213.7 |
| 115.3919 | eighth-diurnal | 33.4 | 2645 | **3MN8**, added |  | M8 | −0.5445 | −246.8 |
| 86.4808 | sixth-diurnal | 32.2 | 1881 | **3MLS6**, added | 2MNO6, 2Mnu6 | 2MN6 | +0.0729 | +33.0 |
| 72.9272 | fifth-diurnal | 32.0 | 2655 | **2MP5**, added | MSO5 | 2MK5 | −0.0820 | −37.2 |
| 27.4967 | semidiurnal | 30.9 | 510 | **2ML2S2**, added | MnuS2 | eps2 | +0.0729 | +33.0 |
| 14.4873 | diurnal | 30.7 | 802 | **M1B**, added |  | NO1 | −0.0094 | −4.2 |
| 57.4967 | quarter-diurnal | 30.6 | 862 | **2MLS4**, added | Mnu4 | MN4 | +0.0728 | +33.0 |
| 74.0251 | fifth-diurnal | 29.8 | 3714 | **MSK5**, added |  | 2MK5 | +1.0158 | +460.4 |
| 58.5126 | quarter-diurnal | 29.6 | 929 | **ML4**, added | 3MN4 | SN4 | +0.0729 | +33.0 |
| 87.4237 | sixth-diurnal | 28.9 | 1390 | **MSN6**, added |  | M6 | +0.4714 | +213.6 |
| 28.9863 | semidiurnal | 28.7 | 197 | none |  | M2 | +0.0022 | +1.0 |
| 43.0093 | third-diurnal | 27.2 | 1648 | **2MP3**, added |  | MO3 | +0.0822 | +37.2 |
| 31.0981 | semidiurnal | 25.9 | 596 | **SKM2**, added |  | 2SM2 | +0.0822 | +37.2 |
| 85.3919 | sixth-diurnal | 25.3 | 1446 | **2NMLS6**, added | 3MNS6 | 2MN6 | −1.0160 | −460.5 |
| 87.4967 | sixth-diurnal | 25.3 | 1014 | **2ML6**, added | 4MN6 | 2MS6 | −0.4715 | −213.7 |
| 43.4808 | third-diurnal | 24.8 | 1502 | **NK3**, added |  | M3 | +0.0046 | +2.1 |
| 116.4078 | eighth-diurnal | 24.7 | 948 | **2MSN8**, added |  | M8 | +0.4714 | +213.6 |
| 71.9933 | fifth-diurnal | 24.6 | 1782 | **3MP5**, added |  | 2MO5 | +0.0821 | +37.2 |
| 27.3417 | semidiurnal | 24.1 | 340 | **OQ2**, added | MNK2 | eps2 | −0.0822 | −37.2 |
| 117.9681 | eighth-diurnal | 23.7 | 1406 | **2(MS)8**, added |  | M8 | +2.0317 | +920.8 |
| 101.9113 | seventh-diurnal | 22.9 | 2405 | **2MSO7**, added |  | 3MK7 | −0.0821 | −37.2 |
| 85.8635 | sixth-diurnal | 22.6 | 1023 | **2NM6**, added |  | 2MN6 | −0.5444 | −246.8 |
| 72.4647 | fifth-diurnal | 22.4 | 1273 | **MNK5**, added |  | 2MK5 | −0.5445 | −246.8 |
| 26.8703 | semidiurnal | 22.0 | 286 | **3M(SK)2**, added |  | eps2 | −0.5536 | −250.9 |
| 59.5285 | quarter-diurnal | 22.0 | 850 | **SL4**, added | 2MSN4 | MK4 | +0.4623 | +209.5 |
| 117.4967 | eighth-diurnal | 21.5 | 798 | **2MSL8**, added |  | M8 | +1.5603 | +707.1 |
| 41.9114 | third-diurnal | 21.3 | 1064 | none; 2M2+O1−S2 by its speed |  | MO3 | −1.0158 | −460.4 |
| 103.0091 | seventh-diurnal | 21.2 | 2346 | **MSKO7**, added |  | 3MK7 | +1.0158 | +460.4 |
| 145.3919 | tenth-diurnal | 19.8 | 1173 | **3MSN10**, added |  | M8 | +29.4555 | +13350.0 |
| 71.3667 | fifth-diurnal | 19.3 | 1328 | **MNO5**, added |  | 2MO5 | −0.5446 | −246.8 |
| 146.9523 | tenth-diurnal | 19.2 | 1887 | **3M2S10**, added |  | M8 | +31.0159 | +14057.2 |
| 174.9205 | twelfth-diurnal | 19.0 | 2360 | **5MS12**, added |  | M8 | +58.9841 | +26733.2 |
| 100.8952 | seventh-diurnal | 18.8 | 1476 | **4MK7**, added |  | 3MK7 | −1.0982 | −497.7 |
| 58.0090 | quarter-diurnal | 18.2 | 331 | **2MRS4**, added |  | M4 | +0.0408 | +18.5 |
| 56.4078 | quarter-diurnal | 17.7 | 593 | **2MNS4**, added |  | N4 | −0.4716 | −213.8 |
| 58.9430 | quarter-diurnal | 17.6 | 453 | **MT4**, added |  | MS4 | −0.0411 | −18.6 |
| 144.9205 | tenth-diurnal | 17.0 | 1030 | **M10**, added |  | M8 | +28.9841 | +13136.4 |
| 26.4078 | semidiurnal | 16.3 | 184 | **2MN2S2**, added |  | eps2 | −1.0161 | −460.5 |
| 144.3760 | tenth-diurnal | 15.9 | 1249 | **4MN10**, added |  | M8 | +28.4396 | +12889.6 |
| 174.3761 | twelfth-diurnal | 15.1 | 1534 | **4MSN12**, added |  | M8 | +58.4397 | +26486.4 |
| 57.8860 | quarter-diurnal | 15.1 | 237 | **2MSK4**, added |  | M4 | −0.0822 | −37.2 |
| 29.9978 | semidiurnal | 15.0 | 118 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 15.9749 | diurnal | 14.9 | 226 | **2PO1**, added |  | SO1 | −0.0821 | −37.2 |
| 175.9364 | twelfth-diurnal | 14.7 | 1760 | **4M2S12**, added |  | M8 | +59.9999 | +27193.6 |
| 115.4649 | eighth-diurnal | 14.6 | 464 | **4MLS8**, added | 3Mnu8 | M8 | −0.4716 | −213.7 |
| 117.0343 | eighth-diurnal | 14.3 | 331 | **3MK8**, added |  | M8 | +1.0979 | +497.6 |
| 100.3509 | seventh-diurnal | 14.0 | 1091 | **2MNO7**, added |  | 3MK7 | −1.6425 | −744.4 |
| 42.4556 | third-diurnal | 14.0 | 356 | none; 3M2+O1−S2−N2 by its speed |  | MO3 | −0.4715 | −213.7 |
| 114.3761 | eighth-diurnal | 13.9 | 673 | **4MNS8**, added |  | M8 | −1.5603 | −707.2 |
| 87.5060 | sixth-diurnal | 13.8 | 308 | **MKN6**, added |  | 2MS6 | −0.4622 | −209.5 |
| 130.8953 | ninth-diurnal | 13.8 | 1533 | none; 3M2+S2+O1 by its speed |  | M8 | +14.9589 | +6779.8 |
| 45.1235 | third-diurnal | 13.7 | 624 | **K3**, added |  | SK3 | +0.0824 | +37.4 |
| 59.0249 | quarter-diurnal | 13.6 | 276 | **MR4**, added |  | MS4 | +0.0408 | +18.5 |
| 146.4808 | tenth-diurnal | 13.6 | 713 | **3MSL10**, added |  | M8 | +30.5443 | +13843.5 |
| 118.0502 | eighth-diurnal | 13.6 | 461 | **2MSK8**, added |  | M8 | +2.1138 | +958.0 |
| 17.0728 | diurnal | 13.1 | 249 | none; 2S2−M2−O1 by its speed |  | ups1 | +0.3893 | +176.4 |
| 13.0092 | diurnal | 13.1 | 172 | none; M2+O1+2Sa−S2 by its speed |  | sigma1 | +0.0820 | +37.2 |
| 131.9932 | ninth-diurnal | 13.1 | 1602 | **3MSK9**, added |  | M8 | +16.0568 | +7277.4 |
| 114.9205 | eighth-diurnal | 13.0 | 427 | **5MS8**, added |  | M8 | −1.0159 | −460.4 |
| 28.9019 | semidiurnal | 12.7 | 45 | **OP2**, added | MSK2 | gamma2 | −0.0093 | −4.2 |
| 27.9275 | semidiurnal | 12.3 | 69 | none; 2O1+Sa by its speed |  | 2N2 | +0.0321 | +14.6 |
| 114.8476 | eighth-diurnal | 12.3 | 384 | **2(MN)8**, added |  | M8 | −1.0888 | −493.5 |
| 101.4487 | seventh-diurnal | 12.1 | 638 | **2MNK7**, added | MNKO7 | 3MK7 | −0.5447 | −246.9 |
| 100.9773 | seventh-diurnal | 11.8 | 643 | none; 3M2+O1+2Sa by its speed |  | 3MK7 | −1.0161 | −460.5 |
| 72.5377 | fifth-diurnal | 11.7 | 327 | none; 3M2+O1+2Sa−N2 by its speed |  | 2MK5 | −0.4716 | −213.7 |
| 101.3668 | seventh-diurnal | 11.6 | 606 | **MNSO7**, added |  | 3MK7 | −0.6266 | −284.0 |
| 71.4489 | fifth-diurnal | 11.5 | 453 | none; 2M2+N2+K1−S2 by its speed |  | 2MO5 | −0.4623 | −209.5 |
| 56.8702 | quarter-diurnal | 11.3 | 180 | **3MK4**, added | MNLK4 | N4 | −0.0092 | −4.2 |
| 27.4148 | semidiurnal | 11.3 | 68 | none; 2M2+2O1−S2−N2 by its speed |  | eps2 | −0.0091 | −4.1 |
| 29.0572 | semidiurnal | 11.3 | 34 | none; 4M2−S2−2N2 by its speed |  | MKS2 | −0.0090 | −4.1 |
| 13.9409 | diurnal | 11.2 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 102.9272 | seventh-diurnal | 10.9 | 622 | none; M2+2S2+O1 by its speed |  | 3MK7 | +0.9339 | +423.2 |
| 74.1075 | fifth-diurnal | 10.9 | 518 | **3KM5**, added |  | 2SK5 | −0.9335 | −423.1 |
| 57.9268 | quarter-diurnal | 10.9 | 111 | **MA4**, added |  | M4 | −0.0414 | −18.7 |
| 12.8444 | diurnal | 10.8 | 105 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0099 | −4.5 |
| 147.0343 | tenth-diurnal | 10.8 | 589 | **3MSK10**, added |  | M8 | +31.0979 | +14094.4 |
| 159.8793 | eleventh-diurnal | 10.6 | 1082 | none; 4M2+S2+O1 by its speed |  | M8 | +43.9428 | +19916.1 |
| 25.9364 | semidiurnal | 10.5 | 96 | none; 4M2−3S2 by its speed |  | eps2 | −1.4875 | −674.2 |
| 15.5036 | diurnal | 10.4 | 95 | none; S2+O1−N2 by its speed |  | theta1 | −0.0090 | −4.1 |
| 14.9566 | diurnal | 10.3 | 91 | none |  | P1 | −0.0023 | −1.1 |
| 29.5286 | semidiurnal | 10.2 | 37 | L2, in the fit | 2MN2 | L2 | +0.0001 | +0.0 |
| 57.9659 | quarter-diurnal | 10.2 | 105 | none |  | M4 | −0.0023 | −1.0 |
| 28.9763 | semidiurnal | 10.1 | 23 | none; 2M2+2O1−2N2 by its speed |  | M2 | −0.0078 | −3.5 |
| 86.8703 | sixth-diurnal | 10.1 | 210 | **3MSK6**, added |  | M6 | −0.0820 | −37.2 |
| 85.4649 | sixth-diurnal | 10.0 | 205 | **3MnuS6**, added |  | 2MN6 | −0.9430 | −427.4 |
| 26.8793 | semidiurnal | 10.0 | 57 | **2NS2**, added |  | eps2 | −0.5446 | −246.8 |
| 28.4306 | semidiurnal | 10.0 | 30 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0045 | −2.0 |
| 87.0346 | sixth-diurnal | 9.8 | 189 | **3MKS6**, added |  | M6 | +0.0823 | +37.3 |
| 15.0389 | diurnal | 9.8 | 76 | none |  | K1 | −0.0022 | −1.0 |
| 28.3989 | semidiurnal | 9.4 | 27 | **NA2**, added |  | 3N2 | −0.0362 | −16.4 |
| 160.9773 | eleventh-diurnal | 9.3 | 951 | **4MSK11**, added |  | M8 | +45.0409 | +20413.7 |
| 58.5217 | quarter-diurnal | 9.2 | 94 | **KN4**, added |  | SN4 | +0.0820 | +37.2 |
| 41.3668 | third-diurnal | 9.2 | 266 | none; M2+N2+O1−S2 by its speed |  | MO3 | −1.5603 | −707.2 |
| 55.9364 | quarter-diurnal | 9.2 | 215 | **4MS4**, added | 4M2S4 | N4 | −0.9431 | −427.4 |
| 43.4719 | third-diurnal | 9.2 | 208 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0043 | −1.9 |
| 13.4808 | diurnal | 9.1 | 77 | none; N2+K1−S2 by its speed |  | rho1 | +0.0093 | +4.2 |
| 86.9113 | sixth-diurnal | 9.0 | 153 | **MA6**, added |  | M6 | −0.0410 | −18.6 |
| 28.0411 | semidiurnal | 8.9 | 33 | none |  | mu2 | +0.0729 | +33.0 |
| 73.9431 | fifth-diurnal | 8.9 | 321 | **MSP5**, added |  | 2MK5 | +0.9338 | +423.2 |
| 40.8955 | third-diurnal | 8.9 | 281 | none; 3M2+O1−2S2 by its speed |  | MO3 | −2.0316 | −920.8 |
| 26.3257 | semidiurnal | 8.9 | 57 | none; N2+2O1−S2 by its speed |  | eps2 | −1.0982 | −497.7 |
| 88.4397 | sixth-diurnal | 8.9 | 150 | **2SN6**, added |  | 2MK6 | +0.3894 | +176.5 |
| 175.4649 | twelfth-diurnal | 8.8 | 535 | **6MSN12**, added |  | M8 | +59.5285 | +26979.9 |
| 26.4810 | semidiurnal | 8.8 | 51 | none |  | eps2 | −0.9428 | −427.3 |
| 159.3349 | eleventh-diurnal | 8.7 | 897 | none; 3M2+S2+N2+O1 by its speed |  | M8 | +43.3985 | +19669.4 |
| 73.5536 | fifth-diurnal | 8.7 | 236 | **3MQ5**, added |  | 2MK5 | +0.5443 | +246.7 |
| 156.6398 | tenth-diurnal | 8.6 | 935 | none |  | M8 | +40.7034 | +18447.9 |
| 155.0795 | tenth-diurnal | 8.5 | 1017 | none |  | M8 | +39.1431 | +17740.7 |
| 100.4329 | seventh-diurnal | 8.5 | 377 | none; 3M2+N2+K1−S2 by its speed |  | 3MK7 | −1.5605 | −707.2 |
| 147.4967 | tenth-diurnal | 8.5 | 353 | none; 4M2+2S2−N2 by its speed |  | M8 | +31.5602 | +14304.0 |
| 56.4809 | quarter-diurnal | 8.4 | 123 | **2MnuS4**, added |  | N4 | −0.3986 | −180.7 |
| 28.9573 | semidiurnal | 8.4 | 15 | none |  | MA2 | +0.0143 | +6.5 |
| 84.8476 | sixth-diurnal | 8.3 | 176 | **2(MN)S6**, added |  | 2MN6 | −1.5603 | −707.2 |
| 130.9773 | ninth-diurnal | 8.3 | 548 | **4MK9**, added |  | M8 | +15.0409 | +6816.9 |
| 130.3509 | ninth-diurnal | 8.3 | 623 | none; 2M2+S2+N2+O1 by its speed |  | M8 | +14.4144 | +6533.0 |
| 102.4648 | seventh-diurnal | 8.3 | 319 | none; M2+S2+N2+K1 by its speed |  | 3MK7 | +0.4714 | +213.6 |
| 129.8792 | ninth-diurnal | 8.3 | 589 | none; 4M2+O1 by its speed |  | M8 | +13.9428 | +6319.3 |
| 42.4649 | third-diurnal | 8.2 | 127 | none; N2+O1+2Sa by its speed |  | MO3 | −0.4623 | −209.5 |
| 28.0090 | semidiurnal | 8.1 | 28 | none; 2M2+Sa−S2 by its speed |  | mu2 | +0.0408 | +18.5 |
| 27.9698 | semidiurnal | 8.1 | 25 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 156.0954 | tenth-diurnal | 8.1 | 798 | none |  | M8 | +40.1589 | +18201.1 |
| 176.0185 | twelfth-diurnal | 8.1 | 547 | **4MSK12**, added |  | M8 | +60.0821 | +27230.8 |
| 116.4899 | eighth-diurnal | 8.0 | 97 | **2MNK8**, added |  | M8 | +0.5535 | +250.9 |
| 129.3349 | ninth-diurnal | 7.9 | 587 | **3MNO9**, added |  | M8 | +13.3984 | +6072.5 |
| 11.9109 | diurnal | 7.9 | 63 | none; 2M2+O1−2S2 by its speed |  | ALP1 | −0.4719 | −213.9 |
| 176.4808 | twelfth-diurnal | 7.9 | 524 | none; 5M2+2S2−N2 by its speed |  | M8 | +60.5444 | +27440.3 |
| 85.8544 | sixth-diurnal | 7.9 | 130 | **4MK6**, added |  | 2MN6 | −0.5535 | −250.9 |
| 160.8953 | eleventh-diurnal | 7.9 | 693 | none; 3M2+2S2+O1 by its speed |  | M8 | +44.9588 | +20376.6 |
| 28.8612 | semidiurnal | 7.9 | 18 | none; S2+O1−K1−Sa by its speed |  | gamma2 | −0.0500 | −22.7 |
| 118.5126 | eighth-diurnal | 7.9 | 192 | **2SML8**, added |  | M8 | +2.5761 | +1167.6 |
| 88.0093 | sixth-diurnal | 7.8 | 98 | none; 2M2+K2−Sa by its speed |  | 2MK6 | −0.0410 | −18.6 |
| 173.3601 | twelfth-diurnal | 7.8 | 607 | **5MN12**, added |  | M8 | +57.4237 | +26026.0 |
| 28.4417 | semidiurnal | 7.8 | 18 | N2, in the fit | KQ2 | N2 | +0.0020 | +0.9 |
| 84.9205 | sixth-diurnal | 7.7 | 149 | **5M2S6**, added |  | 2MN6 | −1.4874 | −674.1 |
| 25.8542 | semidiurnal | 7.7 | 57 | none; 2M2+2O1−2S2 by its speed |  | eps2 | −1.5696 | −711.4 |
| 89.5285 | sixth-diurnal | 7.7 | 280 | **2(MS)N6**, added |  | MSK6 | +0.4623 | +209.5 |
| 29.0168 | semidiurnal | 7.7 | 15 | none; 2M2+2O1+Sa−2N2 by its speed |  | MB2 | −0.0083 | −3.8 |
| 131.9114 | ninth-diurnal | 7.6 | 543 | none; 2M2+2S2+O1 by its speed |  | M8 | +15.9750 | +7240.3 |
| 30.0843 | semidiurnal | 7.6 | 32 | K2, in the fit |  | K2 | +0.0022 | +1.0 |
| 28.5540 | semidiurnal | 7.5 | 16 | none; 3M2+Sa−S2−N2 by its speed |  | nu2 | +0.0415 | +18.8 |
| 116.4807 | eighth-diurnal | 7.4 | 76 | **3ML8**, added |  | M8 | +0.5443 | +246.7 |
| 104.0251 | seventh-diurnal | 7.4 | 551 | none; M2+2S2+K1 by its speed |  | 3MK7 | +2.0317 | +920.8 |
| 41.8383 | third-diurnal | 7.4 | 126 | none; 2N2−K1 by its speed |  | MO3 | −1.0888 | −493.5 |
| 143.8317 | tenth-diurnal | 7.4 | 320 | **3M2N10**, added |  | M8 | +27.8953 | +12642.9 |
| 146.0183 | tenth-diurnal | 7.4 | 202 | **4MK10**, added |  | M8 | +30.0819 | +13633.9 |
| 58.0504 | quarter-diurnal | 7.3 | 60 | **2MKS4**, added |  | M4 | +0.0822 | +37.3 |
| 43.3987 | third-diurnal | 7.2 | 127 | none; S2+N2−K1 by its speed |  | M3 | −0.0774 | −35.1 |
| 84.3761 | sixth-diurnal | 7.2 | 198 | none; 4M2+N2−2S2 by its speed |  | 2MN6 | −2.0318 | −920.9 |
| 59.4554 | quarter-diurnal | 7.2 | 90 | **2SNM4**, added |  | MK4 | +0.3891 | +176.4 |
| 13.5537 | diurnal | 7.1 | 49 | none; 2M2+K2+O1−2S2−N2 by its speed |  | rho1 | +0.0822 | +37.3 |
| 143.3602 | tenth-diurnal | 7.1 | 389 | **5MNS10**, added |  | M8 | +27.4238 | +12429.2 |
| 173.9046 | twelfth-diurnal | 7.1 | 354 | **M12**, added |  | M8 | +57.9681 | +26272.7 |
| 70.9775 | fifth-diurnal | 7.1 | 232 | none; 3M2+O1+2Sa−S2 by its speed |  | 2MO5 | −0.9338 | −423.2 |
| 41.4399 | third-diurnal | 7.1 | 151 | none; 4M2+O1−2S2−N2 by its speed |  | MO3 | −1.4873 | −674.1 |
| 41.9933 | third-diurnal | 7.0 | 112 | none; 2M2+O1+2Sa−S2 by its speed |  | MO3 | −0.9339 | −423.3 |
| 42.9256 | third-diurnal | 7.0 | 91 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 130.4328 | ninth-diurnal | 7.0 | 434 | **3MNK9**, added |  | M8 | +14.4964 | +6570.2 |
| 73.4716 | fifth-diurnal | 6.9 | 149 | **NSK5**, added |  | 2MK5 | +0.4623 | +209.5 |
| 16.6014 | diurnal | 6.9 | 58 | none; S2+K1−N2 by its speed |  | ups1 | −0.0820 | −37.2 |
| 72.3827 | fifth-diurnal | 6.8 | 123 | **NSO5**, added |  | 2MO5 | +0.4715 | +213.7 |
| 144.4489 | tenth-diurnal | 6.7 | 201 | **4Mnu10**, added |  | M8 | +28.5125 | +12922.6 |
| 26.3985 | semidiurnal | 6.7 | 27 | none; 3M2+2O1−2S2−N2 by its speed |  | eps2 | −1.0253 | −464.7 |
| 32.0318 | semidiurnal | 6.7 | 78 | **3S2M2**, added |  | 2SM2 | +1.0159 | +460.4 |
| 30.1236 | semidiurnal | 6.6 | 24 | none; K2+Sa by its speed |  | K2 | +0.0414 | +18.8 |
| 44.5695 | third-diurnal | 6.6 | 122 | **2MQ3**, added |  | T3 | −0.3894 | −176.5 |
| 56.3260 | quarter-diurnal | 6.6 | 86 | **2MNK4**, added |  | N4 | −0.5535 | −250.9 |
| 129.4169 | ninth-diurnal | 6.5 | 393 | none; 3M2+N2+O1+2Sa by its speed |  | M8 | +13.4805 | +6109.7 |
| 58.9818 | quarter-diurnal | 6.5 | 63 | none |  | MS4 | −0.0023 | −1.0 |
| 171.6809 | eleventh-diurnal | 6.4 | 538 | none |  | M8 | +55.7444 | +25264.9 |
| 70.8952 | fifth-diurnal | 6.4 | 183 | none; 3M2+O1−S2 by its speed |  | 2MO5 | −1.0161 | −460.5 |
| 127.6557 | ninth-diurnal | 6.3 | 540 | none |  | M8 | +11.7193 | +5311.5 |
| 103.0912 | seventh-diurnal | 6.2 | 217 | none; 2M2+K2+K1 by its speed |  | 3MK7 | +1.0978 | +497.5 |
| 131.4488 | ninth-diurnal | 6.2 | 304 | none; 2M2+S2+N2+K1 by its speed |  | M8 | +15.5124 | +7030.6 |
| 101.5217 | seventh-diurnal | 6.2 | 151 | none; 4M2+O1+2Sa−N2 by its speed |  | 3MK7 | −0.4716 | −213.8 |
| 55.8542 | quarter-diurnal | 6.2 | 102 | none; 2M2+2O1−S2 by its speed |  | N4 | −1.0252 | −464.7 |
| 30.9745 | semidiurnal | 6.1 | 31 | none; 2S2−M2−Sa by its speed |  | 2SM2 | −0.0414 | −18.8 |
| 126.0954 | eighth-diurnal | 6.1 | 638 | none |  | M8 | +10.1590 | +4604.3 |
| 129.9613 | ninth-diurnal | 6.1 | 337 | none; 4M2+O1+2Sa by its speed |  | M8 | +14.0249 | +6356.5 |
| 71.4395 | fifth-diurnal | 6.0 | 110 | none; 4M2+O1−S2−N2 by its speed |  | 2MO5 | −0.4717 | −213.8 |
| 171.1365 | eleventh-diurnal | 6.0 | 515 | none |  | M8 | +55.2001 | +25018.2 |
| 160.4327 | eleventh-diurnal | 6.0 | 336 | none; 3M2+S2+N2+K1 by its speed |  | M8 | +44.4963 | +20166.9 |
| 29.9176 | semidiurnal | 5.9 | 18 | **2SK2**, added |  | T2 | −0.0414 | −18.7 |
| 43.5537 | third-diurnal | 5.9 | 89 | none; 2M2+K2+O1−S2−N2 by its speed |  | M3 | +0.0775 | +35.1 |
| 87.5789 | sixth-diurnal | 5.9 | 61 | **MKnu6**, added |  | 2MS6 | −0.3893 | −176.4 |
| 85.3098 | sixth-diurnal | 5.8 | 79 | **3MNK6**, added |  | 2MN6 | −1.0981 | −497.7 |
| 115.8542 | eighth-diurnal | 5.8 | 60 | **4MSK8**, added |  | M8 | −0.0822 | −37.2 |
| 114.4491 | eighth-diurnal | 5.8 | 107 | none |  | M8 | −1.4873 | −674.1 |
| 57.4644 | quarter-diurnal | 5.8 | 32 | none; M2+N2+Sa by its speed |  | MN4 | +0.0406 | +18.4 |
| 113.8316 | eighth-diurnal | 5.8 | 164 | **3M2NS8**, added |  | M8 | −2.1048 | −954.0 |
| 71.5220 | fifth-diurnal | 5.7 | 108 | none |  | 2MO5 | −0.3893 | −176.4 |
| 86.3670 | sixth-diurnal | 5.7 | 65 | none; 2M2+N2−Sa by its speed |  | 2MN6 | −0.0410 | −18.6 |
| 99.8066 | seventh-diurnal | 5.7 | 232 | none; M2+2N2+O1 by its speed |  | 3MK7 | −2.1868 | −991.1 |
| 73.4807 | fifth-diurnal | 5.7 | 101 | none; S2+N2+K1 by its speed |  | 2MK5 | +0.4715 | +213.7 |
| 161.9931 | eleventh-diurnal | 5.6 | 542 | none; 3M2+2S2+K1 by its speed |  | M8 | +46.0567 | +20874.1 |
| 175.3919 | twelfth-diurnal | 5.6 | 241 | **3M2SN12**, added |  | M8 | +59.4555 | +26946.8 |
| 133.0091 | ninth-diurnal | 5.6 | 538 | none; 2M2+2S2+K1 by its speed |  | M8 | +17.0727 | +7737.8 |
| 154.5351 | tenth-diurnal | 5.6 | 442 | none |  | M8 | +38.5987 | +17494.0 |
| 71.9521 | fifth-diurnal | 5.5 | 84 | **3MS5**, added |  | 2MO5 | +0.0409 | +18.5 |
| 72.4553 | fifth-diurnal | 5.5 | 64 | none; 3M2+O1−N2 by its speed |  | 2MO5 | +0.5441 | +246.6 |
| 145.4740 | tenth-diurnal | 5.4 | 88 | **3MNK10**, added |  | M8 | +29.5376 | +13387.2 |
| 86.4904 | sixth-diurnal | 5.4 | 54 | **2MNKS6**, added |  | 2MN6 | +0.0825 | +37.4 |
| 170.1205 | eleventh-diurnal | 5.4 | 539 | none |  | M8 | +54.1841 | +24557.7 |
| 158.3189 | eleventh-diurnal | 5.4 | 410 | none; 4M2+N2+O1 by its speed |  | M8 | +42.3825 | +19208.9 |
| 74.5695 | fifth-diurnal | 5.4 | 157 | none; 2M2+S2+K1−N2 by its speed |  | 2SK5 | −0.4716 | −213.7 |
| 155.6239 | tenth-diurnal | 5.4 | 406 | none |  | M8 | +39.6875 | +17987.4 |
| 70.8225 | fifth-diurnal | 5.3 | 138 | none; 2N2+O1 by its speed |  | 2MO5 | −1.0888 | −493.5 |
| 70.3508 | fifth-diurnal | 5.3 | 199 | none; 2M2+N2+O1−S2 by its speed |  | 2MO5 | −1.5605 | −707.2 |
| 30.4719 | semidiurnal | 5.3 | 15 | **MSnu2**, added |  | MSN2 | −0.0725 | −32.8 |
| 30.5534 | semidiurnal | 5.3 | 18 | **xi2**, added |  | MSN2 | +0.0090 | +4.1 |
| 125.5510 | eighth-diurnal | 5.2 | 493 | none |  | M8 | +9.6146 | +4357.6 |
| 116.9931 | eighth-diurnal | 5.2 | 41 | none; 3M2+S2+Sa by its speed |  | M8 | +1.0567 | +478.9 |
| 87.9661 | sixth-diurnal | 5.2 | 43 | 2MS6, in the fit |  | 2MS6 | −0.0021 | −1.0 |
| 15.5889 | diurnal | 5.1 | 17 | none |  | J1 | +0.0035 | +1.6 |
| 73.0919 | fifth-diurnal | 5.1 | 72 | none; M2+2K2+O1−S2 by its speed |  | 2MK5 | +0.0826 | +37.4 |
| 116.0187 | eighth-diurnal | 5.0 | 48 | **4MKS8**, added |  | M8 | +0.0823 | +37.3 |
| 126.6398 | eighth-diurnal | 5.0 | 474 | none |  | M8 | +10.7034 | +4851.1 |
| 112.6969 | eighth-diurnal | 5.0 | 226 | none |  | M8 | −3.2396 | −1468.3 |
| 175.4740 | twelfth-diurnal | 5.0 | 182 | **3MNKS12**, added |  | M8 | +59.5375 | +26984.0 |
| 117.4239 | eighth-diurnal | 4.8 | 38 | **2SNM8**, added |  | M8 | +1.4875 | +674.2 |
| 71.9206 | fifth-diurnal | 4.8 | 61 | **2NK5**, added |  | 2MO5 | +0.0094 | +4.2 |
| 172.8158 | twelfth-diurnal | 4.6 | 253 | **4M2N12**, added |  | M8 | +56.8794 | +25779.3 |
| 88.5948 | sixth-diurnal | 4.6 | 45 | **3MKN6**, added | MKL6 | 2SM6 | −0.3893 | −176.4 |
| 172.3443 | eleventh-diurnal | 4.6 | 287 | **6MNS12**, added |  | M8 | +56.4079 | +25565.6 |
| 146.4898 | tenth-diurnal | 4.6 | 85 | **2MNSK10**, added |  | M8 | +30.5534 | +13847.6 |
| 86.9502 | sixth-diurnal | 4.5 | 37 | M6, in the fit |  | M6 | −0.0021 | −1.0 |
| 16.0585 | diurnal | 4.5 | 18 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 143.9046 | tenth-diurnal | 4.4 | 118 | **6MS10**, added |  | M8 | +27.9682 | +12675.9 |
| 100.9047 | seventh-diurnal | 4.3 | 75 | **2NMK7**, added |  | 3MK7 | −1.0887 | −493.4 |
| 176.9522 | twelfth-diurnal | 4.3 | 220 | **3(MS)12**, added |  | M8 | +61.0157 | +27654.0 |
| 115.8954 | eighth-diurnal | 4.1 | 30 | **MA8**, added |  | M8 | −0.0410 | −18.6 |
| 175.0025 | twelfth-diurnal | 4.1 | 122 | **5MK12**, added |  | M8 | +59.0661 | +26770.3 |
| 177.0343 | twelfth-diurnal | 4.1 | 203 | **3M2SK12**, added |  | M8 | +61.0979 | +27691.2 |
| 43.9838 | third-diurnal | 4.1 | 44 | **MS3**, added |  | SO3 | +0.0408 | +18.5 |
| 85.3192 | sixth-diurnal | 4.0 | 32 | **N6**, added |  | 2MN6 | −1.0888 | −493.5 |
| 32.1140 | semidiurnal | 3.9 | 28 | **2SK2M2**, added |  | 2SM2 | +1.0981 | +497.7 |
| 84.8386 | sixth-diurnal | 3.8 | 39 | **5MKS6**, added |  | 2MN6 | −1.5694 | −711.3 |
| 117.5057 | eighth-diurnal | 3.8 | 27 | **MSNK8**, added |  | M8 | +1.5693 | +711.2 |
| 173.4330 | twelfth-diurnal | 3.8 | 124 | **5Mnu12**, added |  | M8 | +57.4966 | +26059.0 |
| 42.9367 | third-diurnal | 3.8 | 24 | **2NKM3**, added |  | MO3 | +0.0095 | +4.3 |
| 146.4078 | tenth-diurnal | 3.7 | 57 | **2(MS)N10**, added |  | M8 | +30.4714 | +13810.4 |
| 174.4582 | twelfth-diurnal | 3.7 | 92 | **4MNK12**, added |  | M8 | +58.5218 | +26523.7 |
| 148.0502 | tenth-diurnal | 3.7 | 118 | **2(MS)K10**, added |  | M8 | +32.1137 | +14554.8 |
| 115.3097 | eighth-diurnal | 3.7 | 37 | **3MSNK8**, added |  | M8 | −0.6267 | −284.0 |
| 86.3256 | sixth-diurnal | 3.7 | 29 | **2MSNK6**, added |  | 2MN6 | −0.0824 | −37.3 |
| 58.9020 | quarter-diurnal | 3.6 | 20 | **2SMK4**, added |  | MS4 | −0.0821 | −37.2 |
| 59.9589 | quarter-diurnal | 3.5 | 36 | **ST4**, added |  | S4 | −0.0411 | −18.6 |
| 88.9429 | sixth-diurnal | 3.3 | 32 | **MST6**, added |  | 2SM6 | −0.0412 | −18.7 |
| 115.4742 | eighth-diurnal | 3.3 | 27 | **3MNKS8**, added |  | M8 | −0.4622 | −209.5 |
| 147.9681 | tenth-diurnal | 3.3 | 89 | **3S2M10**, added |  | M8 | +32.0317 | +14517.6 |
| 75.1231 | fifth-diurnal | 3.2 | 86 | **(SK)K5**, added |  | 2SK5 | +0.0820 | +37.2 |
| 116.8796 | eighth-diurnal | 3.2 | 15 | **2(NS)8**, added |  | M8 | +0.9431 | +427.5 |
| 89.1490 | sixth-diurnal | 3.2 | 34 | **2KM6**, added |  | MSK6 | +0.0827 | +37.5 |
| 44.0234 | third-diurnal | 3.1 | 25 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 147.5787 | tenth-diurnal | 3.1 | 51 | **4M2SN10**, added |  | M8 | +31.6423 | +14341.1 |
| 171.7997 | eleventh-diurnal | 3.0 | 126 | **5M2NS12**, added |  | M8 | +55.8633 | +25318.8 |
| 89.6106 | sixth-diurnal | 3.0 | 44 | **2MSKN6**, added |  | S6 | −0.3894 | −176.5 |
| 144.8382 | tenth-diurnal | 3.0 | 31 | **5MSK10**, added |  | M8 | +28.9018 | +13099.1 |
| 129.8886 | ninth-diurnal | 2.9 | 78 | **2M2NK9**, added |  | M8 | +13.9522 | +6323.5 |
| 114.8386 | eighth-diurnal | 2.9 | 22 | **5MK8**, added |  | M8 | −1.0978 | −497.6 |
| 118.5945 | eighth-diurnal | 2.8 | 26 | **MSKL8**, added |  | M8 | +2.6581 | +1204.7 |
| 71.9092 | fifth-diurnal | 2.8 | 23 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 60.1646 | quarter-diurnal | 2.8 | 26 | **K4**, added |  | SK4 | +0.0824 | +37.4 |
| 119.0661 | eighth-diurnal | 2.7 | 36 | **2SMK8**, added |  | M8 | +3.1297 | +1418.5 |
| 61.0154 | quarter-diurnal | 2.6 | 34 | **3SM4**, added |  | SK4 | +0.9333 | +423.0 |
| 144.2940 | tenth-diurnal | 2.4 | 31 | **4MSNK10**, added |  | M8 | +28.3576 | +12852.4 |
| 118.9839 | eighth-diurnal | 2.3 | 25 | **3SM8**, added |  | M8 | +3.0475 | +1381.2 |
| 84.7655 | sixth-diurnal | 2.3 | 15 | **2(MN)K6**, added |  | 2MN6 | −1.6424 | −744.4 |
| 45.0432 | third-diurnal | 2.1 | 15 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 147.4237 | tenth-diurnal | 2.1 | 22 | **3SMN10**, added |  | M8 | +31.4873 | +14270.9 |
| 145.0026 | tenth-diurnal | 2.1 | 16 | **5MKS10**, added |  | M8 | +29.0662 | +13173.6 |
| 46.0566 | third-diurnal | 2.0 | 25 | **2SO3**, added |  | SK3 | +1.0155 | +460.3 |
| 173.2781 | twelfth-diurnal | 2.0 | 41 | **5MSNK12**, added |  | M8 | +57.3416 | +25988.8 |
| 173.8227 | twelfth-diurnal | 1.9 | 26 | **6MSK12**, added |  | M8 | +57.8863 | +26235.6 |
| 172.8888 | twelfth-diurnal | 1.8 | 37 | **7MS12**, added |  | M8 | +56.9524 | +25812.3 |
| 172.2716 | eleventh-diurnal | 1.7 | 32 | **3(MN)12**, added |  | M8 | +56.3352 | +25532.6 |

And 438 lines under 5 mm that the catalog doesn't name.

### Pass 2: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.0 | 232 | none |  | M2 | +0.0022 | +1.0 |
| 41.9114 | third-diurnal | 21.2 | 1656 | none; 2M2+O1−S2 by its speed |  | NO3 | −0.4714 | −213.6 |
| 29.9978 | semidiurnal | 14.6 | 139 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 42.4557 | third-diurnal | 13.8 | 558 | none; 3M2+O1−S2−N2 by its speed |  | NO3 | +0.0729 | +33.0 |
| 130.8953 | ninth-diurnal | 13.6 | 1846 | none; 3M2+S2+O1 by its speed |  | 4MK9 | −0.0822 | −37.2 |
| 13.0092 | diurnal | 13.2 | 173 | none; M2+O1+2Sa−S2 by its speed |  | sigma1 | +0.0820 | +37.2 |
| 17.0728 | diurnal | 13.0 | 240 | none; 2S2−M2−O1 by its speed |  | ups1 | +0.3893 | +176.4 |
| 27.9274 | semidiurnal | 11.7 | 92 | none; 2O1+Sa by its speed |  | 2N2 | +0.0321 | +14.5 |
| 27.4147 | semidiurnal | 11.7 | 110 | none; 2M2+2O1−S2−N2 by its speed |  | eps2 | −0.0091 | −4.1 |
| 100.9773 | seventh-diurnal | 11.6 | 1279 | none; 3M2+O1+2Sa by its speed |  | 2NMK7 | +0.0727 | +33.0 |
| 72.5378 | fifth-diurnal | 11.4 | 690 | none; 3M2+K2+O1−S2−N2 by its speed |  | MNK5 | +0.0729 | +33.0 |
| 26.9618 | semidiurnal | 11.3 | 98 | **2NK2S2**, added |  | MLN2S2 | +0.0095 | +4.3 |
| 71.4489 | fifth-diurnal | 11.2 | 757 | none; 2M2+N2+K1−S2 by its speed |  | MNO5 | +0.0820 | +37.2 |
| 13.9409 | diurnal | 11.0 | 116 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 29.0571 | semidiurnal | 11.0 | 36 | none; 4M2−S2−2N2 by its speed |  | MKS2 | −0.0091 | −4.1 |
| 102.9272 | seventh-diurnal | 10.9 | 1597 | none; M2+2S2+O1 by its speed |  | MSKO7 | −0.0820 | −37.2 |
| 12.8444 | diurnal | 10.7 | 102 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0099 | −4.5 |
| 159.8793 | eleventh-diurnal | 10.6 | 1229 | none; 4M2+S2+O1 by its speed |  | 4MSK11 | −1.0982 | −497.7 |
| 15.5036 | diurnal | 10.5 | 108 | none; S2+O1−N2 by its speed |  | theta1 | −0.0090 | −4.1 |
| 25.9364 | semidiurnal | 10.3 | 144 | none; 4M2−3S2 by its speed |  | 2MN2S2 | −0.4716 | −213.7 |
| 28.9763 | semidiurnal | 10.2 | 27 | none; 2M2+2O1−2N2 by its speed |  | M2 | −0.0078 | −3.5 |
| 57.9659 | quarter-diurnal | 10.2 | 170 | none |  | M4 | −0.0023 | −1.1 |
| 14.9566 | diurnal | 10.2 | 94 | none |  | P1 | −0.0023 | −1.1 |
| 15.0389 | diurnal | 9.7 | 82 | none |  | K1 | −0.0022 | −1.0 |
| 26.3257 | semidiurnal | 9.5 | 105 | none; N2+2O1−S2 by its speed |  | 2MN2S2 | −0.0822 | −37.3 |
| 28.4307 | semidiurnal | 9.4 | 33 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 43.4717 | third-diurnal | 9.4 | 303 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 40.8955 | third-diurnal | 9.1 | 405 | none; 3M2+O1−2S2 by its speed |  | NO3 | −1.4873 | −674.1 |
| 28.9574 | semidiurnal | 9.1 | 21 | none |  | MA2 | +0.0143 | +6.5 |
| 26.4810 | semidiurnal | 9.1 | 81 | none |  | 2MN2S2 | +0.0730 | +33.1 |
| 13.4808 | diurnal | 9.1 | 76 | none; N2+K1−S2 by its speed |  | rho1 | +0.0093 | +4.2 |
| 41.3668 | third-diurnal | 8.9 | 348 | none; M2+N2+O1−S2 by its speed |  | NO3 | −1.0160 | −460.5 |
| 57.5059 | quarter-diurnal | 8.9 | 148 | **MNKS4**, added |  | 2MLS4 | +0.0092 | +4.2 |
| 159.3349 | eleventh-diurnal | 8.8 | 978 | none; 3M2+S2+N2+O1 by its speed |  | 4MSK11 | −1.6426 | −744.5 |
| 147.4966 | tenth-diurnal | 8.7 | 1594 | none; 4M2+2S2−N2 by its speed |  | 3SMN10 | +0.0728 | +33.0 |
| 156.6398 | tenth-diurnal | 8.6 | 970 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 85.9457 | sixth-diurnal | 8.5 | 277 | **2NMKS6**, added |  | 2MLNS6 | +0.0093 | +4.2 |
| 130.3509 | ninth-diurnal | 8.5 | 728 | none; 2M2+S2+N2+O1 by its speed |  | 3MNK9 | −0.0822 | −37.3 |
| 155.0795 | tenth-diurnal | 8.4 | 1121 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 102.4648 | seventh-diurnal | 8.4 | 805 | none; M2+S2+N2+K1 by its speed |  | 3MK7 | +0.4714 | +213.7 |
| 27.5063 | semidiurnal | 8.4 | 52 | **MNK2S2**, added |  | 2ML2S2 | +0.0097 | +4.4 |
| 100.4329 | seventh-diurnal | 8.3 | 719 | none; 3M2+N2+K1−S2 by its speed |  | 2MNO7 | +0.0819 | +37.1 |
| 129.8792 | ninth-diurnal | 8.2 | 717 | none; 4M2+O1 by its speed |  | 2M2NK9 | −0.0095 | −4.3 |
| 29.5404 | semidiurnal | 8.1 | 23 | none |  | NKM2 | +0.0026 | +1.2 |
| 88.5221 | sixth-diurnal | 8.1 | 295 | **NSK6**, added |  | MSL6 | +0.0095 | +4.3 |
| 11.9109 | diurnal | 8.0 | 65 | none; 2M2+O1−2S2 by its speed |  | ALP1 | −0.4719 | −213.9 |
| 28.0413 | semidiurnal | 8.0 | 39 | none |  | mu2 | +0.0731 | +33.1 |
| 176.4807 | twelfth-diurnal | 8.0 | 1541 | none; 5M2+2S2−N2 by its speed |  | 4MSK12 | +0.4622 | +209.5 |
| 156.0954 | tenth-diurnal | 8.0 | 784 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 42.4649 | third-diurnal | 8.0 | 196 | none; N2+O1+2Sa by its speed |  | NO3 | +0.0821 | +37.2 |
| 28.0090 | semidiurnal | 7.9 | 38 | none; 2M2+Sa−S2 by its speed |  | mu2 | +0.0408 | +18.5 |
| 160.8953 | eleventh-diurnal | 7.9 | 853 | none; 3M2+2S2+O1 by its speed |  | 4MSK11 | −0.0822 | −37.3 |
| 41.8383 | third-diurnal | 7.9 | 219 | none; 2N2−K1 by its speed |  | NO3 | −0.5445 | −246.8 |
| 104.0251 | seventh-diurnal | 7.6 | 1014 | none; M2+2S2+K1 by its speed |  | MSKO7 | +1.0158 | +460.4 |
| 28.4416 | semidiurnal | 7.6 | 21 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 29.0332 | semidiurnal | 7.6 | 16 | none; 2N2+Sa−2O1 by its speed |  | MB2 | +0.0080 | +3.6 |
| 131.9114 | ninth-diurnal | 7.6 | 806 | none; 2M2+2S2+O1 by its speed |  | 3MSK9 | −0.0820 | −37.2 |
| 30.0843 | semidiurnal | 7.6 | 39 | none |  | K2 | +0.0022 | +1.0 |
| 27.9698 | semidiurnal | 7.5 | 33 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 88.0093 | sixth-diurnal | 7.5 | 198 | none; 2M2+S2+Sa by its speed |  | 2MS6 | +0.0411 | +18.6 |
| 26.3985 | semidiurnal | 7.5 | 51 | none; 3M2+2O1−2S2−N2 by its speed |  | 2MN2S2 | −0.0094 | −4.3 |
| 28.8613 | semidiurnal | 7.5 | 17 | none; S2+O1−K1−Sa by its speed |  | OP2 | −0.0406 | −18.4 |
| 28.5541 | semidiurnal | 7.4 | 18 | none; 3M2+Sa−S2−N2 by its speed |  | nu2 | +0.0415 | +18.8 |
| 29.0168 | semidiurnal | 7.3 | 16 | none; 2M2+2O1+Sa−2N2 by its speed |  | MB2 | −0.0084 | −3.8 |
| 28.9002 | semidiurnal | 7.3 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 25.8543 | semidiurnal | 7.2 | 74 | none; 2M2+2O1−2S2 by its speed |  | 2MN2S2 | −0.5537 | −250.9 |
| 43.3988 | third-diurnal | 7.2 | 176 | none; S2+N2−K1 by its speed |  | M3 | −0.0774 | −35.1 |
| 84.3761 | sixth-diurnal | 7.2 | 351 | none; 4M2+N2−2S2 by its speed |  | 2(MN)K6 | −0.3894 | −176.5 |
| 41.4399 | third-diurnal | 7.1 | 209 | none; 4M2+O1−2S2−N2 by its speed |  | NO3 | −0.9429 | −427.3 |
| 13.5537 | diurnal | 7.1 | 47 | none; 2M2+K2+O1−2S2−N2 by its speed |  | rho1 | +0.0822 | +37.3 |
| 42.9256 | third-diurnal | 7.1 | 151 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 70.9775 | fifth-diurnal | 6.8 | 357 | none; 3M2+K2+O1−2S2 by its speed |  | MNO5 | −0.3894 | −176.5 |
| 16.6014 | diurnal | 6.7 | 62 | none; S2+K1−N2 by its speed |  | ups1 | −0.0821 | −37.2 |
| 58.9818 | quarter-diurnal | 6.7 | 128 | none |  | MS4 | −0.0023 | −1.1 |
| 41.9933 | third-diurnal | 6.6 | 159 | none; 2M2+O1+2Sa−S2 by its speed |  | NO3 | −0.3895 | −176.5 |
| 14.4922 | diurnal | 6.5 | 40 | **M1C**, added |  | NO1 | −0.0044 | −2.0 |
| 85.4014 | sixth-diurnal | 6.5 | 192 | **3NKS6**, added |  | 2NMLS6 | +0.0093 | +4.2 |
| 59.5380 | quarter-diurnal | 6.5 | 157 | none; S2+N2+K2−M2 by its speed |  | SL4 | +0.0095 | +4.3 |
| 14.4851 | diurnal | 6.4 | 36 | none |  | M1B | −0.0023 | −1.0 |
| 171.6809 | eleventh-diurnal | 6.4 | 827 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 131.4488 | ninth-diurnal | 6.4 | 437 | none; 2M2+S2+N2+K1 by its speed |  | 4MK9 | +0.4713 | +213.6 |
| 129.4169 | ninth-diurnal | 6.3 | 468 | none; 3M2+N2+O1+2Sa by its speed |  | 3MNO9 | +0.0819 | +37.1 |
| 103.0912 | seventh-diurnal | 6.3 | 552 | none; 2M2+K2+K1 by its speed |  | MSKO7 | +0.0819 | +37.1 |
| 127.6557 | ninth-diurnal | 6.3 | 590 | none |  | 3MNO9 | −1.6794 | −761.2 |
| 30.1228 | semidiurnal | 6.3 | 26 | none; K2+Sa by its speed |  | K2 | +0.0407 | +18.4 |
| 70.8952 | fifth-diurnal | 6.2 | 279 | none; 3M2+O1−S2 by its speed |  | MNO5 | −0.4717 | −213.8 |
| 101.5217 | seventh-diurnal | 6.2 | 368 | none; 4M2+O1+2Sa−N2 by its speed |  | 2MNK7 | +0.0727 | +33.0 |
| 114.4490 | eighth-diurnal | 6.2 | 461 | none |  | 4MNS8 | +0.0729 | +33.0 |
| 71.4396 | fifth-diurnal | 6.1 | 202 | none; 4M2+O1−S2−N2 by its speed |  | MNO5 | +0.0727 | +33.0 |
| 171.1365 | eleventh-diurnal | 6.1 | 666 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 57.4644 | quarter-diurnal | 6.1 | 75 | none; M2+N2+Sa by its speed |  | 2MLS4 | −0.0323 | −14.6 |
| 126.0954 | eighth-diurnal | 6.1 | 689 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 71.5219 | fifth-diurnal | 6.1 | 212 | none |  | MNO5 | +0.1550 | +70.3 |
| 160.4327 | eleventh-diurnal | 6.0 | 384 | none; 3M2+S2+N2+K1 by its speed |  | 4MSK11 | −0.5448 | −246.9 |
| 43.5536 | third-diurnal | 5.9 | 124 | none; 2M2+O1+2Sa−N2 by its speed |  | NK3 | +0.0728 | +33.0 |
| 72.4553 | fifth-diurnal | 5.9 | 158 | none; 3M2+O1−N2 by its speed |  | MNK5 | −0.0096 | −4.3 |
| 129.9613 | ninth-diurnal | 5.9 | 386 | none; 4M2+O1+2Sa by its speed |  | 2M2NK9 | +0.0726 | +32.9 |
| 55.8543 | quarter-diurnal | 5.9 | 205 | none; 2M2+2O1−S2 by its speed |  | 4MS4 | −0.0821 | −37.2 |
| 73.4807 | fifth-diurnal | 5.8 | 222 | none; S2+N2+K1 by its speed |  | NSK5 | +0.0092 | +4.2 |
| 30.9744 | semidiurnal | 5.8 | 34 | none; 2S2−M2−Sa by its speed |  | 2SM2 | −0.0415 | −18.8 |
| 99.8065 | seventh-diurnal | 5.7 | 400 | none; M2+2N2+O1 by its speed |  | 2MNO7 | −0.5445 | −246.8 |
| 133.0091 | ninth-diurnal | 5.7 | 739 | none; 2M2+2S2+K1 by its speed |  | 3MSK9 | +1.0158 | +460.4 |
| 72.9250 | fifth-diurnal | 5.7 | 185 | 2MP5, in the fit | MSO5 | 2MP5 | −0.0022 | −1.0 |
| 161.9931 | eleventh-diurnal | 5.7 | 626 | none; 3M2+2S2+K1 by its speed |  | 4MSK11 | +1.0156 | +460.3 |
| 154.5352 | tenth-diurnal | 5.6 | 528 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 26.9931 | semidiurnal | 5.6 | 26 | none; 3M2+Sa−2S2 by its speed |  | MLN2S2 | +0.0408 | +18.5 |
| 70.8224 | fifth-diurnal | 5.6 | 234 | none; 2N2+O1 by its speed |  | MNO5 | −0.5444 | −246.7 |
| 73.0919 | fifth-diurnal | 5.5 | 183 | none; M2+2K2+O1−S2 by its speed |  | 2MK5 | +0.0826 | +37.5 |
| 158.3189 | eleventh-diurnal | 5.4 | 442 | none; 4M2+N2+O1 by its speed |  | 4MSK11 | −2.6586 | −1204.9 |
| 170.1205 | eleventh-diurnal | 5.4 | 615 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 155.6239 | tenth-diurnal | 5.3 | 440 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 43.9406 | third-diurnal | 5.3 | 114 | none |  | SO3 | −0.0024 | −1.1 |
| 125.5510 | eighth-diurnal | 5.3 | 626 | none |  | 3MNO9 | −3.7841 | −1715.0 |
| 57.9738 | quarter-diurnal | 5.3 | 37 | none |  | M4 | +0.0056 | +2.6 |
| 70.3508 | fifth-diurnal | 5.2 | 267 | none; 2M2+N2+O1−S2 by its speed |  | MNO5 | −1.0161 | −460.5 |
| 15.5889 | diurnal | 5.2 | 20 | none |  | J1 | +0.0034 | +1.6 |
| 173.8316 | twelfth-diurnal | 5.2 | 489 | none; 3M2+S2+2N2 by its speed |  | 6MSK12 | +0.0091 | +4.1 |
| 103.0072 | seventh-diurnal | 5.1 | 365 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 13.9025 | diurnal | 5.1 | 24 | none; O1−Sa by its speed |  | O1 | −0.0405 | −18.4 |
| 87.9661 | sixth-diurnal | 5.1 | 90 | 2MS6, in the fit |  | 2MS6 | −0.0021 | −1.0 |
| 86.9932 | sixth-diurnal | 5.0 | 90 | none; 3M2+Sa by its speed |  | M6 | +0.0409 | +18.5 |
| 16.0586 | diurnal | 4.5 | 21 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 86.9502 | sixth-diurnal | 4.2 | 64 | M6, in the fit |  | M6 | −0.0021 | −0.9 |
| 58.0108 | quarter-diurnal | 3.3 | 16 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.1 | 36 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 27 | MR4, in the fit |  | MR4 | +0.0018 | +0.8 |
| 57.3415 | quarter-diurnal | 2.9 | 21 | **MSNK4**, added |  | MN4 | −0.0823 | −37.3 |
| 87.8857 | sixth-diurnal | 2.8 | 26 | **2(MS)K6**, added |  | 2MS6 | −0.0825 | −37.4 |
| 118.5219 | eighth-diurnal | 2.8 | 177 | **2SKN8**, added |  | 2SML8 | +0.0094 | +4.2 |
| 116.8697 | eighth-diurnal | 2.7 | 70 | **3M2SK8**, added |  | 2(NS)8 | −0.0097 | −4.4 |
| 42.9674 | third-diurnal | 2.6 | 19 | **2MS3**, added |  | 2NKM3 | +0.0310 | +14.1 |
| 71.9092 | fifth-diurnal | 2.6 | 37 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 56.9502 | quarter-diurnal | 2.3 | 18 | 3MS4, in the fit |  | 3MS4 | −0.0021 | −1.0 |
| 44.4964 | third-diurnal | 2.3 | 22 | **NSO3**, added |  | 2MQ3 | −0.0731 | −33.2 |
| 87.9268 | sixth-diurnal | 2.3 | 17 | **2MT6**, added |  | 2MS6 | −0.0414 | −18.8 |
| 117.9272 | eighth-diurnal | 2.2 | 80 | **2MST8**, added |  | 2(MS)8 | −0.0410 | −18.6 |
| 45.0432 | third-diurnal | 2.1 | 23 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 56.3352 | quarter-diurnal | 2.0 | 15 | **3NM4**, added |  | 2MNK4 | +0.0094 | +4.3 |
| 118.4395 | eighth-diurnal | 1.9 | 89 | **3SN8**, added |  | 2SML8 | −0.0731 | −33.1 |
| 88.5136 | sixth-diurnal | 1.9 | 16 | MSL6, in the fit | 3MSN6 | MSL6 | +0.0010 | +0.5 |
| 118.1333 | eighth-diurnal | 1.9 | 54 | **2(MK)8**, added |  | 2MSK8 | +0.0830 | +37.6 |
| 117.5788 | eighth-diurnal | 1.8 | 44 | **4MSN8**, added |  | MSNK8 | +0.0728 | +33.0 |
| 145.8636 | tenth-diurnal | 1.8 | 47 | **2(SN)M10**, added |  | 4MS10 | −0.0728 | −33.0 |
| 72.9681 | fifth-diurnal | 1.8 | 18 | **2MS5**, added |  | 2MP5 | +0.0409 | +18.5 |
| 101.9092 | seventh-diurnal | 1.8 | 35 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 74.0232 | fifth-diurnal | 1.7 | 27 | MSK5, in the fit |  | MSK5 | −0.0019 | −0.9 |
| 101.4453 | seventh-diurnal | 1.6 | 24 | **M7**, added |  | 2MNK7 | −0.0037 | −1.7 |
| 175.8955 | twelfth-diurnal | 1.4 | 49 | **4MST12**, added |  | 4M2S12 | −0.0410 | −18.6 |
| 61.0983 | quarter-diurnal | 1.4 | 21 | **2SKM4**, added |  | 3SM4 | +0.0824 | +37.4 |
| 174.4488 | twelfth-diurnal | 1.4 | 32 | **4ML12**, added |  | 4MNK12 | −0.0095 | −4.3 |
| 174.8793 | twelfth-diurnal | 1.3 | 38 | **5MT12**, added |  | 5MS12 | −0.0412 | −18.7 |
| 75.1254 | fifth-diurnal | 1.3 | 31 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |
| 172.8979 | twelfth-diurnal | 1.2 | 35 | **4M2NKS12**, added |  | 7MS12 | +0.0092 | +4.2 |
| 174.8474 | twelfth-diurnal | 1.1 | 27 | **2(MSN)12**, added |  | 5MS12 | −0.0731 | −33.1 |

And 653 lines under 5 mm that the catalog doesn't name.

### Pass 3: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.1 | 242 | none |  | M2 | +0.0022 | +1.0 |
| 41.9114 | third-diurnal | 21.2 | 1643 | none; 2M2+O1−S2 by its speed |  | NO3 | −0.4714 | −213.6 |
| 29.9978 | semidiurnal | 14.6 | 139 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 42.4557 | third-diurnal | 13.8 | 559 | none; 3M2+O1−S2−N2 by its speed |  | NO3 | +0.0729 | +33.0 |
| 130.8953 | ninth-diurnal | 13.6 | 1822 | none; 3M2+S2+O1 by its speed |  | 4MK9 | −0.0822 | −37.2 |
| 13.0092 | diurnal | 13.2 | 175 | none; M2+O1+2Sa−S2 by its speed |  | sigma1 | +0.0820 | +37.2 |
| 17.0728 | diurnal | 13.0 | 246 | none; 2S2−M2−O1 by its speed |  | ups1 | +0.3893 | +176.4 |
| 27.4147 | semidiurnal | 11.8 | 124 | none; 2M2+2O1−S2−N2 by its speed |  | eps2 | −0.0091 | −4.1 |
| 100.9773 | seventh-diurnal | 11.6 | 1286 | none; 3M2+O1+2Sa by its speed |  | 2NMK7 | +0.0727 | +33.0 |
| 27.9274 | semidiurnal | 11.6 | 92 | none; 2O1+Sa by its speed |  | 2N2 | +0.0321 | +14.5 |
| 72.5378 | fifth-diurnal | 11.4 | 701 | none; 3M2+K2+O1−S2−N2 by its speed |  | MNK5 | +0.0729 | +33.0 |
| 71.4489 | fifth-diurnal | 11.2 | 760 | none; 2M2+N2+K1−S2 by its speed |  | MNO5 | +0.0820 | +37.2 |
| 13.9409 | diurnal | 11.0 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 29.0571 | semidiurnal | 11.0 | 36 | none; 4M2−S2−2N2 by its speed |  | MKS2 | −0.0091 | −4.1 |
| 102.9272 | seventh-diurnal | 10.9 | 1590 | none; M2+2S2+O1 by its speed |  | MSKO7 | −0.0820 | −37.2 |
| 12.8444 | diurnal | 10.7 | 104 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0099 | −4.5 |
| 159.8793 | eleventh-diurnal | 10.6 | 1248 | none; 4M2+S2+O1 by its speed |  | 4MSK11 | −1.0982 | −497.7 |
| 15.5036 | diurnal | 10.5 | 106 | none; S2+O1−N2 by its speed |  | theta1 | −0.0090 | −4.1 |
| 57.9659 | quarter-diurnal | 10.3 | 179 | none |  | M4 | −0.0023 | −1.1 |
| 28.9763 | semidiurnal | 10.3 | 27 | none; 2M2+2O1−2N2 by its speed |  | M2 | −0.0078 | −3.5 |
| 25.9364 | semidiurnal | 10.2 | 144 | none; 4M2−3S2 by its speed |  | 2MN2S2 | −0.4716 | −213.7 |
| 14.9566 | diurnal | 10.2 | 92 | none |  | P1 | −0.0023 | −1.1 |
| 15.0389 | diurnal | 9.7 | 80 | none |  | K1 | −0.0022 | −1.0 |
| 26.3257 | semidiurnal | 9.5 | 103 | none; N2+2O1−S2 by its speed |  | 2MN2S2 | −0.0822 | −37.3 |
| 43.4717 | third-diurnal | 9.4 | 293 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 28.4307 | semidiurnal | 9.3 | 32 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 28.9574 | semidiurnal | 9.2 | 21 | none |  | MA2 | +0.0143 | +6.5 |
| 40.8955 | third-diurnal | 9.1 | 416 | none; 3M2+O1−2S2 by its speed |  | NO3 | −1.4873 | −674.1 |
| 26.4810 | semidiurnal | 9.1 | 83 | none |  | 2MN2S2 | +0.0730 | +33.1 |
| 13.4808 | diurnal | 9.0 | 75 | none; N2+K1−S2 by its speed |  | rho1 | +0.0093 | +4.2 |
| 41.3668 | third-diurnal | 8.9 | 364 | none; M2+N2+O1−S2 by its speed |  | NO3 | −1.0160 | −460.5 |
| 159.3349 | eleventh-diurnal | 8.8 | 983 | none; 3M2+S2+N2+O1 by its speed |  | 4MSK11 | −1.6426 | −744.5 |
| 147.4966 | tenth-diurnal | 8.7 | 1613 | none; 4M2+2S2−N2 by its speed |  | 3SMN10 | +0.0728 | +33.0 |
| 156.6398 | tenth-diurnal | 8.6 | 982 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 130.3509 | ninth-diurnal | 8.5 | 738 | none; 2M2+S2+N2+O1 by its speed |  | 3MNK9 | −0.0822 | −37.3 |
| 155.0795 | tenth-diurnal | 8.4 | 1111 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 102.4648 | seventh-diurnal | 8.4 | 785 | none; M2+S2+N2+K1 by its speed |  | 3MK7 | +0.4714 | +213.7 |
| 100.4329 | seventh-diurnal | 8.3 | 706 | none; 3M2+N2+K1−S2 by its speed |  | 2MNO7 | +0.0819 | +37.1 |
| 129.8792 | ninth-diurnal | 8.2 | 713 | none; 4M2+O1 by its speed |  | 2M2NK9 | −0.0095 | −4.3 |
| 29.5404 | semidiurnal | 8.1 | 24 | none |  | NKM2 | +0.0026 | +1.2 |
| 11.9109 | diurnal | 8.1 | 66 | none; 2M2+O1−2S2 by its speed |  | ALP1 | −0.4719 | −213.9 |
| 156.0954 | tenth-diurnal | 8.0 | 790 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 176.4807 | twelfth-diurnal | 8.0 | 1583 | none; 5M2+2S2−N2 by its speed |  | 4MSK12 | +0.4622 | +209.5 |
| 42.4649 | third-diurnal | 8.0 | 199 | none; N2+O1+2Sa by its speed |  | NO3 | +0.0821 | +37.2 |
| 28.0413 | semidiurnal | 8.0 | 39 | none |  | mu2 | +0.0731 | +33.1 |
| 41.8383 | third-diurnal | 7.9 | 218 | none; 2N2−K1 by its speed |  | NO3 | −0.5445 | −246.8 |
| 160.8953 | eleventh-diurnal | 7.9 | 858 | none; 3M2+2S2+O1 by its speed |  | 4MSK11 | −0.0822 | −37.3 |
| 28.0090 | semidiurnal | 7.9 | 38 | none; 2M2+Sa−S2 by its speed |  | mu2 | +0.0408 | +18.5 |
| 104.0251 | seventh-diurnal | 7.6 | 1021 | none; M2+2S2+K1 by its speed |  | MSKO7 | +1.0158 | +460.4 |
| 28.4416 | semidiurnal | 7.6 | 21 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 29.0332 | semidiurnal | 7.6 | 16 | none; 2N2+Sa−2O1 by its speed |  | MB2 | +0.0080 | +3.6 |
| 131.9114 | ninth-diurnal | 7.6 | 796 | none; 2M2+2S2+O1 by its speed |  | 3MSK9 | −0.0820 | −37.2 |
| 28.8613 | semidiurnal | 7.6 | 18 | none; S2+O1−K1−Sa by its speed |  | OP2 | −0.0406 | −18.4 |
| 30.0843 | semidiurnal | 7.6 | 39 | none |  | K2 | +0.0022 | +1.0 |
| 88.0093 | sixth-diurnal | 7.5 | 204 | none; 2M2+K2−Sa by its speed |  | 2MK6 | −0.0411 | −18.6 |
| 27.9698 | semidiurnal | 7.5 | 33 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 26.3985 | semidiurnal | 7.4 | 51 | none; 3M2+2O1−2S2−N2 by its speed |  | 2MN2S2 | −0.0094 | −4.3 |
| 29.0168 | semidiurnal | 7.3 | 17 | none; 2M2+2O1+Sa−2N2 by its speed |  | MB2 | −0.0084 | −3.8 |
| 28.5541 | semidiurnal | 7.3 | 18 | none; 3M2+Sa−S2−N2 by its speed |  | nu2 | +0.0415 | +18.8 |
| 43.3988 | third-diurnal | 7.2 | 175 | none; S2+N2−K1 by its speed |  | M3 | −0.0774 | −35.1 |
| 25.8543 | semidiurnal | 7.2 | 75 | none; 2M2+2O1−2S2 by its speed |  | 2MN2S2 | −0.5536 | −250.9 |
| 28.9003 | semidiurnal | 7.2 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 84.3761 | sixth-diurnal | 7.2 | 347 | none; 4M2+N2−2S2 by its speed |  | 2(MN)K6 | −0.3894 | −176.5 |
| 41.4399 | third-diurnal | 7.1 | 222 | none; 4M2+O1−2S2−N2 by its speed |  | NO3 | −0.9429 | −427.3 |
| 42.9256 | third-diurnal | 7.1 | 151 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 13.5537 | diurnal | 7.1 | 47 | none; 2M2+K2+O1−2S2−N2 by its speed |  | rho1 | +0.0822 | +37.3 |
| 70.9775 | fifth-diurnal | 6.8 | 351 | none; 3M2+K2+O1−2S2 by its speed |  | MNO5 | −0.3893 | −176.5 |
| 16.6014 | diurnal | 6.7 | 61 | none; S2+K1−N2 by its speed |  | ups1 | −0.0820 | −37.2 |
| 58.9818 | quarter-diurnal | 6.7 | 131 | none |  | MS4 | −0.0023 | −1.1 |
| 41.9933 | third-diurnal | 6.6 | 158 | none; 2M2+O1+2Sa−S2 by its speed |  | NO3 | −0.3895 | −176.5 |
| 59.5380 | quarter-diurnal | 6.5 | 161 | none; S2+N2+K2−M2 by its speed |  | SL4 | +0.0095 | +4.3 |
| 171.6809 | eleventh-diurnal | 6.4 | 824 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 131.4488 | ninth-diurnal | 6.4 | 443 | none; 2M2+S2+N2+K1 by its speed |  | 4MK9 | +0.4713 | +213.6 |
| 129.4169 | ninth-diurnal | 6.3 | 462 | none; 3M2+N2+O1+2Sa by its speed |  | 3MNO9 | +0.0819 | +37.1 |
| 103.0912 | seventh-diurnal | 6.3 | 547 | none; 2M2+K2+K1 by its speed |  | MSKO7 | +0.0819 | +37.1 |
| 127.6557 | ninth-diurnal | 6.3 | 587 | none |  | 3MNO9 | −1.6794 | −761.2 |
| 30.1228 | semidiurnal | 6.3 | 26 | none; K2+Sa by its speed |  | K2 | +0.0407 | +18.4 |
| 57.4644 | quarter-diurnal | 6.3 | 88 | none; M2+N2+Sa by its speed |  | 2MLS4 | −0.0323 | −14.6 |
| 70.8952 | fifth-diurnal | 6.2 | 278 | none; 3M2+O1−S2 by its speed |  | MNO5 | −0.4717 | −213.8 |
| 14.4851 | diurnal | 6.2 | 34 | none |  | M1B | −0.0023 | −1.1 |
| 101.5217 | seventh-diurnal | 6.2 | 365 | none; 4M2+O1+2Sa−N2 by its speed |  | 2MNK7 | +0.0727 | +33.0 |
| 114.4490 | eighth-diurnal | 6.2 | 457 | none |  | 4MNS8 | +0.0729 | +33.0 |
| 71.4396 | fifth-diurnal | 6.1 | 202 | none; 4M2+O1−S2−N2 by its speed |  | MNO5 | +0.0727 | +32.9 |
| 71.5219 | fifth-diurnal | 6.1 | 215 | none |  | MNO5 | +0.1550 | +70.3 |
| 171.1365 | eleventh-diurnal | 6.1 | 658 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 126.0954 | eighth-diurnal | 6.1 | 679 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 160.4327 | eleventh-diurnal | 6.0 | 386 | none; 3M2+S2+N2+K1 by its speed |  | 4MSK11 | −0.5447 | −246.9 |
| 43.5536 | third-diurnal | 5.9 | 122 | none; 2M2+O1+2Sa−N2 by its speed |  | NK3 | +0.0728 | +33.0 |
| 72.4553 | fifth-diurnal | 5.9 | 157 | none; 3M2+O1−N2 by its speed |  | MNK5 | −0.0096 | −4.3 |
| 129.9613 | ninth-diurnal | 5.9 | 376 | none; 4M2+O1+2Sa by its speed |  | 2M2NK9 | +0.0726 | +32.9 |
| 55.8543 | quarter-diurnal | 5.9 | 209 | none; 2M2+2O1−S2 by its speed |  | 4MS4 | −0.0821 | −37.2 |
| 73.4807 | fifth-diurnal | 5.8 | 224 | none; S2+N2+K1 by its speed |  | NSK5 | +0.0092 | +4.2 |
| 99.8065 | seventh-diurnal | 5.8 | 404 | none; M2+2N2+O1 by its speed |  | 2MNO7 | −0.5444 | −246.8 |
| 72.9250 | fifth-diurnal | 5.7 | 187 | none |  | 2MP5 | −0.0022 | −1.0 |
| 30.9744 | semidiurnal | 5.7 | 34 | none; 2S2−M2−Sa by its speed |  | 2SM2 | −0.0415 | −18.8 |
| 133.0091 | ninth-diurnal | 5.7 | 736 | none; 2M2+2S2+K1 by its speed |  | 3MSK9 | +1.0158 | +460.4 |
| 161.9931 | eleventh-diurnal | 5.7 | 630 | none; 3M2+2S2+K1 by its speed |  | 4MSK11 | +1.0156 | +460.3 |
| 26.9931 | semidiurnal | 5.7 | 30 | none; 3M2+Sa−2S2 by its speed |  | 2NK2S2 | +0.0315 | +14.3 |
| 154.5352 | tenth-diurnal | 5.6 | 529 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 70.8224 | fifth-diurnal | 5.5 | 227 | none; 2N2+O1 by its speed |  | MNO5 | −0.5444 | −246.7 |
| 73.0919 | fifth-diurnal | 5.5 | 177 | none; M2+2K2+O1−S2 by its speed |  | 2MK5 | +0.0826 | +37.5 |
| 158.3189 | eleventh-diurnal | 5.4 | 445 | none; 4M2+N2+O1 by its speed |  | 4MSK11 | −2.6586 | −1204.9 |
| 170.1205 | eleventh-diurnal | 5.4 | 602 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 155.6239 | tenth-diurnal | 5.3 | 447 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 43.9406 | third-diurnal | 5.3 | 113 | none |  | SO3 | −0.0024 | −1.1 |
| 125.5510 | eighth-diurnal | 5.3 | 606 | none |  | 3MNO9 | −3.7841 | −1715.0 |
| 57.9738 | quarter-diurnal | 5.3 | 38 | none |  | M4 | +0.0056 | +2.6 |
| 70.3508 | fifth-diurnal | 5.2 | 265 | none; 2M2+N2+O1−S2 by its speed |  | MNO5 | −1.0161 | −460.5 |
| 15.5889 | diurnal | 5.2 | 20 | none |  | J1 | +0.0035 | +1.6 |
| 173.8316 | twelfth-diurnal | 5.2 | 492 | none; 3M2+S2+2N2 by its speed |  | 6MSK12 | +0.0091 | +4.1 |
| 13.9025 | diurnal | 5.2 | 24 | none; O1−Sa by its speed |  | O1 | −0.0406 | −18.4 |
| 103.0072 | seventh-diurnal | 5.1 | 362 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 87.9661 | sixth-diurnal | 5.1 | 91 | 2MS6, in the fit |  | 2MS6 | −0.0022 | −1.0 |
| 86.9932 | sixth-diurnal | 5.0 | 92 | none; 3M2+Sa by its speed |  | M6 | +0.0409 | +18.5 |
| 55.3919 | quarter-diurnal | 5.0 | 184 | none; 3M2+N2−2S2 by its speed |  | 4MS4 | −0.5445 | −246.8 |
| 16.0586 | diurnal | 4.5 | 21 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 30.6282 | semidiurnal | 4.5 | 15 | eta2, in the fit | KJ2 | eta2 | +0.0017 | +0.8 |
| 86.9503 | sixth-diurnal | 4.2 | 61 | M6, in the fit |  | M6 | −0.0021 | −0.9 |
| 58.0108 | quarter-diurnal | 3.2 | 17 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.0 | 37 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 26 | MR4, in the fit |  | MR4 | +0.0018 | +0.8 |
| 71.9092 | fifth-diurnal | 2.6 | 37 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 56.9502 | quarter-diurnal | 2.3 | 19 | 3MS4, in the fit |  | 3MS4 | −0.0021 | −1.0 |
| 45.0432 | third-diurnal | 2.2 | 25 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 101.9092 | seventh-diurnal | 1.8 | 35 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 74.0232 | fifth-diurnal | 1.7 | 26 | MSK5, in the fit |  | MSK5 | −0.0020 | −0.9 |
| 75.1254 | fifth-diurnal | 1.3 | 30 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |

And 660 lines under 5 mm that the catalog doesn't name.

### Pass 4: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.1 | 242 | none |  | M2 | +0.0022 | +1.0 |
| 41.9114 | third-diurnal | 21.2 | 1643 | none; fitted free at 3 -3 2 0 0 (2M2+O1−S2 by its speed) |  | NO3 | −0.4714 | −213.6 |
| 29.9978 | semidiurnal | 14.6 | 139 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 42.4557 | third-diurnal | 13.8 | 559 | none; fitted free at 3 -2 2 -1 0 (3M2+O1−S2−N2 by its speed) |  | NO3 | +0.0729 | +33.0 |
| 130.8953 | ninth-diurnal | 13.6 | 1822 | none; fitted free at 9 1 -2 0 0 (3M2+S2+O1 by its speed) |  | 4MK9 | −0.0822 | −37.2 |
| 13.0092 | diurnal | 13.2 | 175 | none; fitted free at 1 -3 4 0 0 (M2+O1+2Sa−S2 by its speed) |  | sigma1 | +0.0820 | +37.2 |
| 17.0728 | diurnal | 13.0 | 246 | none; fitted free at 1 5 -4 0 0 (2S2−M2−O1 by its speed) |  | ups1 | +0.3893 | +176.4 |
| 27.4147 | semidiurnal | 11.8 | 124 | none; fitted free at 2 -3 2 -1 0 (2M2+2O1−S2−N2 by its speed) |  | eps2 | −0.0091 | −4.1 |
| 100.9773 | seventh-diurnal | 11.6 | 1286 | none; fitted free at 7 -1 2 0 0 (3M2+O1+2Sa by its speed) |  | 2NMK7 | +0.0727 | +33.0 |
| 27.9274 | semidiurnal | 11.6 | 92 | none; fitted free at 2 -2 1 0 0 (2O1+Sa by its speed) |  | 2N2 | +0.0321 | +14.5 |
| 72.5378 | fifth-diurnal | 11.4 | 701 | none; fitted free at 5 0 2 -1 0 (3M2+K2+O1−S2−N2 by its speed) |  | MNK5 | +0.0729 | +33.0 |
| 71.4489 | fifth-diurnal | 11.2 | 760 | none; fitted free at 5 -2 2 1 0 (2M2+N2+K1−S2 by its speed) |  | MNO5 | +0.0820 | +37.2 |
| 13.9409 | diurnal | 11.0 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 29.0571 | semidiurnal | 11.0 | 36 | none; fitted free at 2 0 2 -2 0 (4M2−S2−2N2 by its speed) |  | MKS2 | −0.0091 | −4.1 |
| 102.9272 | seventh-diurnal | 10.9 | 1590 | none; fitted free at 7 3 -4 0 0 (M2+2S2+O1 by its speed) |  | MSKO7 | −0.0820 | −37.2 |
| 12.8444 | diurnal | 10.7 | 104 | none; fitted free at 1 -3 0 -1 2 (M2+O1−K2 by its speed) |  | 2Q1 | −0.0099 | −4.5 |
| 159.8793 | eleventh-diurnal | 10.6 | 1248 | none; fitted free at 11 1 -2 0 0 (4M2+S2+O1 by its speed) |  | 4MSK11 | −1.0982 | −497.7 |
| 15.5036 | diurnal | 10.5 | 106 | none; fitted free at 1 2 -2 -1 0 (S2+O1−N2 by its speed) |  | theta1 | −0.0090 | −4.1 |
| 57.9659 | quarter-diurnal | 10.3 | 179 | none |  | M4 | −0.0023 | −1.1 |
| 28.9763 | semidiurnal | 10.3 | 27 | none; fitted free at 2 0 0 -3 3 (2M2+2O1−2N2 by its speed) |  | M2 | −0.0078 | −3.5 |
| 25.9364 | semidiurnal | 10.2 | 144 | none; fitted free at 2 -6 6 0 0 (4M2−3S2 by its speed) |  | 2MN2S2 | −0.4716 | −213.7 |
| 14.9566 | diurnal | 10.2 | 92 | none |  | P1 | −0.0023 | −1.1 |
| 15.0389 | diurnal | 9.7 | 80 | none |  | K1 | −0.0022 | −1.0 |
| 26.3257 | semidiurnal | 9.5 | 103 | none; fitted free at 2 -5 2 1 0 (N2+2O1−S2 by its speed) |  | 2MN2S2 | −0.0822 | −37.3 |
| 43.4717 | third-diurnal | 9.4 | 293 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 28.4307 | semidiurnal | 9.3 | 32 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 28.9574 | semidiurnal | 9.2 | 21 | none; fitted free at 2 0 -1 4 -2 |  | MA2 | +0.0143 | +6.5 |
| 40.8955 | third-diurnal | 9.1 | 416 | none; fitted free at 3 -5 4 0 0 (3M2+O1−2S2 by its speed) |  | NO3 | −1.4873 | −674.1 |
| 26.4810 | semidiurnal | 9.1 | 83 | none; fitted free at 2 -5 6 -1 0 |  | 2MN2S2 | +0.0730 | +33.1 |
| 13.4808 | diurnal | 9.0 | 75 | none; fitted free at 1 -2 2 1 0 (N2+K1−S2 by its speed) |  | rho1 | +0.0093 | +4.2 |
| 41.3668 | third-diurnal | 8.9 | 364 | none; fitted free at 3 -4 2 1 0 (M2+N2+O1−S2 by its speed) |  | NO3 | −1.0160 | −460.5 |
| 159.3349 | eleventh-diurnal | 8.8 | 983 | none; fitted free at 11 0 -2 1 0 (3M2+S2+N2+O1 by its speed) |  | 4MSK11 | −1.6426 | −744.5 |
| 147.4966 | tenth-diurnal | 8.7 | 1613 | none; fitted free at 10 5 -4 -1 0 (4M2+2S2−N2 by its speed) |  | 3SMN10 | +0.0728 | +33.0 |
| 156.6398 | tenth-diurnal | 8.6 | 982 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 130.3509 | ninth-diurnal | 8.5 | 738 | none; fitted free at 9 0 -2 1 0 (2M2+S2+N2+O1 by its speed) |  | 3MNK9 | −0.0822 | −37.3 |
| 155.0795 | tenth-diurnal | 8.4 | 1111 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 102.4648 | seventh-diurnal | 8.4 | 785 | none; fitted free at 7 2 -2 1 0 (M2+S2+N2+K1 by its speed) |  | 3MK7 | +0.4714 | +213.7 |
| 100.4329 | seventh-diurnal | 8.3 | 706 | none; fitted free at 7 -2 2 1 0 (3M2+N2+K1−S2 by its speed) |  | 2MNO7 | +0.0819 | +37.1 |
| 129.8792 | ninth-diurnal | 8.2 | 713 | none; fitted free at 9 -1 0 0 0 (4M2+O1 by its speed) |  | 2M2NK9 | −0.0095 | −4.3 |
| 29.5404 | semidiurnal | 8.1 | 24 | none |  | NKM2 | +0.0026 | +1.2 |
| 11.9109 | diurnal | 8.1 | 66 | none; fitted free at 1 -5 4 -1 2 (2M2+O1−2S2 by its speed) |  | ALP1 | −0.4719 | −213.9 |
| 156.0954 | tenth-diurnal | 8.0 | 790 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 176.4807 | twelfth-diurnal | 8.0 | 1583 | none; fitted free at 12 5 -4 -1 0 (5M2+2S2−N2 by its speed) |  | 4MSK12 | +0.4622 | +209.5 |
| 42.4649 | third-diurnal | 8.0 | 199 | none; fitted free at 3 -2 2 1 0 (N2+O1+2Sa by its speed) |  | NO3 | +0.0821 | +37.2 |
| 28.0413 | semidiurnal | 8.0 | 39 | none; fitted free at 2 -2 4 -2 0 |  | mu2 | +0.0731 | +33.1 |
| 41.8383 | third-diurnal | 7.9 | 218 | none; fitted free at 3 -3 0 2 0 (2N2−K1 by its speed) |  | NO3 | −0.5445 | −246.8 |
| 160.8953 | eleventh-diurnal | 7.9 | 858 | none; fitted free at 11 3 -4 0 0 (3M2+2S2+O1 by its speed) |  | 4MSK11 | −0.0822 | −37.3 |
| 28.0090 | semidiurnal | 7.9 | 38 | none; fitted free at 2 -2 3 0 0 (2M2+Sa−S2 by its speed) |  | mu2 | +0.0408 | +18.5 |
| 104.0251 | seventh-diurnal | 7.6 | 1021 | none; fitted free at 7 5 -4 0 0 (M2+2S2+K1 by its speed) |  | MSKO7 | +1.0158 | +460.4 |
| 28.4416 | semidiurnal | 7.6 | 21 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 29.0332 | semidiurnal | 7.6 | 16 | none; fitted free at 2 1 -12 -1 -1 (2N2+Sa−2O1 by its speed) |  | MB2 | +0.0080 | +3.6 |
| 131.9114 | ninth-diurnal | 7.6 | 796 | none; fitted free at 9 3 -4 0 0 (2M2+2S2+O1 by its speed) |  | 3MSK9 | −0.0820 | −37.2 |
| 28.8613 | semidiurnal | 7.6 | 18 | none; fitted free at 2 0 -3 1 -2 (S2+O1−K1−Sa by its speed) |  | OP2 | −0.0406 | −18.4 |
| 30.0843 | semidiurnal | 7.6 | 39 | none |  | K2 | +0.0022 | +1.0 |
| 88.0093 | sixth-diurnal | 7.5 | 204 | none; fitted free at 6 2 -1 0 0 (2M2+K2−Sa by its speed) |  | 2MK6 | −0.0411 | −18.6 |
| 27.9698 | semidiurnal | 7.5 | 33 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 26.3985 | semidiurnal | 7.4 | 51 | none; fitted free at 2 -5 4 -1 0 (3M2+2O1−2S2−N2 by its speed) |  | 2MN2S2 | −0.0094 | −4.3 |
| 29.0168 | semidiurnal | 7.3 | 17 | none; fitted free at 2 1 -12 -4 -2 (2M2+2O1+Sa−2N2 by its speed) |  | MB2 | −0.0084 | −3.8 |
| 28.5541 | semidiurnal | 7.3 | 18 | none; fitted free at 2 -1 3 0 -2 (3M2+Sa−S2−N2 by its speed) |  | nu2 | +0.0415 | +18.8 |
| 43.3988 | third-diurnal | 7.2 | 175 | none; fitted free at 3 0 -2 1 0 (S2+N2−K1 by its speed) |  | M3 | −0.0774 | −35.1 |
| 25.8543 | semidiurnal | 7.2 | 75 | none; fitted free at 2 -6 4 0 0 (2M2+2O1−2S2 by its speed) |  | 2MN2S2 | −0.5536 | −250.9 |
| 28.9003 | semidiurnal | 7.2 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 84.3761 | sixth-diurnal | 7.2 | 347 | none; fitted free at 6 -5 4 1 0 (4M2+N2−2S2 by its speed) |  | 2(MN)K6 | −0.3894 | −176.5 |
| 41.4399 | third-diurnal | 7.1 | 222 | none; fitted free at 3 -4 4 -1 0 (4M2+O1−2S2−N2 by its speed) |  | NO3 | −0.9429 | −427.3 |
| 42.9256 | third-diurnal | 7.1 | 151 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 13.5537 | diurnal | 7.1 | 47 | none; fitted free at 1 -2 4 -1 0 (2M2+K2+O1−2S2−N2 by its speed) |  | rho1 | +0.0822 | +37.3 |
| 70.9775 | fifth-diurnal | 6.8 | 351 | none; fitted free at 5 -3 4 0 0 (3M2+K2+O1−2S2 by its speed) |  | MNO5 | −0.3893 | −176.5 |
| 16.6014 | diurnal | 6.7 | 61 | none; fitted free at 1 4 -2 -1 0 (S2+K1−N2 by its speed) |  | ups1 | −0.0820 | −37.2 |
| 58.9818 | quarter-diurnal | 6.7 | 131 | none |  | MS4 | −0.0023 | −1.1 |
| 41.9933 | third-diurnal | 6.6 | 158 | none; fitted free at 3 -3 4 0 0 (2M2+O1+2Sa−S2 by its speed) |  | NO3 | −0.3895 | −176.5 |
| 59.5380 | quarter-diurnal | 6.5 | 161 | none; fitted free at 4 3 -2 1 0 (S2+N2+K2−M2 by its speed) |  | SL4 | +0.0095 | +4.3 |
| 171.6809 | eleventh-diurnal | 6.4 | 824 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 131.4488 | ninth-diurnal | 6.4 | 443 | none; fitted free at 9 2 -2 1 0 (2M2+S2+N2+K1 by its speed) |  | 4MK9 | +0.4713 | +213.6 |
| 129.4169 | ninth-diurnal | 6.3 | 462 | none; fitted free at 9 -2 2 1 0 (3M2+N2+O1+2Sa by its speed) |  | 3MNO9 | +0.0819 | +37.1 |
| 103.0912 | seventh-diurnal | 6.3 | 547 | none; fitted free at 7 3 0 0 0 (2M2+K2+K1 by its speed) |  | MSKO7 | +0.0819 | +37.1 |
| 127.6557 | ninth-diurnal | 6.3 | 587 | none; fitted free at 9 -5 -1 2 2 |  | 3MNO9 | −1.6794 | −761.2 |
| 30.1228 | semidiurnal | 6.3 | 26 | none; fitted free at 2 2 1 -1 2 (K2+Sa by its speed) |  | K2 | +0.0407 | +18.4 |
| 57.4644 | quarter-diurnal | 6.3 | 88 | none; fitted free at 4 -1 1 0 2 (M2+N2+Sa by its speed) |  | 2MLS4 | −0.0323 | −14.6 |
| 70.8952 | fifth-diurnal | 6.2 | 278 | none; fitted free at 5 -3 2 0 0 (3M2+O1−S2 by its speed) |  | MNO5 | −0.4717 | −213.8 |
| 14.4851 | diurnal | 6.2 | 34 | none |  | M1B | −0.0023 | −1.1 |
| 101.5217 | seventh-diurnal | 6.2 | 365 | none; fitted free at 7 0 2 -1 0 (4M2+O1+2Sa−N2 by its speed) |  | 2MNK7 | +0.0727 | +33.0 |
| 114.4490 | eighth-diurnal | 6.2 | 457 | none; fitted free at 8 -3 4 -1 0 |  | 4MNS8 | +0.0729 | +33.0 |
| 71.4396 | fifth-diurnal | 6.1 | 202 | none; fitted free at 5 -2 2 -1 0 (4M2+O1−S2−N2 by its speed) |  | MNO5 | +0.0727 | +32.9 |
| 71.5219 | fifth-diurnal | 6.1 | 215 | none; fitted free at 5 -2 4 -1 0 |  | MNO5 | +0.1550 | +70.3 |
| 171.1365 | eleventh-diurnal | 6.1 | 658 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 126.0954 | eighth-diurnal | 6.1 | 679 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 160.4327 | eleventh-diurnal | 6.0 | 386 | none; fitted free at 11 2 -2 0 2 (3M2+S2+N2+K1 by its speed) |  | 4MSK11 | −0.5447 | −246.9 |
| 43.5536 | third-diurnal | 5.9 | 122 | none; fitted free at 3 0 2 -1 0 (2M2+O1+2Sa−N2 by its speed) |  | NK3 | +0.0728 | +33.0 |
| 72.4553 | fifth-diurnal | 5.9 | 157 | none; fitted free at 5 0 0 -1 0 (3M2+O1−N2 by its speed) |  | MNK5 | −0.0096 | −4.3 |
| 129.9613 | ninth-diurnal | 5.9 | 376 | none; fitted free at 9 -1 2 0 0 (4M2+O1+2Sa by its speed) |  | 2M2NK9 | +0.0726 | +32.9 |
| 55.8543 | quarter-diurnal | 5.9 | 209 | none; fitted free at 4 -4 2 0 0 (2M2+2O1−S2 by its speed) |  | 4MS4 | −0.0821 | −37.2 |
| 73.4807 | fifth-diurnal | 5.8 | 224 | none; fitted free at 5 2 -2 1 0 (S2+N2+K1 by its speed) |  | NSK5 | +0.0092 | +4.2 |
| 99.8065 | seventh-diurnal | 5.8 | 404 | none; fitted free at 7 -3 0 2 0 (M2+2N2+O1 by its speed) |  | 2MNO7 | −0.5444 | −246.8 |
| 72.9250 | fifth-diurnal | 5.7 | 187 | none |  | 2MP5 | −0.0022 | −1.0 |
| 30.9744 | semidiurnal | 5.7 | 34 | none; fitted free at 2 4 -5 -1 2 (2S2−M2−Sa by its speed) |  | 2SM2 | −0.0415 | −18.8 |
| 133.0091 | ninth-diurnal | 5.7 | 736 | none; fitted free at 9 5 -4 0 0 (2M2+2S2+K1 by its speed) |  | 3MSK9 | +1.0158 | +460.4 |
| 161.9931 | eleventh-diurnal | 5.7 | 630 | none; fitted free at 11 5 -4 0 0 (3M2+2S2+K1 by its speed) |  | 4MSK11 | +1.0156 | +460.3 |
| 26.9931 | semidiurnal | 5.7 | 30 | none; fitted free at 2 -4 5 0 0 (3M2+Sa−2S2 by its speed) |  | 2NK2S2 | +0.0315 | +14.3 |
| 154.5352 | tenth-diurnal | 5.6 | 529 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 70.8224 | fifth-diurnal | 5.5 | 227 | none; fitted free at 5 -3 0 2 0 (2N2+O1 by its speed) |  | MNO5 | −0.5444 | −246.7 |
| 73.0919 | fifth-diurnal | 5.5 | 177 | none; fitted free at 5 1 2 1 -2 (M2+2K2+O1−S2 by its speed) |  | 2MK5 | +0.0826 | +37.5 |
| 158.3189 | eleventh-diurnal | 5.4 | 445 | none; fitted free at 11 -2 0 1 0 (4M2+N2+O1 by its speed) |  | 4MSK11 | −2.6586 | −1204.9 |
| 170.1205 | eleventh-diurnal | 5.4 | 602 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 155.6239 | tenth-diurnal | 5.3 | 447 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 43.9406 | third-diurnal | 5.3 | 113 | none |  | SO3 | −0.0024 | −1.1 |
| 125.5510 | eighth-diurnal | 5.3 | 606 | none |  | 3MNO9 | −3.7841 | −1715.0 |
| 57.9738 | quarter-diurnal | 5.3 | 38 | none |  | M4 | +0.0056 | +2.6 |
| 70.3508 | fifth-diurnal | 5.2 | 265 | none; fitted free at 5 -4 2 1 0 (2M2+N2+O1−S2 by its speed) |  | MNO5 | −1.0161 | −460.5 |
| 15.5889 | diurnal | 5.2 | 20 | none |  | J1 | +0.0035 | +1.6 |
| 173.8316 | twelfth-diurnal | 5.2 | 492 | none; fitted free at 12 0 -2 2 0 (3M2+S2+2N2 by its speed) |  | 6MSK12 | +0.0091 | +4.1 |
| 13.9025 | diurnal | 5.2 | 24 | none; fitted free at 1 -1 -1 1 -2 (O1−Sa by its speed) |  | O1 | −0.0406 | −18.4 |
| 103.0072 | seventh-diurnal | 5.1 | 362 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 87.9661 | sixth-diurnal | 5.1 | 91 | 2MS6, in the fit |  | 2MS6 | −0.0022 | −1.0 |
| 86.9932 | sixth-diurnal | 5.0 | 92 | none; fitted free at 6 0 1 0 0 (3M2+Sa by its speed) |  | M6 | +0.0409 | +18.5 |
| 55.3919 | quarter-diurnal | 5.0 | 184 | none; fitted free at 4 -5 4 1 0 (3M2+N2−2S2 by its speed) |  | 4MS4 | −0.5445 | −246.8 |
| 16.0586 | diurnal | 4.5 | 21 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 30.6282 | semidiurnal | 4.5 | 15 | eta2, in the fit | KJ2 | eta2 | +0.0017 | +0.8 |
| 86.9503 | sixth-diurnal | 4.2 | 61 | M6, in the fit |  | M6 | −0.0021 | −0.9 |
| 58.0108 | quarter-diurnal | 3.2 | 17 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.0 | 37 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 26 | MR4, in the fit |  | MR4 | +0.0018 | +0.8 |
| 71.9092 | fifth-diurnal | 2.6 | 37 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 56.9502 | quarter-diurnal | 2.3 | 19 | 3MS4, in the fit |  | 3MS4 | −0.0021 | −1.0 |
| 45.0432 | third-diurnal | 2.2 | 25 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 101.9092 | seventh-diurnal | 1.8 | 35 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 74.0232 | fifth-diurnal | 1.7 | 26 | MSK5, in the fit |  | MSK5 | −0.0020 | −0.9 |
| 75.1254 | fifth-diurnal | 1.3 | 30 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |

And 660 lines under 5 mm that the catalog doesn't name.

### Pass 5: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.3 | 244 | none |  | M2 | +0.0022 | +1.0 |
| 29.9978 | semidiurnal | 14.6 | 147 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 13.9409 | diurnal | 11.0 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 14.9566 | diurnal | 10.2 | 97 | none |  | P1 | −0.0023 | −1.1 |
| 57.9659 | quarter-diurnal | 10.1 | 206 | none |  | M4 | −0.0023 | −1.0 |
| 15.0389 | diurnal | 9.6 | 84 | none |  | K1 | −0.0022 | −1.0 |
| 28.4307 | semidiurnal | 9.2 | 38 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 43.4717 | third-diurnal | 9.2 | 395 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 156.6398 | tenth-diurnal | 8.6 | 987 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 155.0795 | tenth-diurnal | 8.4 | 1151 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 29.5404 | semidiurnal | 8.2 | 24 | none |  | NKM2 | +0.0027 | +1.2 |
| 156.0954 | tenth-diurnal | 8.1 | 856 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 27.9698 | semidiurnal | 7.7 | 40 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 28.4417 | semidiurnal | 7.6 | 25 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 30.0843 | semidiurnal | 7.5 | 39 | none |  | K2 | +0.0022 | +1.0 |
| 42.9256 | third-diurnal | 7.3 | 219 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 28.9003 | semidiurnal | 7.3 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 58.9819 | quarter-diurnal | 6.5 | 146 | none |  | MS4 | −0.0022 | −1.0 |
| 171.6809 | eleventh-diurnal | 6.4 | 864 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 171.1365 | eleventh-diurnal | 6.0 | 649 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 14.4851 | diurnal | 6.0 | 31 | none |  | M1B | −0.0023 | −1.1 |
| 126.0954 | eighth-diurnal | 5.9 | 767 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 12.8429 | diurnal | 5.8 | 34 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0114 | −5.2 |
| 72.9250 | fifth-diurnal | 5.7 | 251 | 2MP5, in the fit | MSO5 | 2MP5 | −0.0022 | −1.0 |
| 154.5352 | tenth-diurnal | 5.7 | 533 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 170.1205 | eleventh-diurnal | 5.4 | 643 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 125.5510 | eighth-diurnal | 5.4 | 643 | none |  | 3MNO9 | −3.7840 | −1715.0 |
| 43.9406 | third-diurnal | 5.3 | 144 | none |  | SO3 | −0.0024 | −1.1 |
| 155.6239 | tenth-diurnal | 5.3 | 453 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 103.0072 | seventh-diurnal | 5.3 | 672 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 57.9739 | quarter-diurnal | 5.2 | 44 | none |  | M4 | +0.0057 | +2.6 |
| 15.5888 | diurnal | 5.1 | 22 | none |  | J1 | +0.0034 | +1.5 |
| 87.9661 | sixth-diurnal | 4.9 | 90 | 2MS6, in the fit |  | 2MS6 | −0.0021 | −1.0 |
| 16.0585 | diurnal | 4.6 | 23 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 86.9502 | sixth-diurnal | 4.1 | 70 | M6, in the fit |  | M6 | −0.0021 | −1.0 |
| 58.0109 | quarter-diurnal | 3.2 | 20 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.1 | 46 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 32 | MR4, in the fit |  | MR4 | +0.0018 | +0.8 |
| 71.9092 | fifth-diurnal | 2.6 | 50 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 45.0432 | third-diurnal | 2.2 | 31 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 56.9502 | quarter-diurnal | 2.2 | 21 | 3MS4, in the fit |  | 3MS4 | −0.0022 | −1.0 |
| 86.4059 | sixth-diurnal | 2.0 | 17 | 2MN6, in the fit |  | 2MN6 | −0.0020 | −0.9 |
| 101.9092 | seventh-diurnal | 1.9 | 64 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 72.4610 | fifth-diurnal | 1.7 | 19 | **M5**, added |  | MNK5 | −0.0039 | −1.8 |
| 74.0232 | fifth-diurnal | 1.6 | 26 | MSK5, in the fit |  | MSK5 | −0.0020 | −0.9 |
| 75.1254 | fifth-diurnal | 1.3 | 37 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |
| 130.9796 | ninth-diurnal | 1.1 | 22 | 4MK9, in the fit |  | 4MK9 | +0.0021 | +1.0 |
| 143.9142 | tenth-diurnal | 0.9 | 18 | **3M2NKS10**, added |  | 6MS10 | +0.0096 | +4.3 |
| 145.4653 | tenth-diurnal | 0.9 | 15 | **6MN10**, added | 4ML10 | 3MNK10 | −0.0089 | −4.0 |
| 147.5055 | tenth-diurnal | 0.8 | 23 | **2SMKN10**, added |  | 4M2SN10 | −0.0733 | −33.2 |

And 428 lines under 5 mm that the catalog doesn't name.

### Pass 6: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.3 | 244 | none |  | M2 | +0.0022 | +1.0 |
| 29.9978 | semidiurnal | 14.6 | 146 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 13.9409 | diurnal | 11.0 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 14.9566 | diurnal | 10.2 | 96 | none |  | P1 | −0.0023 | −1.1 |
| 57.9659 | quarter-diurnal | 10.1 | 218 | none |  | M4 | −0.0023 | −1.1 |
| 15.0389 | diurnal | 9.6 | 84 | none |  | K1 | −0.0022 | −1.0 |
| 28.4307 | semidiurnal | 9.2 | 37 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 43.4717 | third-diurnal | 9.2 | 385 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 156.6398 | tenth-diurnal | 8.6 | 978 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 155.0795 | tenth-diurnal | 8.4 | 1159 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 29.5404 | semidiurnal | 8.2 | 24 | none |  | NKM2 | +0.0027 | +1.2 |
| 156.0954 | tenth-diurnal | 8.1 | 845 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 27.9698 | semidiurnal | 7.7 | 40 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 28.4417 | semidiurnal | 7.6 | 25 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 30.0843 | semidiurnal | 7.5 | 40 | none |  | K2 | +0.0022 | +1.0 |
| 42.9256 | third-diurnal | 7.3 | 216 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 28.9003 | semidiurnal | 7.3 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 58.9819 | quarter-diurnal | 6.5 | 146 | none |  | MS4 | −0.0022 | −1.0 |
| 171.6809 | eleventh-diurnal | 6.4 | 851 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 171.1365 | eleventh-diurnal | 6.0 | 652 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 14.4851 | diurnal | 6.0 | 31 | none |  | M1B | −0.0023 | −1.1 |
| 126.0954 | eighth-diurnal | 5.9 | 783 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 12.8429 | diurnal | 5.8 | 34 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0114 | −5.2 |
| 72.9250 | fifth-diurnal | 5.7 | 261 | none |  | 2MP5 | −0.0022 | −1.0 |
| 154.5352 | tenth-diurnal | 5.7 | 532 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 170.1205 | eleventh-diurnal | 5.4 | 649 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 125.5510 | eighth-diurnal | 5.3 | 639 | none |  | 3MNO9 | −3.7840 | −1715.0 |
| 43.9406 | third-diurnal | 5.3 | 144 | none |  | SO3 | −0.0024 | −1.1 |
| 103.0072 | seventh-diurnal | 5.3 | 712 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 155.6239 | tenth-diurnal | 5.3 | 461 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 57.9739 | quarter-diurnal | 5.1 | 46 | none |  | M4 | +0.0057 | +2.6 |
| 15.5888 | diurnal | 5.1 | 22 | none |  | J1 | +0.0034 | +1.5 |
| 87.9661 | sixth-diurnal | 4.9 | 90 | 2MS6, in the fit |  | 2MS6 | −0.0021 | −1.0 |
| 16.0585 | diurnal | 4.6 | 23 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 86.9502 | sixth-diurnal | 4.1 | 74 | M6, in the fit |  | M6 | −0.0021 | −1.0 |
| 58.0109 | quarter-diurnal | 3.1 | 19 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.0 | 46 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 32 | MR4, in the fit |  | MR4 | +0.0019 | +0.8 |
| 71.9092 | fifth-diurnal | 2.6 | 52 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 45.0432 | third-diurnal | 2.3 | 32 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 86.4059 | sixth-diurnal | 2.0 | 17 | 2MN6, in the fit |  | 2MN6 | −0.0020 | −0.9 |
| 101.9092 | seventh-diurnal | 1.9 | 64 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 74.0232 | fifth-diurnal | 1.6 | 27 | MSK5, in the fit |  | MSK5 | −0.0020 | −0.9 |
| 75.1254 | fifth-diurnal | 1.3 | 38 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |

And 310 lines under 5 mm that the catalog doesn't name.

### Pass 7: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.3 | 244 | none |  | M2 | +0.0022 | +1.0 |
| 29.9978 | semidiurnal | 14.6 | 145 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 13.9409 | diurnal | 11.0 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 14.9566 | diurnal | 10.2 | 96 | none |  | P1 | −0.0023 | −1.1 |
| 57.9659 | quarter-diurnal | 10.1 | 218 | none |  | M4 | −0.0023 | −1.1 |
| 15.0389 | diurnal | 9.6 | 84 | none |  | K1 | −0.0022 | −1.0 |
| 28.4307 | semidiurnal | 9.2 | 37 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 43.4717 | third-diurnal | 9.2 | 397 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 156.6398 | tenth-diurnal | 8.6 | 1008 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 155.0795 | tenth-diurnal | 8.4 | 1166 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 29.5404 | semidiurnal | 8.2 | 24 | none |  | NKM2 | +0.0027 | +1.2 |
| 156.0954 | tenth-diurnal | 8.1 | 851 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 27.9698 | semidiurnal | 7.7 | 40 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 28.4417 | semidiurnal | 7.6 | 25 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 30.0843 | semidiurnal | 7.5 | 40 | none |  | K2 | +0.0022 | +1.0 |
| 42.9256 | third-diurnal | 7.3 | 215 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 28.9003 | semidiurnal | 7.3 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 58.9819 | quarter-diurnal | 6.5 | 146 | none |  | MS4 | −0.0022 | −1.0 |
| 171.6809 | eleventh-diurnal | 6.4 | 847 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 171.1365 | eleventh-diurnal | 6.0 | 650 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 14.4851 | diurnal | 6.0 | 31 | none |  | M1B | −0.0023 | −1.1 |
| 126.0954 | eighth-diurnal | 5.9 | 797 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 12.8429 | diurnal | 5.8 | 34 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0114 | −5.2 |
| 72.9250 | fifth-diurnal | 5.7 | 250 | none |  | 2MP5 | −0.0022 | −1.0 |
| 154.5352 | tenth-diurnal | 5.7 | 534 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 170.1205 | eleventh-diurnal | 5.4 | 644 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 125.5510 | eighth-diurnal | 5.3 | 657 | none |  | 3MNO9 | −3.7840 | −1715.0 |
| 43.9406 | third-diurnal | 5.3 | 142 | none |  | SO3 | −0.0024 | −1.1 |
| 103.0072 | seventh-diurnal | 5.3 | 731 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 155.6239 | tenth-diurnal | 5.3 | 458 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 57.9739 | quarter-diurnal | 5.1 | 46 | none |  | M4 | +0.0057 | +2.6 |
| 15.5888 | diurnal | 5.1 | 22 | none |  | J1 | +0.0034 | +1.5 |
| 87.9661 | sixth-diurnal | 4.9 | 90 | 2MS6, in the fit |  | 2MS6 | −0.0021 | −1.0 |
| 16.0585 | diurnal | 4.6 | 23 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 86.9502 | sixth-diurnal | 4.1 | 73 | M6, in the fit |  | M6 | −0.0021 | −1.0 |
| 58.0109 | quarter-diurnal | 3.1 | 19 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.0 | 45 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 32 | MR4, in the fit |  | MR4 | +0.0019 | +0.8 |
| 71.9092 | fifth-diurnal | 2.6 | 51 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 45.0432 | third-diurnal | 2.2 | 32 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 86.4059 | sixth-diurnal | 2.0 | 17 | 2MN6, in the fit |  | 2MN6 | −0.0020 | −0.9 |
| 101.9092 | seventh-diurnal | 1.9 | 64 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 74.0232 | fifth-diurnal | 1.6 | 27 | MSK5, in the fit |  | MSK5 | −0.0020 | −0.9 |
| 75.1254 | fifth-diurnal | 1.3 | 38 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |
| 160.9755 | eleventh-diurnal | 0.9 | 27 | 4MSK11, in the fit |  | 4MSK11 | −0.0020 | −0.9 |

And 295 lines under 5 mm that the catalog doesn't name.

### Pass 8: lines of the residual

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.3 | 244 | none |  | M2 | +0.0022 | +1.0 |
| 29.9978 | semidiurnal | 14.6 | 146 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 13.9409 | diurnal | 11.0 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 14.9566 | diurnal | 10.2 | 96 | none |  | P1 | −0.0023 | −1.1 |
| 57.9659 | quarter-diurnal | 10.1 | 218 | none |  | M4 | −0.0023 | −1.1 |
| 15.0389 | diurnal | 9.6 | 84 | none |  | K1 | −0.0022 | −1.0 |
| 28.4307 | semidiurnal | 9.2 | 37 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 43.4717 | third-diurnal | 9.2 | 394 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 156.6398 | tenth-diurnal | 8.6 | 999 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 155.0795 | tenth-diurnal | 8.4 | 1167 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 29.5404 | semidiurnal | 8.2 | 24 | none |  | NKM2 | +0.0027 | +1.2 |
| 156.0954 | tenth-diurnal | 8.1 | 844 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 27.9698 | semidiurnal | 7.7 | 40 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 28.4417 | semidiurnal | 7.6 | 25 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 30.0843 | semidiurnal | 7.5 | 40 | none |  | K2 | +0.0022 | +1.0 |
| 42.9256 | third-diurnal | 7.3 | 215 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 28.9003 | semidiurnal | 7.3 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 58.9819 | quarter-diurnal | 6.5 | 145 | none |  | MS4 | −0.0022 | −1.0 |
| 171.6809 | eleventh-diurnal | 6.4 | 854 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 171.1365 | eleventh-diurnal | 6.0 | 652 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 14.4851 | diurnal | 6.0 | 31 | none |  | M1B | −0.0023 | −1.1 |
| 126.0954 | eighth-diurnal | 5.9 | 799 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 12.8429 | diurnal | 5.8 | 34 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0114 | −5.2 |
| 72.9250 | fifth-diurnal | 5.7 | 251 | none |  | 2MP5 | −0.0022 | −1.0 |
| 154.5352 | tenth-diurnal | 5.7 | 536 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 170.1205 | eleventh-diurnal | 5.4 | 643 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 125.5510 | eighth-diurnal | 5.3 | 656 | none |  | 3MNO9 | −3.7840 | −1715.0 |
| 43.9406 | third-diurnal | 5.3 | 141 | none |  | SO3 | −0.0024 | −1.1 |
| 103.0072 | seventh-diurnal | 5.3 | 722 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 155.6239 | tenth-diurnal | 5.3 | 458 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 57.9739 | quarter-diurnal | 5.1 | 46 | none |  | M4 | +0.0057 | +2.6 |
| 15.5888 | diurnal | 5.1 | 22 | none |  | J1 | +0.0034 | +1.5 |
| 87.9661 | sixth-diurnal | 4.9 | 90 | 2MS6, in the fit |  | 2MS6 | −0.0021 | −1.0 |
| 16.0585 | diurnal | 4.6 | 23 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 86.9502 | sixth-diurnal | 4.1 | 73 | M6, in the fit |  | M6 | −0.0021 | −1.0 |
| 58.0109 | quarter-diurnal | 3.1 | 19 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.0 | 45 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 32 | MR4, in the fit |  | MR4 | +0.0019 | +0.8 |
| 71.9092 | fifth-diurnal | 2.6 | 51 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 45.0432 | third-diurnal | 2.2 | 32 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 86.4059 | sixth-diurnal | 2.0 | 17 | 2MN6, in the fit |  | 2MN6 | −0.0020 | −0.9 |
| 101.9092 | seventh-diurnal | 1.9 | 65 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 74.0232 | fifth-diurnal | 1.6 | 26 | MSK5, in the fit |  | MSK5 | −0.0020 | −0.9 |
| 75.1254 | fifth-diurnal | 1.3 | 38 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |
| 160.9755 | eleventh-diurnal | 0.9 | 27 | 4MSK11, in the fit |  | 4MSK11 | −0.0020 | −0.9 |

And 287 lines under 5 mm that the catalog doesn't name.

## With every catalog line the peaks name

![The residual's spectrum with every catalog line the peaks name](station-lines/anchorage-clear-3-catalog.svg)

| Fit | Lines | Fitted years, RMS (mm) | Years after, RMS (mm) | High and low water height (mm) | time (min) |
| --- | --- | --- | --- | --- | --- |
| The standard fit | 77 | 194.8 | 209.3 | 278.0 | 10.5 |
| Catalog lines named from peaks | 276 | 113.1 | 129.6 | 207.5 | 5.9 |
| With the lines fitted free | 970 | 93.5 | 114.3 | 193.9 | 4.7 |

## What still stands

![The residual's spectrum after the final fit](station-lines/anchorage-clear-3-final.svg)

332 lines stand over the bar in the final fit's residual, none of which the record separates from a line in the fit.

| °/h | Band | mm | Over the continuum | Catalog | Others at the frequency | Nearest fitted line | Offset (°/h) | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 28.9863 | semidiurnal | 28.3 | 244 | none |  | M2 | +0.0022 | +1.0 |
| 29.9978 | semidiurnal | 14.6 | 146 | S2, in the fit | KP2 | S2 | −0.0022 | −1.0 |
| 13.9409 | diurnal | 11.0 | 117 | O1, in the fit | MK1 | O1 | −0.0021 | −1.0 |
| 14.9566 | diurnal | 10.2 | 96 | none |  | P1 | −0.0023 | −1.1 |
| 57.9659 | quarter-diurnal | 10.1 | 218 | none |  | M4 | −0.0023 | −1.1 |
| 15.0389 | diurnal | 9.6 | 84 | none |  | K1 | −0.0022 | −1.0 |
| 28.4307 | semidiurnal | 9.2 | 37 | none; M2+2O1−N2 by its speed |  | 3N2 | −0.0044 | −2.0 |
| 43.4717 | third-diurnal | 9.2 | 394 | none; 2M2+O1−N2 by its speed |  | M3 | −0.0044 | −2.0 |
| 156.6398 | tenth-diurnal | 8.6 | 999 | none |  | 4MSK11 | −4.3377 | −1966.0 |
| 155.0795 | tenth-diurnal | 8.4 | 1167 | none |  | 4MSK11 | −5.8980 | −2673.1 |
| 29.5404 | semidiurnal | 8.2 | 24 | none |  | NKM2 | +0.0027 | +1.2 |
| 156.0954 | tenth-diurnal | 8.1 | 844 | none |  | 4MSK11 | −4.8821 | −2212.7 |
| 27.9698 | semidiurnal | 7.7 | 40 | mu2, in the fit | 2MS2 | mu2 | +0.0016 | +0.7 |
| 28.4417 | semidiurnal | 7.6 | 25 | N2, in the fit | KQ2 | N2 | +0.0019 | +0.9 |
| 30.0843 | semidiurnal | 7.5 | 40 | none |  | K2 | +0.0022 | +1.0 |
| 42.9256 | third-diurnal | 7.3 | 215 | MO3, in the fit | 2MK3 | MO3 | −0.0016 | −0.7 |
| 28.9003 | semidiurnal | 7.3 | 16 | OP2, in the fit | MSK2 | OP2 | −0.0017 | −0.8 |
| 58.9819 | quarter-diurnal | 6.5 | 145 | none |  | MS4 | −0.0022 | −1.0 |
| 171.6809 | eleventh-diurnal | 6.4 | 854 | none |  | 5M2NS12 | −0.1191 | −54.0 |
| 171.1365 | eleventh-diurnal | 6.0 | 652 | none |  | 5M2NS12 | −0.6635 | −300.7 |
| 14.4851 | diurnal | 6.0 | 31 | none |  | M1B | −0.0023 | −1.1 |
| 126.0954 | eighth-diurnal | 5.9 | 799 | none |  | 3MNO9 | −3.2397 | −1468.3 |
| 12.8429 | diurnal | 5.8 | 34 | none; M2+O1−K2 by its speed |  | 2Q1 | −0.0114 | −5.2 |
| 72.9250 | fifth-diurnal | 5.7 | 251 | none |  | 2MP5 | −0.0022 | −1.0 |
| 154.5352 | tenth-diurnal | 5.7 | 536 | none |  | 4MSK11 | −6.4423 | −2919.8 |
| 170.1205 | eleventh-diurnal | 5.4 | 643 | none |  | 5M2NS12 | −1.6795 | −761.2 |
| 125.5510 | eighth-diurnal | 5.3 | 656 | none |  | 3MNO9 | −3.7840 | −1715.0 |
| 43.9406 | third-diurnal | 5.3 | 141 | none |  | SO3 | −0.0024 | −1.1 |
| 103.0072 | seventh-diurnal | 5.3 | 722 | MSKO7, in the fit |  | MSKO7 | −0.0020 | −0.9 |
| 155.6239 | tenth-diurnal | 5.3 | 458 | none |  | 4MSK11 | −5.3536 | −2426.4 |
| 57.9739 | quarter-diurnal | 5.1 | 46 | none |  | M4 | +0.0057 | +2.6 |
| 15.5888 | diurnal | 5.1 | 22 | none |  | J1 | +0.0034 | +1.5 |
| 87.9661 | sixth-diurnal | 4.9 | 90 | 2MS6, in the fit |  | 2MS6 | −0.0021 | −1.0 |
| 16.0585 | diurnal | 4.6 | 23 | SO1, in the fit |  | SO1 | +0.0016 | +0.7 |
| 86.9502 | sixth-diurnal | 4.1 | 73 | M6, in the fit |  | M6 | −0.0021 | −1.0 |
| 58.0109 | quarter-diurnal | 3.1 | 19 | 2MRS4, in the fit |  | 2MRS4 | +0.0016 | +0.7 |
| 44.0235 | third-diurnal | 3.0 | 45 | MK3, in the fit |  | MK3 | −0.0017 | −0.8 |
| 59.0270 | quarter-diurnal | 3.0 | 32 | MR4, in the fit |  | MR4 | +0.0019 | +0.8 |
| 71.9092 | fifth-diurnal | 2.6 | 51 | 2MO5, in the fit | 3MK5 | 2MO5 | −0.0020 | −0.9 |
| 45.0432 | third-diurnal | 2.2 | 32 | SK3, in the fit |  | SK3 | +0.0022 | +1.0 |
| 86.4059 | sixth-diurnal | 2.0 | 17 | 2MN6, in the fit |  | 2MN6 | −0.0020 | −0.9 |
| 101.9092 | seventh-diurnal | 1.9 | 65 | 2MSO7, in the fit |  | 2MSO7 | −0.0020 | −0.9 |
| 74.0232 | fifth-diurnal | 1.6 | 26 | MSK5, in the fit |  | MSK5 | −0.0020 | −0.9 |
| 75.1254 | fifth-diurnal | 1.3 | 38 | (SK)K5, in the fit |  | (SK)K5 | +0.0022 | +1.0 |
| 160.9755 | eleventh-diurnal | 0.9 | 27 | 4MSK11, in the fit |  | 4MSK11 | −0.0020 | −0.9 |

And 287 lines under 5 mm that the catalog doesn't name.

## Each added constituent

Amplitude and ratio in the fit of catalog lines, and what the RMS on the years after gains by the line: that fit without it, less that fit. Negative means the fit predicts better without it.

| Name | °/h | Pass | Amplitude | Phase (°) | Ratio | Gain on the years after |
| --- | --- | --- | --- | --- | --- | --- |
| 2MK2 | 27.8861 | 1 | 67.4 | 240 | 8111 | +11.80 |
| 3MS8 | 116.9523 | 1 | 66.1 | 24 | 142412 | +7.62 |
| NKM2 | 29.5378 | 1 | 52.4 | 294 | 4669 | +7.53 |
| MLN2S2 | 26.9523 | 1 | 45.4 | 204 | 3533 | +3.94 |
| NO3 | 42.3828 | 1 | 39.6 | 354 | 22715 | +3.19 |
| 3MS4 | 56.9523 | 1 | 38.9 | 163 | 7721 | +2.99 |
| MSL6 | 88.5126 | 1 | 35.3 | 71 | 11324 | +2.22 |
| 4MS10 | 145.9364 | 1 | 35.0 | 335 | 40349 | +2.11 |
| 2MLNS6 | 85.9364 | 1 | 33.3 | 328 | 10227 | +1.78 |
| 3MN8 | 115.3920 | 1 | 33.2 | 318 | 36196 | +1.76 |
| 2MP5 | 72.9271 | 1 | 33.0 | 283 | 4247 | +2.34 |
| 3MLS6 | 86.4808 | 1 | 30.9 | 177 | 8818 | +1.59 |
| M1B | 14.4874 | 1 | 30.5 | 314 | 3299 | +2.46 |
| 2ML2S2 | 27.4967 | 1 | 30.2 | 45 | 1564 | +2.02 |
| 2MLS4 | 57.4967 | 1 | 29.6 | 221 | 4459 | +1.63 |
| MSK5 | 74.0252 | 1 | 29.5 | 321 | 3420 | +1.82 |
| ML4 | 58.5126 | 1 | 29.5 | 71 | 4389 | +1.59 |
| MSN6 | 87.4238 | 1 | 29.2 | 43 | 7728 | +1.68 |
| 2MP3 | 43.0093 | 1 | 27.3 | 45 | 10610 | +1.48 |
| SKM2 | 31.0980 | 1 | 26.4 | 340 | 1263 | +1.86 |
| 2NMLS6 | 85.3920 | 1 | 25.7 | 298 | 6074 | +1.13 |
| 2MSN8 | 116.4079 | 1 | 25.4 | 8 | 21072 | +1.18 |
| 2ML6 | 87.4967 | 1 | 24.8 | 33 | 5595 | +0.93 |
| NK3 | 43.4808 | 1 | 24.7 | 345 | 8694 | +1.09 |
| 2(MS)8 | 117.9682 | 1 | 24.1 | 76 | 18884 | +1.18 |
| 3MP5 | 71.9934 | 1 | 24.1 | 359 | 2268 | +1.20 |
| OQ2 | 27.3417 | 1 | 23.9 | 34 | 1116 | +1.74 |
| 3M(SK)2 | 26.8702 | 1 | 22.9 | 30 | 921 | +1.30 |
| MNK5 | 72.4649 | 1 | 22.9 | 236 | 2039 | +0.97 |
| 2MSO7 | 101.9112 | 1 | 22.8 | 294 | 3634 | +1.27 |
| 2NM6 | 85.8636 | 1 | 21.7 | 326 | 4296 | +0.91 |
| SL4 | 59.5285 | 1 | 20.9 | 118 | 2313 | +0.82 |
| 2MSL8 | 117.4967 | 1 | 20.6 | 28 | 13804 | +0.70 |
| 3MSN10 | 145.3920 | 1 | 20.2 | 313 | 13451 | +0.73 |
| 3M2S10 | 146.9523 | 1 | 19.3 | 20 | 12168 | +0.74 |
| 5MS12 | 174.9205 | 1 | 19.3 | 298 | 12418 | +0.64 |
| MNO5 | 71.3669 | 1 | 18.9 | 244 | 1409 | +0.70 |
| 2MNS4 | 56.4079 | 1 | 18.3 | 146 | 1700 | +0.72 |
| 4MK7 | 100.8953 | 1 | 18.2 | 265 | 2295 | +0.66 |
| MSKO7 | 103.0093 | 1 | 18.0 | 119 | 2687 | +0.81 |
| 2MRS4 | 58.0093 | 1 | 17.8 | 23 | 1605 | +0.46 |
| M10 | 144.9205 | 1 | 17.5 | 299 | 10207 | +0.43 |
| 2MN2S2 | 26.4079 | 1 | 17.3 | 346 | 514 | +0.58 |
| MT4 | 58.9430 | 1 | 17.0 | 125 | 1461 | +0.35 |
| 2MSK4 | 57.8861 | 1 | 16.0 | 223 | 1362 | +0.66 |
| 4MN10 | 144.3761 | 1 | 15.8 | 272 | 8296 | +0.37 |
| 4MSN12 | 174.3761 | 1 | 15.5 | 274 | 7998 | +0.41 |
| OP2 | 28.9020 | 1 | 15.0 | 73 | 397 | +0.99 |
| 3MK8 | 117.0345 | 1 | 15.0 | 14 | 7478 | +0.63 |
| 4M2S12 | 175.9364 | 1 | 14.8 | 340 | 7241 | +0.42 |
| 2MSK8 | 118.0503 | 1 | 14.2 | 58 | 6878 | +0.61 |
| 2PO1 | 15.9748 | 1 | 14.1 | 145 | 737 | +0.23 |
| 4MLS8 | 115.4649 | 1 | 14.1 | 127 | 6598 | +0.30 |
| 2MNO7 | 100.3510 | 1 | 13.7 | 244 | 1302 | +0.36 |
| K3 | 45.1232 | 1 | 13.6 | 49 | 3123 | +0.64 |
| 4MNS8 | 114.3761 | 1 | 13.5 | 71 | 6103 | +0.30 |
| 3MSK9 | 131.9934 | 1 | 13.1 | 239 | 5578 | +0.31 |
| 3MSL10 | 146.4808 | 1 | 13.1 | 344 | 5622 | +0.30 |
| MR4 | 59.0252 | 1 | 12.9 | 73 | 838 | +0.24 |
| 5MS8 | 114.9205 | 1 | 12.5 | 92 | 5225 | +0.23 |
| MNSO7 | 101.3669 | 1 | 12.2 | 273 | 1046 | +0.39 |
| 3MK4 | 56.8702 | 1 | 12.2 | 193 | 779 | +0.41 |
| 2(MN)8 | 114.8477 | 1 | 12.0 | 293 | 4763 | +0.24 |
| 2NK2S2 | 26.9616 | 2 | 12.0 | 25 | 246 | +0.41 |
| 2MNK7 | 101.4490 | 1 | 11.9 | 217 | 982 | +0.27 |
| 3MSK10 | 147.0344 | 1 | 11.4 | 359 | 4332 | +0.41 |
| 3KM5 | 74.1073 | 1 | 11.3 | 302 | 569 | +0.51 |
| 3MKS6 | 87.0345 | 1 | 10.7 | 173 | 1073 | +0.19 |
| 3MSK6 | 86.8702 | 1 | 10.6 | 192 | 1048 | +0.37 |
| MA4 | 57.9271 | 1 | 10.3 | 192 | 535 | +0.07 |
| MNKS4 | 57.5060 | 2 | 9.8 | 51 | 489 | +0.20 |
| 3MnuS6 | 85.4649 | 1 | 9.7 | 140 | 870 | +0.16 |
| 4MSK11 | 160.9775 | 1 | 9.4 | 195 | 2864 | +0.17 |
| NSK6 | 88.5219 | 2 | 9.2 | 237 | 776 | +0.21 |
| 2NMKS6 | 85.9457 | 2 | 9.1 | 145 | 749 | +0.21 |
| NA2 | 28.3987 | 1 | 9.1 | 357 | 140 | +0.20 |
| 4MK9 | 130.9775 | 1 | 9.0 | 197 | 2619 | +0.12 |
| MSP5 | 73.9430 | 1 | 9.0 | 330 | 313 | +0.18 |
| 2SN6 | 88.4397 | 1 | 9.0 | 227 | 726 | +0.16 |
| 4MSK12 | 176.0186 | 1 | 8.9 | 321 | 2621 | +0.23 |
| 2NS2 | 26.8795 | 1 | 8.8 | 171 | 133 | +0.13 |
| MA6 | 86.9112 | 1 | 8.8 | 271 | 704 | +0.21 |
| 6MSN12 | 175.4649 | 1 | 8.7 | 123 | 2604 | +0.14 |
| 4MS4 | 55.9364 | 1 | 8.5 | 302 | 361 | +0.10 |
| 2MnuS4 | 56.4808 | 1 | 8.5 | 151 | 365 | +0.14 |
| 2SML8 | 118.5126 | 1 | 8.3 | 80 | 2229 | +0.12 |
| 2(MN)S6 | 84.8477 | 1 | 8.2 | 89 | 624 | +0.14 |
| 2(MS)N6 | 89.5285 | 1 | 8.1 | 295 | 596 | +0.12 |
| 3MQ5 | 73.5537 | 1 | 8.1 | 66 | 253 | +0.10 |
| MNK2S2 | 27.5060 | 2 | 8.0 | 224 | 109 | +0.21 |
| 5MN12 | 173.3603 | 1 | 7.8 | 240 | 2062 | +0.08 |
| NSO5 | 72.3828 | 1 | 7.8 | 282 | 242 | +0.17 |
| 4MK6 | 85.8543 | 1 | 7.8 | 150 | 560 | +0.16 |
| 4MK10 | 146.0186 | 1 | 7.6 | 321 | 1933 | +0.16 |
| 3MNO9 | 129.3351 | 1 | 7.6 | 193 | 1882 | +0.08 |
| MKN6 | 87.5060 | 1 | 7.5 | 22 | 508 | +0.20 |
| M12 | 173.9046 | 1 | 7.3 | 267 | 1818 | +0.07 |
| 2MQ3 | 44.5695 | 1 | 7.3 | 35 | 768 | +0.13 |
| 5MNS10 | 143.3603 | 1 | 7.2 | 31 | 1766 | +0.09 |
| 2MKS4 | 58.0503 | 1 | 7.2 | 135 | 276 | +0.05 |
| 3M2N10 | 143.8318 | 1 | 7.2 | 245 | 1729 | +0.08 |
| 3MNK9 | 130.4331 | 1 | 7.2 | 164 | 1680 | +0.08 |
| NSK5 | 73.4715 | 1 | 7.2 | 285 | 202 | +0.12 |
| 2SNM4 | 59.4556 | 1 | 7.1 | 301 | 254 | +0.11 |
| 5M2S6 | 84.9205 | 1 | 6.9 | 305 | 450 | +0.07 |
| 2MNK8 | 116.4901 | 1 | 6.9 | 352 | 1531 | +0.12 |
| 2MNK4 | 56.3258 | 1 | 6.9 | 168 | 245 | +0.14 |
| 3ML8 | 116.4808 | 1 | 6.8 | 346 | 1531 | +0.05 |
| 3NKS6 | 85.4013 | 2 | 6.8 | 117 | 412 | +0.10 |
| 4Mnu10 | 144.4490 | 1 | 6.5 | 266 | 1392 | +0.08 |
| 3S2M2 | 32.0318 | 1 | 6.5 | 188 | 71 | +0.09 |
| 3MNK6 | 85.3099 | 1 | 6.3 | 122 | 369 | +0.11 |
| 4MSK8 | 115.8543 | 1 | 6.1 | 143 | 1212 | +0.12 |
| MKnu6 | 87.5788 | 1 | 5.9 | 34 | 334 | +0.10 |
| KN4 | 58.5219 | 1 | 5.9 | 163 | 178 | +0.07 |
| 3MNK10 | 145.4742 | 1 | 5.8 | 296 | 1098 | +0.09 |
| 3M2SN12 | 175.3920 | 1 | 5.7 | 336 | 1079 | +0.06 |
| M1C | 14.4921 | 2 | 5.6 | 88 | 113 | +0.12 |
| 3M2NS8 | 113.8318 | 1 | 5.6 | 48 | 1041 | +0.06 |
| 4MKS8 | 116.0186 | 1 | 5.5 | 106 | 988 | +0.06 |
| 3MKN6 | 88.5947 | 1 | 5.4 | 246 | 266 | +0.08 |
| xi2 | 30.5537 | 1 | 5.1 | 121 | 44 | +0.11 |
| 2MNKS6 | 86.4901 | 1 | 5.1 | 35 | 232 | +0.09 |
| 3MNKS12 | 175.4742 | 1 | 5.1 | 305 | 841 | +0.08 |
| 2SK2 | 29.9179 | 1 | 5.0 | 137 | 47 | +0.15 |
| MSnu2 | 30.4715 | 1 | 4.8 | 89 | 40 | +0.10 |
| 6MNS12 | 172.3444 | 1 | 4.8 | 351 | 784 | +0.04 |
| 3MS5 | 71.9523 | 1 | 4.6 | 154 | 82 | +0.06 |
| 3M2SK12 | 177.0344 | 1 | 4.6 | 11 | 697 | +0.07 |
| 2SNM8 | 117.4238 | 1 | 4.5 | 140 | 654 | +0.05 |
| 3(MS)12 | 176.9523 | 1 | 4.4 | 34 | 629 | +0.04 |
| 4M2N12 | 172.8159 | 1 | 4.4 | 210 | 650 | +0.03 |
| 2NK5 | 71.9205 | 1 | 4.4 | 223 | 74 | +0.05 |
| 5MK12 | 175.0027 | 1 | 4.3 | 291 | 606 | +0.05 |
| 6MS10 | 143.9046 | 1 | 4.3 | 55 | 616 | +0.03 |
| 4MNK12 | 174.4583 | 1 | 4.3 | 263 | 593 | +0.05 |
| 2SMK4 | 58.9020 | 1 | 4.2 | 262 | 95 | +0.04 |
| 2SK2M2 | 32.1139 | 1 | 4.1 | 184 | 31 | +0.05 |
| 5MKS6 | 84.8384 | 1 | 4.0 | 298 | 147 | +0.04 |
| 2(MS)N10 | 146.4079 | 1 | 4.0 | 30 | 515 | +0.03 |
| N6 | 85.3192 | 1 | 4.0 | 301 | 144 | +0.03 |
| 2(MS)K10 | 148.0503 | 1 | 4.0 | 57 | 532 | +0.05 |
| 2NKM3 | 42.9364 | 1 | 3.9 | 315 | 219 | +0.02 |
| 3MSNK8 | 115.3099 | 1 | 3.7 | 121 | 460 | +0.04 |
| 2MSNK6 | 86.3258 | 1 | 3.7 | 170 | 129 | +0.04 |
| MS3 | 43.9841 | 1 | 3.7 | 320 | 193 | +0.01 |
| 2KM6 | 89.1484 | 1 | 3.7 | 74 | 159 | +0.07 |
| ST4 | 59.9589 | 1 | 3.7 | 179 | 67 | +0.03 |
| 2MSKN6 | 89.6106 | 1 | 3.6 | 277 | 124 | +0.04 |
| 2NMK7 | 100.9046 | 1 | 3.6 | 199 | 88 | +0.02 |
| 5Mnu12 | 173.4331 | 1 | 3.6 | 226 | 428 | +0.03 |
| 3S2M10 | 147.9682 | 1 | 3.4 | 81 | 379 | +0.02 |
| MSNK8 | 117.5060 | 1 | 3.2 | 163 | 334 | +0.02 |
| 4M2SN10 | 147.5788 | 1 | 3.2 | 189 | 342 | +0.03 |
| 5M2NS12 | 171.8000 | 1 | 3.2 | 324 | 341 | +0.02 |
| MSKL8 | 118.5947 | 1 | 3.1 | 58 | 356 | +0.02 |
| 2SKN8 | 118.5219 | 2 | 3.1 | 241 | 320 | +0.02 |
| MST6 | 88.9430 | 1 | 3.1 | 105 | 86 | +0.01 |
| (SK)K5 | 75.1232 | 1 | 3.1 | 46 | 36 | +0.03 |
| NSO3 | 44.4967 | 2 | 3.0 | 71 | 134 | +0.02 |
| MA8 | 115.8953 | 1 | 3.0 | 227 | 304 | +0.01 |
| 2(MS)K6 | 87.8861 | 2 | 2.9 | 257 | 80 | +0.03 |
| K4 | 60.1643 | 1 | 2.9 | 168 | 57 | +0.04 |
| MSNK4 | 57.3417 | 2 | 2.8 | 208 | 43 | +0.02 |
| 5MK8 | 114.8384 | 1 | 2.8 | 98 | 262 | +0.02 |
| 2SMK8 | 119.0662 | 1 | 2.8 | 140 | 263 | +0.03 |
| 2MT6 | 87.9271 | 2 | 2.7 | 44 | 68 | −0.03 |
| 3MNKS8 | 115.4742 | 1 | 2.7 | 14 | 236 | +0.01 |
| 3M2SK8 | 116.8702 | 2 | 2.7 | 199 | 245 | +0.02 |
| 2M2NK9 | 129.8887 | 1 | 2.7 | 130 | 235 | +0.03 |
| 5MSK10 | 144.8384 | 1 | 2.6 | 100 | 224 | +0.02 |
| 2(NS)8 | 116.8795 | 1 | 2.6 | 169 | 215 | +0.01 |
| 3SM8 | 118.9841 | 1 | 2.6 | 168 | 210 | +0.01 |
| 2MS5 | 72.9682 | 2 | 2.4 | 127 | 23 | +0.00 |
| 3SM4 | 61.0159 | 1 | 2.4 | 13 | 28 | +0.02 |
| 2MST8 | 117.9271 | 2 | 2.3 | 66 | 177 | +0.01 |
| 2(MN)K6 | 84.7655 | 1 | 2.3 | 89 | 48 | +0.01 |
| 4MSNK10 | 144.2940 | 1 | 2.3 | 73 | 167 | +0.01 |
| 3NM4 | 56.3351 | 2 | 2.3 | 17 | 26 | +0.01 |
| 5MKS10 | 145.0027 | 1 | 2.2 | 60 | 165 | +0.01 |
| 2MS3 | 42.9682 | 2 | 2.2 | 95 | 69 | +0.00 |
| 2SO3 | 46.0570 | 1 | 2.1 | 203 | 64 | +0.01 |
| 3SMN10 | 147.4238 | 1 | 2.1 | 189 | 140 | +0.01 |
| 2(MK)8 | 118.1325 | 2 | 2.1 | 44 | 172 | +0.02 |
| 4MSN8 | 117.5788 | 2 | 2.0 | 189 | 139 | +0.01 |
| 3SN8 | 118.4397 | 2 | 2.0 | 254 | 127 | +0.01 |
| 5MSNK12 | 173.2781 | 1 | 2.0 | 13 | 128 | +0.01 |
| 2(SN)M10 | 145.8636 | 2 | 1.9 | 118 | 124 | +0.00 |
| 7MS12 | 172.8887 | 1 | 1.9 | 16 | 123 | +0.01 |
| 3(MN)12 | 172.2715 | 1 | 1.7 | 179 | 97 | +0.00 |
| 6MSK12 | 173.8225 | 1 | 1.6 | 46 | 85 | +0.01 |
| 4M2NKS12 | 172.8980 | 2 | 1.4 | 339 | 60 | +0.01 |
| 4MST12 | 175.8954 | 2 | 1.3 | 302 | 60 | +0.00 |
| M7 | 101.4444 | 2 | 1.3 | 133 | 12 | +0.00 |
| 2MNSK10 | 146.4901 | 1 | 1.3 | 354 | 50 | +0.00 |
| 2(MSN)12 | 174.8477 | 2 | 1.3 | 45 | 52 | +0.00 |
| 2SKM4 | 61.0980 | 2 | 1.2 | 352 | 8 | +0.01 |
| 4ML12 | 174.4490 | 2 | 1.2 | 72 | 44 | +0.00 |
| 5MT12 | 174.8795 | 2 | 0.9 | 208 | 29 | +0.00 |

## Lines fitted free

690 lines in the final fit. Those of 5 mm or more, with the multiples of τ, s, h, p and N′ at their frequency; the JSON has each.

| °/h | τ s h p N′ | A sum at the frequency | Pass | Amplitude | Ratio | Nearest catalog line in the fit | in nodal cycles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 41.9112 | 3 -3 2 0 0 | 2M2+O1−S2 | 4 | 21.8 | 10119 | NO3 | −213.7 |
| 130.8953 | 9 1 -2 0 0 | 3M2+S2+O1 | 4 | 13.7 | 7262 | 4MK9 | −37.2 |
| 17.0729 | 1 5 -4 0 0 | 2S2−M2−O1 | 4 | 13.4 | 642 | ups1 | +176.5 |
| 13.0093 | 1 -3 4 0 0 | M2+O1+2Sa−S2 | 4 | 13.4 | 642 | sigma1 | +37.2 |
| 42.4556 | 3 -2 2 -1 0 | 3M2+O1−S2−N2 | 4 | 13.2 | 3801 | NO3 | +33.0 |
| 27.4146 | 2 -3 2 -1 0 | 2M2+2O1−S2−N2 | 4 | 12.4 | 270 | eps2 | −4.2 |
| 29.0570 | 2 0 2 -2 0 | 4M2−S2−2N2 | 4 | 12.0 | 253 | MKS2 | −4.2 |
| 100.9775 | 7 -1 2 0 0 | 3M2+O1+2Sa | 4 | 11.3 | 7748 | 2NMK7 | +33.0 |
| 72.5378 | 5 0 2 -1 0 | 3M2+K2+O1−S2−N2 | 4 | 11.2 | 1807 | MNK5 | +33.0 |
| 27.9271 | 2 -2 1 0 0 | 2O1+Sa | 4 | 11.2 | 220 | 2N2 | +14.4 |
| 71.4490 | 5 -2 2 1 0 | 2M2+N2+K1−S2 | 4 | 11.0 | 1749 | MNO5 | +37.2 |
| 102.9271 | 7 3 -4 0 0 | M2+2S2+O1 | 4 | 11.0 | 7349 | MSKO7 | −37.2 |
| 15.5033 | 1 2 -2 -1 0 | S2+O1−N2 | 4 | 10.8 | 411 | theta1 | −4.2 |
| 159.8795 | 11 1 -2 0 0 | 4M2+S2+O1 | 4 | 10.5 | 4214 | 4MSK11 | −497.7 |
| 26.3258 | 2 -5 2 1 0 | N2+2O1−S2 | 4 | 10.3 | 183 | 2MN2S2 | −37.2 |
| 25.9364 | 2 -6 6 0 0 | 4M2−3S2 | 4 | 9.6 | 164 | 2MN2S2 | −213.7 |
| 40.8953 | 3 -5 4 0 0 | 3M2+O1−2S2 | 4 | 9.6 | 2017 | NO3 | −674.1 |
| 26.4808 | 2 -5 6 -1 0 |  | 4 | 9.4 | 158 | 2MN2S2 | +33.0 |
| 12.8448 | 1 -3 0 -1 2 | M2+O1−K2 | 4 | 9.4 | 314 | 2Q1 | −4.3 |
| 159.3351 | 11 0 -2 1 0 | 3M2+S2+N2+O1 | 4 | 9.1 | 3145 | 4MSK11 | −744.4 |
| 41.3669 | 3 -4 2 1 0 | M2+N2+O1−S2 | 4 | 8.9 | 1746 | NO3 | −460.4 |
| 130.3510 | 9 0 -2 1 0 | 2M2+S2+N2+O1 | 4 | 8.9 | 3061 | 3MNK9 | −37.2 |
| 13.4808 | 1 -2 2 1 0 | N2+K1−S2 | 4 | 8.8 | 278 | rho1 | +4.2 |
| 147.4967 | 10 5 -4 -1 0 | 4M2+2S2−N2 | 4 | 8.6 | 2898 | 2SMKN10 | −4.2 |
| 28.0411 | 2 -2 4 -2 0 |  | 4 | 8.5 | 128 | mu2 | +33.0 |
| 102.4649 | 7 2 -2 1 0 | M2+S2+N2+K1 | 4 | 8.3 | 4136 | 3MK7 | +213.7 |
| 176.4808 | 12 5 -4 -1 0 | 5M2+2S2−N2 | 4 | 8.2 | 2630 | 4MSK12 | +209.5 |
| 41.8384 | 3 -3 0 2 0 | 2N2−K1 | 4 | 8.1 | 1428 | NO3 | −246.7 |
| 28.0093 | 2 -2 3 0 0 | 2M2+Sa−S2 | 4 | 8.0 | 114 | mu2 | +18.6 |
| 160.8953 | 11 3 -4 0 0 | 3M2+2S2+O1 | 4 | 8.0 | 2397 | 4MSK11 | −37.2 |
| 100.4331 | 7 -2 2 1 0 | 3M2+N2+K1−S2 | 4 | 8.0 | 3859 | 2MNO7 | +37.2 |
| 129.8795 | 9 -1 0 0 0 | 4M2+O1 | 4 | 8.0 | 2467 | 2M2NK9 | −4.2 |
| 131.9112 | 9 3 -4 0 0 | 2M2+2S2+O1 | 4 | 7.7 | 2318 | 3MSK9 | −37.2 |
| 42.4649 | 3 -2 2 1 0 | N2+O1+2Sa | 4 | 7.6 | 1271 | NO3 | +37.2 |
| 43.3987 | 3 0 -2 1 0 | S2+N2−K1 | 4 | 7.5 | 1231 | M3 | −35.1 |
| 25.8543 | 2 -6 4 0 0 | 2M2+2O1−2S2 | 4 | 7.5 | 99 | 2MN2S2 | −250.9 |
| 28.5539 | 2 -1 3 0 -2 | 3M2+Sa−S2−N2 | 4 | 7.5 | 98 | nu2 | +18.7 |
| 88.0093 | 6 2 -1 0 0 | 2M2+K2−Sa | 4 | 7.5 | 902 | 2MS6 | +18.6 |
| 104.0252 | 7 5 -4 0 0 | M2+2S2+K1 | 4 | 7.4 | 3194 | MSKO7 | +460.4 |
| 84.3761 | 6 -5 4 1 0 | 4M2+N2−2S2 | 4 | 7.4 | 867 | 2(MN)K6 | −176.5 |
| 41.4397 | 3 -4 4 -1 0 | 4M2+O1−2S2−N2 | 4 | 7.2 | 1143 | NO3 | −427.4 |
| 16.6013 | 1 4 -2 -1 0 | S2+K1−N2 | 4 | 7.0 | 172 | ups1 | −37.2 |
| 59.5378 | 4 3 -2 1 0 | S2+N2+K2−M2 | 4 | 6.9 | 506 | SL4 | +4.2 |
| 26.3987 | 2 -5 4 -1 0 | 3M2+2O1−2S2−N2 | 4 | 6.9 | 84 | 2MN2S2 | −4.2 |
| 11.9110 | 1 -5 4 -1 2 | 2M2+O1−2S2 | 4 | 6.7 | 162 | ALP1 | −213.8 |
| 70.9775 | 5 -3 4 0 0 | 3M2+K2+O1−2S2 | 4 | 6.6 | 632 | MNO5 | −176.5 |
| 13.5537 | 1 -2 4 -1 0 | 2M2+K2+O1−2S2−N2 | 4 | 6.5 | 150 | rho1 | +37.2 |
| 41.9934 | 3 -3 4 0 0 | 2M2+O1+2Sa−S2 | 4 | 6.4 | 901 | NO3 | −176.5 |
| 70.8953 | 5 -3 2 0 0 | 3M2+O1−S2 | 4 | 6.4 | 586 | MNO5 | −213.7 |
| 131.4490 | 9 2 -2 1 0 | 2M2+S2+N2+K1 | 4 | 6.4 | 1577 | 4MK9 | +213.7 |
| 160.4329 | 11 2 -2 0 2 | 3M2+S2+N2+K1 | 4 | 6.3 | 1518 | 4MSK11 | −246.8 |
| 55.8543 | 4 -4 2 0 0 | 2M2+2O1−S2 | 4 | 6.1 | 417 | 4MS4 | −37.2 |
| 129.4172 | 9 -2 2 1 0 | 3M2+N2+O1+2Sa | 4 | 6.1 | 1423 | 3MNO9 | +37.2 |
| 127.6560 | 9 -5 -1 2 2 |  | 4 | 6.1 | 1424 | 3MNO9 | −761.0 |
| 114.4490 | 8 -3 4 -1 0 |  | 4 | 6.0 | 1406 | 4MNS8 | +33.0 |
| 103.0914 | 7 3 0 0 0 | 2M2+K2+K1 | 4 | 6.0 | 2189 | MSKO7 | +37.2 |
| 71.4397 | 5 -2 2 -1 0 | 4M2+O1−S2−N2 | 4 | 6.0 | 514 | MNO5 | +33.0 |
| 101.5219 | 7 0 2 -1 0 | 4M2+O1+2Sa−N2 | 4 | 5.9 | 2081 | 2MNK7 | +33.0 |
| 43.5537 | 3 0 2 -1 0 | 2M2+O1+2Sa−N2 | 4 | 5.7 | 714 | NK3 | +33.0 |
| 29.0334 | 2 1 -12 -1 -1 | 2N2+Sa−2O1 | 4 | 5.7 | 57 | MB2 | +3.8 |
| 71.5219 | 5 -2 4 -1 0 |  | 4 | 5.7 | 464 | MNO5 | +70.2 |
| 73.4808 | 5 2 -2 1 0 | S2+N2+K1 | 4 | 5.7 | 460 | NSK5 | +4.2 |
| 129.9616 | 9 -1 2 0 0 | 4M2+O1+2Sa | 4 | 5.6 | 1239 | 2M2NK9 | +33.0 |
| 86.9934 | 6 0 1 0 0 | 3M2+Sa | 4 | 5.6 | 500 | 3MKS6 | −18.6 |
| 28.8611 | 2 0 -3 1 -2 | S2+O1−K1−Sa | 4 | 5.5 | 54 | OP2 | −18.5 |
| 133.0093 | 9 5 -4 0 0 | 2M2+2S2+K1 | 4 | 5.5 | 1160 | 3MSK9 | +460.4 |
| 30.9746 | 2 4 -5 -1 2 | 2S2−M2−Sa | 4 | 5.4 | 52 | 2SM2 | −18.7 |
| 99.8066 | 7 -3 0 2 0 | M2+2N2+O1 | 4 | 5.4 | 1785 | 2MNO7 | −246.7 |
| 161.9934 | 11 5 -4 0 0 | 3M2+2S2+K1 | 4 | 5.4 | 1121 | 4MSK11 | +460.4 |
| 57.4647 | 4 -1 1 0 2 | M2+N2+Sa | 4 | 5.3 | 312 | 2MLS4 | −14.5 |
| 13.8609 | 1 -1 -2 0 0 | O1−2Sa | 4 | 5.3 | 100 | O1 | −37.2 |
| 158.3192 | 11 -2 0 1 0 | 4M2+N2+O1 | 4 | 5.3 | 1072 | 4MSK11 | −1204.8 |
| 70.8225 | 5 -3 0 2 0 | 2N2+O1 | 4 | 5.3 | 397 | MNO5 | −246.7 |
| 72.4556 | 5 0 0 -1 0 | 3M2+O1−N2 | 4 | 5.2 | 393 | M5 | −2.1 |
| 55.3920 | 4 -5 4 1 0 | 3M2+N2−2S2 | 4 | 5.2 | 295 | 4MS4 | −246.7 |
| 73.0916 | 5 1 2 1 -2 | M2+2K2+O1−S2 | 4 | 5.2 | 385 | 2MK5 | +37.3 |
| 173.8318 | 12 0 -2 2 0 | 3M2+S2+2N2 | 4 | 5.1 | 1026 | 6MSK12 | +4.2 |
| 30.1230 | 2 2 1 -1 2 | K2+Sa | 4 | 5.0 | 45 | K2 | +18.5 |
| 70.3510 | 5 -4 2 1 0 | 2M2+N2+O1−S2 | 4 | 5.0 | 364 | MNO5 | −460.4 |
| 86.3669 | 6 -1 -1 1 0 | 2M2+N2−Sa | 4 | 5.0 | 406 | 2MN6 | −18.6 |

What the free lines do to the RMS on the years after: the final fit without those under an amplitude, less the final fit.

| Without the free lines | Lines | Change on the years after |
| --- | --- | --- |
| under 1 mm | 175 | +0.09 |
| under 2 mm | 420 | +0.86 |
| under 5 mm | 610 | +3.86 |
| all of them | 690 | +15.25 |

## Names of one frequency

Each line of the catalog fit that shares its frequency with another catalog name of another nodal correction, fitted under each name and under all of them. The residual sum of squares over the fitted years and the RMS on the years after are differences from that fit's.

| °/h | Name | Amplitude | Fitted years, RSS | Years after, RMS | Least residual |
| --- | --- | --- | --- | --- | --- |
| 0.0411 | Sa | 100.7 | 0.000% | 0.00 | yes |
| 0.0411 | SA_KV | 100.7 | +0.003% | +0.00 |  |
| 1.0980 | Mf | 24.1 | 0.000% | 0.00 |  |
| 1.0980 | KOo | 24.9 | −0.003% | +0.00 |  |
| 1.0980 | MKo | 25.4 | −0.007% | +0.00 | yes |
| 12.8543 | 2Q1 | 7.2 | 0.000% | 0.00 | yes |
| 12.8543 | NJ1 | 7.2 | +0.000% | −0.00 |  |
| 13.3987 | Q1 | 63.6 | 0.000% | 0.00 | yes |
| 13.3987 | NK1 | 64.0 | +0.058% | +0.04 |  |
| 13.3987 | Q1 and NK1 (condition 488) |  | −0.004% | −0.01 |  |
| 13.4715 | rho1 | 15.8 | 0.000% | 0.00 | yes |
| 13.4715 | nuK1 | 15.9 | +0.005% | +0.01 |  |
| 13.4715 | rho1 and nuK1 (condition 488) |  | −0.000% | −0.00 |  |
| 13.9430 | O1 | 377.7 | 0.000% | 0.00 | yes |
| 13.9430 | MK1 | 380.2 | +2.130% | +3.18 |  |
| 13.9430 | O1 and MK1 (condition 488) |  | −0.211% | −0.05 |  |
| 14.0252 | tau1 | 75.8 | 0.000% | 0.00 | yes |
| 14.0252 | MP1 | 75.6 | +0.191% | +0.27 |  |
| 14.0252 | tau1 and MP1 (condition 217) |  | −0.006% | −0.00 |  |
| 14.4967 | NO1 | 42.7 | 0.000% | 0.00 | yes |
| 14.4967 | M1 | 29.6 | +0.001% | −0.01 |  |
| 14.4967 | M1A | 42.4 | +0.087% | +0.11 |  |
| 14.5695 | chi1 | 9.6 | 0.000% | 0.00 | yes |
| 14.5695 | LP1 | 8.8 | +0.021% | +0.04 |  |
| 14.5695 | chi1 and LP1 (condition 34) |  | −0.001% | +0.00 |  |
| 14.9179 | pi1 | 11.5 | 0.000% | 0.00 | yes |
| 14.9179 | TK1 | 11.2 | +0.006% | +0.01 |  |
| 14.9179 | pi1 and TK1 (condition 215) |  | −0.001% | −0.01 |  |
| 14.9589 | P1 | 174.0 | 0.000% | 0.00 | yes |
| 14.9589 | SK1 | 169.6 | +1.289% | +1.26 |  |
| 14.9589 | P1 and SK1 (condition 215) |  | −0.126% | −0.20 |  |
| 15.0000 | S1 | 5.2 | 0.000% | 0.00 |  |
| 15.0000 | S1_KV | 5.2 | −0.000% | +0.00 | yes |
| 15.0411 | K1 | 680.4 | 0.000% | 0.00 | yes |
| 15.0411 | MO1 | 678.1 | +1.481% | +0.80 |  |
| 15.0411 | SP1 | 679.9 | +13.085% | +16.22 |  |
| 15.1232 | phi1 | 3.5 | 0.000% | 0.00 | yes |
| 15.1232 | KP1 | 3.0 | +0.004% | +0.00 |  |
| 15.1232 | phi1 and KP1 (condition 390) |  | −0.024% | +0.01 |  |
| 15.5126 | theta1 | 11.1 | 0.000% | 0.00 |  |
| 15.5126 | lambdaO1 | 11.2 | −0.000% | −0.00 | yes |
| 15.5854 | J1 | 25.3 | 0.000% | 0.00 | yes |
| 15.5854 | MQ1 | 25.5 | +0.001% | +0.01 |  |
| 27.4238 | eps2 | 63.4 | 0.000% | 0.00 | yes |
| 27.4238 | MNS2 | 63.3 | +0.004% | +0.03 |  |
| 27.9682 | mu2 | 220.3 | 0.000% | 0.00 |  |
| 27.9682 | 2MS2 | 219.9 | −0.001% | −0.16 | yes |
| 28.4397 | N2 | 604.6 | 0.000% | 0.00 | yes |
| 28.4397 | KQ2 | 562.9 | +23.888% | +27.38 |  |
| 28.4397 | N2 and KQ2 (condition 72) |  | −0.104% | +0.39 |  |
| 28.9841 | M2 | 3534.4 | 0.000% | 0.00 | yes |
| 28.9841 | KO2 | 3285.6 | +843.685% | +402.07 |  |
| 28.9841 | M2 and KO2 (condition 71) |  | −1.949% | +11.42 |  |
| 29.0662 | MKS2 | 20.9 | 0.000% | 0.00 | yes |
| 29.0662 | delta2 | 19.9 | +0.092% | +0.16 |  |
| 29.0662 | MKS2 and delta2 (condition 45) |  | −0.040% | +0.01 |  |
| 29.5285 | L2 | 215.7 | 0.000% | 0.00 | yes |
| 29.5285 | 2MN2 | 214.5 | +0.121% | +0.17 |  |
| 29.5285 | L2 and 2MN2 (condition 907) |  | −0.025% | −0.03 |  |
| 30.0000 | S2 | 992.2 | 0.000% | 0.00 | yes |
| 30.0000 | KP2 | 974.9 | +20.512% | +16.18 |  |
| 30.0000 | S2 and KP2 (condition 215) |  | −0.180% | −0.30 |  |
| 30.6265 | eta2 | 4.9 | 0.000% | 0.00 |  |
| 30.6265 | KJ2 | 6.0 | −0.020% | −0.07 | yes |
| 30.6265 | eta2 and KJ2 (condition 36) |  | −0.034% | −0.12 |  |
| 42.9271 | MO3 | 100.9 | 0.000% | 0.00 |  |
| 42.9271 | 2MK3 | 101.8 | −0.037% | −0.25 | yes |
| 42.9271 | MO3 and 2MK3 (condition 481) |  | −0.059% | −0.19 |  |
| 43.9430 | SO3 | 51.5 | 0.000% | 0.00 | yes |
| 43.9430 | MP3 | 52.0 | +0.058% | +0.09 |  |
| 43.9430 | SO3 and MP3 (condition 79) |  | −0.033% | −0.06 |  |
| 73.0093 | 2MK5 | 61.8 | 0.000% | 0.00 | yes |
| 73.0093 | 3MO5 | 61.7 | +0.014% | +0.03 |  |
| 28.9430 | MA2 | 43.3 | 0.000% | 0.00 |  |
| 28.9430 | M(SK)2 | 41.1 | +0.091% | −0.11 |  |
| 28.9430 | MPS2 | 43.3 | −0.000% | +0.00 |  |
| 28.9430 | alpha2 | 43.3 | −0.000% | −0.00 | yes |
| 29.0252 | MB2 | 16.6 | 0.000% | 0.00 | yes |
| 29.0252 | MSP2 | 16.6 | +0.000% | −0.00 |  |
| 29.0252 | M(KS)2 | 14.1 | +0.085% | +0.19 |  |
| 44.9589 | T3 | 9.7 | 0.000% | 0.00 | yes |
| 44.9589 | SP3 | 9.7 | +0.000% | +0.00 |  |
| 71.9112 | 2MO5 | 34.5 | 0.000% | 0.00 | yes |
| 71.9112 | 3MK5 | 34.5 | +0.021% | +0.03 |  |
| 71.9112 | 2MO5 and 3MK5 (condition 473) |  | −0.012% | −0.02 |  |
| 27.8861 | 2MK2 | 67.4 | 0.000% | 0.00 | yes |
| 27.8861 | NLK2 | 66.4 | +0.099% | +0.15 |  |
| 27.8861 | O2 | 64.2 | +0.088% | +0.10 |  |
| 27.8861 | 2MK2 and NLK2 and O2 (condition 492) |  | −0.005% | −0.00 |  |
| 26.9523 | MLN2S2 | 45.4 | 0.000% | 0.00 |  |
| 26.9523 | 3MS2 | 45.7 | −0.007% | +0.03 | yes |
| 26.9523 | 3M2S2 | 45.4 | −0.004% | −0.01 |  |
| 88.5126 | MSL6 | 35.3 | 0.000% | 0.00 | yes |
| 88.5126 | 3MSN6 | 35.0 | +0.008% | +0.01 |  |
| 85.9364 | 2MLNS6 | 33.3 | 0.000% | 0.00 |  |
| 85.9364 | 4MS6 | 33.4 | −0.003% | −0.00 | yes |
| 86.4808 | 3MLS6 | 30.9 | 0.000% | 0.00 |  |
| 86.4808 | 2Mnu6 | 31.1 | −0.000% | −0.01 | yes |
| 86.4808 | 2MNO6 | 31.1 | +0.018% | +0.00 |  |
| 72.9271 | 2MP5 | 33.0 | 0.000% | 0.00 |  |
| 72.9271 | MSO5 | 33.1 | −0.032% | −0.03 | yes |
| 72.9271 | 2MP5 and MSO5 (condition 78) |  | −0.044% | −0.03 |  |
| 27.4967 | 2ML2S2 | 30.2 | 0.000% | 0.00 |  |
| 27.4967 | MnuS2 | 30.4 | −0.006% | −0.01 | yes |
| 57.4967 | 2MLS4 | 29.6 | 0.000% | 0.00 |  |
| 57.4967 | Mnu4 | 29.7 | −0.002% | −0.00 | yes |
| 58.5126 | ML4 | 29.5 | 0.000% | 0.00 | yes |
| 58.5126 | 3MN4 | 29.2 | +0.002% | +0.02 |  |
| 85.3920 | 2NMLS6 | 25.7 | 0.000% | 0.00 |  |
| 85.3920 | 3MNS6 | 25.7 | −0.002% | +0.00 | yes |
| 87.4967 | 2ML6 | 24.8 | 0.000% | 0.00 | yes |
| 87.4967 | 4MN6 | 24.5 | +0.001% | +0.00 |  |
| 27.3417 | OQ2 | 23.9 | 0.000% | 0.00 | yes |
| 27.3417 | MNK2 | 24.9 | +0.005% | −0.01 |  |
| 27.3417 | OQ2 and MNK2 (condition 198) |  | −0.003% | −0.01 |  |
| 59.5285 | SL4 | 20.9 | 0.000% | 0.00 |  |
| 59.5285 | 2MSN4 | 22.3 | −0.062% | −0.13 | yes |
| 59.5285 | SL4 and 2MSN4 (condition 50) |  | −0.065% | −0.13 |  |
| 115.4649 | 4MLS8 | 14.1 | 0.000% | 0.00 |  |
| 115.4649 | 3Mnu8 | 14.2 | −0.000% | +0.00 | yes |
| 28.9020 | OP2 | 15.0 | 0.000% | 0.00 |  |
| 28.9020 | MSK2 | 15.2 | −0.017% | −0.03 | yes |
| 28.9020 | OP2 and MSK2 (condition 725) |  | −0.075% | −0.09 |  |
| 101.4490 | 2MNK7 | 11.9 | 0.000% | 0.00 | yes |
| 101.4490 | MNKO7 | 10.6 | +0.017% | +0.01 |  |
| 101.4490 | 2MNK7 and MNKO7 (condition 57) |  | −0.002% | −0.00 |  |
| 56.8702 | 3MK4 | 12.2 | 0.000% | 0.00 | yes |
| 56.8702 | MNLK4 | 12.0 | +0.003% | +0.00 |  |
| 56.8702 | 3MK4 and MNLK4 (condition 246) |  | −0.000% | +0.00 |  |
| 55.9364 | 4MS4 | 8.5 | 0.000% | 0.00 |  |
| 55.9364 | 4M2S4 | 8.4 | −0.001% | −0.01 | yes |
| 55.9364 | 4MS4 and 4M2S4 (condition 181) |  | −0.001% | −0.00 |  |
| 88.5947 | 3MKN6 | 5.4 | 0.000% | 0.00 |  |
| 88.5947 | MKL6 | 5.2 | −0.001% | +0.00 | yes |
| 88.5947 | 3MKN6 and MKL6 (condition 42) |  | −0.001% | −0.00 |  |

## NOAA's constants

NOAA publishes 120 constituents for the station, 120 of them under names the catalog has. A line of NOAA's and one of the fit's are counted as one where they share a frequency. The fit compared is that of catalog lines.

- **In both.** 115.
- **NOAA's that the fit lacks.** 5.
- **The fit's that NOAA lacks.** 161.

| Constants | Lines | Fitted years, RMS (mm) | Years after, RMS (mm) | High and low water height (mm) | time (min) |
| --- | --- | --- | --- | --- | --- |
| NOAA's, as published | 120 | 160.4 | 179.3 | 255.5 | 8.2 |
| The standard fit | 77 | 194.8 | 209.3 | 278.0 | 10.5 |
| Catalog lines named from peaks | 276 | 113.1 | 129.6 | 207.5 | 5.9 |
| With the lines fitted free | 970 | 93.5 | 114.3 | 193.9 | 4.7 |

| NOAA's, not in the fit | NOAA's amplitude | Why |
| --- | --- | --- |
| M2(KS)2 | 7.0 | no peak over the bar |
| 2MS2K2 | 5.0 | no peak over the bar |
| MKL2S2 | 3.0 | no peak over the bar |
| 2KM(SN)2 | 2.0 | no peak over the bar |
| 2SN(MK)2 | 1.0 | no peak over the bar |

| In the fit, not NOAA's | Fitted amplitude |
| --- | --- |
| 2MK2 | 67.4 |
| NKM2 | 52.4 |
| MA2 | 43.3 |
| M1B | 30.5 |
| 2MP3 | 27.3 |
| NK3 | 24.7 |
| 3M(SK)2 | 22.9 |
| 3MK7 | 19.0 |
| 2MNS4 | 18.3 |
| 4MK7 | 18.2 |
| 2MRS4 | 17.8 |
| 2MN2S2 | 17.3 |
| MT4 | 17.0 |
| MB2 | 16.6 |
| gamma2 | 16.5 |
| 2MSK4 | 16.0 |
| BET1 | 14.1 |
| K3 | 13.6 |
| 4MNS8 | 13.5 |
| Mfm | 13.5 |
| SK4 | 13.3 |
| MR4 | 12.9 |
| 5MS8 | 12.5 |
| MNSO7 | 12.2 |
| 3MK4 | 12.2 |
| 2NK2S2 | 12.0 |
| 2MNK7 | 11.9 |
| 3MSK10 | 11.4 |
| 3MKS6 | 10.7 |
| 3MSK6 | 10.6 |
| MA4 | 10.3 |
| 3L2 | 10.2 |
| ALP1 | 9.9 |
| MNKS4 | 9.8 |
| MSm | 9.8 |
| 3MnuS6 | 9.7 |
| T3 | 9.7 |
| 3N2 | 9.2 |
| NSK6 | 9.2 |
| 2NMKS6 | 9.1 |
| NA2 | 9.1 |
| MSP5 | 9.0 |
| 2SN6 | 9.0 |
| 4MSK12 | 8.9 |
| MA6 | 8.8 |
| 4MS4 | 8.5 |
| 2MnuS4 | 8.5 |
| 2SML8 | 8.3 |
| 2(MN)S6 | 8.2 |
| 2(MS)N6 | 8.1 |
| 3MQ5 | 8.1 |
| MNK2S2 | 8.0 |
| 5MN12 | 7.8 |
| NSO5 | 7.8 |
| 4MK6 | 7.8 |
| 4MK10 | 7.6 |
| 3MNO9 | 7.6 |
| MKN6 | 7.5 |
| MSqm | 7.3 |
| M12 | 7.3 |
| 2MQ3 | 7.3 |
| 5MNS10 | 7.2 |
| 2MKS4 | 7.2 |
| 3M2N10 | 7.2 |
| NSK5 | 7.2 |
| 2SNM4 | 7.1 |
| 5M2S6 | 6.9 |
| 2MNK8 | 6.9 |
| 2MNK4 | 6.9 |
| 3NKS6 | 6.8 |
| 4Mnu10 | 6.5 |
| 3S2M2 | 6.5 |
| 3MNK6 | 6.3 |
| 4MSK8 | 6.1 |
| MKnu6 | 5.9 |
| KN4 | 5.9 |
| 3MNK10 | 5.8 |
| 3M2SN12 | 5.7 |
| M1C | 5.6 |
| 3M2NS8 | 5.6 |
| 4MKS8 | 5.5 |
| 3MKN6 | 5.4 |
| xi2 | 5.1 |
| 2MNKS6 | 5.1 |
| 3MNKS12 | 5.1 |
| 2SK2 | 5.0 |
| MSnu2 | 4.8 |
| 6MNS12 | 4.8 |
| 2SK5 | 4.7 |
| 3MS5 | 4.6 |
| 3M2SK12 | 4.6 |
| 2SNM8 | 4.5 |
| 3(MS)12 | 4.4 |
| 4M2N12 | 4.4 |
| 2NK5 | 4.4 |
| 5MK12 | 4.3 |
| 6MS10 | 4.3 |
| 4MNK12 | 4.3 |
| 2SMK4 | 4.2 |
| 2SK2M2 | 4.1 |
| 5MKS6 | 4.0 |
| 2(MS)N10 | 4.0 |
| N6 | 4.0 |
| 2(MS)K10 | 4.0 |
| 2NKM3 | 3.9 |
| 3MSNK8 | 3.7 |
| 2MSNK6 | 3.7 |
| MS3 | 3.7 |
| 2KM6 | 3.7 |
| ST4 | 3.7 |
| 2MSKN6 | 3.6 |
| 5Mnu12 | 3.6 |
| S3 | 3.5 |
| 3S2M10 | 3.4 |
| MSNK8 | 3.2 |
| 4M2SN10 | 3.2 |
| 5M2NS12 | 3.2 |
| MSKL8 | 3.1 |
| 2SKN8 | 3.1 |
| MST6 | 3.1 |
| (SK)K5 | 3.1 |
| NSO3 | 3.0 |
| MA8 | 3.0 |
| 2(MS)K6 | 2.9 |
| K4 | 2.9 |
| MSNK4 | 2.8 |
| 5MK8 | 2.8 |
| 2SMK8 | 2.8 |
| 2MT6 | 2.7 |
| 3MNKS8 | 2.7 |
| 3M2SK8 | 2.7 |
| ups1 | 2.6 |
| 5MSK10 | 2.6 |
| 2(NS)8 | 2.6 |
| 3SM8 | 2.6 |
| 2MS5 | 2.4 |
| 3SM4 | 2.4 |
| 2MST8 | 2.3 |
| 2(MN)K6 | 2.3 |
| 4MSNK10 | 2.3 |
| 3NM4 | 2.3 |
| 5MKS10 | 2.2 |
| 2MS3 | 2.2 |
| 2SO3 | 2.1 |
| 3SMN10 | 2.1 |
| 2(MK)8 | 2.1 |
| 4MSN8 | 2.0 |
| 3SN8 | 2.0 |
| 5MSNK12 | 2.0 |
| 2(SN)M10 | 1.9 |
| 7MS12 | 1.9 |
| 3(MN)12 | 1.7 |
| 6MSK12 | 1.6 |
| 4M2NKS12 | 1.4 |
| 4MST12 | 1.3 |
| M7 | 1.3 |
| 2MNSK10 | 1.3 |
| 2(MSN)12 | 1.3 |
| 2SKM4 | 1.2 |
| 4ML12 | 1.2 |
| 5MT12 | 0.9 |

## Every catalog line in one pass

The same years fitted once with every line of the catalog the record separates, under the naming rules of the [comparison](../fit-comparison.md), at two cuts of the ratio, beside the fit of catalog lines named from peaks.

| Fit | Lines | Fitted years, RMS (mm) | Years after, RMS (mm) | High and low water height (mm) | time (min) | Lines the peak-by-peak fit lacks | Lines it has that this lacks |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Peak by peak, catalog lines | 276 | 113.1 | 129.6 | 207.5 | 5.9 |  |  |
| Every catalog line, ratio 2.0 | 303 | 114.1 | 131.1 | 207.0 | 5.9 | 44 | 17 |
| Every catalog line, ratio 7.7 | 291 | 114.1 | 131.1 | 207.2 | 5.9 | 35 | 20 |

- **Ratio 2.0.** Only in the one-pass fit: M1, 2MN2, 3M2S2, 3MSN6, 4MS6, 2Mnu6, Mnu4, 3MN4, MnuS2, 4MN6, 3MNS6, 2MSN4, 3Mnu8, M2(KS)2, 2MS2K2, MKL2S2, Snu2, 2SM, MS1, OQ2_KV, NB2, 3(SM)N2, 5MSN10, MA12, Sta, SN, M5, SNK2, 2SN2, SKN2, MTN6, 2MKN4, 3MT8, S8, 2KN2S2, 3MTN6, 2MSTN6, 2SMKN10, 2(MN)KS8, 3M2NKS10, 6MN10, 5MSN14, 5MNK14, 6MS14. Only in the peak-by-peak fit: NO1, L2, MLN2S2, MSL6, 2MLNS6, 3MLS6, 2ML2S2, M1B, 2MLS4, ML4, 2NMLS6, 2ML6, SL4, 4MLS8, 2NK2S2, MNK2S2, 3NKS6.
- **Ratio 7.7.** Only in the one-pass fit: M1, 2MN2, 3M2S2, 3MSN6, 4MS6, 2Mnu6, Mnu4, 3MN4, MnuS2, 4MN6, 3MNS6, 2MSN4, 3Mnu8, M2(KS)2, MKL2S2, OQ2_KV, NB2, 3(SM)N2, 5MSN10, MA12, SN, M5, SNK2, 2SN2, SKN2, MTN6, 2MKN4, 3MT8, 2SMKN10, 2(MN)KS8, 3M2NKS10, 6MN10, 5MSN14, 5MNK14, 6MS14. Only in the peak-by-peak fit: MSm, NO1, L2, MSqm, MLN2S2, MSL6, 2MLNS6, 3MLS6, 2ML2S2, M1B, 2MLS4, ML4, 2NMLS6, 2ML6, SL4, 4MLS8, 2NK2S2, 2NMKS6, MNK2S2, 3NKS6.

## Time

On one core, with the station's normal equations for the catalog already accumulated: 389 s to set the bar on 300 series of white noise, which is the same for every station with a window of this length; 9 s for the catalog's passes; 12 s for the name trials; 17 s for each added line's own effect; 3 s for the two one-pass fits; 654 s for the passes that fit free lines, each of which accumulates the equations again with the new columns.
