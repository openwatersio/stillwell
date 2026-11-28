# Choosing a fit's constituents: results at the added gauges

Written by `scripts/fit-rules.ts`. 69 gauges, of which 24 gain 1 mm or more from the 59 compounds in these fits, over each gauge's longest windows; the rest don't. Engine @slackwater/engine@1.0.0-beta.16, schureman nodal corrections. The fits, windows' two-thirds rule and scores are those of the [fit rules](fit-rules.md#method).

## Arms

- **79.** The candidates as the fit has them: the baseline every difference is from.
- **0.9 of the separation.** The Rayleigh test asks for 0.9 of a cycle over the window, not a whole one.
- **Named.** The naming rules: M1 for NO1; 2MN2 for L2, with NKM2 from 5 years; 2MK2 beside 2N2 from 5 years; under 5 years L2 and 2N2 held at what M2 and N2 imply, with 2MN2 and 2MK2 fitted to the rest; a compound with L2 as a parent under the catalog's name without it.
- **138.** The 59 compounds after the 79.
- **Catalog.** Every line of the engine's catalog the window separates, under the naming rules, with no cut or a ratio of 2, 7.7 or 12. M1A, M1B, O2 and NLK2 are left out, each being another name for a line the list has. The Rayleigh test takes them in the order of the candidates, the 59, the other lines that aren't compounds, then the other compounds, those of the fewest waves first.
- **Steady.** The catalog at 7.7 without the lines whose phase, over fits of each year of the window, has a circular standard deviation over 45°. Windows of 5 years or more.
- **Triggered.** The named 79 are fitted without the window's last year; where that year's residual has 9.2 mm or more of line energy in the third-diurnal and higher species, the cut the residual spectra set on these gauges, the window gets the catalog at 7.7, and otherwise the named 79. Windows of 2 years or more.

## 0.5 years

1180 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 1180 | 44 | −38.43 | −33.18 | −93.2 to −5.9 | 24 | 0 | −9.84 | −6.40 | −49.2 to +0.3 | 36 | 0 | −14.14 | −0.90 | −12.70 | −2.43 |
| 79 named | 1180 | 34 | −4.11 | −2.61 | −17.4 to −0.8 | 24 | 0 | −0.78 | −0.35 | −4.2 to +0.0 | 20 | 0 | −2.34 | −0.01 | −0.49 | −0.28 |
| 138 | 1180 | 60 | −0.57 | −0.04 | −6.8 to +5.8 | 8 | 5 | +0.31 | +0.20 | −0.0 to +2.4 | 0 | 6 | +0.58 | −1.41 | +0.01 | +0.06 |
| 138 named | 1180 | 60 | −4.99 | −2.72 | −19.4 to +1.1 | 22 | 1 | −0.48 | −0.07 | −4.0 to +0.7 | 16 | 1 | −1.83 | −1.52 | −0.61 | −0.26 |
| catalog, no cut | 1180 | 128 | −0.13 | +0.74 | −15.3 to +11.1 | 10 | 12 | +2.12 | +1.42 | −0.8 to +10.8 | 2 | 33 | −0.97 | −0.90 | +3.61 | +0.50 |
| catalog, 2 | 1180 | 88 | −0.27 | +0.46 | −14.2 to +11.1 | 10 | 12 | +1.87 | +0.95 | −2.1 to +10.8 | 3 | 28 | −1.28 | −0.97 | +1.59 | +0.35 |
| catalog, 7.7 | 1180 | 42 | +0.58 | +0.97 | −12.2 to +11.1 | 8 | 14 | +1.66 | +0.81 | −2.0 to +10.7 | 4 | 23 | −1.12 | −1.07 | +0.34 | +0.15 |
| catalog, 12 | 1180 | 32 | +1.05 | +1.35 | −11.7 to +11.1 | 9 | 15 | +1.66 | +0.56 | −1.9 to +11.0 | 4 | 23 | −1.01 | −1.03 | +0.27 | +0.07 |
| catalog, 7.7, 0.9 of the separation | 1180 | 53 | −41.74 | −38.37 | −94.5 to +7.8 | 23 | 1 | −9.92 | −7.51 | −50.9 to +0.8 | 37 | 1 | −15.47 | −1.56 | −14.25 | −2.43 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | −38.93 | −37.62 | −38.45 | −38.65 | −38.50 | 41% | 3.69 |
| 79 named | −4.13 | −5.01 | −4.52 | −3.35 | −3.52 | 32% | 19.56 |
| 138 | −0.83 | −0.40 | −0.30 | −0.74 | −0.57 | 18% | 19.04 |
| 138 named | −5.21 | −5.89 | −5.25 | −4.30 | −4.30 | 19% | 19.26 |
| catalog, no cut | −1.21 | +0.58 | +1.20 | −0.40 | −0.81 | 57% | 22.65 |
| catalog, 2 | −1.29 | +0.34 | +0.91 | −0.40 | −0.92 | 11% | 22.67 |
| catalog, 7.7 | −0.28 | +1.04 | +1.61 | +0.62 | −0.08 | 12% | 22.97 |
| catalog, 12 | +0.23 | +1.42 | +2.03 | +1.15 | +0.43 | 17% | 23.02 |
| catalog, 7.7, 0.9 of the separation | −43.37 | −38.57 | −40.15 | −43.56 | −43.01 | 14% | 4.11 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 7.7, 0.9 of the separation**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7, 0.9 of the separation | 53 | 69 | −20.99 | 2.79 | 0.00 | 0.00 | 2 | yes |
| 79, 0.9 of the separation | 44 | 69 | −19.78 | 2.47 | +1.20 | 0.56 | 0 |  |
| 138 named | 60 | 69 | −2.05 | 0.47 | +18.94 | 2.47 | 2 |  |
| 79 named | 34 | 69 | −1.94 | 0.34 | +19.05 | 2.59 | 0 |  |
| 79 | 33 | 69 | 0.00 | 0.00 | +20.99 | 2.79 | 0 |  |
| 138 | 60 | 69 | +0.00 | 0.21 | +20.99 | 2.69 | 11 |  |
| catalog, 2 | 88 | 69 | +1.13 | 0.54 | +22.11 | 2.68 | 40 |  |
| catalog, 7.7 | 42 | 69 | +1.29 | 0.49 | +22.27 | 2.76 | 37 |  |
| catalog, no cut | 128 | 69 | +1.34 | 0.55 | +22.32 | 2.68 | 45 |  |
| catalog, 12 | 32 | 69 | +1.44 | 0.47 | +22.43 | 2.79 | 38 |  |

17636 decoys fitted beside every catalog line: 46% have a ratio of 2 or more, 12% of 7.7 or more and 6% of 12 or more.

## 1 year

