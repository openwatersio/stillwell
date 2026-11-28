# Choosing a fit's constituents: results

Written by `scripts/fit-rules.ts`. 56 gauges, of which 18 gain 1 mm or more from the 59 compounds in the [residual spectra](residual-spectra.md); the rest don't or have no 19-year fit there. Engine @slackwater/engine@1.0.0-beta.16, schureman nodal corrections. The fits, windows' two-thirds rule and scores are those of the [fit rules](fit-rules.md#method).

## Arms

- **79.** The candidates as the fit has them: the baseline every difference is from.
- **0.9 of the separation.** The Rayleigh test asks for 0.9 of a cycle over the window, not a whole one.
- **Named.** The naming rules: M1 for NO1; 2MN2 for L2, with NKM2 from 5 years; 2MK2 beside 2N2 from 5 years; under 5 years L2 and 2N2 held at what M2 and N2 imply, with 2MN2 and 2MK2 fitted to the rest; a compound with L2 as a parent under the catalog's name without it.
- **138.** The 59 compounds after the 79.
- **Catalog.** Every line of the engine's catalog the window separates, under the naming rules, with no cut or a ratio of 2, 7.7 or 12. M1A, M1B, O2 and NLK2 are left out, each being another name for a line the list has. The Rayleigh test takes them in the order of the candidates, the 59, the other lines that aren't compounds, then the other compounds, those of the fewest waves first.
- **Steady.** The catalog at 7.7 without the lines whose phase, over fits of each year of the window, has a circular standard deviation over 45°. Windows of 5 years or more.
- **Triggered.** The named 79 are fitted without the window's last year; where that year's residual has 9.2 mm or more of line energy in the third-diurnal and higher species, the cut the residual spectra set on these gauges, the window gets the catalog at 7.7, and otherwise the named 79. Windows of 2 years or more.

## 0.5 years

1043 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 1043 | 43 | −9.75 | −6.83 | −49.2 to −1.0 | 18 | 0 | −9.82 | −7.93 | −56.9 to +0.4 | 32 | 0 | −8.50 | −0.58 | −3.47 | −1.60 |
| 79 named | 1043 | 36 | −4.66 | −4.01 | −9.3 to −0.1 | 17 | 0 | −1.25 | −1.20 | −3.5 to −0.0 | 26 | 0 | −3.42 | −0.01 | −0.20 | −0.44 |
| 138 | 1043 | 65 | −4.21 | −2.05 | −17.8 to +1.3 | 14 | 2 | +0.25 | +0.16 | −0.1 to +1.2 | 0 | 6 | +0.14 | −2.84 | −0.91 | −0.09 |
| 138 named | 1043 | 66 | −9.42 | −8.03 | −27.8 to −1.0 | 18 | 0 | −1.02 | −1.18 | −3.1 to +1.0 | 23 | 2 | −3.41 | −3.03 | −1.18 | −0.57 |
| catalog, no cut | 1043 | 207 | −6.90 | −5.40 | −20.2 to −0.5 | 17 | 0 | +1.12 | +0.74 | −1.7 to +14.1 | 15 | 20 | −2.59 | −2.14 | +3.93 | +0.06 |
| catalog, 2 | 1043 | 95 | −7.29 | −5.95 | −20.3 to −0.7 | 18 | 0 | +0.85 | +0.39 | −1.9 to +14.0 | 16 | 16 | −2.94 | −2.20 | +0.19 | −0.06 |
| catalog, 7.7 | 1043 | 54 | −7.32 | −6.13 | −18.7 to −0.9 | 18 | 0 | +0.67 | −0.31 | −1.7 to +14.1 | 16 | 12 | −3.00 | −2.20 | −3.51 | −0.21 |
| catalog, 12 | 1043 | 43 | −6.70 | −4.95 | −17.6 to −0.7 | 18 | 0 | +0.75 | −0.30 | −1.5 to +14.2 | 16 | 12 | −2.72 | −2.09 | −4.15 | −0.18 |
| catalog, 7.7, 0.9 of the separation | 1043 | 75 | −17.39 | −12.70 | −76.9 to −2.1 | 18 | 0 | −10.65 | −8.82 | −58.3 to +1.4 | 32 | 2 | −11.66 | −2.00 | −9.23 | −1.71 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | −9.71 | −9.24 | −9.84 | −9.81 | −10.13 | 46% | 4.04 |
| 79 named | −4.52 | −6.36 | −5.26 | −3.42 | −3.72 | 37% | 11.23 |
| 138 | −4.42 | −3.78 | −3.80 | −4.64 | −4.41 | 29% | 11.49 |
| 138 named | −9.41 | −11.02 | −9.73 | −8.36 | −8.54 | 28% | 11.16 |
| catalog, no cut | −8.29 | −6.41 | −4.71 | −6.91 | −8.17 | 57% | 11.33 |
| catalog, 2 | −8.63 | −6.77 | −5.15 | −7.30 | −8.60 | 15% | 11.27 |
| catalog, 7.7 | −8.40 | −6.80 | −5.42 | −7.29 | −8.67 | 14% | 11.77 |
| catalog, 12 | −7.64 | −6.36 | −5.14 | −6.54 | −7.81 | 18% | 11.92 |
| catalog, 7.7, 0.9 of the separation | −18.08 | −13.72 | −14.91 | −20.17 | −20.11 | 18% | 4.10 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 7.7, 0.9 of the separation**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7, 0.9 of the separation | 75 | 56 | −12.82 | 1.84 | 0.00 | 0.00 | 2 | yes |
| 79, 0.9 of the separation | 43 | 56 | −9.80 | 1.45 | +3.02 | 0.70 | 0 |  |
| 138 named | 66 | 56 | −3.72 | 0.75 | +9.10 | 1.48 | 2 |  |
| 79 named | 36 | 56 | −2.35 | 0.31 | +10.47 | 1.69 | 0 |  |
| catalog, 7.7 | 54 | 56 | −1.89 | 0.74 | +10.92 | 1.82 | 12 |  |
| catalog, 2 | 95 | 56 | −1.76 | 0.76 | +11.05 | 1.76 | 16 |  |
| catalog, 12 | 43 | 56 | −1.64 | 0.70 | +11.17 | 1.83 | 12 |  |
| catalog, no cut | 207 | 56 | −1.45 | 0.76 | +11.36 | 1.75 | 20 |  |
| 138 | 65 | 56 | −1.18 | 0.47 | +11.64 | 1.59 | 8 |  |
| 79 | 35 | 56 | 0.00 | 0.00 | +12.82 | 1.84 | 0 |  |

15645 decoys fitted beside every catalog line: 43% have a ratio of 2 or more, 9% of 7.7 or more and 4% of 12 or more.

## 1 year

791 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 791 | 62 | −2.41 | −2.41 | −5.1 to −0.2 | 17 | 0 | −1.19 | −1.14 | −3.9 to +0.1 | 29 | 0 | −3.59 | −0.04 | −0.59 | −0.34 |
| 79 named | 791 | 56 | −5.49 | −4.77 | −14.2 to +0.2 | 15 | 0 | −0.05 | +0.05 | −1.6 to +1.4 | 3 | 1 | −3.18 | −0.01 | −1.32 | −0.15 |
| 138 | 791 | 106 | −9.62 | −7.66 | −40.8 to −0.5 | 16 | 0 | −0.03 | +0.00 | −0.7 to +0.7 | 1 | 2 | −0.91 | −6.20 | −1.89 | −0.60 |
| 138 named | 791 | 106 | −15.98 | −13.14 | −56.5 to −0.7 | 18 | 0 | −0.09 | −0.05 | −2.1 to +1.4 | 5 | 4 | −4.45 | −6.35 | −3.26 | −0.80 |
| catalog, no cut | 791 | 237 | −16.79 | −13.57 | −63.6 to −0.6 | 18 | 0 | +0.10 | +0.08 | −2.2 to +1.6 | 2 | 5 | −4.27 | −6.96 | −0.35 | −0.69 |
| catalog, 2 | 791 | 176 | −16.88 | −13.69 | −63.5 to −0.6 | 18 | 0 | +0.01 | +0.02 | −2.2 to +1.5 | 3 | 5 | −4.32 | −6.98 | −1.94 | −0.74 |
| catalog, 7.7 | 791 | 108 | −17.22 | −14.23 | −63.2 to −0.8 | 18 | 0 | −0.15 | −0.11 | −2.2 to +1.5 | 7 | 3 | −4.49 | −7.01 | −4.98 | −0.88 |
| catalog, 12 | 791 | 88 | −17.29 | −14.33 | −63.0 to −0.7 | 18 | 0 | −0.19 | −0.12 | −2.0 to +1.5 | 9 | 3 | −4.50 | −6.97 | −5.90 | −0.91 |
| catalog, 7.7, 0.9 of the separation | 791 | 121 | −20.14 | −15.66 | −68.6 to −1.7 | 18 | 0 | −1.36 | −1.39 | −5.4 to +1.1 | 30 | 3 | −8.10 | −7.26 | −4.36 | −1.25 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | −2.74 | −1.99 | −2.60 | −2.12 | −2.59 | 55% | 4.03 |
| 79 named | −5.07 | −10.37 | −7.62 | −1.65 | −2.75 | 57% | 3.96 |
| 138 | −10.19 | −7.84 | −8.63 | −11.12 | −10.31 | 55% | 3.98 |
| 138 named | −16.19 | −19.65 | −17.46 | −13.03 | −13.57 | 54% | 3.97 |
| catalog, no cut | −17.25 | −20.03 | −18.01 | −14.11 | −14.56 | 100% | 3.96 |
| catalog, 2 | −17.34 | −20.09 | −18.09 | −14.19 | −14.66 | 31% | 3.96 |
| catalog, 7.7 | −17.66 | −20.41 | −18.43 | −14.54 | −15.07 | 25% | 3.93 |
| catalog, 12 | −17.61 | −20.50 | −18.55 | −14.60 | −15.17 | 26% | 3.94 |
| catalog, 7.7, 0.9 of the separation | −20.99 | −22.86 | −21.60 | −17.02 | −18.21 | 25% | 3.90 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 7.7, 0.9 of the separation**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7, 0.9 of the separation | 121 | 56 | −7.39 | 1.72 | 0.00 | 0.00 | 3 | yes |
| catalog, 12 | 88 | 56 | −5.68 | 1.58 | +1.71 | 0.20 | 3 |  |
| catalog, 7.7 | 108 | 56 | −5.64 | 1.58 | +1.75 | 0.20 | 3 |  |
| catalog, 2 | 176 | 56 | −5.42 | 1.58 | +1.98 | 0.21 | 5 |  |
| catalog, no cut | 237 | 56 | −5.33 | 1.58 | +2.06 | 0.21 | 5 |  |
| 138 named | 106 | 56 | −5.20 | 1.45 | +2.20 | 0.31 | 4 |  |
| 138 | 106 | 56 | −3.11 | 0.95 | +4.28 | 0.83 | 2 |  |
| 79 named | 56 | 56 | −1.80 | 0.46 | +5.60 | 1.30 | 1 |  |
| 79, 0.9 of the separation | 62 | 56 | −1.58 | 0.16 | +5.81 | 1.63 | 0 |  |
| 79 | 56 | 56 | 0.00 | 0.00 | +7.39 | 1.72 | 0 |  |

25297 decoys fitted beside every catalog line: 58% have a ratio of 2 or more, 15% of 7.7 or more and 6% of 12 or more.

## 2 years

764 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 764 | 60 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 764 | 60 | −4.45 | −3.94 | −10.4 to +0.1 | 15 | 0 | −0.04 | +0.02 | −1.6 to +1.3 | 2 | 1 | −2.71 | −0.01 | −1.10 | −0.12 |
| 138 | 764 | 108 | −10.44 | −8.53 | −43.8 to −0.9 | 18 | 0 | −0.17 | −0.12 | −0.9 to +0.2 | 3 | 0 | −1.02 | −6.43 | −2.00 | −0.73 |
| 138 named | 764 | 108 | −15.67 | −13.09 | −57.5 to −1.0 | 18 | 0 | −0.22 | −0.12 | −2.2 to +1.3 | 10 | 2 | −4.08 | −6.53 | −3.13 | −0.87 |
| catalog, no cut | 764 | 272 | −17.14 | −14.09 | −66.5 to −0.9 | 18 | 0 | −0.16 | −0.10 | −2.5 to +1.3 | 7 | 2 | −4.04 | −7.65 | −0.06 | −0.89 |
| catalog, 2 | 764 | 185 | −17.22 | −14.20 | −66.4 to −1.0 | 18 | 0 | −0.23 | −0.16 | −2.5 to +1.3 | 9 | 2 | −4.08 | −7.66 | −1.66 | −0.94 |
| catalog, 7.7 | 764 | 111 | −17.28 | −14.35 | −66.0 to −1.0 | 18 | 0 | −0.25 | −0.12 | −2.3 to +1.3 | 11 | 2 | −4.14 | −7.58 | −3.48 | −0.99 |
| catalog, 12 | 764 | 92 | −17.20 | −14.35 | −65.7 to −1.0 | 18 | 0 | −0.21 | −0.09 | −2.1 to +1.3 | 10 | 2 | −4.10 | −7.47 | −3.98 | −0.98 |
| catalog, 7.7, 0.9 of the separation | 764 | 111 | −17.28 | −14.35 | −66.0 to −1.0 | 18 | 0 | −0.25 | −0.12 | −2.3 to +1.3 | 11 | 2 | −4.14 | −7.58 | −3.48 | −0.99 |
| triggered | 758 | 64 | −17.28 | −14.35 | −66.0 to −1.0 | 18 | 0 | −0.07 | −0.01 | −1.6 to +1.3 | 3 | 1 | −4.17 | −7.07 | −3.54 | −0.90 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 60% | 4.07 |
| 79 named | −6.15 | −7.43 | −3.48 | −1.03 | −4.11 | 60% | 4.02 |
| 138 | −9.93 | −9.44 | −10.98 | −11.78 | −10.05 | 56% | 4.09 |
| 138 named | −17.25 | −18.02 | −15.07 | −12.99 | −14.98 | 55% | 4.05 |
| catalog, no cut | −18.77 | −19.11 | −16.71 | −14.69 | −16.40 | 100% | 4.06 |
| catalog, 2 | −18.83 | −19.16 | −16.79 | −14.79 | −16.52 | 33% | 4.05 |
| catalog, 7.7 | −18.86 | −19.19 | −16.76 | −14.85 | −16.71 | 30% | 4.02 |
| catalog, 12 | −18.78 | −19.22 | −16.63 | −14.70 | −16.64 | 33% | 3.98 |
| catalog, 7.7, 0.9 of the separation | −18.86 | −19.19 | −16.76 | −14.85 | −16.71 | 30% | 4.02 |
| triggered | −18.87 | −19.19 | −16.76 | −14.84 | −16.71 | 52% | 4.02 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 12**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7 | 111 | 56 | −5.72 | 1.60 | 0.00 | 0.00 | 2 | yes |
| catalog, 7.7, 0.9 of the separation | 111 | 56 | −5.72 | 1.60 | 0.00 | 0.00 | 2 | yes |
| catalog, 2 | 185 | 56 | −5.69 | 1.60 | +0.04 | 0.01 | 2 | yes |
| catalog, 12 | 92 | 56 | −5.67 | 1.60 | +0.06 | 0.01 | 2 | yes |
| catalog, no cut | 272 | 56 | −5.62 | 1.60 | +0.11 | 0.02 | 2 |  |
| triggered | 64 | 56 | −5.60 | 1.61 | +0.12 | 0.03 | 1 |  |
| 138 named | 108 | 56 | −5.19 | 1.43 | +0.54 | 0.18 | 2 |  |
| 138 | 108 | 56 | −3.47 | 1.01 | +2.25 | 0.61 | 0 |  |
| 79 named | 60 | 56 | −1.46 | 0.38 | +4.27 | 1.27 | 1 |  |
| 79 | 60 | 56 | 0.00 | 0.00 | +5.72 | 1.60 | 0 |  |
| 79, 0.9 of the separation | 60 | 56 | 0.00 | 0.00 | +5.72 | 1.60 | 0 |  |

The trigger took the long list for 222 of 223 windows at the gaining gauges and 27 of 535 at the rest.

35908 decoys fitted beside every catalog line: 43% have a ratio of 2 or more, 8% of 7.7 or more and 3% of 12 or more.

## 5 years

465 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 465 | 64 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 465 | 66 | −3.28 | −2.85 | −9.6 to +0.1 | 16 | 0 | −0.08 | −0.00 | −1.5 to +0.4 | 2 | 0 | −2.25 | −0.01 | −0.84 | −0.11 |
| 138 | 465 | 115 | −11.40 | −9.22 | −46.7 to −1.1 | 18 | 0 | −0.26 | −0.20 | −1.0 to +0.1 | 7 | 0 | −1.56 | −6.64 | −2.19 | −0.80 |
| 138 named | 465 | 118 | −15.26 | −12.44 | −59.9 to −1.2 | 18 | 0 | −0.34 | −0.27 | −2.2 to +0.3 | 9 | 0 | −4.13 | −6.69 | −2.99 | −0.94 |
| catalog, no cut | 465 | 312 | −18.15 | −14.74 | −74.0 to −1.6 | 18 | 0 | −0.42 | −0.32 | −2.6 to +0.3 | 11 | 0 | −4.61 | −8.41 | −1.82 | −1.18 |
| catalog, 2 | 465 | 233 | −18.16 | −14.75 | −74.0 to −1.6 | 18 | 0 | −0.44 | −0.34 | −2.6 to +0.3 | 11 | 0 | −4.62 | −8.41 | −2.44 | −1.20 |
| catalog, 7.7 | 465 | 155 | −18.10 | −14.70 | −73.8 to −1.6 | 18 | 0 | −0.45 | −0.34 | −2.6 to +0.3 | 11 | 0 | −4.64 | −8.40 | −3.06 | −1.22 |
| catalog, 12 | 465 | 132 | −18.04 | −14.65 | −73.7 to −1.5 | 18 | 0 | −0.43 | −0.30 | −2.5 to +0.3 | 11 | 0 | −4.62 | −8.36 | −3.33 | −1.22 |
| catalog, 7.7, 0.9 of the separation | 465 | 155 | −18.15 | −14.70 | −73.8 to −1.6 | 18 | 0 | −0.45 | −0.34 | −2.6 to +0.3 | 11 | 0 | −4.68 | −8.40 | −3.07 | −1.23 |
| catalog, 7.7, steady | 465 | 135 | −17.11 | −14.09 | −68.5 to −1.6 | 18 | 0 | −0.44 | −0.31 | −2.5 to +0.2 | 13 | 0 | −3.88 | −8.29 | −3.19 | −1.19 |
| triggered | 462 | 69 | −18.10 | −14.70 | −73.8 to −1.6 | 18 | 0 | −0.10 | −0.02 | −1.5 to +0.4 | 2 | 0 | −4.47 | −7.77 | −3.30 | −1.05 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 75% | 3.49 |
| 79 named | −3.06 | −3.69 | −3.38 | −3.09 | −3.19 | 73% | 3.46 |
| 138 | −11.72 | −11.42 | −11.67 | −11.11 | −11.10 | 74% | 3.49 |
| 138 named | −15.40 | −15.74 | −15.60 | −14.73 | −14.86 | 73% | 3.47 |
| catalog, no cut | −18.49 | −18.61 | −18.42 | −17.66 | −17.58 | 100% | 3.45 |
| catalog, 2 | −18.49 | −18.63 | −18.44 | −17.65 | −17.60 | 49% | 3.44 |
| catalog, 7.7 | −18.38 | −18.66 | −18.37 | −17.56 | −17.56 | 45% | 3.42 |
| catalog, 12 | −18.29 | −18.67 | −18.29 | −17.45 | −17.50 | 48% | 3.44 |
| catalog, 7.7, 0.9 of the separation | −18.44 | −18.71 | −18.40 | −17.59 | −17.60 | 45% | 3.42 |
| catalog, 7.7, steady | −17.41 | −17.69 | −17.33 | −16.56 | −16.56 | 43% | 3.44 |
| triggered | −18.39 | −18.65 | −18.37 | −17.54 | −17.56 | 70% | 3.46 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 12**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7, 0.9 of the separation | 155 | 56 | −6.14 | 1.70 | 0.00 | 0.00 | 0 | yes |
| catalog, 2 | 233 | 56 | −6.14 | 1.71 | +0.00 | 0.02 | 0 | yes |
| catalog, 7.7 | 155 | 56 | −6.13 | 1.70 | +0.01 | 0.01 | 0 | yes |
| catalog, no cut | 312 | 56 | −6.12 | 1.71 | +0.02 | 0.02 | 0 | yes |
| catalog, 12 | 132 | 56 | −6.09 | 1.70 | +0.05 | 0.02 | 0 | yes |
| triggered | 69 | 56 | −5.88 | 1.72 | +0.26 | 0.05 | 0 |  |
| catalog, 7.7, steady | 135 | 56 | −5.80 | 1.60 | +0.34 | 0.11 | 0 |  |
| 138 named | 118 | 56 | −5.14 | 1.41 | +1.00 | 0.30 | 0 |  |
| 138 | 115 | 56 | −3.84 | 1.08 | +2.30 | 0.63 | 0 |  |
| 79 named | 66 | 56 | −1.11 | 0.28 | +5.03 | 1.44 | 0 |  |
| 79 | 64 | 56 | 0.00 | 0.00 | +6.14 | 1.70 | 0 |  |
| 79, 0.9 of the separation | 64 | 56 | 0.00 | 0.00 | +6.14 | 1.70 | 0 |  |

What the residual holds over the 3 years after the window: line energy in the third-diurnal and higher species, and lines beside no fitted constituent. Medians.

| Arm | Gaining | Rest |
| --- | --- | --- |
| 79, 0.9 of the separation | 45.1 mm, 57 | 3.3 mm, 14 |
| 79 named | 45.1 mm, 56 | 3.2 mm, 14 |
| 138 | 16.1 mm, 26 | 1.2 mm, 2 |
| 138 named | 15.5 mm, 26 | 1.2 mm, 2 |
| catalog, no cut | 7.2 mm, 9 | 1.0 mm, 1 |
| catalog, 2 | 7.1 mm, 10 | 1.0 mm, 1 |
| catalog, 7.7 | 7.1 mm, 11 | 0.9 mm, 1 |
| catalog, 12 | 7.2 mm, 11 | 0.9 mm, 1 |
| catalog, 7.7, 0.9 of the separation | 7.1 mm, 11 | 0.9 mm, 1 |
| catalog, 7.7, steady | 7.8 mm, 12 | 0.9 mm, 2 |
| triggered | 7.1 mm, 11 | 3.2 mm, 13 |

The trigger took the long list for 135 of 135 windows at the gaining gauges and 5 of 327 at the rest.

27435 decoys fitted beside every catalog line: 49% have a ratio of 2 or more, 11% of 7.7 or more and 5% of 12 or more. Of those at 7.7 or more, a yearly fit holds 1903, of which the steadiness filter keeps 45%; the other 1142 can't be judged by their yearly phases.

## 19 years

144 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 144 | 71 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 144 | 73 | −3.81 | −3.54 | −9.0 to −0.0 | 14 | 0 | −0.18 | −0.05 | −1.7 to −0.0 | 3 | 0 | −2.79 | −0.00 | −0.87 | −0.13 |
| 138 | 144 | 124 | −10.65 | −8.60 | −47.4 to −1.2 | 16 | 0 | −0.29 | −0.22 | −1.0 to +0.0 | 7 | 0 | −1.42 | −5.79 | −2.11 | −0.69 |
| 138 named | 144 | 126 | −15.16 | −11.81 | −59.9 to −1.3 | 16 | 0 | −0.48 | −0.35 | −2.4 to −0.0 | 11 | 0 | −4.56 | −5.86 | −3.04 | −0.88 |
| catalog, no cut | 144 | 319 | −18.52 | −14.39 | −75.8 to −1.9 | 16 | 0 | −0.74 | −0.61 | −3.1 to −0.1 | 20 | 0 | −5.21 | −7.70 | −3.44 | −1.24 |
| catalog, 2 | 144 | 262 | −18.53 | −14.40 | −75.8 to −1.9 | 16 | 0 | −0.74 | −0.62 | −3.1 to −0.1 | 20 | 0 | −5.20 | −7.70 | −3.55 | −1.24 |
| catalog, 7.7 | 144 | 208 | −18.44 | −14.34 | −75.8 to −1.9 | 16 | 0 | −0.73 | −0.61 | −3.1 to −0.1 | 20 | 0 | −5.16 | −7.69 | −3.55 | −1.22 |
| catalog, 12 | 144 | 186 | −18.39 | −14.28 | −75.8 to −1.9 | 16 | 0 | −0.72 | −0.62 | −3.1 to −0.1 | 20 | 0 | −5.14 | −7.69 | −3.47 | −1.21 |
| catalog, 7.7, 0.9 of the separation | 144 | 208 | −18.44 | −14.34 | −75.8 to −1.9 | 16 | 0 | −0.73 | −0.61 | −3.1 to −0.1 | 20 | 0 | −5.16 | −7.69 | −3.55 | −1.22 |
| catalog, 7.7, steady | 144 | 134 | −16.84 | −13.34 | −67.4 to −1.8 | 16 | 0 | −0.55 | −0.42 | −3.0 to +0.3 | 16 | 0 | −4.14 | −7.43 | −2.80 | −1.11 |
| triggered | 142 | 74 | −18.41 | −14.06 | −75.8 to −1.9 | 16 | 0 | −0.19 | −0.06 | −1.7 to −0.0 | 3 | 0 | −4.80 | −6.99 | −3.48 | −1.02 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 95% | 4.88 |
| 79 named | −3.88 | −3.53 | −3.23 | −3.82 | −4.53 | 95% | 4.90 |
| 138 | −9.62 | −10.82 | −11.64 | −11.17 | −10.07 | 93% | 4.94 |
| 138 named | −14.17 | −15.22 | −15.25 | −15.57 | −15.57 | 93% | 4.97 |
| catalog, no cut | −17.71 | −18.55 | −18.44 | −19.05 | −18.79 | 100% | 5.02 |
| catalog, 2 | −17.69 | −18.55 | −18.45 | −19.06 | −18.80 | 84% | 5.01 |
| catalog, 7.7 | −17.61 | −18.48 | −18.36 | −18.91 | −18.77 | 84% | 5.01 |
| catalog, 12 | −17.55 | −18.41 | −18.33 | −18.86 | −18.73 | 84% | 5.01 |
| catalog, 7.7, 0.9 of the separation | −17.61 | −18.48 | −18.36 | −18.91 | −18.77 | 84% | 5.01 |
| catalog, 7.7, steady | −16.00 | −16.88 | −16.97 | −17.29 | −17.00 | 82% | 5.04 |
| triggered | −17.58 | −18.41 | −18.36 | −18.84 | −19.09 | 93% | 4.96 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 12**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 2 | 262 | 52 | −6.21 | 1.78 | 0.00 | 0.00 | 0 | yes |
| catalog, no cut | 319 | 52 | −6.21 | 1.78 | +0.00 | 0.00 | 0 | yes |
| catalog, 7.7 | 208 | 52 | −6.18 | 1.77 | +0.03 | 0.01 | 0 | yes |
| catalog, 7.7, 0.9 of the separation | 208 | 52 | −6.18 | 1.77 | +0.03 | 0.01 | 0 | yes |
| catalog, 12 | 186 | 52 | −6.16 | 1.77 | +0.05 | 0.01 | 0 | yes |
| triggered | 74 | 52 | −5.80 | 1.79 | +0.41 | 0.06 | 0 |  |
| catalog, 7.7, steady | 134 | 52 | −5.56 | 1.61 | +0.65 | 0.18 | 0 |  |
| 138 named | 126 | 52 | −4.99 | 1.43 | +1.22 | 0.35 | 0 |  |
| 138 | 124 | 52 | −3.48 | 1.08 | +2.74 | 0.72 | 0 |  |
| 79 named | 73 | 52 | −1.30 | 0.32 | +4.91 | 1.51 | 0 |  |
| 79 | 71 | 52 | 0.00 | 0.00 | +6.21 | 1.78 | 0 |  |
| 79, 0.9 of the separation | 71 | 52 | 0.00 | 0.00 | +6.21 | 1.78 | 0 |  |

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

10224 decoys fitted beside every catalog line: 53% have a ratio of 2 or more, 17% of 7.7 or more and 10% of 12 or more. Of those at 7.7 or more, a yearly fit holds 883, of which the steadiness filter keeps 10%; the other 807 can't be judged by their yearly phases.

## Each gauge

The baseline's RMS on the years after a gauge's longest windows, each arm's difference, in millimeters, and the lines each arm keeps.

| Gauge | Gains | Years | 79 | 79, 0.9 of the separation | 79 named | 138 | 138 named | catalog, no cut | catalog, 2 | catalog, 7.7 | catalog, 12 | catalog, 7.7, 0.9 of the separation | catalog, 7.7, steady | triggered | Kept: 79 | Kept: 79, 0.9 of the separation | Kept: 79 named | Kept: 138 | Kept: 138 named | Kept: catalog, no cut | Kept: catalog, 2 | Kept: catalog, 7.7 | Kept: catalog, 12 | Kept: catalog, 7.7, 0.9 of the separation | Kept: catalog, 7.7, steady | Kept: triggered |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) |  | 19 | 21.9 | 0.00 | −0.07 | +0.02 | −0.06 | −0.09 | −0.10 | −0.09 | −0.09 | −0.09 | +0.27 | −0.07 | 71 | 71 | 73 | 107 | 110 | 319 | 193 | 102 | 85 | 102 | 49 | 73 |
| Kwajalein, Marshall Islands (`coops/1820000`) |  | 19 | 25.7 | 0.00 | −0.04 | −0.02 | −0.06 | −0.09 | −0.09 | −0.08 | −0.08 | −0.08 | +0.20 | −0.04 | 71 | 71 | 72 | 103 | 104 | 319 | 190 | 92 | 79 | 92 | 48 | 72 |
| Pago Pago, American Samoa (`coops/1770000`) |  | 19 | 19.6 | 0.00 | −0.02 | −0.01 | −0.03 | −0.13 | −0.14 | −0.14 | −0.13 | −0.14 | +0.04 | −0.01 | 69 | 69 | 71 | 99 | 100 | 319 | 179 | 93 | 76 | 93 | 56 | 71 |
| Eastport (`coops/8410140`) | yes | 19 | 78.9 | 0.00 | −5.52 | −2.24 | −7.95 | −8.84 | −8.84 | −8.81 | −8.80 | −8.81 | −8.19 | −8.81 | 73 | 73 | 75 | 128 | 130 | 319 | 281 | 241 | 228 | 241 | 168 | 241 |
| Boston (`coops/8443970`) | yes | 19 | 62.1 | 0.00 | −1.17 | −1.22 | −2.44 | −2.83 | −2.83 | −2.82 | −2.79 | −2.82 | −2.55 | −2.82 | 71 | 71 | 73 | 126 | 128 | 319 | 265 | 209 | 184 | 209 | 145 | 209 |
| The Battery (`coops/8518750`) |  | 19 | 72.8 | 0.00 | −0.02 | −0.59 | −0.61 | −1.01 | −1.02 | −0.99 | −0.95 | −0.99 | −0.79 | −0.37 | 71 | 71 | 73 | 127 | 129 | 319 | 275 | 216 | 189 | 216 | 134 | 74 |
| Philadelphia (`coops/8545240`) | yes | 19 | 104.7 | 0.00 | −1.68 | −4.86 | −6.70 | −8.19 | −8.18 | −8.15 | −8.08 | −8.15 | −7.03 | −8.15 | 72 | 72 | 74 | 128 | 130 | 319 | 289 | 242 | 226 | 242 | 181 | 242 |
| Baltimore (`coops/8574680`) |  | 19 | 79.7 | 0.00 | −0.02 | −0.03 | −0.05 | −0.13 | −0.13 | −0.10 | −0.10 | −0.10 | +0.02 | −0.02 | 71 | 71 | 73 | 112 | 114 | 319 | 215 | 133 | 109 | 133 | 65 | 73 |
| Sewells Point (`coops/8638610`) |  | 19 | 46.1 | 0.00 | −0.03 | −0.04 | −0.08 | −0.14 | −0.13 | −0.12 | −0.13 | −0.12 | +0.03 | −0.03 | 68 | 68 | 70 | 120 | 122 | 319 | 239 | 161 | 136 | 161 | 88 | 70 |
| Charleston (`coops/8665530`) |  | 19 | 58.3 | 0.00 | −0.29 | −0.61 | −0.91 | −1.38 | −1.38 | −1.37 | −1.35 | −1.37 | −0.92 | −0.29 | 72 | 72 | 74 | 127 | 129 | 319 | 262 | 200 | 181 | 200 | 110 | 74 |
| Key West (`coops/8724580`) |  | 19 | 20.5 | 0.00 | −0.05 | −0.18 | −0.23 | −0.34 | −0.34 | −0.35 | −0.34 | −0.35 | −0.27 | −0.05 | 74 | 74 | 76 | 131 | 133 | 319 | 255 | 201 | 183 | 201 | 134 | 76 |
| Pensacola (`coops/8729840`) |  | 19 | 30.5 | 0.00 | −0.24 | −0.11 | −0.35 | −0.43 | −0.43 | −0.44 | −0.43 | −0.44 | −0.24 | −0.24 | 72 | 72 | 74 | 113 | 114 | 319 | 213 | 116 | 95 | 116 | 57 | 74 |
| Grand Isle (`coops/8761724`) |  | 19 | 28.8 | 0.00 | −0.09 | −0.01 | −0.10 | −0.18 | −0.18 | −0.18 | −0.18 | −0.18 | −0.11 | −0.09 | 68 | 68 | 70 | 104 | 106 | 319 | 195 | 86 | 66 | 86 | 43 | 70 |
| Galveston Pier 21 (`coops/8771450`) |  | 19 | 49.6 | 0.00 | −0.22 | −0.09 | −0.31 | −0.36 | −0.37 | −0.37 | −0.35 | −0.37 | −0.15 | −0.22 | 67 | 67 | 69 | 102 | 105 | 319 | 198 | 103 | 84 | 103 | 48 | 69 |
| San Diego (`coops/9410170`) |  | 19 | 18.2 | 0.00 | −0.60 | −0.35 | −0.96 | −1.19 | −1.19 | −1.19 | −1.17 | −1.19 | −1.12 | −0.60 | 72 | 72 | 74 | 123 | 124 | 319 | 236 | 176 | 149 | 176 | 112 | 74 |
| South Beach (`coops/9435380`) |  | 19 | 31.6 | 0.00 | −0.73 | −0.71 | −1.45 | −1.81 | −1.81 | −1.81 | −1.80 | −1.81 | −1.63 | −0.73 | 72 | 72 | 74 | 128 | 130 | 319 | 259 | 200 | 184 | 200 | 141 | 74 |
| Friday Harbor (`coops/9449880`) |  | 19 | 42.9 | 0.00 | −1.66 | −0.75 | −2.44 | −3.08 | −3.08 | −3.08 | −3.07 | −3.08 | −3.00 | −1.66 | 74 | 74 | 76 | 130 | 132 | 319 | 277 | 234 | 214 | 234 | 184 | 76 |
| Anchorage (`coops/9455920`) | yes | 19 | 200.2 | 0.00 | −9.03 | −47.45 | −59.86 | −75.84 | −75.84 | −75.84 | −75.84 | −75.84 | −67.44 | −75.84 | 77 | 77 | 79 | 134 | 136 | 319 | 304 | 291 | 286 | 291 | 255 | 291 |
| Unalaska (`coops/9462620`) |  | 19 | 33.7 | 0.00 | −0.23 | −0.11 | −0.34 | −0.47 | −0.47 | −0.47 | −0.45 | −0.47 | −0.29 | −0.23 | 71 | 71 | 73 | 121 | 122 | 319 | 222 | 152 | 136 | 152 | 96 | 73 |
| Charlotte Amalie (`coops/9751639`) |  | 19 | 16.5 | 0.00 | −0.04 | −0.04 | −0.08 | −0.15 | −0.15 | −0.16 | −0.16 | −0.16 | −0.08 | −0.04 | 73 | 73 | 75 | 107 | 108 | 319 | 191 | 93 | 76 | 93 | 57 | 75 |
| Ålesund (`kartverket/AES`) |  | 19 | 47.2 | 0.00 | −0.04 | −0.30 | −0.34 | −0.55 | −0.56 | −0.56 | −0.56 | −0.56 | −0.38 | −0.04 | 69 | 69 | 71 | 123 | 126 | 319 | 259 | 213 | 196 | 213 | 138 | 71 |
| Andenes (`kartverket/ANX`) |  | 19 | 32.3 | 0.00 | −0.03 | −0.06 | −0.09 | −0.33 | −0.33 | −0.33 | −0.33 | −0.33 | −0.25 | −0.03 | 72 | 72 | 74 | 122 | 124 | 319 | 230 | 164 | 152 | 164 | 109 | 74 |
| Bergen (`kartverket/BGO`) |  | 19 | 37.6 | 0.00 | −0.02 | −0.56 | −0.60 | −0.85 | −0.85 | −0.84 | −0.82 | −0.84 | −0.68 | −0.02 | 67 | 67 | 69 | 122 | 124 | 319 | 266 | 228 | 214 | 228 | 167 | 69 |
| Bodø (`kartverket/BOO`) |  | 19 | 47.9 | 0.00 | −0.02 | −0.29 | −0.31 | −0.76 | −0.76 | −0.75 | −0.73 | −0.75 | −0.59 | −0.02 | 72 | 72 | 73 | 125 | 127 | 319 | 254 | 175 | 149 | 175 | 110 | 73 |
| Harstad (`kartverket/HAR`) |  | 19 | 31.4 | 0.00 | −0.04 | −0.38 | −0.42 | −0.71 | −0.72 | −0.72 | −0.71 | −0.72 | −0.61 | −0.04 | 73 | 73 | 75 | 126 | 128 | 319 | 261 | 200 | 187 | 200 | 133 | 75 |
| Heimsjøen (`kartverket/HEI`) |  | 19 | 39.2 | 0.00 | −0.03 | −0.28 | −0.32 | −0.64 | −0.65 | −0.65 | −0.65 | −0.65 | −0.54 | −0.03 | 71 | 71 | 73 | 125 | 127 | 319 | 271 | 230 | 209 | 230 | 153 | 73 |
| Hammerfest (`kartverket/HFT`) |  | 19 | 33.0 | 0.00 | −0.15 | −0.26 | −0.41 | −0.85 | −0.85 | −0.85 | −0.84 | −0.85 | −0.72 | −0.15 | 72 | 72 | 74 | 124 | 126 | 319 | 268 | 229 | 199 | 229 | 147 | 74 |
| Helgeroa (`kartverket/HRO`) |  | 19 | 62.4 | 0.00 | −0.27 | −0.28 | −0.56 | −0.66 | −0.66 | −0.62 | −0.63 | −0.62 | −0.34 | −0.27 | 64 | 64 | 65 | 117 | 118 | 319 | 246 | 172 | 140 | 172 | 91 | 65 |
| Honningsvåg (`kartverket/HVG`) |  | 19 | 32.1 | 0.00 | −0.20 | −0.18 | −0.39 | −0.83 | −0.83 | −0.83 | −0.82 | −0.83 | −0.67 | −0.20 | 71 | 71 | 73 | 123 | 125 | 319 | 261 | 215 | 195 | 215 | 133 | 73 |
| Kabelvåg (`kartverket/KAB`) |  | 19 | 51.7 | 0.00 | −0.02 | −0.45 | −0.48 | −1.03 | −1.03 | −1.01 | −1.00 | −1.01 | −0.83 | −0.02 | 71 | 71 | 73 | 127 | 129 | 319 | 272 | 223 | 196 | 223 | 136 | 73 |
| Kristiansund (`kartverket/KSU`) |  | 19 | 39.7 | 0.00 | −0.04 | −0.17 | −0.21 | −0.48 | −0.49 | −0.48 | −0.48 | −0.48 | −0.38 | −0.04 | 72 | 72 | 74 | 125 | 127 | 319 | 256 | 197 | 182 | 197 | 127 | 74 |
| Måløy (`kartverket/MAY`) |  | 19 | 41.2 | 0.00 | −0.04 | −0.15 | −0.19 | −0.36 | −0.36 | −0.37 | −0.36 | −0.37 | −0.18 | −0.04 | 67 | 67 | 69 | 121 | 123 | 319 | 259 | 205 | 182 | 205 | 118 | 69 |
| Mausund (`kartverket/MSU`) |  | 5 | 37.1 | 0.00 | −0.01 | −0.14 | −0.15 | −0.22 | −0.24 | −0.24 | −0.22 | −0.24 | −0.23 | −0.01 | 66 | 66 | 67 | 119 | 120 | 312 | 248 | 165 | 140 | 165 | 144 | 67 |
| Narvik (`kartverket/NVK`) | yes | 19 | 56.3 | 0.00 | −0.01 | −1.28 | −1.30 | −2.11 | −2.11 | −2.11 | −2.08 | −2.11 | −1.82 | −2.11 | 72 | 72 | 74 | 125 | 127 | 319 | 281 | 243 | 221 | 243 | 155 | 243 |
| Ny-Ålesund (`kartverket/NYA`) |  | 19 | 25.2 | 0.00 | −0.01 | −0.05 | −0.06 | −0.31 | −0.31 | −0.30 | −0.29 | −0.30 | −0.20 | −0.01 | 72 | 72 | 74 | 123 | 125 | 319 | 261 | 190 | 166 | 190 | 115 | 74 |
| Oscarsborg (`kartverket/OSC`) |  | 19 | 69.8 | 0.00 | −0.34 | −0.48 | −0.85 | −1.04 | −1.03 | −1.00 | −0.97 | −1.00 | −0.60 | −0.34 | 64 | 64 | 67 | 119 | 122 | 319 | 237 | 166 | 143 | 166 | 92 | 67 |
| Oslo (`kartverket/OSL`) |  | 5 | 75.5 | 0.00 | −0.23 | −0.62 | −0.86 | −0.88 | −0.95 | −1.10 | −1.05 | −1.14 | −0.94 | −0.23 | 58 | 58 | 60 | 108 | 110 | 312 | 212 | 126 | 105 | 134 | 111 | 60 |
| Rørvik (`kartverket/RVK`) |  | 19 | 41.7 | 0.00 | −0.04 | −0.25 | −0.29 | −0.58 | −0.59 | −0.59 | −0.60 | −0.59 | −0.48 | −0.04 | 73 | 73 | 75 | 125 | 127 | 319 | 271 | 224 | 201 | 224 | 147 | 75 |
| Stavanger (`kartverket/SVG`) | yes | 19 | 43.6 | 0.00 | −0.07 | −1.52 | −1.59 | −1.91 | −1.91 | −1.88 | −1.87 | −1.88 | −1.81 | −1.88 | 68 | 68 | 70 | 126 | 128 | 319 | 277 | 224 | 210 | 224 | 166 | 224 |
| Tromsø (`kartverket/TOS`) |  | 19 | 33.3 | 0.00 | −0.20 | −1.02 | −1.25 | −1.87 | −1.87 | −1.87 | −1.86 | −1.87 | −1.71 | −0.20 | 70 | 70 | 72 | 125 | 128 | 319 | 287 | 261 | 245 | 261 | 186 | 72 |
| Trondheim (`kartverket/TRD`) |  | 19 | 44.6 | 0.00 | −0.04 | −0.77 | −0.80 | −1.42 | −1.43 | −1.44 | −1.43 | −1.44 | −1.27 | −0.04 | 72 | 72 | 74 | 126 | 128 | 319 | 275 | 222 | 197 | 222 | 138 | 74 |
| Tregde (`kartverket/TRG`) |  | 19 | 53.7 | 0.00 | −0.21 | −0.16 | −0.38 | −0.43 | −0.43 | −0.40 | −0.38 | −0.40 | −0.19 | −0.21 | 63 | 63 | 65 | 119 | 121 | 319 | 239 | 173 | 148 | 173 | 90 | 65 |
| Vardø (`kartverket/VAW`) |  | 19 | 35.8 | 0.00 | −0.26 | −0.20 | −0.46 | −1.01 | −1.01 | −1.01 | −1.01 | −1.01 | −0.79 | −0.26 | 73 | 73 | 75 | 125 | 127 | 319 | 248 | 178 | 155 | 178 | 118 | 75 |
| Viker (`kartverket/VIK`) |  | 19 | 63.4 | 0.00 | −0.28 | −0.37 | −0.66 | −0.79 | −0.78 | −0.75 | −0.75 | −0.75 | −0.46 | −0.28 | 64 | 64 | 66 | 117 | 119 | 319 | 248 | 184 | 149 | 184 | 102 | 66 |
| Vlissingen (`rws/vlissingen`) | yes | 19 | 157.3 | 0.00 | −4.82 | −17.28 | −23.00 | −26.88 | −26.88 | −26.84 | −26.84 | −26.84 | −24.19 | −26.84 | 65 | 65 | 68 | 123 | 125 | 319 | 286 | 269 | 260 | 269 | 218 | 269 |
| Rilland, Bath (`rws/rilland.bath`) | yes | 5 | 197.1 | 0.00 | −6.61 | −21.41 | −28.94 | −33.23 | −33.15 | −32.92 | −32.92 | −32.92 | −30.81 | −32.92 | 61 | 61 | 62 | 117 | 119 | 312 | 271 | 226 | 203 | 226 | 200 | 226 |
| Hoek van Holland (`rws/hoekvanholland`) | yes | 19 | 139.2 | 0.00 | −1.86 | −13.81 | −16.06 | −19.36 | −19.36 | −19.30 | −19.30 | −19.30 | −18.59 | −19.30 | 66 | 66 | 67 | 123 | 126 | 319 | 287 | 264 | 249 | 264 | 208 | 264 |
| IJmuiden, buitenhaven (`rws/ijmuiden.buitenhaven`) | yes | 19 | 144.6 | 0.00 | −1.76 | −14.34 | −16.46 | −19.67 | −19.66 | −19.62 | −19.60 | −19.62 | −18.97 | −19.62 | 67 | 67 | 70 | 124 | 127 | 319 | 286 | 255 | 242 | 255 | 198 | 255 |
| Den Helder, Marsdiep (`rws/denhelder.marsdiep`) | yes | 19 | 128.3 | 0.00 | −1.60 | −9.76 | −11.60 | −13.89 | −13.88 | −13.85 | −13.80 | −13.85 | −13.00 | −13.29 | 67 | 67 | 69 | 124 | 127 | 319 | 286 | 258 | 244 | 258 | 204 | 259 |
| Harlingen, Waddenzee (`rws/harlingen.waddenzee`) | yes | 19 | 142.3 | 0.00 | −2.74 | −8.76 | −12.01 | −14.90 | −14.92 | −14.82 | −14.76 | −14.82 | −13.69 | −14.82 | 67 | 67 | 70 | 125 | 127 | 319 | 289 | 259 | 243 | 259 | 200 | 259 |
| Delfzijl (`rws/delfzijl`) | yes | 5 | 181.2 | 0.00 | −3.43 | −13.38 | −17.35 | −21.61 | −21.62 | −21.68 | −21.53 | −21.68 | −20.78 | −21.68 | 61 | 61 | 63 | 115 | 119 | 312 | 268 | 217 | 199 | 217 | 193 | 217 |
| BORKUM FISCHERBALJE (`pegelonline/9340020`) | yes | 19 | 141.1 | 0.00 | −4.34 | −5.89 | −10.83 | −12.93 | −12.95 | −12.88 | −12.72 | −12.88 | −11.25 | −12.88 | 67 | 67 | 69 | 124 | 126 | 319 | 287 | 259 | 240 | 259 | 198 | 259 |
| HELGOLAND BINNENHAFEN (`pegelonline/9510070`) | yes | 19 | 137.4 | 0.00 | −4.39 | −3.59 | −8.40 | −9.72 | −9.73 | −9.67 | −9.53 | −9.67 | −8.32 | −9.67 | 69 | 69 | 71 | 126 | 128 | 319 | 292 | 249 | 222 | 249 | 188 | 249 |
| CUXHAVEN STEUBENHÖFT (`pegelonline/5990020`) | yes | 19 | 178.0 | 0.00 | −6.08 | −8.44 | −15.33 | −18.49 | −18.51 | −18.13 | −18.09 | −18.13 | −16.55 | −18.13 | 65 | 65 | 69 | 126 | 129 | 319 | 296 | 253 | 234 | 253 | 196 | 253 |
| HUSUM (`pegelonline/9530020`) | yes | 19 | 218.9 | 0.00 | −7.36 | −11.64 | −20.31 | −24.78 | −24.78 | −24.38 | −24.29 | −24.38 | −22.43 | −24.38 | 70 | 70 | 72 | 127 | 130 | 319 | 296 | 243 | 226 | 243 | 167 | 243 |
| HAMBURG ST. PAULI (`pegelonline/5952050`) | yes | 19 | 286.4 | 0.00 | −8.52 | −18.36 | −28.66 | −36.06 | −36.06 | −35.95 | −35.90 | −35.95 | −33.60 | −35.95 | 65 | 65 | 68 | 126 | 129 | 319 | 292 | 263 | 252 | 263 | 205 | 263 |

