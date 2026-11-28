# Choosing a fit's constituents: results

Written by `scripts/fit-rules.ts`. 56 gauges, of which 18 gain 1 mm or more from the 59 compounds in the [residual spectra](residual-spectra.md); the rest don't or have no 19-year fit there. Engine @slackwater/engine@1.0.0-beta.16, schureman nodal corrections. The fits, windows' two-thirds rule and scores are those of the [fit rules](fit-rules.md#method).

## Arms

- **79.** The candidates as the fit has them: the baseline every difference is from.
- **0.9 of the separation.** The Rayleigh test asks for 0.9 of a cycle over the window, not a whole one.
- **Named.** The naming rules: M1 for NO1; 2MN2 for L2, with NKM2 from 5 years; 2MK2 beside 2N2 from 5 years; under 5 years L2 and 2N2 held at what M2 and N2 imply, with 2MN2 and 2MK2 fitted to the rest; a compound with L2 as a parent under the catalog's name without it.
- **138.** The 59 compounds after the 79.
- **Catalog.** Every line of the engine's catalog the window separates, under the naming rules, with no cut or a ratio of 2, 7.7 or 12. The Rayleigh test takes them in the order of the candidates, the 59, the other lines that aren't compounds, then the other compounds, those of the fewest waves first.
- **Steady.** The catalog at 7.7 without the lines whose phase, over fits of each year of the window, has a circular standard deviation over 45°. Windows of 5 years or more.
- **Triggered.** The named 79 are fitted without the window's last year; where that year's residual has 9.2 mm or more of line energy in the third-diurnal and higher species, the cut the residual spectra set on these gauges, the window gets the catalog at 7.7, and otherwise the named 79. Windows of 2 years or more.

## 0.5 years

1043 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 1043 | 42 | −9.77 | −6.88 | −49.2 to −1.0 | 18 | 0 | −9.81 | −7.92 | −56.7 to +0.4 | 32 | 0 | −8.50 | −0.58 | −3.61 | −1.62 |
| 79 named | 1043 | 36 | −4.69 | −4.08 | −9.3 to −0.1 | 17 | 0 | −1.24 | −1.16 | −3.4 to −0.0 | 26 | 0 | −3.40 | −0.01 | −0.14 | −0.46 |
| 138 | 1043 | 66 | −4.13 | −1.92 | −17.8 to +1.7 | 13 | 2 | +0.28 | +0.18 | −0.0 to +1.2 | 0 | 6 | +0.22 | −2.85 | −0.88 | −0.09 |
| 138 named | 1043 | 67 | −9.38 | −7.92 | −28.0 to −1.0 | 18 | 0 | −0.98 | −1.15 | −2.9 to +1.0 | 23 | 2 | −3.32 | −3.03 | −1.10 | −0.58 |
| catalog, no cut | 1043 | 207 | −6.86 | −5.21 | −20.1 to −0.4 | 17 | 0 | +1.16 | +0.73 | −1.6 to +14.3 | 14 | 20 | −2.56 | −2.14 | +8.33 | +0.05 |
| catalog, 2 | 1043 | 97 | −7.26 | −5.78 | −20.3 to −0.7 | 18 | 0 | +0.92 | +0.38 | −1.8 to +14.3 | 16 | 18 | −2.83 | −2.20 | +4.32 | −0.07 |
| catalog, 7.7 | 1043 | 55 | −7.75 | −6.25 | −19.8 to −0.9 | 18 | 0 | +0.59 | −0.30 | −1.9 to +14.3 | 17 | 12 | −3.21 | −2.22 | −0.13 | −0.26 |
| catalog, 12 | 1043 | 44 | −7.71 | −6.12 | −19.9 to −1.0 | 18 | 0 | +0.57 | −0.34 | −1.9 to +14.4 | 17 | 12 | −3.24 | −2.12 | −1.20 | −0.27 |
| catalog, 7.7, 0.9 of the separation | 1043 | 75 | −17.32 | −12.66 | −76.9 to −2.1 | 18 | 0 | −10.61 | −8.81 | −58.1 to +1.4 | 32 | 2 | −11.59 | −1.99 | −0.78 | −1.72 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | −9.72 | −9.26 | −9.86 | −9.83 | −10.15 | 48% | 4.04 |
| 79 named | −4.54 | −6.40 | −5.31 | −3.45 | −3.74 | 37% | 11.24 |
| 138 | −4.36 | −3.72 | −3.70 | −4.56 | −4.32 | 29% | 11.36 |
| 138 named | −9.37 | −11.00 | −9.69 | −8.31 | −8.51 | 28% | 11.17 |
| catalog, no cut | −8.23 | −6.36 | −4.67 | −6.88 | −8.13 | 57% | 11.33 |
| catalog, 2 | −8.57 | −6.73 | −5.10 | −7.28 | −8.59 | 15% | 11.34 |
| catalog, 7.7 | −8.82 | −7.12 | −5.76 | −7.83 | −9.19 | 14% | 11.44 |
| catalog, 12 | −8.63 | −7.19 | −5.94 | −7.78 | −9.03 | 17% | 11.37 |
| catalog, 7.7, 0.9 of the separation | −18.00 | −13.61 | −14.81 | −20.14 | −20.07 | 17% | 4.11 |

15645 decoys fitted beside every catalog line: 49% have a ratio of 2 or more, 14% of 7.7 or more and 8% of 12 or more.

## 1 year

791 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 791 | 62 | −2.41 | −2.42 | −5.1 to −0.2 | 17 | 0 | −1.19 | −1.14 | −3.9 to +0.1 | 29 | 0 | −3.59 | −0.04 | +1.74 | −0.34 |
| 79 named | 791 | 55 | −5.49 | −4.77 | −14.2 to +0.2 | 15 | 0 | −0.05 | +0.05 | −1.6 to +1.4 | 3 | 1 | −3.18 | −0.01 | −1.33 | −0.16 |
| 138 | 791 | 104 | −9.62 | −7.65 | −40.8 to −0.5 | 16 | 0 | −0.03 | +0.00 | −0.7 to +0.8 | 1 | 2 | −0.92 | −6.20 | −1.94 | −0.60 |
| 138 named | 791 | 104 | −15.98 | −13.12 | −56.5 to −0.7 | 18 | 0 | −0.09 | −0.06 | −2.1 to +1.4 | 5 | 4 | −4.46 | −6.35 | −3.33 | −0.80 |
| catalog, no cut | 791 | 237 | −16.79 | −13.56 | −63.6 to −0.6 | 18 | 0 | +0.10 | +0.08 | −2.2 to +1.6 | 2 | 5 | −4.27 | −6.96 | +1.58 | −0.69 |
| catalog, 2 | 791 | 176 | −16.87 | −13.66 | −63.6 to −0.6 | 18 | 0 | +0.02 | +0.03 | −2.2 to +1.5 | 3 | 5 | −4.32 | −6.98 | +0.08 | −0.74 |
| catalog, 7.7 | 791 | 108 | −17.21 | −14.18 | −63.3 to −0.8 | 18 | 0 | −0.15 | −0.11 | −2.2 to +1.5 | 7 | 3 | −4.49 | −7.02 | −3.59 | −0.88 |
| catalog, 12 | 791 | 88 | −17.28 | −14.32 | −63.0 to −0.7 | 18 | 0 | −0.18 | −0.13 | −2.1 to +1.5 | 9 | 3 | −4.50 | −6.97 | −4.97 | −0.91 |
| catalog, 7.7, 0.9 of the separation | 791 | 122 | −20.11 | −15.60 | −68.6 to −1.7 | 18 | 0 | −1.36 | −1.38 | −5.4 to +1.1 | 30 | 3 | −8.09 | −7.26 | −1.99 | −1.26 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | −2.74 | −1.98 | −2.60 | −2.12 | −2.59 | 56% | 4.03 |
| 79 named | −5.08 | −10.37 | −7.62 | −1.65 | −2.75 | 56% | 3.96 |
| 138 | −10.19 | −7.84 | −8.64 | −11.12 | −10.31 | 53% | 3.99 |
| 138 named | −16.19 | −19.65 | −17.46 | −13.02 | −13.57 | 52% | 3.97 |
| catalog, no cut | −17.25 | −20.02 | −18.01 | −14.11 | −14.56 | 100% | 3.96 |
| catalog, 2 | −17.34 | −20.09 | −18.09 | −14.18 | −14.65 | 30% | 3.96 |
| catalog, 7.7 | −17.65 | −20.40 | −18.43 | −14.52 | −15.05 | 25% | 3.92 |
| catalog, 12 | −17.61 | −20.46 | −18.55 | −14.59 | −15.17 | 25% | 3.95 |
| catalog, 7.7, 0.9 of the separation | −20.98 | −22.83 | −21.59 | −16.99 | −18.18 | 25% | 3.90 |

25297 decoys fitted beside every catalog line: 60% have a ratio of 2 or more, 17% of 7.7 or more and 8% of 12 or more.

## 2 years

764 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 764 | 60 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 764 | 60 | −4.45 | −3.94 | −10.4 to +0.1 | 15 | 0 | −0.04 | +0.02 | −1.6 to +1.3 | 2 | 1 | −2.71 | −0.01 | −1.11 | −0.12 |
| 138 | 764 | 108 | −10.43 | −8.53 | −43.8 to −0.9 | 18 | 0 | −0.17 | −0.12 | −0.9 to +0.2 | 3 | 0 | −1.01 | −6.43 | −1.99 | −0.73 |
| 138 named | 764 | 108 | −15.66 | −13.07 | −57.5 to −1.0 | 18 | 0 | −0.22 | −0.12 | −2.2 to +1.3 | 10 | 2 | −4.07 | −6.52 | −3.12 | −0.87 |
| catalog, no cut | 764 | 272 | −17.14 | −14.06 | −66.5 to −0.9 | 18 | 0 | −0.16 | −0.11 | −2.5 to +1.3 | 7 | 2 | −4.04 | −7.65 | −0.05 | −0.89 |
| catalog, 2 | 764 | 185 | −17.22 | −14.18 | −66.4 to −1.0 | 18 | 0 | −0.23 | −0.17 | −2.5 to +1.3 | 9 | 2 | −4.08 | −7.65 | −1.66 | −0.94 |
| catalog, 7.7 | 764 | 112 | −17.29 | −14.31 | −66.1 to −1.0 | 18 | 0 | −0.26 | −0.13 | −2.3 to +1.3 | 11 | 2 | −4.14 | −7.59 | −3.47 | −0.99 |
| catalog, 12 | 764 | 92 | −17.20 | −14.35 | −65.7 to −1.0 | 18 | 0 | −0.21 | −0.10 | −2.1 to +1.3 | 10 | 2 | −4.10 | −7.47 | −3.97 | −0.98 |
| catalog, 7.7, 0.9 of the separation | 764 | 112 | −17.29 | −14.31 | −66.1 to −1.0 | 18 | 0 | −0.26 | −0.13 | −2.3 to +1.3 | 11 | 2 | −4.14 | −7.59 | −3.47 | −0.99 |
| triggered | 758 | 64 | −17.28 | −14.31 | −66.1 to −1.0 | 18 | 0 | −0.07 | −0.01 | −1.6 to +1.3 | 3 | 1 | −4.16 | −7.08 | −3.55 | −0.90 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 60% | 4.07 |
| 79 named | −6.15 | −7.43 | −3.48 | −1.04 | −4.11 | 60% | 4.02 |
| 138 | −9.91 | −9.43 | −10.98 | −11.77 | −10.03 | 56% | 4.10 |
| 138 named | −17.24 | −18.01 | −15.08 | −12.99 | −14.97 | 56% | 4.05 |
| catalog, no cut | −18.76 | −19.10 | −16.71 | −14.69 | −16.39 | 100% | 4.06 |
| catalog, 2 | −18.82 | −19.15 | −16.79 | −14.79 | −16.51 | 33% | 4.05 |
| catalog, 7.7 | −18.87 | −19.19 | −16.78 | −14.86 | −16.71 | 31% | 4.03 |
| catalog, 12 | −18.77 | −19.21 | −16.66 | −14.73 | −16.63 | 33% | 4.00 |
| catalog, 7.7, 0.9 of the separation | −18.87 | −19.19 | −16.78 | −14.86 | −16.71 | 31% | 4.03 |
| triggered | −18.88 | −19.19 | −16.77 | −14.85 | −16.71 | 52% | 4.02 |

The trigger took the long list for 222 of 223 windows at the gaining gauges and 27 of 535 at the rest.

35908 decoys fitted beside every catalog line: 44% have a ratio of 2 or more, 8% of 7.7 or more and 3% of 12 or more.

## 5 years

465 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 465 | 64 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 465 | 66 | −3.28 | −2.85 | −9.6 to +0.1 | 16 | 0 | −0.08 | +0.00 | −1.5 to +0.4 | 2 | 0 | −2.25 | −0.01 | −0.84 | −0.11 |
| 138 | 465 | 115 | −11.41 | −9.24 | −46.7 to −1.1 | 18 | 0 | −0.25 | −0.20 | −1.0 to +0.1 | 7 | 0 | −1.56 | −6.64 | −2.19 | −0.80 |
| 138 named | 465 | 117 | −15.26 | −12.45 | −59.9 to −1.2 | 18 | 0 | −0.34 | −0.27 | −2.2 to +0.3 | 9 | 0 | −4.14 | −6.69 | −2.99 | −0.94 |
| catalog, no cut | 465 | 312 | −18.15 | −14.74 | −74.0 to −1.6 | 18 | 0 | −0.42 | −0.32 | −2.6 to +0.3 | 11 | 0 | −4.61 | −8.41 | −1.80 | −1.18 |
| catalog, 2 | 465 | 231 | −18.16 | −14.76 | −74.0 to −1.6 | 18 | 0 | −0.44 | −0.34 | −2.6 to +0.3 | 11 | 0 | −4.63 | −8.41 | −2.43 | −1.19 |
| catalog, 7.7 | 465 | 154 | −18.10 | −14.72 | −73.8 to −1.6 | 18 | 0 | −0.45 | −0.34 | −2.6 to +0.3 | 11 | 0 | −4.65 | −8.40 | −3.05 | −1.22 |
| catalog, 12 | 465 | 130 | −18.02 | −14.66 | −73.6 to −1.5 | 18 | 0 | −0.43 | −0.31 | −2.5 to +0.3 | 11 | 0 | −4.63 | −8.35 | −3.29 | −1.22 |
| catalog, 7.7, 0.9 of the separation | 465 | 154 | −18.14 | −14.72 | −73.8 to −1.6 | 18 | 0 | −0.45 | −0.34 | −2.6 to +0.3 | 11 | 0 | −4.68 | −8.40 | −3.05 | −1.22 |
| catalog, 7.7, steady | 465 | 134 | −17.14 | −14.11 | −68.7 to −1.6 | 18 | 0 | −0.44 | −0.32 | −2.5 to +0.2 | 13 | 0 | −3.89 | −8.29 | −3.17 | −1.19 |
| triggered | 462 | 69 | −18.10 | −14.72 | −73.8 to −1.6 | 18 | 0 | −0.10 | −0.02 | −1.5 to +0.4 | 2 | 0 | −4.48 | −7.76 | −3.29 | −1.05 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 75% | 3.49 |
| 79 named | −3.06 | −3.68 | −3.37 | −3.09 | −3.19 | 74% | 3.46 |
| 138 | −11.72 | −11.43 | −11.67 | −11.11 | −11.11 | 73% | 3.50 |
| 138 named | −15.40 | −15.74 | −15.60 | −14.73 | −14.86 | 73% | 3.47 |
| catalog, no cut | −18.49 | −18.61 | −18.41 | −17.66 | −17.59 | 100% | 3.45 |
| catalog, 2 | −18.49 | −18.63 | −18.43 | −17.65 | −17.61 | 50% | 3.44 |
| catalog, 7.7 | −18.38 | −18.65 | −18.35 | −17.56 | −17.58 | 45% | 3.43 |
| catalog, 12 | −18.28 | −18.65 | −18.27 | −17.42 | −17.48 | 49% | 3.43 |
| catalog, 7.7, 0.9 of the separation | −18.43 | −18.71 | −18.38 | −17.59 | −17.62 | 45% | 3.43 |
| catalog, 7.7, steady | −17.45 | −17.70 | −17.35 | −16.58 | −16.59 | 43% | 3.44 |
| triggered | −18.39 | −18.65 | −18.35 | −17.54 | −17.58 | 71% | 3.46 |

What the residual holds over the 3 years after the window: line energy in the third-diurnal and higher species, and lines beside no fitted constituent. Medians.

| Arm | Gaining | Rest |
| --- | --- | --- |
| 79, 0.9 of the separation | 45.1 mm, 57 | 3.3 mm, 14 |
| 79 named | 45.1 mm, 56 | 3.2 mm, 14 |
| 138 | 16.1 mm, 26 | 1.2 mm, 2 |
| 138 named | 15.5 mm, 26 | 1.2 mm, 2 |
| catalog, no cut | 7.2 mm, 9 | 1.0 mm, 1 |
| catalog, 2 | 7.1 mm, 9 | 1.0 mm, 1 |
| catalog, 7.7 | 7.1 mm, 11 | 0.9 mm, 1 |
| catalog, 12 | 7.1 mm, 11 | 0.9 mm, 1 |
| catalog, 7.7, 0.9 of the separation | 7.1 mm, 11 | 0.9 mm, 1 |
| catalog, 7.7, steady | 7.8 mm, 12 | 0.9 mm, 2 |
| triggered | 7.1 mm, 11 | 3.2 mm, 13 |

The trigger took the long list for 135 of 135 windows at the gaining gauges and 5 of 327 at the rest.

27435 decoys fitted beside every catalog line: 48% have a ratio of 2 or more, 11% of 7.7 or more and 6% of 12 or more. Of those at 7.7 or more, a yearly fit holds 1894, of which the steadiness filter keeps 46%; the other 1138 can't be judged by their yearly phases.

## 19 years

144 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 144 | 71 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 144 | 73 | −3.81 | −3.54 | −9.0 to −0.0 | 14 | 0 | −0.18 | −0.05 | −1.7 to −0.0 | 3 | 0 | −2.79 | −0.00 | −0.88 | −0.13 |
| 138 | 144 | 123 | −10.64 | −8.52 | −47.5 to −1.2 | 16 | 0 | −0.29 | −0.23 | −1.0 to +0.0 | 7 | 0 | −1.40 | −5.79 | −2.11 | −0.70 |
| 138 named | 144 | 126 | −15.14 | −11.80 | −59.9 to −1.3 | 16 | 0 | −0.48 | −0.35 | −2.4 to −0.0 | 11 | 0 | −4.55 | −5.86 | −3.04 | −0.88 |
| catalog, no cut | 144 | 319 | −18.51 | −14.39 | −75.8 to −1.9 | 16 | 0 | −0.74 | −0.61 | −3.1 to −0.1 | 20 | 0 | −5.20 | −7.70 | −3.44 | −1.24 |
| catalog, 2 | 144 | 260 | −18.51 | −14.39 | −75.8 to −1.9 | 16 | 0 | −0.74 | −0.62 | −3.1 to −0.1 | 20 | 0 | −5.19 | −7.70 | −3.54 | −1.23 |
| catalog, 7.7 | 144 | 206 | −18.42 | −14.33 | −75.8 to −1.9 | 16 | 0 | −0.73 | −0.61 | −3.1 to −0.1 | 20 | 0 | −5.15 | −7.69 | −3.55 | −1.22 |
| catalog, 12 | 144 | 185 | −18.36 | −14.25 | −75.8 to −1.9 | 16 | 0 | −0.72 | −0.61 | −3.1 to −0.1 | 20 | 0 | −5.13 | −7.69 | −3.51 | −1.21 |
| catalog, 7.7, 0.9 of the separation | 144 | 206 | −18.42 | −14.33 | −75.8 to −1.9 | 16 | 0 | −0.73 | −0.61 | −3.1 to −0.1 | 20 | 0 | −5.15 | −7.69 | −3.55 | −1.22 |
| catalog, 7.7, steady | 144 | 134 | −16.82 | −13.34 | −67.4 to −1.8 | 16 | 0 | −0.55 | −0.42 | −3.0 to +0.3 | 16 | 0 | −4.13 | −7.43 | −2.80 | −1.11 |
| triggered | 142 | 74 | −18.39 | −14.05 | −75.8 to −1.9 | 16 | 0 | −0.19 | −0.06 | −1.7 to −0.0 | 3 | 0 | −4.79 | −6.99 | −3.48 | −1.01 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 95% | 4.88 |
| 79 named | −3.88 | −3.51 | −3.22 | −3.82 | −4.55 | 95% | 4.90 |
| 138 | −9.63 | −10.80 | −11.62 | −11.14 | −10.07 | 93% | 4.94 |
| 138 named | −14.18 | −15.19 | −15.23 | −15.54 | −15.57 | 93% | 4.97 |
| catalog, no cut | −17.71 | −18.52 | −18.43 | −19.02 | −18.80 | 100% | 5.02 |
| catalog, 2 | −17.69 | −18.52 | −18.43 | −19.03 | −18.80 | 84% | 5.01 |
| catalog, 7.7 | −17.60 | −18.46 | −18.34 | −18.89 | −18.75 | 84% | 5.02 |
| catalog, 12 | −17.56 | −18.39 | −18.29 | −18.78 | −18.70 | 85% | 5.01 |
| catalog, 7.7, 0.9 of the separation | −17.60 | −18.46 | −18.34 | −18.89 | −18.75 | 84% | 5.02 |
| catalog, 7.7, steady | −16.00 | −16.85 | −16.94 | −17.26 | −17.00 | 83% | 5.04 |
| triggered | −17.57 | −18.39 | −18.34 | −18.82 | −19.07 | 93% | 4.96 |

What the residual holds over the 3 years after the window: line energy in the third-diurnal and higher species, and lines beside no fitted constituent. Medians.

| Arm | Gaining | Rest |
| --- | --- | --- |
| 79, 0.9 of the separation | 36.1 mm, 50 | 3.2 mm, 15 |
| 79 named | 36.1 mm, 50 | 3.2 mm, 15 |
| 138 | 14.3 mm, 25 | 0.9 mm, 2 |
| 138 named | 14.7 mm, 26 | 0.9 mm, 2 |
| catalog, no cut | 7.7 mm, 8 | 0.6 mm, 1 |
| catalog, 2 | 7.7 mm, 8 | 0.6 mm, 1 |
| catalog, 7.7 | 7.7 mm, 8 | 0.6 mm, 1 |
| catalog, 12 | 7.7 mm, 8 | 0.6 mm, 1 |
| catalog, 7.7, 0.9 of the separation | 7.7 mm, 8 | 0.6 mm, 1 |
| catalog, 7.7, steady | 7.7 mm, 9 | 0.7 mm, 2 |
| triggered | 7.7 mm, 8 | 3.2 mm, 15 |

The trigger took the long list for 36 of 36 windows at the gaining gauges and 1 of 106 at the rest.

10224 decoys fitted beside every catalog line: 51% have a ratio of 2 or more, 15% of 7.7 or more and 9% of 12 or more. Of those at 7.7 or more, a yearly fit holds 803, of which the steadiness filter keeps 11%; the other 733 can't be judged by their yearly phases.

## Each gauge, 19 years

The baseline's RMS on the years after its 19-year windows, each arm's difference, in millimeters, and the lines each arm keeps.

| Gauge | Gains | 79 | 79, 0.9 of the separation | 79 named | 138 | 138 named | catalog, no cut | catalog, 2 | catalog, 7.7 | catalog, 12 | catalog, 7.7, 0.9 of the separation | catalog, 7.7, steady | triggered | Kept: 79 | Kept: 79, 0.9 of the separation | Kept: 79 named | Kept: 138 | Kept: 138 named | Kept: catalog, no cut | Kept: catalog, 2 | Kept: catalog, 7.7 | Kept: catalog, 12 | Kept: catalog, 7.7, 0.9 of the separation | Kept: catalog, 7.7, steady | Kept: triggered |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) |  | 21.9 | 0.00 | −0.07 | +0.02 | −0.06 | −0.09 | −0.10 | −0.10 | −0.08 | −0.10 | +0.27 | −0.07 | 71 | 71 | 73 | 105 | 108 | 319 | 191 | 99 | 79 | 99 | 49 | 73 |
| Kwajalein, Marshall Islands (`coops/1820000`) |  | 25.7 | 0.00 | −0.04 | −0.02 | −0.06 | −0.08 | −0.09 | −0.08 | −0.09 | −0.08 | +0.20 | −0.04 | 71 | 71 | 73 | 102 | 103 | 319 | 188 | 90 | 72 | 90 | 48 | 73 |
| Pago Pago, American Samoa (`coops/1770000`) |  | 19.6 | 0.00 | −0.02 | −0.01 | −0.03 | −0.13 | −0.14 | −0.14 | −0.14 | −0.14 | +0.04 | −0.01 | 68 | 68 | 69 | 100 | 100 | 319 | 180 | 95 | 78 | 95 | 54 | 70 |
| Eastport (`coops/8410140`) | yes | 78.9 | 0.00 | −5.52 | −2.24 | −7.95 | −8.84 | −8.84 | −8.81 | −8.79 | −8.81 | −8.19 | −8.81 | 74 | 74 | 76 | 127 | 129 | 319 | 278 | 234 | 218 | 234 | 166 | 234 |
| Boston (`coops/8443970`) | yes | 62.1 | 0.00 | −1.17 | −1.22 | −2.44 | −2.83 | −2.83 | −2.82 | −2.77 | −2.82 | −2.55 | −2.82 | 72 | 72 | 74 | 125 | 128 | 319 | 266 | 211 | 185 | 211 | 146 | 211 |
| The Battery (`coops/8518750`) |  | 72.8 | 0.00 | −0.02 | −0.59 | −0.61 | −1.02 | −1.02 | −0.98 | −0.95 | −0.98 | −0.79 | −0.37 | 71 | 71 | 73 | 124 | 126 | 319 | 270 | 214 | 184 | 214 | 135 | 73 |
| Philadelphia (`coops/8545240`) | yes | 104.7 | 0.00 | −1.68 | −4.87 | −6.70 | −8.19 | −8.19 | −8.14 | −8.08 | −8.14 | −7.03 | −8.14 | 71 | 71 | 73 | 127 | 130 | 319 | 280 | 238 | 216 | 238 | 178 | 238 |
| Baltimore (`coops/8574680`) |  | 79.7 | 0.00 | −0.02 | −0.03 | −0.05 | −0.13 | −0.13 | −0.10 | −0.10 | −0.10 | +0.02 | −0.02 | 71 | 71 | 73 | 110 | 111 | 319 | 214 | 133 | 106 | 133 | 65 | 73 |
| Sewells Point (`coops/8638610`) |  | 46.1 | 0.00 | −0.03 | −0.05 | −0.08 | −0.13 | −0.13 | −0.12 | −0.12 | −0.12 | +0.03 | −0.03 | 68 | 68 | 70 | 119 | 121 | 319 | 240 | 159 | 134 | 159 | 88 | 70 |
| Charleston (`coops/8665530`) |  | 58.3 | 0.00 | −0.29 | −0.61 | −0.91 | −1.38 | −1.39 | −1.37 | −1.35 | −1.37 | −0.92 | −0.29 | 72 | 72 | 74 | 127 | 129 | 319 | 264 | 202 | 175 | 202 | 113 | 74 |
| Key West (`coops/8724580`) |  | 20.5 | 0.00 | −0.05 | −0.18 | −0.23 | −0.34 | −0.34 | −0.35 | −0.34 | −0.35 | −0.27 | −0.05 | 74 | 74 | 76 | 131 | 134 | 319 | 260 | 200 | 184 | 200 | 134 | 76 |
| Pensacola (`coops/8729840`) |  | 30.5 | 0.00 | −0.24 | −0.11 | −0.35 | −0.43 | −0.43 | −0.43 | −0.42 | −0.43 | −0.24 | −0.24 | 72 | 72 | 74 | 112 | 115 | 319 | 213 | 115 | 94 | 115 | 57 | 74 |
| Grand Isle (`coops/8761724`) |  | 28.8 | 0.00 | −0.09 | −0.01 | −0.10 | −0.18 | −0.18 | −0.18 | −0.18 | −0.18 | −0.12 | −0.09 | 67 | 67 | 69 | 102 | 105 | 319 | 193 | 88 | 65 | 88 | 42 | 69 |
| Galveston Pier 21 (`coops/8771450`) |  | 49.6 | 0.00 | −0.22 | −0.10 | −0.31 | −0.36 | −0.37 | −0.37 | −0.35 | −0.37 | −0.15 | −0.22 | 67 | 67 | 69 | 101 | 104 | 319 | 194 | 103 | 79 | 103 | 48 | 69 |
| San Diego (`coops/9410170`) |  | 18.2 | 0.00 | −0.60 | −0.35 | −0.96 | −1.19 | −1.19 | −1.18 | −1.17 | −1.18 | −1.12 | −0.60 | 72 | 72 | 74 | 122 | 123 | 319 | 233 | 173 | 148 | 173 | 112 | 74 |
| South Beach (`coops/9435380`) |  | 31.6 | 0.00 | −0.73 | −0.71 | −1.45 | −1.81 | −1.81 | −1.80 | −1.80 | −1.80 | −1.62 | −0.73 | 71 | 71 | 74 | 127 | 130 | 319 | 261 | 202 | 183 | 202 | 141 | 74 |
| Friday Harbor (`coops/9449880`) |  | 42.9 | 0.00 | −1.66 | −0.75 | −2.44 | −3.08 | −3.08 | −3.08 | −3.07 | −3.08 | −3.00 | −1.66 | 74 | 74 | 76 | 129 | 132 | 319 | 276 | 233 | 215 | 233 | 184 | 76 |
| Anchorage (`coops/9455920`) | yes | 200.2 | 0.00 | −9.03 | −47.46 | −59.85 | −75.84 | −75.83 | −75.84 | −75.78 | −75.84 | −67.41 | −75.84 | 77 | 77 | 79 | 133 | 136 | 319 | 303 | 288 | 278 | 288 | 252 | 288 |
| Unalaska (`coops/9462620`) |  | 33.7 | 0.00 | −0.23 | −0.11 | −0.34 | −0.47 | −0.47 | −0.47 | −0.45 | −0.47 | −0.29 | −0.23 | 71 | 71 | 73 | 119 | 121 | 319 | 223 | 151 | 136 | 151 | 96 | 73 |
| Charlotte Amalie (`coops/9751639`) |  | 16.5 | 0.00 | −0.04 | −0.04 | −0.08 | −0.16 | −0.15 | −0.16 | −0.16 | −0.16 | −0.08 | −0.04 | 74 | 74 | 76 | 107 | 110 | 319 | 192 | 97 | 77 | 97 | 57 | 76 |
| Ålesund (`kartverket/AES`) |  | 47.2 | 0.00 | −0.04 | −0.30 | −0.34 | −0.55 | −0.56 | −0.56 | −0.56 | −0.56 | −0.38 | −0.04 | 69 | 69 | 71 | 123 | 126 | 319 | 255 | 213 | 194 | 213 | 138 | 71 |
| Andenes (`kartverket/ANX`) |  | 32.3 | 0.00 | −0.03 | −0.06 | −0.09 | −0.33 | −0.33 | −0.33 | −0.33 | −0.33 | −0.25 | −0.03 | 72 | 72 | 74 | 122 | 124 | 319 | 230 | 164 | 146 | 164 | 108 | 74 |
| Bergen (`kartverket/BGO`) |  | 37.6 | 0.00 | −0.02 | −0.56 | −0.60 | −0.85 | −0.85 | −0.84 | −0.81 | −0.84 | −0.68 | −0.02 | 66 | 66 | 68 | 121 | 123 | 319 | 264 | 226 | 210 | 226 | 165 | 68 |
| Bodø (`kartverket/BOO`) |  | 47.9 | 0.00 | −0.02 | −0.29 | −0.31 | −0.76 | −0.76 | −0.74 | −0.72 | −0.74 | −0.60 | −0.02 | 72 | 72 | 74 | 124 | 125 | 319 | 255 | 175 | 147 | 175 | 110 | 74 |
| Harstad (`kartverket/HAR`) |  | 31.4 | 0.00 | −0.04 | −0.38 | −0.42 | −0.71 | −0.72 | −0.72 | −0.71 | −0.72 | −0.61 | −0.04 | 73 | 73 | 75 | 124 | 126 | 319 | 254 | 199 | 186 | 199 | 133 | 75 |
| Heimsjøen (`kartverket/HEI`) |  | 39.2 | 0.00 | −0.03 | −0.28 | −0.32 | −0.64 | −0.65 | −0.64 | −0.65 | −0.64 | −0.54 | −0.03 | 71 | 71 | 73 | 125 | 127 | 319 | 271 | 228 | 216 | 228 | 154 | 73 |
| Hammerfest (`kartverket/HFT`) |  | 33.0 | 0.00 | −0.15 | −0.26 | −0.41 | −0.85 | −0.85 | −0.85 | −0.84 | −0.85 | −0.72 | −0.15 | 72 | 72 | 74 | 124 | 126 | 319 | 266 | 225 | 193 | 225 | 147 | 74 |
| Helgeroa (`kartverket/HRO`) |  | 62.4 | 0.00 | −0.26 | −0.28 | −0.56 | −0.66 | −0.66 | −0.62 | −0.62 | −0.62 | −0.34 | −0.26 | 63 | 63 | 65 | 117 | 119 | 319 | 245 | 169 | 142 | 169 | 91 | 65 |
| Honningsvåg (`kartverket/HVG`) |  | 32.1 | 0.00 | −0.20 | −0.18 | −0.39 | −0.83 | −0.83 | −0.83 | −0.82 | −0.83 | −0.67 | −0.20 | 70 | 70 | 72 | 121 | 123 | 319 | 259 | 214 | 193 | 214 | 134 | 72 |
| Kabelvåg (`kartverket/KAB`) |  | 51.7 | 0.00 | −0.02 | −0.45 | −0.48 | −1.03 | −1.03 | −1.01 | −0.99 | −1.01 | −0.83 | −0.02 | 71 | 71 | 73 | 125 | 127 | 319 | 273 | 221 | 198 | 221 | 136 | 73 |
| Kristiansund (`kartverket/KSU`) |  | 39.7 | 0.00 | −0.04 | −0.17 | −0.21 | −0.48 | −0.48 | −0.49 | −0.48 | −0.49 | −0.38 | −0.04 | 73 | 73 | 75 | 125 | 127 | 319 | 254 | 196 | 177 | 196 | 128 | 75 |
| Måløy (`kartverket/MAY`) |  | 41.2 | 0.00 | −0.04 | −0.15 | −0.19 | −0.36 | −0.36 | −0.37 | −0.36 | −0.37 | −0.18 | −0.04 | 67 | 67 | 69 | 120 | 122 | 319 | 256 | 202 | 181 | 202 | 119 | 69 |
| Narvik (`kartverket/NVK`) | yes | 56.3 | 0.00 | −0.01 | −1.28 | −1.30 | −2.11 | −2.11 | −2.10 | −2.07 | −2.10 | −1.82 | −2.10 | 72 | 72 | 74 | 126 | 129 | 319 | 283 | 239 | 218 | 239 | 157 | 239 |
| Ny-Ålesund (`kartverket/NYA`) |  | 25.2 | 0.00 | −0.01 | −0.05 | −0.06 | −0.31 | −0.31 | −0.30 | −0.29 | −0.30 | −0.20 | −0.01 | 73 | 73 | 75 | 122 | 124 | 319 | 258 | 189 | 166 | 189 | 115 | 75 |
| Oscarsborg (`kartverket/OSC`) |  | 69.8 | 0.00 | −0.34 | −0.48 | −0.85 | −1.04 | −1.04 | −1.00 | −0.97 | −1.00 | −0.60 | −0.34 | 64 | 64 | 66 | 117 | 120 | 319 | 240 | 165 | 140 | 165 | 90 | 66 |
| Rørvik (`kartverket/RVK`) |  | 41.7 | 0.00 | −0.04 | −0.25 | −0.29 | −0.58 | −0.59 | −0.59 | −0.60 | −0.59 | −0.48 | −0.04 | 73 | 73 | 75 | 125 | 127 | 319 | 270 | 223 | 201 | 223 | 147 | 75 |
| Stavanger (`kartverket/SVG`) | yes | 43.6 | 0.00 | −0.07 | −1.52 | −1.59 | −1.91 | −1.91 | −1.87 | −1.87 | −1.87 | −1.81 | −1.87 | 67 | 67 | 70 | 123 | 127 | 319 | 277 | 224 | 210 | 224 | 166 | 224 |
| Tromsø (`kartverket/TOS`) |  | 33.3 | 0.00 | −0.20 | −1.02 | −1.25 | −1.87 | −1.87 | −1.87 | −1.86 | −1.87 | −1.71 | −0.20 | 71 | 71 | 73 | 124 | 128 | 319 | 286 | 256 | 244 | 256 | 187 | 73 |
| Trondheim (`kartverket/TRD`) |  | 44.6 | 0.00 | −0.04 | −0.77 | −0.80 | −1.42 | −1.43 | −1.43 | −1.43 | −1.43 | −1.27 | −0.04 | 72 | 72 | 74 | 124 | 127 | 319 | 275 | 221 | 195 | 221 | 138 | 74 |
| Tregde (`kartverket/TRG`) |  | 53.7 | 0.00 | −0.21 | −0.16 | −0.37 | −0.43 | −0.43 | −0.41 | −0.37 | −0.41 | −0.18 | −0.21 | 62 | 62 | 64 | 118 | 121 | 319 | 240 | 169 | 143 | 169 | 87 | 64 |
| Vardø (`kartverket/VAW`) |  | 35.8 | 0.00 | −0.26 | −0.20 | −0.46 | −1.02 | −1.02 | −1.01 | −1.00 | −1.01 | −0.80 | −0.26 | 72 | 72 | 74 | 124 | 125 | 319 | 249 | 182 | 153 | 182 | 119 | 74 |
| Viker (`kartverket/VIK`) |  | 63.4 | 0.00 | −0.28 | −0.37 | −0.66 | −0.78 | −0.78 | −0.76 | −0.74 | −0.76 | −0.46 | −0.28 | 63 | 63 | 65 | 116 | 118 | 319 | 248 | 179 | 146 | 179 | 103 | 65 |
| Vlissingen (`rws/vlissingen`) | yes | 157.3 | 0.00 | −4.83 | −17.29 | −23.00 | −26.88 | −26.89 | −26.84 | −26.83 | −26.84 | −24.19 | −26.84 | 65 | 65 | 69 | 121 | 125 | 319 | 286 | 265 | 254 | 265 | 218 | 265 |
| Hoek van Holland (`rws/hoekvanholland`) | yes | 139.2 | 0.00 | −1.86 | −13.81 | −16.06 | −19.35 | −19.36 | −19.29 | −19.28 | −19.29 | −18.59 | −19.29 | 66 | 66 | 69 | 121 | 125 | 319 | 286 | 259 | 244 | 259 | 208 | 259 |
| IJmuiden, buitenhaven (`rws/ijmuiden.buitenhaven`) | yes | 144.6 | 0.00 | −1.77 | −14.35 | −16.47 | −19.67 | −19.67 | −19.63 | −19.60 | −19.63 | −18.98 | −19.63 | 65 | 65 | 69 | 123 | 126 | 319 | 284 | 252 | 239 | 252 | 199 | 252 |
| Den Helder, Marsdiep (`rws/denhelder.marsdiep`) | yes | 128.3 | 0.00 | −1.60 | −9.75 | −11.60 | −13.88 | −13.88 | −13.85 | −13.77 | −13.85 | −13.00 | −13.29 | 67 | 67 | 70 | 123 | 127 | 319 | 284 | 255 | 240 | 255 | 203 | 256 |
| Harlingen, Waddenzee (`rws/harlingen.waddenzee`) | yes | 142.3 | 0.00 | −2.74 | −8.75 | −12.00 | −14.89 | −14.90 | −14.81 | −14.74 | −14.81 | −13.68 | −14.81 | 68 | 68 | 71 | 124 | 127 | 319 | 289 | 258 | 241 | 258 | 200 | 258 |
| BORKUM FISCHERBALJE (`pegelonline/9340020`) | yes | 141.1 | 0.00 | −4.34 | −5.89 | −10.83 | −12.93 | −12.95 | −12.89 | −12.72 | −12.89 | −11.25 | −12.89 | 67 | 67 | 69 | 124 | 126 | 319 | 288 | 258 | 241 | 258 | 196 | 258 |
| HELGOLAND BINNENHAFEN (`pegelonline/9510070`) | yes | 137.4 | 0.00 | −4.39 | −3.59 | −8.40 | −9.72 | −9.73 | −9.66 | −9.53 | −9.66 | −8.32 | −9.66 | 69 | 69 | 71 | 126 | 128 | 319 | 293 | 247 | 225 | 247 | 187 | 247 |
| CUXHAVEN STEUBENHÖFT (`pegelonline/5990020`) | yes | 177.9 | 0.00 | −5.95 | −8.28 | −15.17 | −18.33 | −18.32 | −18.03 | −17.93 | −18.03 | −16.39 | −18.03 | 68 | 68 | 71 | 125 | 129 | 319 | 297 | 254 | 235 | 254 | 195 | 254 |
| HUSUM (`pegelonline/9530020`) | yes | 218.8 | 0.00 | −7.39 | −11.60 | −20.26 | −24.75 | −24.72 | −24.30 | −24.24 | −24.30 | −22.40 | −24.30 | 70 | 70 | 73 | 125 | 129 | 319 | 294 | 242 | 222 | 242 | 167 | 242 |
| HAMBURG ST. PAULI (`pegelonline/5952050`) | yes | 286.4 | 0.00 | −8.58 | −18.34 | −28.65 | −36.06 | −36.06 | −35.89 | −35.75 | −35.89 | −33.58 | −35.89 | 65 | 65 | 70 | 122 | 128 | 319 | 289 | 262 | 248 | 262 | 205 | 262 |