916 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 916 | 62 | −6.25 | −4.25 | −27.7 to +0.9 | 23 | 1 | −0.63 | −0.27 | −6.6 to +0.8 | 13 | 1 | −3.23 | −0.06 | −1.72 | −0.25 |
| 79 named | 916 | 57 | −2.67 | −1.60 | −15.4 to +0.9 | 16 | 3 | +0.04 | −0.01 | −1.4 to +2.8 | 6 | 4 | −1.02 | −0.00 | −0.50 | −0.06 |
| 138 | 916 | 96 | −5.90 | −2.21 | −23.2 to −0.1 | 22 | 0 | +0.19 | +0.11 | −0.5 to +1.9 | 0 | 4 | −0.23 | −3.58 | −1.17 | −0.28 |
| 138 named | 916 | 96 | −8.98 | −4.06 | −33.5 to +0.6 | 23 | 1 | +0.22 | +0.05 | −1.3 to +3.9 | 7 | 10 | −1.41 | −3.63 | −1.79 | −0.37 |
| catalog, no cut | 916 | 237 | −9.86 | −4.38 | −36.7 to +0.8 | 23 | 1 | +0.46 | +0.28 | −1.9 to +5.2 | 5 | 15 | −1.24 | −4.14 | +0.63 | −0.26 |
| catalog, 2 | 916 | 152 | −9.90 | −4.44 | −36.7 to +0.8 | 23 | 1 | +0.35 | +0.17 | −1.9 to +4.8 | 6 | 11 | −1.31 | −4.18 | −0.59 | −0.34 |
| catalog, 7.7 | 916 | 71 | −9.89 | −4.43 | −36.2 to +0.7 | 23 | 1 | +0.16 | −0.01 | −1.9 to +4.1 | 7 | 9 | −1.47 | −4.23 | −2.08 | −0.54 |
| catalog, 12 | 916 | 54 | −9.77 | −4.38 | −35.8 to +0.8 | 23 | 1 | +0.15 | −0.04 | −1.7 to +4.1 | 6 | 11 | −1.47 | −4.21 | −2.45 | −0.57 |
| catalog, 7.7, 0.9 of the separation | 916 | 78 | −17.29 | −10.92 | −52.1 to −2.2 | 24 | 0 | −0.46 | −0.25 | −4.9 to +4.1 | 16 | 7 | −4.94 | −4.54 | −2.76 | −0.84 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | −6.66 | −5.61 | −6.49 | −6.10 | −6.37 | 54% | 3.64 |
| 79 named | −2.54 | −5.06 | −3.65 | −0.77 | −1.27 | 48% | 4.27 |
| 138 | −6.26 | −5.19 | −5.06 | −6.82 | −6.15 | 31% | 4.36 |
| 138 named | −9.27 | −10.96 | −9.26 | −7.72 | −7.62 | 31% | 4.34 |
| catalog, no cut | −10.33 | −11.69 | −9.90 | −8.79 | −8.55 | 89% | 4.32 |
| catalog, 2 | −10.37 | −11.73 | −9.94 | −8.83 | −8.60 | 17% | 4.36 |
| catalog, 7.7 | −10.32 | −11.79 | −9.96 | −8.79 | −8.54 | 18% | 4.31 |
| catalog, 12 | −10.19 | −11.66 | −9.89 | −8.72 | −8.38 | 23% | 4.24 |
| catalog, 7.7, 0.9 of the separation | −18.43 | −18.45 | −17.62 | −15.85 | −16.07 | 19% | 3.74 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 7.7, 0.9 of the separation**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7, 0.9 of the separation | 78 | 69 | −6.31 | 1.47 | 0.00 | 0.00 | 7 | yes |
| catalog, 7.7 | 71 | 69 | −3.33 | 0.97 | +2.98 | 0.66 | 10 |  |
| catalog, 12 | 54 | 69 | −3.30 | 0.97 | +3.02 | 0.66 | 12 |  |
| catalog, 2 | 152 | 69 | −3.22 | 0.98 | +3.10 | 0.65 | 12 |  |
| catalog, no cut | 237 | 69 | −3.13 | 0.98 | +3.18 | 0.64 | 16 |  |
| 138 named | 96 | 69 | −2.98 | 0.90 | +3.33 | 0.71 | 11 |  |
| 79, 0.9 of the separation | 62 | 69 | −2.58 | 0.54 | +3.73 | 1.08 | 2 |  |
| 138 | 96 | 69 | −1.93 | 0.58 | +4.39 | 0.97 | 4 |  |
| 79 named | 57 | 69 | −0.90 | 0.33 | +5.41 | 1.22 | 7 |  |
| 79 | 57 | 69 | 0.00 | 0.00 | +6.31 | 1.47 | 0 |  |

29282 decoys fitted beside every catalog line: 53% have a ratio of 2 or more, 12% of 7.7 or more and 6% of 12 or more.

## 2 years

864 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 864 | 64 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 864 | 64 | −2.32 | −1.48 | −13.7 to +1.1 | 17 | 3 | +0.04 | −0.00 | −1.2 to +2.3 | 5 | 5 | −0.89 | −0.00 | −0.44 | −0.03 |
| 138 | 864 | 102 | −6.75 | −2.47 | −25.1 to −0.4 | 23 | 0 | −0.01 | +0.03 | −0.6 to +0.7 | 3 | 1 | −0.39 | −3.73 | −1.51 | −0.42 |
| 138 named | 864 | 102 | −9.45 | −4.01 | −32.2 to +0.6 | 22 | 1 | +0.03 | +0.02 | −1.2 to +2.4 | 9 | 6 | −1.40 | −3.74 | −2.07 | −0.45 |
| catalog, no cut | 864 | 272 | −11.30 | −4.88 | −36.7 to +0.4 | 23 | 0 | +0.11 | +0.16 | −3.0 to +2.7 | 7 | 10 | −1.43 | −4.80 | −0.28 | −0.48 |
| catalog, 2 | 864 | 167 | −11.31 | −4.88 | −36.7 to +0.4 | 23 | 0 | +0.05 | +0.05 | −3.0 to +2.7 | 7 | 10 | −1.47 | −4.81 | −1.15 | −0.55 |
| catalog, 7.7 | 864 | 88 | −11.21 | −4.81 | −36.4 to +0.4 | 23 | 0 | −0.02 | −0.02 | −2.9 to +2.4 | 9 | 7 | −1.53 | −4.81 | −2.01 | −0.65 |
| catalog, 12 | 864 | 71 | −11.05 | −4.62 | −36.1 to +0.5 | 23 | 1 | −0.00 | +0.00 | −2.8 to +2.4 | 7 | 6 | −1.52 | −4.75 | −2.21 | −0.64 |
| catalog, 7.7, 0.9 of the separation | 864 | 88 | −11.21 | −4.81 | −36.4 to +0.4 | 23 | 0 | −0.02 | −0.02 | −2.9 to +2.4 | 9 | 7 | −1.53 | −4.81 | −2.01 | −0.65 |
| triggered | 842 | 66 | −11.05 | −4.81 | −36.4 to +0.8 | 22 | 1 | +0.02 | −0.00 | −1.8 to +2.6 | 6 | 5 | −1.56 | −4.60 | −2.22 | −0.62 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 64% | 3.45 |
| 79 named | −3.28 | −3.87 | −1.85 | −0.51 | −2.07 | 63% | 3.25 |
| 138 | −6.56 | −6.11 | −6.82 | −7.69 | −6.56 | 42% | 3.54 |
| 138 named | −10.39 | −10.54 | −9.01 | −8.28 | −8.98 | 44% | 3.41 |
| catalog, no cut | −12.30 | −12.08 | −10.89 | −10.35 | −10.85 | 100% | 3.38 |
| catalog, 2 | −12.30 | −12.09 | −10.90 | −10.39 | −10.85 | 25% | 3.41 |
| catalog, 7.7 | −12.16 | −11.99 | −10.77 | −10.31 | −10.78 | 24% | 3.44 |
| catalog, 12 | −11.96 | −11.88 | −10.65 | −10.13 | −10.62 | 30% | 3.41 |
| catalog, 7.7, 0.9 of the separation | −12.16 | −11.99 | −10.77 | −10.31 | −10.78 | 24% | 3.44 |
| triggered | −11.97 | −11.84 | −10.69 | −10.15 | −10.55 | 47% | 3.40 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **triggered**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7 | 88 | 69 | −3.91 | 1.06 | 0.00 | 0.00 | 7 | yes |
| catalog, 7.7, 0.9 of the separation | 88 | 69 | −3.91 | 1.06 | 0.00 | 0.00 | 7 | yes |
| catalog, 2 | 167 | 69 | −3.90 | 1.06 | +0.01 | 0.02 | 10 | yes |
| catalog, no cut | 272 | 69 | −3.86 | 1.07 | +0.05 | 0.02 | 10 | yes |
| catalog, 12 | 71 | 69 | −3.85 | 1.05 | +0.06 | 0.01 | 7 | yes |
| triggered | 66 | 69 | −3.83 | 1.07 | +0.08 | 0.04 | 6 | yes |
| 138 named | 102 | 69 | −3.27 | 0.92 | +0.64 | 0.16 | 7 |  |
| 138 | 102 | 69 | −2.35 | 0.65 | +1.55 | 0.45 | 1 |  |
| 79 named | 64 | 69 | −0.78 | 0.29 | +3.13 | 0.83 | 8 |  |
| 79 | 64 | 69 | 0.00 | 0.00 | +3.91 | 1.06 | 0 |  |
| 79, 0.9 of the separation | 64 | 69 | 0.00 | 0.00 | +3.91 | 1.06 | 0 |  |