## Robust weights

The lines two arms keep over a gauge's latest 19-year window, fitted again by the engine with robust weights, as the store's fit does after choosing its lines. The plain fit's RMS on the five years after, the robust fit's less it, and the largest difference of any constant between the two. Millimeters.

| Gauge | Gains | Arm | Kept | Plain | Robust less plain | Largest constant difference |
| --- | --- | --- | --- | --- | --- | --- |
| Honolulu (`coops/1612340`) |  | 79 | 70 | 21.9 | +0.09 | 1.3 |
| Honolulu (`coops/1612340`) |  | catalog, 7.7 | 98 | 21.8 | +0.09 | 1.3 |
| Eastport (`coops/8410140`) | yes | 79 | 74 | 80.6 | −0.19 | 2.4 |
| Eastport (`coops/8410140`) | yes | catalog, 7.7 | 241 | 70.0 | −0.29 | 2.5 |
| Philadelphia (`coops/8545240`) | yes | 79 | 71 | 106.5 | −1.36 | 9.8 |
| Philadelphia (`coops/8545240`) | yes | catalog, 7.7 | 253 | 97.9 | −1.62 | 10.4 |
| Charleston (`coops/8665530`) |  | 79 | 72 | 57.8 | −0.13 | 4.3 |
| Charleston (`coops/8665530`) |  | catalog, 7.7 | 213 | 56.4 | −0.20 | 4.4 |
| Galveston Pier 21 (`coops/8771450`) |  | 79 | 68 | 49.0 | −0.02 | 8.9 |
| Galveston Pier 21 (`coops/8771450`) |  | catalog, 7.7 | 107 | 48.6 | −0.03 | 8.6 |
| San Diego (`coops/9410170`) |  | 79 | 72 | 18.7 | +0.02 | 2.0 |
| San Diego (`coops/9410170`) |  | catalog, 7.7 | 176 | 17.3 | +0.02 | 2.0 |
| Anchorage (`coops/9455920`) | yes | 79 | 77 | 209.3 | +1.04 | 7.1 |
| Anchorage (`coops/9455920`) | yes | catalog, 7.7 | 291 | 131.1 | +0.62 | 4.3 |
| Bergen (`kartverket/BGO`) |  | 79 | 67 | 38.5 | +0.00 | 6.3 |
| Bergen (`kartverket/BGO`) |  | catalog, 7.7 | 232 | 37.7 | −0.00 | 6.3 |
| Tromsø (`kartverket/TOS`) |  | 79 | 70 | 34.5 | +0.00 | 3.7 |
| Tromsø (`kartverket/TOS`) |  | catalog, 7.7 | 263 | 32.7 | +0.01 | 3.8 |
| Vlissingen (`rws/vlissingen`) | yes | 79 | 65 | 162.5 | +0.09 | 15.4 |
| Vlissingen (`rws/vlissingen`) | yes | catalog, 7.7 | 262 | 133.4 | +0.22 | 18.1 |
| CUXHAVEN STEUBENHÖFT (`pegelonline/5990020`) | yes | 79 | 65 | 178.0 | +0.12 | 16.2 |
| CUXHAVEN STEUBENHÖFT (`pegelonline/5990020`) | yes | catalog, 7.7 | 253 | 159.9 | +0.19 | 17.1 |
| HAMBURG ST. PAULI (`pegelonline/5952050`) | yes | 79 | 65 | 286.4 | +0.55 | 13.4 |
| HAMBURG ST. PAULI (`pegelonline/5952050`) | yes | catalog, 7.7 | 263 | 250.5 | +0.45 | 14.9 |