## Robust weights

The lines two arms keep over a gauge's latest 19-year window, fitted again by the engine with robust weights, as the store's fit does after choosing its lines. The plain fit's RMS on the five years after, the robust fit's less it, and the largest difference of any constant between the two. Millimeters.

| Gauge | Gains | Arm | Kept | Plain | Robust less plain | Largest constant difference |
| --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) |  | 79 | 71 | 21.9 | +0.08 | 1.3 |
| Honolulu (`coops/1612340`) |  | catalog, 7.7 | 97 | 21.8 | +0.09 | 1.3 |
| Eastport (`coops/8410140`) | yes | 79 | 73 | 80.6 | −0.19 | 2.4 |
| Eastport (`coops/8410140`) | yes | catalog, 7.7 | 234 | 70.0 | −0.29 | 2.5 |
| Philadelphia (`coops/8545240`) | yes | 79 | 70 | 106.5 | −1.36 | 9.8 |
| Philadelphia (`coops/8545240`) | yes | catalog, 7.7 | 243 | 97.9 | −1.62 | 10.4 |
| Charleston (`coops/8665530`) |  | 79 | 72 | 57.8 | −0.13 | 4.3 |
| Charleston (`coops/8665530`) |  | catalog, 7.7 | 202 | 56.4 | −0.20 | 4.4 |
| Galveston Pier 21 (`coops/8771450`) |  | 79 | 68 | 49.0 | −0.02 | 8.9 |
| Galveston Pier 21 (`coops/8771450`) |  | catalog, 7.7 | 103 | 48.6 | −0.03 | 8.6 |
| San Diego (`coops/9410170`) |  | 79 | 72 | 18.7 | +0.02 | 2.0 |
| San Diego (`coops/9410170`) |  | catalog, 7.7 | 174 | 17.3 | +0.02 | 2.0 |
| Anchorage (`coops/9455920`) | yes | 79 | 77 | 209.3 | +1.04 | 7.1 |
| Anchorage (`coops/9455920`) | yes | catalog, 7.7 | 288 | 131.1 | +0.61 | 4.2 |
| Bergen (`kartverket/BGO`) |  | 79 | 66 | 38.5 | +0.00 | 6.3 |
| Bergen (`kartverket/BGO`) |  | catalog, 7.7 | 231 | 37.7 | −0.00 | 6.3 |
| Tromsø (`kartverket/TOS`) |  | 79 | 70 | 34.5 | +0.00 | 3.7 |
| Tromsø (`kartverket/TOS`) |  | catalog, 7.7 | 261 | 32.7 | +0.01 | 3.8 |
| Vlissingen (`rws/vlissingen`) | yes | 79 | 65 | 162.5 | +0.09 | 15.4 |
| Vlissingen (`rws/vlissingen`) | yes | catalog, 7.7 | 261 | 133.4 | +0.22 | 18.1 |
| CUXHAVEN STEUBENHÖFT (`pegelonline/5990020`) | yes | 79 | 68 | 177.9 | +0.12 | 16.2 |
| CUXHAVEN STEUBENHÖFT (`pegelonline/5990020`) | yes | catalog, 7.7 | 254 | 159.8 | +0.19 | 17.1 |
| HAMBURG ST. PAULI (`pegelonline/5952050`) | yes | 79 | 65 | 286.4 | +0.55 | 13.4 |
| HAMBURG ST. PAULI (`pegelonline/5952050`) | yes | catalog, 7.7 | 262 | 250.5 | +0.44 | 14.9 |