The trigger took the long list for 233 of 288 windows at the gaining gauges and 51 of 554 at the rest.

40593 decoys fitted beside every catalog line: 49% have a ratio of 2 or more, 11% of 7.7 or more and 5% of 12 or more.

## 5 years

534 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 534 | 67 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 534 | 69 | −1.72 | −1.00 | −9.9 to +1.7 | 16 | 1 | −0.03 | −0.00 | −0.9 to +0.9 | 2 | 2 | −0.86 | −0.00 | −0.35 | −0.04 |
| 138 | 534 | 110 | −8.16 | −3.34 | −27.6 to −0.8 | 24 | 0 | −0.06 | −0.01 | −0.8 to +1.4 | 4 | 1 | −0.97 | −3.92 | −1.92 | −0.52 |
| 138 named | 534 | 112 | −10.22 | −4.26 | −33.6 to +0.8 | 23 | 1 | −0.09 | −0.01 | −1.2 to +1.5 | 6 | 3 | −2.01 | −3.92 | −2.37 | −0.56 |
| catalog, no cut | 534 | 312 | −13.27 | −5.95 | −41.2 to +0.5 | 23 | 1 | −0.13 | −0.01 | −3.1 to +2.0 | 10 | 3 | −2.31 | −5.62 | −2.07 | −0.80 |
| catalog, 2 | 534 | 204 | −13.27 | −5.95 | −41.2 to +0.5 | 23 | 1 | −0.16 | −0.02 | −3.1 to +1.8 | 10 | 3 | −2.33 | −5.63 | −2.50 | −0.82 |
| catalog, 7.7 | 534 | 119 | −13.19 | −5.85 | −41.0 to +0.6 | 23 | 1 | −0.18 | −0.03 | −3.0 to +1.4 | 9 | 2 | −2.33 | −5.63 | −2.75 | −0.88 |
| catalog, 12 | 534 | 99 | −13.03 | −5.77 | −40.8 to +0.6 | 23 | 1 | −0.16 | −0.03 | −3.0 to +1.4 | 9 | 2 | −2.28 | −5.60 | −2.78 | −0.87 |
| catalog, 7.7, 0.9 of the separation | 534 | 119 | −13.33 | −5.85 | −41.0 to +0.6 | 23 | 1 | −0.19 | −0.03 | −3.0 to +1.4 | 9 | 2 | −2.41 | −5.63 | −2.78 | −0.88 |
| catalog, 7.7, steady | 534 | 98 | −12.39 | −5.11 | −36.7 to −0.9 | 24 | 0 | −0.23 | −0.03 | −2.9 to +0.4 | 9 | 0 | −2.01 | −5.55 | −2.81 | −0.85 |
| triggered | 517 | 71 | −12.93 | −5.89 | −41.0 to +1.0 | 22 | 1 | −0.11 | −0.01 | −2.7 to +0.9 | 4 | 1 | −2.27 | −5.40 | −3.05 | −0.80 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 78% | 2.85 |
| 79 named | −1.73 | −1.65 | −1.56 | −1.60 | −2.03 | 77% | 2.79 |
| 138 | −8.14 | −8.37 | −8.24 | −7.92 | −8.12 | 63% | 2.94 |
| 138 named | −10.24 | −10.40 | −10.16 | −9.83 | −10.49 | 63% | 2.94 |
| catalog, no cut | −13.32 | −13.38 | −13.19 | −12.83 | −13.64 | 100% | 3.01 |
| catalog, 2 | −13.32 | −13.41 | −13.17 | −12.83 | −13.62 | 37% | 3.01 |
| catalog, 7.7 | −13.22 | −13.33 | −13.12 | −12.77 | −13.50 | 39% | 3.05 |
| catalog, 12 | −13.04 | −13.19 | −12.99 | −12.66 | −13.30 | 44% | 3.08 |
| catalog, 7.7, 0.9 of the separation | −13.32 | −13.44 | −13.25 | −12.92 | −13.71 | 39% | 3.05 |
| catalog, 7.7, steady | −12.37 | −12.66 | −12.52 | −12.02 | −12.35 | 38% | 3.14 |
| triggered | −12.92 | −13.10 | −12.94 | −12.45 | −13.25 | 63% | 2.76 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 7.7**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, 7.7, 0.9 of the separation | 119 | 69 | −4.76 | 1.21 | 0.00 | 0.00 | 3 | yes |
| catalog, 2 | 204 | 69 | −4.72 | 1.20 | +0.04 | 0.03 | 4 | yes |
| catalog, 7.7 | 119 | 69 | −4.71 | 1.20 | +0.05 | 0.03 | 3 | yes |
| catalog, no cut | 312 | 69 | −4.70 | 1.21 | +0.06 | 0.03 | 4 | yes |
| catalog, 12 | 99 | 69 | −4.64 | 1.19 | +0.12 | 0.04 | 3 |  |
| triggered | 71 | 69 | −4.57 | 1.22 | +0.19 | 0.07 | 2 |  |
| catalog, 7.7, steady | 98 | 69 | −4.46 | 1.12 | +0.30 | 0.13 | 0 |  |
| 138 named | 112 | 69 | −3.61 | 0.95 | +1.14 | 0.28 | 4 |  |
| 138 | 110 | 69 | −2.88 | 0.75 | +1.88 | 0.49 | 1 |  |
| 79 named | 69 | 69 | −0.62 | 0.21 | +4.14 | 1.05 | 3 |  |
| 79 | 67 | 69 | 0.00 | 0.00 | +4.76 | 1.21 | 0 |  |
| 79, 0.9 of the separation | 67 | 69 | 0.00 | 0.00 | +4.76 | 1.21 | 0 |  |

What the residual holds over the 3 years after the window: line energy in the third-diurnal and higher species, and lines beside no fitted constituent. Medians.