## Sources

The levels are the store's hourly final values of these sources.

- **NOAA Center for Operational Oceanographic Products and Services (CO-OPS)** (`coops`): NOAA National Ocean Service, CO-OPS. [U.S. Government work, public domain](https://tidesandcurrents.noaa.gov/disclaimers.html).
- **Kartverket (Norwegian Mapping Authority), Hydrographic Service** (`kartverket`): Norwegian Mapping Authority, Hydrographic Service. [Creative Commons Attribution 4.0 International](https://kartverket.no/en/api-and-data/tides-and-water-level-data).
- **Rijkswaterstaat** (`rws`): Rijkswaterstaat. [CC0 1.0](https://rijkswaterstaatdata.nl/waterdata/).
- **PEGELONLINE (Wasserstraßen- und Schifffahrtsverwaltung des Bundes)** (`pegelonline`): Wasserstraßen- und Schifffahrtsverwaltung des Bundes (WSV), PEGELONLINE. [Datenlizenz Deutschland – Zero – Version 2.0](https://www.pegelonline.wsv.de/gast/nutzungsbedingungen).
- `pegelonline/5952050`: Wasserstraßen- und Schifffahrtsverwaltung des Bundes (WSV), PEGELONLINE; Hamburg Port Authority, via Wasserstraßen- und Schifffahrtsverwaltung des Bundes, www.kuestendaten.de.