## Sources

The levels are the store's hourly final values of these sources.

- **NOAA Center for Operational Oceanographic Products and Services (CO-OPS)** (`coops`): NOAA National Ocean Service, CO-OPS. [U.S. Government work, public domain](https://tidesandcurrents.noaa.gov/disclaimers.html).
- **Kartverket (Norwegian Mapping Authority), Hydrographic Service** (`kartverket`): Norwegian Mapping Authority, Hydrographic Service. [Creative Commons Attribution 4.0 International](https://kartverket.no/en/api-and-data/tides-and-water-level-data).
- **Rijkswaterstaat** (`rws`): Rijkswaterstaat. [CC0 1.0](https://rijkswaterstaatdata.nl/waterdata/).
- **PEGELONLINE (Wasserstraßen- und Schifffahrtsverwaltung des Bundes)** (`pegelonline`): Wasserstraßen- und Schifffahrtsverwaltung des Bundes (WSV), PEGELONLINE. [Datenlizenz Deutschland – Zero – Version 2.0](https://www.pegelonline.wsv.de/gast/nutzungsbedingungen).
- `pegelonline/5952050`: Wasserstraßen- und Schifffahrtsverwaltung des Bundes (WSV), PEGELONLINE; Hamburg Port Authority, via Wasserstraßen- und Schifffahrtsverwaltung des Bundes, www.kuestendaten.de.