| Arm | Gaining | Rest |
| --- | --- | --- |
| 79, 0.9 of the separation | 19.6 mm, 43 | 2.3 mm, 3 |
| 79 named | 19.6 mm, 43 | 2.3 mm, 3 |
| 138 | 13.7 mm, 21 | 1.9 mm, 2 |
| 138 named | 13.8 mm, 21 | 1.9 mm, 1 |
| catalog, no cut | 10.2 mm, 8 | 2.0 mm, 1 |
| catalog, 2 | 10.2 mm, 8 | 2.0 mm, 1 |
| catalog, 7.7 | 10.1 mm, 8 | 2.0 mm, 1 |
| catalog, 12 | 10.1 mm, 9 | 2.0 mm, 1 |
| catalog, 7.7, 0.9 of the separation | 10.0 mm, 8 | 2.0 mm, 1 |
| catalog, 7.7, steady | 9.6 mm, 10 | 2.0 mm, 2 |
| triggered | 10.4 mm, 11 | 2.3 mm, 3 |

The trigger took the long list for 151 of 182 windows at the gaining gauges and 23 of 335 at the rest.

31506 decoys fitted beside every catalog line: 52% have a ratio of 2 or more, 15% of 7.7 or more and 8% of 12 or more. Of those at 7.7 or more, a yearly fit holds 2683, of which the steadiness filter keeps 41%; the other 1948 can't be judged by their yearly phases.

## 19 years

138 windows.

| Arm | Windows | Kept | Gain: mean | median | range | better | worse | Rest: mean | median | range | better | worse | Semidiurnal | Third-diurnal and up | Height | Time (min) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 138 | 72 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.0 to 0.0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 79 named | 138 | 74 | −1.80 | −1.14 | −9.6 to −0.2 | 18 | 0 | −0.14 | −0.07 | −0.7 to +0.0 | 4 | 0 | −1.08 | −0.00 | −0.39 | −0.04 |
| 138 | 138 | 121 | −8.59 | −3.51 | −29.4 to −1.2 | 24 | 0 | −0.12 | −0.05 | −0.9 to +0.5 | 5 | 1 | −0.99 | −4.24 | −2.06 | −0.58 |
| 138 named | 138 | 123 | −10.77 | −4.98 | −32.8 to −1.5 | 24 | 0 | −0.26 | −0.12 | −1.3 to +0.4 | 11 | 0 | −2.26 | −4.25 | −2.59 | −0.64 |
| catalog, no cut | 138 | 319 | −14.48 | −7.21 | −39.4 to −2.4 | 24 | 0 | −0.50 | −0.27 | −3.9 to +0.4 | 13 | 0 | −2.70 | −6.26 | −3.63 | −0.98 |
| catalog, 2 | 138 | 233 | −14.46 | −7.21 | −39.4 to −2.4 | 24 | 0 | −0.50 | −0.27 | −3.9 to +0.4 | 13 | 0 | −2.70 | −6.26 | −3.67 | −0.98 |
| catalog, 7.7 | 138 | 163 | −14.39 | −7.17 | −39.4 to −2.4 | 24 | 0 | −0.49 | −0.27 | −3.9 to +0.5 | 13 | 1 | −2.65 | −6.26 | −3.65 | −1.00 |
| catalog, 12 | 138 | 140 | −14.36 | −7.13 | −39.4 to −2.4 | 24 | 0 | −0.48 | −0.27 | −3.9 to +0.4 | 13 | 0 | −2.63 | −6.25 | −3.60 | −0.98 |
| catalog, 7.7, 0.9 of the separation | 138 | 163 | −14.39 | −7.17 | −39.4 to −2.4 | 24 | 0 | −0.49 | −0.27 | −3.9 to +0.5 | 13 | 1 | −2.65 | −6.26 | −3.65 | −1.00 |
| catalog, 7.7, steady | 138 | 94 | −12.94 | −6.43 | −37.6 to −1.9 | 24 | 0 | −0.30 | −0.16 | −3.6 to +0.7 | 8 | 1 | −1.95 | −5.98 | −3.01 | −0.84 |
| triggered | 137 | 74 | −13.82 | −7.02 | −39.4 to −0.3 | 22 | 0 | −0.17 | −0.06 | −1.9 to +0.0 | 5 | 0 | −2.41 | −5.81 | −3.35 | −0.83 |

By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.

| Arm | Year 1 | Year 2 | Year 3 | Year 4 | Year 5 | Kept by every window | SD (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 79, 0.9 of the separation | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 59% | 2.20 |
| 79 named | −1.85 | −1.60 | −1.51 | −1.82 | −2.25 | 60% | 2.20 |
| 138 | −8.29 | −8.86 | −9.07 | −8.35 | −8.16 | 46% | 2.20 |
| 138 named | −10.59 | −10.78 | −10.80 | −10.51 | −10.94 | 46% | 2.20 |
| catalog, no cut | −14.41 | −13.90 | −14.24 | −14.31 | −15.29 | 100% | 2.20 |
| catalog, 2 | −14.40 | −13.85 | −14.26 | −14.27 | −15.26 | 37% | 2.21 |
| catalog, 7.7 | −14.37 | −13.82 | −14.20 | −14.16 | −15.14 | 44% | 2.26 |
| catalog, 12 | −14.34 | −13.79 | −14.16 | −14.13 | −15.10 | 70% | 2.25 |
| catalog, 7.7, 0.9 of the separation | −14.37 | −13.82 | −14.20 | −14.16 | −15.14 | 44% | 2.26 |
| catalog, 7.7, steady | −12.86 | −12.80 | −12.89 | −12.85 | −13.12 | 74% | 2.25 |
| triggered | −13.72 | −13.21 | −13.59 | −13.66 | −15.17 | 60% | 2.20 |

Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over 2 standard errors and over 0.1 mm. The rule takes the tied arm of the fewest lines: **catalog, 12**.

| Arm | Kept | Gauges | From the 79 | SE | From the best | SE | Worse by 0.5 | Tied |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| catalog, no cut | 319 | 67 | −5.51 | 1.30 | 0.00 | 0.00 | 0 | yes |
| catalog, 2 | 233 | 67 | −5.50 | 1.30 | +0.01 | 0.01 | 0 | yes |
| catalog, 7.7 | 163 | 67 | −5.47 | 1.29 | +0.04 | 0.02 | 1 | yes |
| catalog, 7.7, 0.9 of the separation | 163 | 67 | −5.47 | 1.29 | +0.04 | 0.02 | 1 | yes |
| catalog, 12 | 140 | 67 | −5.45 | 1.29 | +0.06 | 0.02 | 0 | yes |
| triggered | 74 | 67 | −5.06 | 1.31 | +0.45 | 0.09 | 0 |  |
| catalog, 7.7, steady | 94 | 67 | −4.83 | 1.17 | +0.68 | 0.17 | 1 |  |
| 138 named | 123 | 67 | −4.02 | 1.00 | +1.48 | 0.33 | 0 |  |
| 138 | 121 | 67 | −3.16 | 0.82 | +2.35 | 0.51 | 1 |  |
| 79 named | 74 | 67 | −0.73 | 0.19 | +4.77 | 1.16 | 0 |  |
| 79 | 72 | 67 | 0.00 | 0.00 | +5.51 | 1.30 | 0 |  |
| 79, 0.9 of the separation | 72 | 67 | 0.00 | 0.00 | +5.51 | 1.30 | 0 |  |

What the residual holds over the 3 years after the window: line energy in the third-diurnal and higher species, and lines beside no fitted constituent. Medians.

| Arm | Gaining | Rest |
| --- | --- | --- |
| 79, 0.9 of the separation | 20.8 mm, 44 | 2.3 mm, 3 |
| 79 named | 20.8 mm, 44 | 2.3 mm, 3 |
| 138 | 13.0 mm, 19 | 1.8 mm, 2 |
| 138 named | 13.1 mm, 20 | 1.8 mm, 2 |
| catalog, no cut | 7.2 mm, 7 | 1.5 mm, 1 |
| catalog, 2 | 7.2 mm, 7 | 1.5 mm, 1 |
| catalog, 7.7 | 7.2 mm, 7 | 1.5 mm, 1 |
| catalog, 12 | 7.2 mm, 8 | 1.5 mm, 1 |
| catalog, 7.7, 0.9 of the separation | 7.2 mm, 7 | 1.5 mm, 1 |
| catalog, 7.7, steady | 6.9 mm, 10 | 1.7 mm, 1 |
| triggered | 8.1 mm, 10 | 2.3 mm, 3 |

The trigger took the long list for 37 of 46 windows at the gaining gauges and 3 of 91 at the rest.

9798 decoys fitted beside every catalog line: 57% have a ratio of 2 or more, 21% of 7.7 or more and 14% of 12 or more. Of those at 7.7 or more, a yearly fit holds 978, of which the steadiness filter keeps 5%; the other 1110 can't be judged by their yearly phases.

## Each gauge

The baseline's RMS on the years after a gauge's longest windows, each arm's difference, in millimeters, and the lines each arm keeps.

| Gauge | Gains | Years | 79 | 79, 0.9 of the separation | 79 named | 138 | 138 named | catalog, no cut | catalog, 2 | catalog, 7.7 | catalog, 12 | catalog, 7.7, 0.9 of the separation | catalog, 7.7, steady | triggered | Kept: 79 | Kept: 79, 0.9 of the separation | Kept: 79 named | Kept: 138 | Kept: 138 named | Kept: catalog, no cut | Kept: catalog, 2 | Kept: catalog, 7.7 | Kept: catalog, 12 | Kept: catalog, 7.7, 0.9 of the separation | Kept: catalog, 7.7, steady | Kept: triggered |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Faraday (`uhslc/700`) |  | 19 | 48.5 | 0.00 | −0.24 | −0.05 | −0.29 | −0.39 | −0.39 | −0.31 | −0.27 | −0.31 | −0.31 | −0.24 | 73 | 73 | 75 | 119 | 121 | 319 | 226 | 137 | 119 | 137 | 65 | 75 |
| Wellington (`uhslc/071`) |  | 19 | 36.9 | 0.00 | −0.00 | −0.20 | −0.21 | −0.46 | −0.46 | −0.45 | −0.45 | −0.45 | +0.01 | −0.00 | 67 | 67 | 69 | 120 | 122 | 319 | 227 | 166 | 143 | 166 | 102 | 69 |
| Spring Bay (`uhslc/335`) |  | 19 | 25.4 | 0.00 | −0.07 | −0.05 | −0.12 | −0.34 | −0.34 | −0.33 | −0.33 | −0.33 | −0.18 | −0.07 | 72 | 72 | 74 | 115 | 117 | 319 | 209 | 148 | 127 | 148 | 87 | 74 |
| Fort Denison, Sydney (`uhslc/333`) |  | 19 | 20.9 | 0.00 | −0.08 | −0.13 | −0.21 | −0.50 | −0.50 | −0.49 | −0.49 | −0.49 | −0.31 | −0.08 | 71 | 71 | 73 | 124 | 126 | 319 | 251 | 184 | 157 | 184 | 100 | 73 |
| Brisbane (`uhslc/331`) | yes | 19 | 34.3 | 0.00 | −1.09 | −1.44 | −2.60 | −3.09 | −3.09 | −3.08 | −3.07 | −3.08 | −2.57 | −1.09 | 73 | 73 | 75 | 129 | 131 | 319 | 280 | 236 | 223 | 236 | 176 | 75 |
| Fremantle (`uhslc/175`) |  | 19 | 30.4 | 0.00 | −0.10 | −0.12 | −0.22 | −0.47 | −0.47 | −0.47 | −0.46 | −0.47 | −0.35 | −0.10 | 73 | 73 | 75 | 122 | 124 | 319 | 228 | 172 | 149 | 172 | 95 | 75 |
| Darwin (`uhslc/168`) | yes | 19 | 68.6 | 0.00 | −0.30 | −9.14 | −9.49 | −15.87 | −15.88 | −15.87 | −15.86 | −15.87 | −15.59 | −15.87 | 76 | 76 | 78 | 131 | 133 | 319 | 288 | 264 | 256 | 264 | 222 | 264 |
| Broome (`uhslc/166`) | yes | 19 | 61.2 | 0.00 | −1.19 | −7.62 | −8.98 | −12.43 | −12.42 | −12.42 | −12.39 | −12.42 | −12.15 | −12.42 | 74 | 74 | 76 | 131 | 133 | 319 | 285 | 261 | 252 | 261 | 215 | 261 |
| Port Hedland (`uhslc/169`) | yes | 19 | 46.8 | 0.00 | −0.57 | −3.93 | −4.58 | −6.57 | −6.58 | −6.58 | −6.58 | −6.58 | −6.28 | −6.58 | 75 | 75 | 77 | 131 | 133 | 319 | 289 | 249 | 242 | 249 | 183 | 249 |
| Townsville (`uhslc/334`) | yes | 19 | 37.3 | 0.00 | −0.29 | −1.20 | −1.50 | −2.40 | −2.40 | −2.37 | −2.36 | −2.37 | −1.89 | −0.29 | 73 | 73 | 75 | 128 | 130 | 319 | 278 | 230 | 212 | 230 | 161 | 75 |
| Booby Island (`uhslc/336`) | yes | 19 | 62.8 | 0.00 | −1.51 | −3.00 | −4.58 | −7.59 | −7.59 | −7.58 | −7.57 | −7.58 | −7.09 | −7.58 | 75 | 75 | 77 | 131 | 133 | 319 | 283 | 252 | 238 | 252 | 189 | 252 |
| Wyndham (`uhslc/165a`) | yes | 19 | 124.9 | 0.00 | −6.34 | −22.09 | −30.49 | −37.80 | −37.80 | −37.79 | −37.79 | −37.79 | −31.88 | −37.79 | 75 | 75 | 77 | 133 | 135 | 319 | 303 | 289 | 279 | 289 | 250 | 289 |
| Valparaiso (`uhslc/081`) |  | 19 | 28.8 | 0.00 | −0.02 | −0.03 | −0.05 | −0.16 | −0.16 | −0.16 | −0.16 | −0.16 | −0.14 | −0.02 | 68 | 68 | 70 | 103 | 105 | 319 | 184 | 100 | 81 | 100 | 54 | 70 |
| Puerto Montt (`uhslc/684`) | yes | 19 | 74.4 | 0.00 | −2.43 | −2.81 | −5.38 | −6.82 | −6.82 | −6.77 | −6.76 | −6.77 | −5.51 | −5.02 | 75 | 75 | 77 | 129 | 131 | 319 | 279 | 226 | 199 | 226 | 127 | 152 |
| Callao (`uhslc/093`) |  | 19 | 14.2 | 0.00 | −0.09 | −0.02 | −0.11 | −0.12 | −0.12 | −0.08 | −0.06 | −0.08 | +0.39 | −0.09 | 72 | 72 | 74 | 113 | 115 | 319 | 198 | 103 | 79 | 103 | 56 | 74 |
| Papeete (`uhslc/015`) |  | 19 | 19.9 | 0.00 | −0.00 | +0.02 | +0.02 | −0.08 | −0.09 | −0.08 | −0.06 | −0.08 | +0.48 | −0.00 | 69 | 69 | 70 | 100 | 100 | 319 | 193 | 108 | 85 | 108 | 45 | 70 |
| Rarotonga (`uhslc/023`) |  | 19 | 13.9 | 0.00 | −0.01 | −0.02 | −0.03 | −0.07 | −0.07 | −0.07 | −0.06 | −0.07 | +0.05 | −0.01 | 73 | 73 | 75 | 111 | 113 | 319 | 185 | 112 | 93 | 112 | 57 | 75 |
| Port Louis (`uhslc/103`) |  | 19 | 25.6 | 0.00 | −0.02 | −0.03 | −0.06 | −0.13 | −0.14 | −0.14 | −0.12 | −0.14 | +0.07 | −0.02 | 71 | 71 | 73 | 109 | 111 | 319 | 177 | 92 | 77 | 92 | 47 | 73 |
| Zanzibar (`uhslc/151`) |  | 19 | 28.0 | 0.00 | −0.18 | −0.80 | −0.96 | −1.84 | −1.84 | −1.80 | −1.78 | −1.80 | −1.48 | −0.18 | 73 | 73 | 75 | 120 | 122 | 319 | 223 | 152 | 135 | 152 | 103 | 75 |
| Lamu (`uhslc/149`) | yes | 19 | 28.9 | 0.00 | −0.36 | −1.26 | −1.68 | −3.02 | −3.02 | −3.03 | −3.01 | −3.03 | −2.50 | −0.36 | 76 | 76 | 78 | 132 | 134 | 319 | 294 | 247 | 229 | 247 | 175 | 78 |
| Cocos (`uhslc/171`) |  | 19 | 18.0 | 0.00 | −0.07 | −0.02 | −0.10 | −0.37 | −0.38 | −0.38 | −0.38 | −0.38 | −0.28 | −0.07 | 71 | 71 | 73 | 110 | 112 | 319 | 198 | 117 | 95 | 117 | 61 | 73 |
| Manila (`uhslc/370`) |  | 19 | 26.5 | 0.00 | −0.62 | −0.04 | −0.66 | −1.00 | −1.01 | −0.99 | −0.96 | −0.99 | −0.55 | −0.62 | 72 | 72 | 74 | 103 | 103 | 319 | 191 | 105 | 85 | 105 | 57 | 74 |
| Ko Lak (`uhslc/328`) |  | 19 | 49.6 | 0.00 | −0.52 | −0.20 | −0.72 | −0.97 | −0.97 | −0.94 | −0.88 | −0.94 | −0.18 | −0.52 | 71 | 71 | 73 | 111 | 111 | 319 | 203 | 126 | 108 | 126 | 73 | 73 |
| Geting (`uhslc/326a`) |  | 19 | 48.0 | 0.00 | −0.17 | −0.74 | −0.92 | −1.52 | −1.52 | −1.50 | −1.49 | −1.50 | −1.16 | −0.17 | 72 | 72 | 74 | 121 | 123 | 319 | 236 | 166 | 140 | 166 | 93 | 74 |
| Kuantan (`uhslc/322a`) | yes | 19 | 51.2 | 0.00 | −1.23 | −1.90 | −3.19 | −3.72 | −3.72 | −3.71 | −3.71 | −3.71 | −2.93 | −1.23 | 74 | 74 | 76 | 119 | 122 | 319 | 242 | 185 | 165 | 185 | 121 | 76 |
| Kelang (`uhslc/140a`) | yes | 19 | 117.3 | 0.00 | −0.29 | −5.36 | −5.62 | −7.59 | −7.59 | −7.58 | −7.50 | −7.58 | −6.58 | −7.46 | 74 | 74 | 76 | 132 | 133 | 319 | 296 | 273 | 257 | 273 | 202 | 279 |
| Tanjong Pagar (`uhslc/699`) | yes | 19 | 45.8 | 0.00 | −0.51 | −1.39 | −1.92 | −3.95 | −3.95 | −3.91 | −3.89 | −3.91 | −3.44 | −3.91 | 76 | 76 | 78 | 133 | 135 | 319 | 296 | 259 | 246 | 259 | 190 | 259 |
| Quarry Bay (`uhslc/329`) |  | 19 | 52.1 | 0.00 | −0.38 | −0.89 | −1.29 | −3.87 | −3.87 | −3.86 | −3.86 | −3.86 | −3.60 | −1.93 | 74 | 74 | 76 | 130 | 131 | 319 | 269 | 214 | 195 | 214 | 148 | 144 |
| Kota Kinabalu (`uhslc/386a`) |  | 19 | 25.7 | 0.00 | −0.75 | −0.10 | −0.86 | −1.17 | −1.17 | −1.18 | −1.17 | −1.18 | −1.08 | −0.75 | 72 | 72 | 74 | 112 | 113 | 319 | 206 | 129 | 118 | 129 | 78 | 74 |
| Sandakan (`uhslc/389a`) | yes | 19 | 34.1 | 0.00 | −0.80 | −1.25 | −2.08 | −4.34 | −4.32 | −4.22 | −4.16 | −4.22 | −3.63 | −4.22 | 74 | 74 | 76 | 125 | 127 | 319 | 268 | 213 | 196 | 214 | 147 | 213 |
| Naha (`uhslc/355`) |  | 19 | 17.9 | 0.00 | −0.17 | −0.08 | −0.26 | −0.39 | −0.39 | −0.38 | −0.37 | −0.38 | −0.26 | −0.17 | 72 | 72 | 74 | 118 | 120 | 319 | 232 | 169 | 150 | 169 | 103 | 74 |
| Nagasaki (`uhslc/362`) |  | 19 | 27.7 | 0.00 | −0.28 | −0.30 | −0.58 | −0.85 | −0.85 | −0.84 | −0.85 | −0.84 | −0.76 | −0.28 | 74 | 74 | 76 | 126 | 128 | 319 | 254 | 195 | 178 | 195 | 132 | 76 |
| Kushimoto (`uhslc/353`) |  | 19 | 30.6 | 0.00 | −0.10 | +0.01 | −0.09 | −0.12 | −0.12 | −0.12 | −0.09 | −0.12 | −0.12 | −0.10 | 74 | 74 | 75 | 116 | 118 | 319 | 215 | 137 | 122 | 137 | 62 | 75 |
| Toyama (`uhslc/349`) |  | 19 | 21.8 | 0.00 | −0.04 | −0.02 | −0.05 | −0.09 | −0.09 | −0.09 | −0.07 | −0.09 | +0.04 | −0.04 | 73 | 73 | 75 | 115 | 117 | 319 | 222 | 133 | 109 | 133 | 68 | 75 |
| Hakodate (`uhslc/364`) |  | 19 | 24.4 | 0.00 | −0.09 | −0.08 | −0.17 | −0.27 | −0.27 | −0.27 | −0.27 | −0.27 | −0.22 | −0.09 | 74 | 74 | 76 | 120 | 122 | 319 | 221 | 155 | 134 | 155 | 86 | 76 |
| Wakkanai (`uhslc/360`) |  | 19 | 28.7 | 0.00 | −0.09 | −0.06 | −0.15 | −0.25 | −0.26 | −0.25 | −0.24 | −0.25 | −0.16 | −0.09 | 74 | 74 | 76 | 124 | 126 | 319 | 235 | 162 | 140 | 162 | 91 | 76 |
| Abashiri (`uhslc/347`) |  | 19 | 24.6 | 0.00 | −0.29 | −0.10 | −0.40 | −0.55 | −0.55 | −0.55 | −0.55 | −0.55 | −0.46 | −0.29 | 74 | 74 | 76 | 119 | 121 | 319 | 239 | 156 | 140 | 156 | 107 | 76 |
| Ceuta (`uhslc/207`) |  | 19 | 26.4 | 0.00 | −0.06 | −0.35 | −0.40 | −0.66 | −0.66 | −0.65 | −0.64 | −0.65 | −0.49 | −0.06 | 71 | 71 | 73 | 121 | 123 | 319 | 247 | 168 | 140 | 168 | 83 | 73 |
| La Coruna (`uhslc/830`) |  | 19 | 69.0 | 0.00 | +0.00 | +0.39 | +0.40 | +0.37 | +0.39 | +0.55 | +0.42 | +0.55 | −0.24 | +0.00 | 69 | 69 | 71 | 106 | 108 | 319 | 194 | 102 | 79 | 102 | 45 | 71 |
| Ponta Delgada (`uhslc/211`) |  | 19 | 16.9 | 0.00 | −0.03 | −0.06 | −0.10 | −0.33 | −0.33 | −0.33 | −0.33 | −0.33 | +0.14 | −0.03 | 71 | 71 | 73 | 119 | 121 | 319 | 220 | 133 | 111 | 133 | 62 | 73 |
| St. John's (`uhslc/276`) |  | 19 | 68.2 | 0.00 | −0.01 | −0.11 | −0.12 | −0.20 | −0.19 | −0.17 | −0.17 | −0.17 | −0.04 | −0.01 | 72 | 72 | 74 | 117 | 119 | 319 | 206 | 118 | 95 | 118 | 66 | 74 |
| Churchill (`uhslc/274`) | yes | 19 | 95.9 | 0.00 | −0.33 | −2.26 | −2.61 | −3.79 | −3.79 | −3.74 | −3.71 | −3.74 | −3.63 | −1.12 | 69 | 69 | 71 | 127 | 129 | 319 | 286 | 243 | 228 | 243 | 170 | 156 |
| Prudhoe Bay (`uhslc/579`) |  | 19 | 42.5 | 0.00 | +0.00 | −0.04 | −0.04 | −0.08 | −0.09 | −0.08 | −0.08 | −0.08 | −0.05 | +0.00 | 66 | 66 | 67 | 104 | 105 | 319 | 197 | 97 | 83 | 97 | 45 | 67 |
| Victoria (`uhslc/543a`) | yes | 19 | 39.5 | 0.00 | −1.07 | −1.27 | −2.40 | −3.33 | −3.33 | −3.33 | −3.33 | −3.33 | −3.22 | −3.33 | 74 | 74 | 76 | 132 | 135 | 319 | 278 | 231 | 215 | 231 | 157 | 231 |
| Prince Rupert (`uhslc/540`) |  | 19 | 47.7 | 0.00 | −0.56 | −0.51 | −1.08 | −1.80 | −1.81 | −1.81 | −1.81 | −1.81 | −1.59 | −0.56 | 73 | 73 | 75 | 127 | 129 | 319 | 276 | 238 | 218 | 238 | 158 | 75 |
| Astoria (`uhslc/572a`) | yes | 19 | 43.4 | 0.00 | −1.06 | −2.15 | −3.27 | −4.73 | −4.73 | −4.72 | −4.72 | −4.72 | −4.24 | −4.72 | 75 | 75 | 77 | 132 | 134 | 319 | 298 | 267 | 253 | 267 | 211 | 267 |
| Balboa (`uhslc/302`) |  | 19 | 125.9 | 0.00 | −0.05 | −0.54 | −0.59 | −1.20 | −1.17 | −1.12 | −1.06 | −1.12 | −0.51 | −0.05 | 72 | 72 | 74 | 124 | 126 | 319 | 241 | 165 | 142 | 165 | 93 | 74 |
| San Juan (`uhslc/245`) |  | 19 | 18.3 | 0.00 | −0.05 | −0.04 | −0.09 | −0.23 | −0.23 | −0.23 | −0.22 | −0.23 | +0.13 | −0.05 | 73 | 73 | 75 | 122 | 124 | 319 | 223 | 148 | 123 | 148 | 67 | 75 |
| BREST (`refmar/3`) | yes | 19 | 48.5 | 0.00 | −1.25 | −3.09 | −4.45 | −5.92 | −5.92 | −5.92 | −5.90 | −5.92 | −5.67 | −5.92 | 71 | 71 | 73 | 126 | 128 | 319 | 280 | 233 | 219 | 233 | 173 | 233 |
| SAINT-MALO (`refmar/410`) | yes | 19 | 114.8 | 0.00 | −9.64 | −18.33 | −30.18 | −36.71 | −36.71 | −36.71 | −36.70 | −36.71 | −36.21 | −36.71 | 73 | 73 | 75 | 130 | 132 | 319 | 285 | 247 | 224 | 248 | 168 | 247 |
| LE HAVRE (`refmar/4`) | yes | 19 | 112.0 | 0.00 | −2.55 | −29.44 | −32.78 | −39.39 | −39.41 | −39.40 | −39.39 | −39.40 | −37.60 | −39.40 | 71 | 71 | 73 | 127 | 129 | 319 | 295 | 276 | 265 | 276 | 217 | 276 |
| DUNKERQUE (`refmar/2`) | yes | 19 | 137.8 | 0.00 | −3.66 | −16.32 | −20.55 | −23.44 | −23.44 | −23.44 | −23.41 | −23.44 | −20.61 | −23.44 | 66 | 66 | 68 | 124 | 126 | 319 | 288 | 256 | 243 | 256 | 200 | 256 |
| SAINT-NAZAIRE (`refmar/37`) | yes | 19 | 67.9 | 0.00 | −0.20 | −6.62 | −6.81 | −9.49 | −9.49 | −9.47 | −9.43 | −9.47 | −9.05 | −9.47 | 72 | 72 | 74 | 123 | 125 | 319 | 276 | 241 | 226 | 241 | 163 | 241 |
| NANTES (`refmar/399`) | yes | 19 | 227.2 | 0.00 | −2.50 | −22.83 | −26.26 | −39.19 | −38.92 | −38.32 | −38.19 | −38.32 | −32.89 | −38.32 | 69 | 69 | 70 | 124 | 125 | 319 | 285 | 258 | 245 | 258 | 203 | 258 |
| CORDEMAIS (`refmar/397`) | yes | 19 | 144.9 | 0.00 | −1.89 | −19.46 | −21.95 | −30.47 | −30.42 | −30.04 | −29.86 | −30.04 | −25.97 | −30.04 | 71 | 71 | 72 | 123 | 124 | 319 | 283 | 254 | 239 | 254 | 191 | 254 |
| LE PELLERIN (`refmar/398`) | yes | 19 | 187.4 | 0.00 | −2.23 | −21.89 | −25.01 | −35.94 | −35.71 | −35.32 | −35.25 | −35.32 | −29.44 | −35.32 | 71 | 71 | 73 | 125 | 127 | 319 | 285 | 252 | 242 | 252 | 199 | 252 |
| BAYONNE BOUCAU (`refmar/94`) |  | 19 | 53.8 | 0.00 | −0.17 | +0.52 | +0.39 | +0.02 | +0.03 | −0.04 | −0.02 | −0.04 | +0.67 | −0.04 | 72 | 72 | 74 | 125 | 127 | 319 | 280 | 232 | 208 | 232 | 126 | 232 |
| MARSEILLE (`refmar/524`) |  | 5 | 25.6 | 0.00 | +0.00 | +0.00 | +0.01 | +0.06 | +0.03 | −0.02 | −0.02 | −0.02 | −0.04 | −0.01 | 58 | 58 | 58 | 83 | 84 | 312 | 144 | 50 | 41 | 50 | 45 | 52 |
| TOULON (`refmar/68`) |  | 19 | 19.3 | 0.00 | −0.01 | −0.01 | −0.02 | −0.03 | −0.03 | −0.03 | −0.03 | −0.03 | −0.02 | −0.01 | 65 | 65 | 66 | 95 | 96 | 319 | 160 | 75 | 63 | 75 | 44 | 66 |
| NICE (`refmar/339`) |  | 5 | 16.2 | 0.00 | −0.00 | −0.01 | −0.01 | −0.01 | −0.02 | −0.02 | −0.02 | −0.02 | −0.00 | −0.00 | 61 | 61 | 63 | 97 | 96 | 312 | 170 | 75 | 65 | 75 | 67 | 63 |
| AJACCIO (`refmar/300`) |  | 19 | 17.0 | 0.00 | −0.01 | −0.01 | −0.02 | −0.05 | −0.06 | −0.05 | −0.04 | −0.05 | −0.03 | −0.01 | 66 | 66 | 67 | 99 | 99 | 319 | 183 | 84 | 70 | 84 | 50 | 67 |
| POINTE DES GALETS (`refmar/110`) |  | 19 | 26.8 | 0.00 | −0.01 | +0.05 | +0.03 | −0.04 | −0.04 | −0.09 | −0.06 | −0.09 | +0.22 | −0.01 | 66 | 66 | 68 | 99 | 99 | 319 | 186 | 88 | 65 | 88 | 34 | 68 |
| Ölands Norra Udde (`smhi/2083`) |  | 19 | 29.0 | 0.00 | −0.00 | +0.00 | +0.00 | +0.01 | +0.01 | +0.00 | −0.00 | +0.00 | +0.01 | −0.00 | 47 | 47 | 49 | 68 | 70 | 319 | 139 | 29 | 18 | 29 | 10 | 49 |
| Stockholm-Skeppsholmen (`smhi/2069`) |  | 19 | 29.0 | 0.00 | −0.00 | +0.00 | −0.00 | +0.02 | +0.01 | −0.01 | −0.01 | −0.01 | +0.03 | −0.00 | 44 | 44 | 48 | 72 | 74 | 319 | 139 | 29 | 18 | 29 | 11 | 48 |
| Kungsholmsfort (`smhi/2088`) |  | 19 | 53.0 | 0.00 | −0.01 | +0.00 | −0.01 | +0.01 | +0.00 | −0.03 | −0.04 | −0.03 | +0.05 | −0.01 | 54 | 54 | 54 | 75 | 77 | 319 | 143 | 37 | 25 | 37 | 10 | 54 |
| Ratan (`smhi/2056`) |  | 19 | 42.4 | 0.00 | +0.00 | +0.00 | +0.00 | +0.01 | +0.00 | −0.01 | −0.01 | −0.01 | −0.01 | +0.00 | 44 | 44 | 44 | 64 | 64 | 319 | 124 | 19 | 13 | 19 | 8 | 44 |
| Kalix-Storön (`smhi/2157`) |  | 19 | 54.4 | 0.00 | +0.00 | +0.00 | +0.00 | +0.02 | +0.01 | −0.00 | −0.00 | −0.00 | +0.01 | +0.00 | 34 | 34 | 35 | 61 | 60 | 319 | 131 | 22 | 13 | 22 | 8 | 35 |
| Smögen (`smhi/2111`) |  | 19 | 59.9 | 0.00 | −0.28 | −0.32 | −0.62 | −0.71 | −0.72 | −0.69 | −0.66 | −0.69 | −0.41 | −0.28 | 64 | 64 | 66 | 118 | 120 | 319 | 243 | 161 | 138 | 161 | 81 | 66 |
| Stenungsund (`smhi/2110`) |  | 19 | 65.1 | 0.00 | −0.26 | −0.29 | −0.56 | −0.62 | −0.64 | −0.60 | −0.58 | −0.60 | −0.21 | −0.26 | 60 | 60 | 63 | 108 | 111 | 319 | 225 | 137 | 108 | 137 | 63 | 63 |

## Sources

The levels are the store's hourly final values of these sources.

- **University of Hawaii Sea Level Center (UHSLC)** (`uhslc`): University of Hawaii Sea Level Center (UHSLC). [UHSLC data terms: free use and redistribution, not for legal use](https://uhslc.soest.hawaii.edu/datainfo/).
- **REFMAR (Shom)** (`refmar`): REFMAR, Shom (doi:10.17183/REFMAR). [Licence Ouverte / Open Licence 2.0 (Etalab)](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).
- **Swedish Meteorological and Hydrological Institute (SMHI)** (`smhi`): SMHI. [Creative Commons Attribution 4.0](https://www.smhi.se/data/om-smhis-data/villkor-for-anvandning).
- `uhslc/335`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/333`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/331`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/175`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/168`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/166`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/169`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/334`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/336`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/165a`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/023`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/171`: University of Hawaii Sea Level Center (UHSLC); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf).
- `uhslc/355`: University of Hawaii Sea Level Center (UHSLC); Japan Meteorological Agency.
- `uhslc/362`: University of Hawaii Sea Level Center (UHSLC); Japan Meteorological Agency.
- `uhslc/353`: University of Hawaii Sea Level Center (UHSLC); Japan Meteorological Agency.
- `uhslc/349`: University of Hawaii Sea Level Center (UHSLC); Japan Meteorological Agency.
- `uhslc/364`: University of Hawaii Sea Level Center (UHSLC); Japan Meteorological Agency.
- `uhslc/360`: University of Hawaii Sea Level Center (UHSLC); Japan Meteorological Agency.
- `uhslc/347`: University of Hawaii Sea Level Center (UHSLC); Japan Meteorological Agency.
- `refmar/3`: © Shom, Marine nationale; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/410`: © Shom, CCI Ille-et-Vilaine, CR Bretagne; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/4`: © Shom, HAROPA PORT | Le Havre; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/2`: © Shom, GPM Dunkerque; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/37`: © Shom, GPM Nantes Saint-Nazaire; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/399`: © GPM Nantes Saint-Nazaire; REFMAR, Shom (doi:10.17183/REFMAR#PARTENAIRES).
- `refmar/397`: © GPM Nantes Saint-Nazaire; REFMAR, Shom (doi:10.17183/REFMAR#PARTENAIRES).
- `refmar/398`: © GPM Nantes Saint-Nazaire; REFMAR, Shom (doi:10.17183/REFMAR#PARTENAIRES).
- `refmar/94`: © Shom, Région Nouvelle-Aquitaine; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/524`: © Shom, IGN; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/68`: © Shom, Marine nationale; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/339`: © Shom, CCI Nice Côte d'Azur, Département des Alpes maritimes; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/300`: © Shom, OCA, Marine nationale; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
- `refmar/110`: © Shom, DEAL Réunion, Météo-France, Grand Port Maritime de la Réunion; REFMAR, Shom (doi:10.17183/REFMAR#RONIM).
