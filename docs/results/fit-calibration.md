# Calibration of the harmonic fits against NOAA's constants

NOAA CO-OPS publishes harmonic constants for its own gauges, analyzed from its own observations of them, which the store holds as `coops`, under Schureman's nodal corrections, which the [fits](../fits.md) use too. This report fits 20 of those gauges from the store and compares the constants with NOAA's, constituent by constituent. It is written by [`scripts/calibrate-fits.ts`](../../scripts/calibrate-fits.ts) (`npm run calibrate:fits`), with every number in [fit-calibration.json](fit-calibration.json), and is run again whenever the method changes. [Checks](../contributing/checks.md#fit-calibration) says how to run it.

These fits ran with @slackwater/engine@2.0.0, method 5 of [`src/fit/`](../../src/fit/), Schureman's nodal corrections, and 2025 as the source's last year of final values.

## What is compared

NOAA's constants are from the CO-OPS metadata API (`/mdapi/prod/webapi/stations/<id>/harcon.json?units=metric`), which gives amplitudes in meters, to the millimeter, and Greenwich phase lags in UTC (`phase_GMT`), to a tenth of a degree. Each station's constants carry a comment naming the years they were analyzed from, which is the harmonic analysis period and not the station's tidal datum epoch. NOAA fits each year by itself by least squares, with the equilibrium argument taken at the start of the year and the node factors at mid-year, and publishes the vector average of the years ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), pp. 41 and 94). Its long-period constituents come from other spans, or are left out, as each comment says.

Three fits of the store's hourly final values are compared with them:

- **NOAA's years.** The store's method, [`fitSamples`](../../src/fit/window.ts), over the years NOAA analyzed. The years are the same, so the differences are the method's: one fit over all the years with node factors at each sample, robust weights, and the catalog's lines under the store's selection in place of NOAA's constituents.
- **Standard.** The fit the store publishes, `fitStation`: the 19 years before the held-out year. Its differences also hold whatever the tide has changed by between the two periods.
- **NOAA's method.** Each of NOAA's years fitted by itself, without robust weights, with NOAA's constituents and the node factors at mid-year, and the years vector averaged. It is a diagnostic: where it agrees with NOAA and the store's method doesn't, the method is the cause and not the data.

NOAA's method and the predictions from NOAA's constants take each constituent as NOAA defines it, which for the names in the CO-OPS adapter's [`HARMONIC_DEFINITIONS`](../../src/sources/coops/index.ts) is another line or nodal correction than the engine's catalog gives the name. The store's fits take the catalog's definitions, so the step to the store's constituents is also a step to those. The two differ for SIGMA1 at Anchorage, and for no other constituent compared here.

A constituent is **outside** where its amplitude or phase differs from NOAA's by more than the fit's 95% interval, widened in quadrature by half of NOAA's last digit (0.5 mm and 0.05°). NOAA publishes no intervals, so the test has only the fit's. The ratio in the tables is the difference over that widened half-width, the larger of amplitude's and phase's. The vector difference is the length of the difference of the two constants as vectors, which is the amplitude of the curve the two would predict apart. Constituents slower than 2.5° an hour are counted apart, since NOAA's are from other years.

## Summary

|  | NOAA's years | Standard, 19 years |
| --- | ---: | ---: |
| Constituents compared | 625 | 677 |
| Outside the fit's interval | 165 of 625 (26.4%) | 486 of 677 (71.8%) |
| Outside and over 1 mm apart | 102 | 292 |
| Median vector difference | 0.54 mm | 0.81 mm |
| Major constituents of 1 cm or more | 147, 31 outside | 147, 125 outside |
| Their amplitude difference, median and largest | 0.55% and 13.75% | 1.11% and 11.90% |
| Their phase difference, median and largest | 0.20° and 6.47° | 0.52° and 9.00° |

The major constituents are M2, S2, N2, K2, K1, O1, P1, Q1. Long-period constituents are left out of these counts and are in each station's table.

### What agrees

- **NOAA's method on the store's values gives NOAA's constants.** Fitted NOAA's way, 555 of 681 short-period constants are within 0.5 mm of NOAA's as vectors, which is half of NOAA's last digit, and 659 are within 1 mm. The major constituents of 1 cm or more differ by a median of 0.30% in amplitude and 0.05° in phase, and at most by 4.54% and 1.12°. Those constants score within 0.2 mm RMS of NOAA's own on the held-out year at each of the 20 stations. The comparison reads the store's hourly values with Schureman's corrections as the engine has them and Greenwich phase lags in UTC, so an error in any of the three would show here as a difference from NOAA.
- **The store's method over NOAA's years, on the major constituents.** Their amplitudes differ by a median of 0.55% and their phases by 0.20°. 31 of 147 are outside the fit's interval, and the next section says which steps of the method move them.
- **The standard fit predicts the held-out year better than NOAA's constants at 18 of 18 stations** whose NOAA analysis didn't read that year. It explains 72.1% to 99.9% of the tidal band's variance, the least at Baltimore.

- **The rest of the catalog.** With every line of the catalog, over the standard window and on the held-out year, the RMS is lower at 17 and higher at 0 of 20 stations, and falls most at Anchorage, by 81.4 mm. On the year before the window the RMS is lower at 17 and higher at 0 of 20 stations, and falls most at Anchorage, by 81.4 mm. Over NOAA's years, 5 or 6 at a station, on the held-out year the RMS is lower at 13 and higher at 3 of 18 stations (Kwajalein, Marshall Islands +0.2 mm, The Battery +0.2 mm, San Diego +0.4 mm), and falls most at Anchorage, by 70.2 mm. A change under 0.1 mm counts as neither. [The first three lists alone](#the-first-three-lists-alone) has each station.

### What differs, and why

In the fit of NOAA's years, 165 of 625 short-period constants are outside the fit's interval, counting the 6 NOAA publishes as zero, which the counts by constituent here leave out. The constituents most often outside are M1 (18), S1 (10), L2 (10), M2 (10), P1 (7), M4 (7), 2MK3 (7). [Where the differences come from](#where-the-differences-come-from) takes the method apart one step at a time, and the counts here are of the step that moves a constant furthest:

- **Robust weights.** With them the amplitude is higher than in the same fit without them for M2 at 15 of 20 (median +0.15%), S2 at 15 of 20 (median +0.17%), O1 at 15 of 20 (median +0.42%), M4 at 18 of 20 (median +2.27%). M2 moves most at Philadelphia (11.4 mm of 826), Anchorage (6.3 mm of 3505), The Battery (6.2 mm of 671). They are the largest of the four steps for 9 of M2's 10 outside and 6 of M4's 7 outside. On the held-out year they leave the tidal-band RMS lower at 7 and higher at 6 of 18, from −1.7 to +0.8 mm, a change under 0.1 mm counting as neither. NOAA's analysis has no such weights.
- **L2 is held as 2MN2.** The fit's lines have the line under both names, and selection keeps the earlier one or the one the naming rules give, with the node factor the engine gives that name and not NOAA's for L2. 10 of 19 are outside, and the step to the store's own lines is the largest for 7 of L2's 10 outside. That step changes the rest of the list too, so the fit of NOAA's years was run again with only the name changed back: as L2, 7 of 19 are outside. The name alone doesn't account for the difference.
- **2MK3 is held as MO3.** The fit's lines have the line under both names, and selection keeps the earlier one or the one the naming rules give, with the node factor the engine gives that name and not NOAA's for 2MK3. 7 of 15 are outside, and the step to the store's own lines is the largest for 6 of 2MK3's 7 outside. That step changes the rest of the list too, so the fit of NOAA's years was run again with only the name changed back: as 2MK3, 3 of 15 are outside. The name accounts for most of the difference.
- **Node factors at each sample.** K1's node factor changes within a year. Held at its mid-year value, as NOAA holds it, a K1 of 1 m alone leaves 5.7 to 8.3 mm in S1 and 3.0 to 4.2 mm in P1 in a one-year fit, depending on the year, and a K2 of 1 m leaves 12.7 to 18.9 mm in R2. With node factors at each sample the same fits leave at most 0.00 mm. A year fitted NOAA's way therefore puts that part of K1 and K2 into S1, P1 and R2. It is the largest step for 8 of S1's 10 outside, 4 of P1's 7 outside and 3 of R2's 3 outside: most of S1's, P1's and R2's.
- **One fit of all years.** Fitting the years together in place of averaging yearly fits is the largest step for 3 of L2's 10 outside, half or fewer, so it doesn't account for L2's.
- **The standard fit reads other years.** 486 of 677 of its constants are outside the interval, which 19 years make narrow. [Constituents across stations](#constituents-across-stations) gives how far the standard fit is from the store's own fit of NOAA's years, which is what the two periods differ by under one method: M2 is a median 2.4 mm from one period's fit to the other's and K1 1.5 mm.
- **NOAA defines SIGMA1 at Anchorage otherwise than the catalog.** NOAA's SIGMA1 is taken here as the catalog's sigma1 line with the nodal correction of O1 × 2, where the catalog's has another. No NOAA document gives the definition. NOAA's own hourly predictions for the gauge show which definition NOAA's software uses, since it makes them from its published constant of 47.0 mm at 24.4°. With NOAA's other constants taken out of them, the line left in them is 47.0 mm at 24.3° in 2006, 46.9 mm at 24.6° in 2010, 46.6 mm at 24.3° in 2015, 46.9 mm at 24.2° in 2019 and 46.9 mm at 24.3° in 2024 read under NOAA's definition, and 55.6 mm at 24.4° in 2006, 49.8 mm at 34.4° in 2010, 37.7 mm at 25.6° in 2015, 45.3 mm at 13.3° in 2019 and 55.3 mm at 22.6° in 2024 under the catalog's. The years are a quarter of the nodal cycle apart, so they hold the years in which the node factor is furthest from 1 and those in which the correction to the phase is largest. NOAA's definition gives NOAA's constant back within 0.40 mm in each year, inside NOAA's last digit of 1 mm, and the catalog's is up to 9.3 mm from it, so NOAA's predictions are made with the definition given here. The store's fit of NOAA's years holds the line as sigma1 under the catalog's, 9.3 mm from NOAA's 47 mm, and NOAA's method under NOAA's definition is 0.21 mm from it. Fitted to each of 19 whole years of the standard window by itself, with NOAA's constituents and node factors at each sample, the constant's amplitude has a standard deviation of 3.4 mm and its phase of 5.3° under the catalog's definition, and 5.0 mm and 12.2° under NOAA's; as vectors the years stand 5.0 and 9.8 mm from their average. A nodal correction a line doesn't follow leaves the 18.6-year cycle in its yearly constants, though the scatter also holds whatever else changed from year to year at this one gauge. The yearly constants scatter less under the catalog's definition, as those of a line that follows its correction would, and the store's fits keep the catalog's.
- **Long-period constituents.** NOAA takes Sa, Ssa, Mm, Msf and Mf from other spans than its analysis years, as each station's comment says, or publishes zero for them. They are in each station's table and in no count.
- **NOAA's method misses NOAA's constants by over 1 mm for 22 constants:** 10 at Boston, 7 at Anchorage, 4 at Eastport, 1 at South Beach. At Boston and Anchorage it is five or more, and this report doesn't find why. The least complete of Boston's years in the store is 2017, with 8,483 of 8,760 hours. The least complete of Anchorage's years in the store is 2013, with 8,673 of 8,760 hours.

### Defects

- **Lines held under another name take that name's node factor.** L2 is fitted as 2MN2, 2MK3 is fitted as MO3, MP1 is fitted as tau1, MNS2 is fitted as eps2, MLN2S2 is fitted as 3M2S2, 2ML2S2 is fitted as MnuS2, 2MLS4 is fitted as Mnu4, ML4 is fitted as 3MN4, SL4 is fitted as 2MSN4, 2NMLS6 is fitted as 3MNS6, MSL6 is fitted as 3MSN6, 2ML6 is fitted as 4MN6, 2MLNS6 is fitted as 4MS6, 3MLS6 is fitted as 2Mnu6, 4MLS8 is fitted as 3Mnu8, TK1 is fitted as pi1 and KP1 is fitted as phi1, under Schureman's corrections as the engine gives them for those names. With NOAA's names in their place and nothing else changed, the fit of NOAA's years scores the held-out year lower at 4 and higher at 2 of 18, from −2.1 to +5.5 mm, a change under 0.1 mm counting as neither.
- **Over NOAA's years the catalog's lines under the store's selection predict no worse than NOAA's constituents at any station**, by 1 mm RMS or more on the held-out year.
- **None shown in the engine's solver, in Schureman's corrections for the names NOAA uses, or in the phase convention.** NOAA's method run through them gives NOAA's constants, as above, except at Boston and at Anchorage, which are open. Each step from it to the store's method is a choice [Harmonic fits](../fits.md) makes, with its effect in the tables here.

## Stations

| Station | Name | Latitude | Tide | M2 (m) | K1 (m) | NOAA's years | Why it is here |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `coops/1612340` | Honolulu | 21.3°N | mixed, mainly semidiurnal (1.01) | 0.171 | 0.149 | 2014–2018 | Mixed tide in the open Pacific at 21°N; a gauge of the nodal comparison in docs/fits.md |
| `coops/1820000` | Kwajalein, Marshall Islands | 8.7°N | semidiurnal (0.23) | 0.467 | 0.101 | 2014–2018 | Semidiurnal tide on an atoll at 9°N, the lowest latitude; a gauge of the nodal comparison |
| `coops/1770000` | Pago Pago, American Samoa | 14.3°S | semidiurnal (0.16) | 0.377 | 0.043 | 2016–2019, 2022 | The only gauge south of the equator, at 14°S; NOAA's years aren't consecutive |
| `coops/8410140` | Eastport | 44.9°N | semidiurnal (0.09) | 2.648 | 0.155 | 2015–2019 | Large semidiurnal tide at the mouth of the Bay of Fundy, M2 2.6 m |
| `coops/8443970` | Boston | 42.4°N | semidiurnal (0.16) | 1.371 | 0.143 | 2015–2019 | Semidiurnal tide, M2 1.4 m, on a record from 1921 |
| `coops/8518750` | The Battery | 40.7°N | semidiurnal (0.19) | 0.671 | 0.103 | 2018–2022 | Semidiurnal tide in a harbor at a river's mouth |
| `coops/8545240` | Philadelphia | 39.9°N | semidiurnal (0.20) | 0.826 | 0.105 | 2016–2020 | Tidal river 160 km from the sea, with large shallow-water constituents |
| `coops/8574680` | Baltimore | 39.3°N | mixed, mainly semidiurnal (0.67) | 0.152 | 0.064 | 2017–2021 | Small tide at the head of an estuary, M2 0.15 m, under large weather-driven levels |
| `coops/8638610` | Sewells Point | 36.9°N | semidiurnal (0.22) | 0.350 | 0.051 | 2015–2019 | Semidiurnal tide at the mouth of Chesapeake Bay |
| `coops/8665530` | Charleston | 32.8°N | semidiurnal (0.21) | 0.767 | 0.105 | 2017–2021 | Semidiurnal tide on the South Atlantic Bight, on a record from 1901 |
| `coops/8724580` | Key West | 24.6°N | mixed, mainly semidiurnal (0.76) | 0.179 | 0.086 | 2018–2022 | Small mixed tide between the Atlantic and the Gulf of Mexico |
| `coops/8729840` | Pensacola | 30.4°N | diurnal (11.23) | 0.017 | 0.125 | 2018–2022 | Diurnal tide in the Gulf of Mexico; a gauge of the nodal comparison |
| `coops/8761724` | Grand Isle | 29.3°N | diurnal (9.31) | 0.017 | 0.122 | 2021–2025 | Diurnal tide on the Mississippi delta; NOAA's years run to the latest |
| `coops/8771450` | Galveston Pier 21 | 29.3°N | mixed, mainly diurnal (2.33) | 0.085 | 0.130 | 2021–2025 | Mixed, mainly diurnal tide in a bay on the western Gulf of Mexico |
| `coops/9410170` | San Diego | 32.7°N | mixed, mainly semidiurnal (0.72) | 0.542 | 0.337 | 2017–2021 | Mixed tide on the Pacific coast at 33°N, on a record from 1906 |
| `coops/9435380` | South Beach | 44.6°N | mixed, mainly semidiurnal (0.62) | 0.887 | 0.434 | 2007–2012 | Mixed tide on the open Pacific coast at 45°N; an earlier analysis, of six years |
| `coops/9449880` | Friday Harbor | 48.5°N | mixed, mainly diurnal (1.73) | 0.557 | 0.760 | 2011–2016 | Mixed, mainly diurnal tide in the Salish Sea, K1 0.76 m |
| `coops/9455920` | Anchorage | 61.2°N | semidiurnal (0.23) | 3.505 | 0.671 | 2012–2016 | The largest tide, M2 3.5 m at 61°N, with ice in winter; NOAA publishes 120 constituents |
| `coops/9462620` | Unalaska | 53.9°N | mixed, mainly diurnal (1.91) | 0.269 | 0.335 | 2020–2024 | Mixed, mainly diurnal tide in the Aleutians at 54°N |
| `coops/9751639` | Charlotte Amalie | 18.3°N | mixed, mainly diurnal (2.80) | 0.041 | 0.080 | 2007–2012 | Small mixed, mainly diurnal tide in the Caribbean, K1 0.08 m |

The tide is named from the form number, (K1 + O1) / (M2 + S2) of NOAA's amplitudes, in brackets: under 0.25 semidiurnal, to 1.5 mixed and mainly semidiurnal, to 3 mixed and mainly diurnal, and diurnal above.

## Variance explained

The share of the tidal band's variance each set of constants explains on the standard fit's held-out year, and the tidal-band RMS of what is left, both after the Godin filter ([Scores](../fits.md#scores)). NOAA's constants are predicted with the same predictor and Schureman's corrections. A figure in brackets is from constants whose analysis read the held-out year.

| Station | Held-out year | Standard | NOAA's years | NOAA's constants | Standard RMS (mm) | NOAA's years RMS (mm) | NOAA's constants RMS (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `coops/1612340` Honolulu | 2025 | 98.50% | 98.43% | 98.43% | 23.5 | 24.1 | 24.1 |
| `coops/1820000` Kwajalein, Marshall Islands | 2025 | 99.61% | 99.56% | 99.55% | 24.4 | 25.9 | 26.4 |
| `coops/1770000` Pago Pago, American Samoa | 2025 | 99.55% | 99.53% | 99.52% | 18.4 | 18.9 | 19.0 |
| `coops/8410140` Eastport | 2025 | 99.87% | 99.85% | 99.76% | 68.3 | 73.5 | 93.0 |
| `coops/8443970` Boston | 2025 | 99.67% | 99.65% | 99.58% | 57.0 | 58.4 | 64.1 |
| `coops/8518750` The Battery | 2025 | 97.94% | 97.82% | 97.68% | 71.4 | 73.6 | 75.9 |
| `coops/8545240` Philadelphia | 2025 | 97.57% | 97.45% | 96.44% | 98.6 | 101.0 | 119.5 |
| `coops/8574680` Baltimore | 2025 | 72.07% | 71.80% | 71.53% | 77.3 | 77.7 | 78.1 |
| `coops/8638610` Sewells Point | 2025 | 97.15% | 97.07% | 96.98% | 44.2 | 44.8 | 45.6 |
| `coops/8665530` Charleston | 2025 | 99.08% | 98.98% | 98.72% | 54.0 | 56.6 | 63.6 |
| `coops/8724580` Key West | 2025 | 98.66% | 98.63% | 98.48% | 19.7 | 19.9 | 20.9 |
| `coops/8729840` Pensacola | 2025 | 95.76% | 95.86% | 95.58% | 30.2 | 29.9 | 30.9 |
| `coops/8761724` Grand Isle | 2025 | 96.22% | (96.39%) | (96.22%) | 28.5 | (27.9) | (28.5) |
| `coops/8771450` Galveston Pier 21 | 2025 | 91.56% | (91.67%) | (91.43%) | 49.3 | (49.0) | (49.7) |
| `coops/9410170` San Diego | 2025 | 99.88% | 99.85% | 99.79% | 18.0 | 20.5 | 24.2 |
| `coops/9435380` South Beach | 2025 | 99.85% | 99.84% | 99.78% | 29.2 | 30.2 | 36.0 |
| `coops/9449880` Friday Harbor | 2025 | 99.76% | 99.73% | 99.52% | 40.2 | 43.0 | 57.3 |
| `coops/9455920` Anchorage | 2025 | 99.79% | 99.73% | 99.56% | 121.8 | 139.2 | 176.4 |
| `coops/9462620` Unalaska | 2025 | 99.23% | 99.08% | 98.96% | 34.0 | 37.1 | 39.5 |
| `coops/9751639` Charlotte Amalie | 2025 | 96.80% | 96.59% | 96.33% | 16.2 | 16.8 | 17.4 |

## Constituents across stations

For each of NOAA's constituents, over the stations where NOAA's amplitude is above zero and the fit kept the constituent: the median differences from NOAA's, without sign, and how many are outside the fit's interval. The last two columns are the standard fit against the store's own fit of NOAA's years, which is what the two periods differ by under one method, and NOAA's method on the store's values against NOAA's constants.

| Constituent | NOAA's years: stations | Amplitude (mm) | Amplitude (%) | Phase (°) | Vector (mm) | Outside | Standard: stations | Vector (mm) | Outside | Standard against NOAA's years: vector (mm) | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 17 | 8.32 | 9.0 | 3.88 | 14.20 | 13 | 18 | 8.75 | 15 | 10.75 | 12.54 |
| SSA | 13 | 5.09 | 9.5 | 2.82 | 5.83 | 3 | 15 | 5.54 | 8 | 7.49 | 5.83 |
| MM | 1 | 4.32 | 8.5 | 4.13 | 5.57 | 0 | 5 | 4.43 | 0 | 8.12 | 1.45 |
| MSF | 1 | 3.91 | 2.9 | 0.19 | 3.94 | 0 | 2 | 6.73 | 0 | 4.71 | 2.72 |
| MF | 2 | 0.42 | 3.5 | 3.56 | 0.83 | 0 | 8 | 2.10 | 0 | 1.12 | 1.37 |
| 2Q1 | 11 | 0.41 | 9.0 | 4.92 | 0.50 | 0 | 17 | 0.85 | 11 | 0.58 | 0.31 |
| SIGMA1 | 1 | 6.96 | 14.8 | 8.11 | 9.28 | 1 | 1 | 7.88 | 1 | 1.88 | 0.21 |
| Q1 | 20 | 0.37 | 1.9 | 0.66 | 0.59 | 1 | 20 | 0.95 | 15 | 0.65 | 0.32 |
| RHO | 15 | 0.28 | 5.5 | 3.12 | 0.51 | 0 | 20 | 0.61 | 8 | 0.36 | 0.33 |
| O1 | 20 | 0.40 | 0.4 | 0.16 | 0.60 | 4 | 20 | 1.06 | 18 | 0.96 | 0.33 |
| MP1 (as tau1) | 1 | 6.66 | 10.1 | 1.92 | 7.05 | 1 | 1 | 8.82 | 1 | 2.31 | 0.30 |
| M1 | 20 | 0.51 | 8.8 | 21.81 | 1.85 | 18 | 20 | 2.32 | 20 | 0.67 | 0.28 |
| CHI1 | 1 | 1.57 | 22.4 | 19.80 | 3.09 | 1 | 1 | 3.59 | 1 | 0.52 | 0.53 |
| TK1 (as pi1) | 1 | 1.36 | 15.1 | 5.17 | 1.61 | 0 | 1 | 1.39 | 1 | 0.82 | 1.58 |
| P1 | 20 | 0.42 | 1.1 | 0.53 | 0.85 | 7 | 20 | 0.90 | 13 | 0.72 | 0.36 |
| S1 | 17 | 0.78 | 9.5 | 4.00 | 1.28 | 10 | 20 | 1.60 | 17 | 0.86 | 0.26 |
| K1 | 20 | 0.40 | 0.2 | 0.15 | 0.63 | 3 | 20 | 1.60 | 17 | 1.53 | 0.30 |
| KP1 (as phi1) | 1 | 3.42 | 85.4 | 25.99 | 4.21 | 1 | 1 | 1.45 | 1 | 3.56 | 1.35 |
| THETA1 | 1 | 1.02 | 8.5 | 0.14 | 1.02 | 0 | 1 | 4.06 | 1 | 3.71 | 0.20 |
| J1 | 17 | 0.40 | 5.9 | 1.33 | 0.42 | 0 | 19 | 0.73 | 13 | 0.59 | 0.24 |
| 2PO1 | 1 | 0.47 | 2.6 | 7.00 | 2.22 | 0 | 1 | 4.79 | 1 | 3.89 | 0.67 |
| SO1 | 1 | 0.06 | 0.1 | 2.73 | 3.53 | 1 | 1 | 2.75 | 1 | 5.34 | 0.44 |
| OO1 | 15 | 0.46 | 4.6 | 0.89 | 0.55 | 1 | 19 | 0.59 | 7 | 0.46 | 0.33 |
| 2NS2 | 1 | 1.25 | 13.9 | 8.52 | 1.76 | 0 | 1 | 1.24 | 0 | 0.61 | 0.37 |
| MLN2S2 (as 3M2S2) | 1 | 1.65 | 4.2 | 179.68 | 79.65 | 1 | 1 | 83.55 | 1 | 4.14 | 0.26 |
| OO2 | 1 | 0.37 | 1.5 | 0.20 | 0.38 | 0 | 1 | 1.95 | 1 | 1.74 | 0.41 |
| MNS2 (as eps2) | 1 | 1.02 | 1.7 | 2.41 | 2.71 | 1 | 1 | 4.41 | 1 | 4.41 | 0.34 |
| 2ML2S2 (as MnuS2) | 1 | 2.14 | 8.6 | 179.71 | 52.14 | 1 | 1 | 55.22 | 1 | 3.10 | 0.78 |
| 2N2 | 19 | 0.39 | 2.4 | 0.66 | 0.43 | 6 | 19 | 1.48 | 13 | 0.76 | 0.33 |
| MU2 | 20 | 0.41 | 4.1 | 1.47 | 0.52 | 3 | 20 | 0.67 | 13 | 0.46 | 0.23 |
| N2 | 20 | 0.22 | 0.3 | 0.12 | 0.30 | 1 | 20 | 1.25 | 17 | 1.40 | 0.26 |
| NU2 | 20 | 0.42 | 3.5 | 0.84 | 0.51 | 5 | 20 | 0.70 | 13 | 0.31 | 0.27 |
| OP2 | 1 | 1.53 | 21.9 | 23.62 | 3.51 | 1 | 1 | 8.92 | 1 | 5.99 | 0.70 |
| M2 | 20 | 0.72 | 0.3 | 0.14 | 0.92 | 10 | 20 | 2.05 | 20 | 2.44 | 0.43 |
| MKS2 | 1 | 2.69 | 16.8 | 2.85 | 2.78 | 1 | 1 | 3.44 | 1 | 5.64 | 1.49 |
| M2KS2 | 0 |  |  |  |  | 0 | 1 | 7.28 | 1 |  | 0.43 |
| LAM2 | 15 | 0.21 | 4.6 | 2.46 | 0.58 | 2 | 18 | 0.49 | 11 | 0.44 | 0.15 |
| L2 (as 2MN2) | 19 | 0.49 | 4.9 | 0.81 | 1.08 | 10 | 19 | 1.56 | 15 | 1.85 | 0.31 |
| T2 | 19 | 0.28 | 4.9 | 1.36 | 0.34 | 2 | 20 | 0.73 | 11 | 0.64 | 0.25 |
| S2 | 20 | 0.42 | 0.6 | 0.14 | 0.47 | 4 | 20 | 1.25 | 17 | 1.11 | 0.36 |
| R2 | 9 | 0.38 | 12.5 | 5.17 | 0.80 | 3 | 16 | 0.77 | 11 | 0.41 | 0.31 |
| K2 | 20 | 0.30 | 1.2 | 0.36 | 0.43 | 1 | 20 | 1.16 | 15 | 0.89 | 0.31 |
| MSN2 | 1 | 1.00 | 2.0 | 1.83 | 1.87 | 0 | 1 | 2.98 | 1 | 4.63 | 0.68 |
| 2SM2 | 7 | 0.35 | 8.0 | 3.91 | 0.47 | 0 | 12 | 0.56 | 4 | 0.31 | 0.39 |
| SKM2 | 1 | 0.30 | 1.3 | 2.49 | 1.09 | 0 | 1 | 2.13 | 1 | 1.57 | 0.40 |
| NO3 | 1 | 0.34 | 0.8 | 0.09 | 0.34 | 0 | 1 | 2.41 | 1 | 2.75 | 0.28 |
| 2MK3 (as MO3) | 15 | 0.37 | 8.9 | 2.89 | 0.59 | 7 | 16 | 0.57 | 12 | 0.52 | 0.34 |
| M3 | 16 | 0.36 | 8.5 | 1.88 | 0.38 | 1 | 16 | 0.54 | 12 | 0.50 | 0.30 |
| SO3 | 1 | 0.75 | 1.4 | 0.12 | 0.76 | 0 | 1 | 6.87 | 1 | 6.45 | 0.25 |
| MK3 | 17 | 0.30 | 11.7 | 1.19 | 0.38 | 5 | 18 | 0.36 | 9 | 0.32 | 0.21 |
| SK3 | 1 | 0.43 | 1.0 | 0.68 | 0.66 | 0 | 1 | 2.44 | 1 | 1.88 | 0.48 |
| N4 | 1 | 0.46 | 2.6 | 1.20 | 0.60 | 0 | 1 | 0.47 | 0 | 0.44 | 0.05 |
| 3MS4 | 1 | 0.42 | 1.1 | 1.19 | 0.88 | 0 | 1 | 3.12 | 1 | 2.40 | 0.43 |
| MN4 | 19 | 0.19 | 3.3 | 1.48 | 0.38 | 3 | 19 | 0.35 | 10 | 0.29 | 0.17 |
| 2MLS4 (as Mnu4) | 1 | 2.54 | 9.1 | 178.28 | 58.53 | 1 | 1 | 58.29 | 1 | 0.28 | 0.26 |
| M4 | 20 | 0.27 | 2.4 | 0.97 | 0.40 | 7 | 20 | 0.58 | 18 | 0.42 | 0.22 |
| SN4 | 1 | 0.74 | 3.4 | 0.91 | 0.82 | 0 | 1 | 1.17 | 1 | 0.82 | 0.27 |
| ML4 (as 3MN4) | 1 | 0.89 | 3.2 | 179.05 | 55.11 | 1 | 1 | 57.98 | 1 | 2.89 | 0.54 |
| MS4 | 20 | 0.27 | 7.8 | 1.61 | 0.35 | 2 | 20 | 0.46 | 17 | 0.33 | 0.25 |
| MK4 | 1 | 0.77 | 1.8 | 0.27 | 0.80 | 0 | 1 | 3.47 | 1 | 2.85 | 0.08 |
| SL4 (as 2MSN4) | 1 | 1.41 | 6.7 | 178.79 | 40.59 | 1 | 1 | 43.73 | 1 | 3.15 | 0.10 |
| S4 | 17 | 0.24 | 17.8 | 3.03 | 0.26 | 1 | 17 | 0.35 | 11 | 0.23 | 0.25 |
| MNO5 | 1 | 0.04 | 0.2 | 0.42 | 0.15 | 0 | 1 | 2.14 | 1 | 2.25 | 0.36 |
| 2MO5 | 1 | 0.45 | 1.3 | 0.67 | 0.60 | 0 | 1 | 4.85 | 1 | 5.12 | 0.36 |
| 3MP5 | 1 | 0.57 | 2.6 | 1.26 | 0.74 | 0 | 1 | 1.64 | 1 | 2.07 | 0.20 |
| MNK5 | 1 | 0.62 | 3.0 | 0.72 | 0.68 | 0 | 1 | 2.66 | 1 | 1.99 | 0.60 |
| 2MP5 | 1 | 0.40 | 1.4 | 1.79 | 0.96 | 0 | 1 | 4.33 | 1 | 4.60 | 0.52 |
| 2MK5 | 1 | 0.60 | 1.0 | 0.17 | 0.62 | 0 | 1 | 2.56 | 1 | 2.87 | 0.06 |
| MSK5 | 1 | 0.59 | 2.0 | 2.07 | 1.20 | 0 | 1 | 1.51 | 1 | 2.60 | 0.21 |
| 3KM5 | 1 | 0.60 | 6.0 | 1.29 | 0.64 | 0 | 1 | 1.80 | 1 | 1.17 | 0.04 |
| 2NMLS6 (as 3MNS6) | 1 | 0.28 | 1.2 | 177.91 | 48.28 | 1 | 1 | 49.87 | 1 | 1.81 | 0.75 |
| 2NM6 | 1 | 0.75 | 3.6 | 2.30 | 1.14 | 1 | 1 | 1.17 | 1 | 0.89 | 0.48 |
| 2MLNS6 (as 4MS6) | 1 | 1.71 | 5.5 | 179.74 | 63.71 | 1 | 1 | 64.64 | 1 | 1.27 | 0.17 |
| 2MN6 | 1 | 0.30 | 0.4 | 0.40 | 0.64 | 0 | 1 | 2.66 | 1 | 2.51 | 0.31 |
| 3MLS6 (as 2Mnu6) | 1 | 1.94 | 6.5 | 179.96 | 61.94 | 1 | 1 | 61.87 | 1 | 0.43 | 0.23 |
| M6 | 16 | 0.19 | 3.1 | 0.92 | 0.27 | 4 | 17 | 0.47 | 13 | 0.14 | 0.22 |
| MSN6 | 1 | 0.40 | 1.5 | 0.56 | 0.48 | 0 | 1 | 3.27 | 1 | 3.20 | 0.40 |
| 2ML6 (as 4MN6) | 1 | 1.59 | 6.4 | 178.84 | 48.40 | 1 | 1 | 50.03 | 1 | 1.65 | 0.29 |
| 2MS6 | 1 | 0.02 | 0.0 | 0.64 | 1.62 | 1 | 1 | 6.57 | 1 | 6.91 | 0.44 |
| 2MK6 | 1 | 1.07 | 2.8 | 0.73 | 1.18 | 1 | 1 | 3.81 | 1 | 2.81 | 0.32 |
| MSL6 (as 3MSN6) | 1 | 2.10 | 6.4 | 179.48 | 63.89 | 1 | 1 | 67.92 | 1 | 4.02 | 0.46 |
| 2SM6 | 1 | 0.24 | 0.9 | 1.35 | 0.68 | 0 | 1 | 2.46 | 1 | 2.55 | 0.22 |
| MSK6 | 1 | 0.28 | 1.7 | 0.96 | 0.40 | 0 | 1 | 2.57 | 1 | 2.84 | 0.16 |
| S6 | 10 | 0.41 | 38.9 | 5.66 | 0.42 | 3 | 10 | 0.50 | 4 | 0.14 | 0.39 |
| 2MNO7 | 1 | 0.39 | 2.6 | 0.21 | 0.40 | 0 | 1 | 1.32 | 1 | 1.72 | 0.41 |
| 2NMK7 | 1 | 0.02 | 0.5 | 5.96 | 0.41 | 0 | 1 | 0.49 | 0 | 0.83 | 0.32 |
| 2MSO7 | 1 | 1.35 | 5.4 | 0.52 | 1.37 | 1 | 1 | 2.77 | 1 | 1.45 | 0.11 |
| MSKO7 | 1 | 1.29 | 4.2 | 1.34 | 1.48 | 0 | 1 | 13.13 | 1 | 11.90 | 0.40 |
| 2MN8 | 1 | 1.37 | 12.5 | 2.87 | 1.49 | 1 | 1 | 1.37 | 1 | 0.54 | 0.66 |
| 3MN8 | 1 | 0.35 | 1.1 | 1.33 | 0.85 | 1 | 1 | 0.68 | 1 | 0.80 | 0.08 |
| 4MLS8 (as 3Mnu8) | 1 | 0.76 | 5.4 | 179.49 | 28.76 | 1 | 1 | 28.51 | 1 | 0.41 | 0.06 |
| M8 | 11 | 0.36 | 17.5 | 3.45 | 0.38 | 3 | 11 | 0.35 | 8 | 0.13 | 0.21 |
| 2MSN8 | 1 | 0.28 | 1.1 | 1.89 | 0.84 | 1 | 1 | 2.33 | 1 | 2.84 | 0.15 |
| 3ML8 | 1 | 1.10 | 13.8 | 6.00 | 1.35 | 1 | 1 | 1.27 | 1 | 0.19 | 0.29 |
| 3MS8 | 1 | 0.66 | 1.0 | 0.73 | 1.06 | 1 | 1 | 3.08 | 1 | 3.14 | 0.51 |
| 3MK8 | 1 | 0.90 | 6.4 | 1.70 | 0.99 | 1 | 1 | 1.67 | 1 | 0.67 | 0.16 |
| 2MSL8 | 1 | 0.08 | 0.4 | 1.22 | 0.43 | 0 | 1 | 0.89 | 1 | 1.18 | 0.05 |
| 2MS8 | 1 | 0.25 | 1.1 | 1.44 | 0.63 | 1 | 1 | 2.14 | 1 | 2.41 | 0.46 |
| 2MSK8 | 1 | 0.69 | 4.9 | 1.42 | 0.77 | 0 | 1 | 0.92 | 1 | 1.59 | 0.44 |
| 2M2NK9 | 1 | 0.05 | 1.7 | 1.90 | 0.11 | 0 | 1 | 0.94 | 1 | 0.83 | 0.10 |
| 3MNK9 | 1 | 0.56 | 8.0 | 1.70 | 0.60 | 0 | 1 | 1.26 | 1 | 1.39 | 0.17 |
| 4MK9 | 1 | 0.62 | 6.9 | 2.10 | 0.70 | 0 | 1 | 1.14 | 1 | 0.96 | 0.17 |
| 3MSK9 | 1 | 0.89 | 6.3 | 1.58 | 0.96 | 1 | 1 | 1.92 | 1 | 1.87 | 0.47 |
| 4MN10 | 1 | 0.01 | 0.0 | 2.56 | 0.71 | 1 | 1 | 0.09 | 0 | 0.80 | 0.23 |
| M10 | 1 | 0.49 | 2.9 | 1.32 | 0.63 | 0 | 1 | 0.58 | 0 | 0.39 | 0.23 |
| 3MNS10 | 1 | 0.88 | 4.4 | 2.69 | 1.27 | 1 | 1 | 0.46 | 1 | 1.73 | 0.49 |
| 4MS10 | 1 | 0.25 | 0.7 | 0.23 | 0.28 | 0 | 1 | 1.51 | 1 | 1.79 | 0.07 |
| 3MSL10 | 1 | 0.54 | 4.1 | 1.09 | 0.59 | 0 | 1 | 0.81 | 1 | 1.05 | 0.31 |
| 3M2S10 | 1 | 0.84 | 4.4 | 1.25 | 0.93 | 1 | 1 | 0.74 | 1 | 1.62 | 0.27 |
| 4MSK11 | 1 | 0.09 | 1.0 | 0.56 | 0.13 | 0 | 1 | 1.30 | 1 | 1.37 | 0.55 |
| 4MNS12 | 1 | 0.16 | 1.1 | 3.01 | 0.75 | 1 | 1 | 1.04 | 1 | 1.41 | 0.52 |
| 5MS12 | 1 | 0.40 | 2.2 | 0.39 | 0.41 | 0 | 1 | 1.21 | 1 | 1.62 | 0.34 |
| 4M2S12 | 1 | 0.78 | 5.6 | 1.68 | 0.88 | 1 | 1 | 0.74 | 1 | 1.62 | 0.05 |

## Where the differences come from

The store's fit of NOAA's years differs from NOAA's method in four ways, taken here one at a time on the store's values, the first three with NOAA's own constituents. Each of the four middle columns is how far that step moves the constant from the step before, as the median vector difference over the stations where NOAA's amplitude is above zero. The first column is where the chain starts: NOAA's method against NOAA's constants, which is what the data and NOAA's rounding leave. The last is where it ends.

| Constituent | Stations | NOAA's method against NOAA (mm) | Node factors at each sample (mm) | One fit of all years (mm) | Robust weights (mm) | The store's constituents (mm) | The store's fit against NOAA (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 17 | 11.94 | 0.01 | 0.27 | 5.12 | 0.36 | 14.20 |
| SSA | 13 | 4.09 | 0.01 | 0.35 | 2.17 | 0.24 | 5.83 |
| MM | 1 | 7.69 | 0.03 | 0.38 | 3.06 | 0.25 | 5.57 |
| MSF | 1 | 5.00 | 0.12 | 0.29 | 2.46 | 1.52 | 3.94 |
| MF | 2 | 0.38 | 0.07 | 0.52 | 0.31 | 0.05 | 0.83 |
| 2Q1 | 11 | 0.16 | 0.01 | 0.09 | 0.24 | 0.10 | 0.50 |
| SIGMA1 | 1 | 0.21 | 0.24 | 0.54 | 1.67 | 7.91 | 9.28 |
| Q1 | 20 | 0.32 | 0.04 | 0.15 | 0.47 | 0.11 | 0.59 |
| RHO | 15 | 0.30 | 0.02 | 0.12 | 0.27 | 0.12 | 0.51 |
| O1 | 20 | 0.33 | 0.07 | 0.18 | 0.67 | 0.14 | 0.60 |
| MP1 | 1 | 0.30 | 1.67 | 0.22 | 1.62 | 9.96 | 7.05 |
| M1 | 20 | 0.28 | 1.59 | 0.29 | 0.20 | 0.11 | 1.85 |
| CHI1 | 1 | 0.53 | 1.61 | 2.77 | 0.58 | 0.72 | 3.09 |
| TK1 | 1 | 1.58 | 1.83 | 0.05 | 0.69 | 1.27 | 1.61 |
| P1 | 20 | 0.36 | 0.39 | 0.04 | 0.59 | 0.18 | 0.85 |
| S1 | 17 | 0.26 | 0.73 | 0.04 | 0.70 | 0.18 | 1.28 |
| K1 | 20 | 0.30 | 0.07 | 0.18 | 0.43 | 0.25 | 0.63 |
| KP1 | 1 | 1.35 | 2.91 | 0.48 | 1.12 | 0.97 | 4.21 |
| THETA1 | 1 | 0.20 | 0.10 | 0.48 | 0.49 | 0.46 | 1.02 |
| J1 | 17 | 0.34 | 0.04 | 0.11 | 0.30 | 0.13 | 0.42 |
| 2PO1 | 1 | 0.67 | 0.37 | 0.26 | 2.50 | 0.51 | 2.22 |
| SO1 | 1 | 0.44 | 0.27 | 0.40 | 2.23 | 0.75 | 3.53 |
| OO1 | 15 | 0.38 | 0.06 | 0.25 | 0.19 | 0.12 | 0.55 |
| 2NS2 | 1 | 0.37 | 0.69 | 0.80 | 0.85 | 1.88 | 1.76 |
| MLN2S2 | 1 | 0.26 | 0.18 | 1.23 | 1.10 | 79.70 | 79.65 |
| OO2 | 1 | 0.41 | 0.28 | 0.15 | 2.15 | 1.46 | 0.38 |
| MNS2 | 1 | 0.34 | 0.58 | 0.73 | 2.02 | 3.45 | 2.71 |
| 2ML2S2 | 1 | 0.78 | 0.20 | 0.19 | 0.45 | 52.36 | 52.14 |
| 2N2 | 19 | 0.33 | 0.02 | 0.08 | 0.39 | 0.27 | 0.43 |
| MU2 | 20 | 0.23 | 0.01 | 0.19 | 0.46 | 0.13 | 0.52 |
| N2 | 20 | 0.26 | 0.01 | 0.08 | 0.37 | 0.13 | 0.30 |
| NU2 | 20 | 0.27 | 0.04 | 0.20 | 0.48 | 0.13 | 0.51 |
| OP2 | 1 | 0.70 | 3.87 | 2.33 | 4.12 | 4.59 | 3.51 |
| M2 | 20 | 0.43 | 0.07 | 0.08 | 1.59 | 0.59 | 0.92 |
| MKS2 | 1 | 1.49 | 3.79 | 0.85 | 1.98 | 3.36 | 2.78 |
| LAM2 | 15 | 0.17 | 0.40 | 0.38 | 0.42 | 0.20 | 0.58 |
| L2 | 19 | 0.31 | 0.13 | 0.49 | 0.29 | 1.03 | 1.08 |
| T2 | 19 | 0.24 | 0.09 | 0.04 | 0.29 | 0.17 | 0.34 |
| S2 | 20 | 0.36 | 0.12 | 0.05 | 0.29 | 0.14 | 0.47 |
| R2 | 9 | 0.30 | 0.83 | 0.06 | 0.20 | 0.28 | 0.80 |
| K2 | 20 | 0.31 | 0.05 | 0.12 | 0.22 | 0.19 | 0.43 |
| MSN2 | 1 | 0.68 | 0.23 | 0.11 | 0.60 | 0.73 | 1.87 |
| 2SM2 | 7 | 0.39 | 0.03 | 0.06 | 0.31 | 0.13 | 0.47 |
| SKM2 | 1 | 0.40 | 0.15 | 0.70 | 1.13 | 0.19 | 1.09 |
| NO3 | 1 | 0.28 | 0.06 | 0.20 | 0.43 | 0.44 | 0.34 |
| 2MK3 | 15 | 0.29 | 0.00 | 0.04 | 0.28 | 0.31 | 0.59 |
| M3 | 16 | 0.27 | 0.00 | 0.03 | 0.13 | 0.05 | 0.38 |
| SO3 | 1 | 0.25 | 0.37 | 0.26 | 0.80 | 0.59 | 0.76 |
| MK3 | 17 | 0.21 | 0.01 | 0.02 | 0.17 | 0.08 | 0.38 |
| SK3 | 1 | 0.48 | 0.12 | 0.14 | 0.35 | 0.36 | 0.66 |
| N4 | 1 | 0.05 | 0.06 | 0.12 | 0.61 | 0.58 | 0.60 |
| 3MS4 | 1 | 0.43 | 0.05 | 0.99 | 1.26 | 1.72 | 0.88 |
| MN4 | 19 | 0.17 | 0.00 | 0.03 | 0.20 | 0.08 | 0.38 |
| 2MLS4 | 1 | 0.26 | 0.24 | 0.53 | 1.59 | 59.21 | 58.53 |
| M4 | 20 | 0.22 | 0.00 | 0.03 | 0.28 | 0.14 | 0.40 |
| SN4 | 1 | 0.27 | 0.49 | 0.48 | 0.35 | 0.61 | 0.82 |
| ML4 | 1 | 0.54 | 0.09 | 0.86 | 0.69 | 54.70 | 55.11 |
| MS4 | 20 | 0.25 | 0.00 | 0.02 | 0.14 | 0.06 | 0.35 |
| MK4 | 1 | 0.08 | 0.28 | 0.21 | 0.56 | 0.83 | 0.80 |
| SL4 | 1 | 0.10 | 0.04 | 0.56 | 1.21 | 39.57 | 40.59 |
| S4 | 17 | 0.24 | 0.00 | 0.01 | 0.14 | 0.07 | 0.26 |
| MNO5 | 1 | 0.36 | 0.03 | 0.03 | 1.18 | 1.27 | 0.15 |
| 2MO5 | 1 | 0.36 | 0.09 | 0.26 | 1.64 | 0.71 | 0.60 |
| 3MP5 | 1 | 0.20 | 0.11 | 0.08 | 1.52 | 0.60 | 0.74 |
| MNK5 | 1 | 0.60 | 0.06 | 0.11 | 0.55 | 0.44 | 0.68 |
| 2MP5 | 1 | 0.52 | 0.30 | 0.12 | 0.41 | 0.18 | 0.96 |
| 2MK5 | 1 | 0.06 | 0.12 | 0.03 | 0.78 | 0.52 | 0.62 |
| MSK5 | 1 | 0.21 | 0.15 | 0.03 | 0.23 | 0.72 | 1.20 |
| 3KM5 | 1 | 0.04 | 0.17 | 0.05 | 0.75 | 0.35 | 0.64 |
| 2NMLS6 | 1 | 0.75 | 0.11 | 0.72 | 2.09 | 46.20 | 48.28 |
| 2NM6 | 1 | 0.48 | 0.56 | 0.76 | 0.23 | 0.70 | 1.14 |
| 2MLNS6 | 1 | 0.17 | 0.02 | 0.27 | 1.35 | 62.65 | 63.71 |
| 2MN6 | 1 | 0.31 | 0.48 | 0.35 | 0.62 | 0.70 | 0.64 |
| 3MLS6 | 1 | 0.23 | 0.12 | 0.35 | 0.54 | 62.46 | 61.94 |
| M6 | 16 | 0.21 | 0.00 | 0.02 | 0.12 | 0.07 | 0.27 |
| MSN6 | 1 | 0.40 | 0.45 | 0.81 | 1.28 | 0.39 | 0.48 |
| 2ML6 | 1 | 0.29 | 0.11 | 0.48 | 0.24 | 49.32 | 48.40 |
| 2MS6 | 1 | 0.44 | 0.23 | 0.10 | 0.72 | 1.11 | 1.62 |
| 2MK6 | 1 | 0.32 | 0.42 | 0.17 | 0.51 | 1.28 | 1.18 |
| MSL6 | 1 | 0.46 | 0.06 | 0.84 | 1.28 | 62.32 | 63.89 |
| 2SM6 | 1 | 0.22 | 0.08 | 0.04 | 0.41 | 0.41 | 0.68 |
| MSK6 | 1 | 0.16 | 0.01 | 0.23 | 0.98 | 0.90 | 0.40 |
| S6 | 10 | 0.35 | 0.00 | 0.01 | 0.18 | 0.10 | 0.42 |
| 2MNO7 | 1 | 0.41 | 0.03 | 0.10 | 0.79 | 0.90 | 0.40 |
| 2NMK7 | 1 | 0.32 | 0.05 | 0.18 | 0.61 | 0.65 | 0.41 |
| 2MSO7 | 1 | 0.11 | 0.08 | 0.10 | 0.96 | 1.02 | 1.37 |
| MSKO7 | 1 | 0.40 | 0.18 | 0.73 | 0.26 | 1.14 | 1.48 |
| 2MN8 | 1 | 0.66 | 0.03 | 0.10 | 0.26 | 0.64 | 1.49 |
| 3MN8 | 1 | 0.08 | 0.21 | 0.22 | 0.08 | 0.64 | 0.85 |
| 4MLS8 | 1 | 0.06 | 0.09 | 0.23 | 0.62 | 29.31 | 28.76 |
| M8 | 11 | 0.21 | 0.01 | 0.01 | 0.15 | 0.08 | 0.38 |
| 2MSN8 | 1 | 0.15 | 0.13 | 0.65 | 0.51 | 0.80 | 0.84 |
| 3ML8 | 1 | 0.29 | 0.09 | 0.24 | 0.55 | 0.82 | 1.35 |
| 3MS8 | 1 | 0.51 | 0.09 | 0.07 | 0.18 | 0.68 | 1.06 |
| 3MK8 | 1 | 0.16 | 0.25 | 0.09 | 0.63 | 0.98 | 0.99 |
| 2MSL8 | 1 | 0.05 | 0.06 | 0.40 | 0.57 | 0.93 | 0.43 |
| 2MS8 | 1 | 0.46 | 0.07 | 0.08 | 0.54 | 0.54 | 0.63 |
| 2MSK8 | 1 | 0.44 | 0.04 | 0.14 | 1.22 | 1.09 | 0.77 |
| 2M2NK9 | 1 | 0.10 | 0.03 | 0.05 | 1.41 | 1.26 | 0.11 |
| 3MNK9 | 1 | 0.17 | 0.07 | 0.01 | 1.01 | 0.68 | 0.60 |
| 4MK9 | 1 | 0.17 | 0.12 | 0.04 | 1.59 | 1.05 | 0.70 |
| 3MSK9 | 1 | 0.47 | 0.05 | 0.03 | 0.09 | 0.49 | 0.96 |
| 4MN10 | 1 | 0.23 | 0.03 | 0.04 | 0.51 | 1.07 | 0.71 |
| M10 | 1 | 0.23 | 0.04 | 0.10 | 0.35 | 0.68 | 0.63 |
| 3MNS10 | 1 | 0.49 | 0.00 | 0.09 | 0.89 | 0.62 | 1.27 |
| 4MS10 | 1 | 0.07 | 0.02 | 0.06 | 0.70 | 0.48 | 0.28 |
| 3MSL10 | 1 | 0.31 | 0.04 | 0.14 | 0.70 | 0.24 | 0.59 |
| 3M2S10 | 1 | 0.27 | 0.03 | 0.04 | 0.70 | 0.24 | 0.93 |
| 4MSK11 | 1 | 0.55 | 0.05 | 0.01 | 0.52 | 0.46 | 0.13 |
| 4MNS12 | 1 | 0.52 | 0.01 | 0.05 | 0.81 | 0.20 | 0.75 |
| 5MS12 | 1 | 0.34 | 0.01 | 0.02 | 0.76 | 0.03 | 0.41 |
| 4M2S12 | 1 | 0.05 | 0.02 | 0.03 | 0.57 | 0.42 | 0.88 |

The same steps scored on the held-out year: the tidal-band RMS of observed minus predicted, in millimeters, for the constants each step gives. The steps before the last hold every constituent NOAA publishes for the station that the engine's catalog has, and the last two columns hold what the store's selection keeps of the catalog's lines. A figure in brackets is from constants fitted from years that include the held-out one.

| Station | NOAA's constants | NOAA's method | Node factors at each sample | One fit of all years | Robust weights | The store's constituents | Standard, 19 years |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `coops/1612340` Honolulu | 24.1 | 24.0 | 23.8 | 23.9 | 23.6 | 24.1 | 23.5 |
| `coops/1820000` Kwajalein, Marshall Islands | 26.4 | 26.3 | 26.3 | 26.3 | 26.3 | 25.9 | 24.4 |
| `coops/1770000` Pago Pago, American Samoa | 19.0 | 18.9 | 18.9 | 18.9 | 19.2 | 18.9 | 18.4 |
| `coops/8410140` Eastport | 93.0 | 93.0 | 92.9 | 92.8 | 91.9 | 73.5 | 68.3 |
| `coops/8443970` Boston | 64.1 | 64.2 | 64.1 | 64.0 | 63.8 | 58.4 | 57.0 |
| `coops/8518750` The Battery | 75.9 | 75.9 | 75.8 | 75.8 | 75.7 | 73.6 | 71.4 |
| `coops/8545240` Philadelphia | 119.5 | 119.4 | 119.4 | 119.3 | 117.6 | 101.0 | 98.6 |
| `coops/8574680` Baltimore | 78.1 | 78.1 | 78.0 | 78.0 | 78.3 | 77.7 | 77.3 |
| `coops/8638610` Sewells Point | 45.6 | 45.5 | 45.4 | 45.5 | 45.6 | 44.8 | 44.2 |
| `coops/8665530` Charleston | 63.6 | 63.7 | 63.6 | 63.2 | 62.8 | 56.6 | 54.0 |
| `coops/8724580` Key West | 20.9 | 20.9 | 20.8 | 20.9 | 20.8 | 19.9 | 19.7 |
| `coops/8729840` Pensacola | 30.9 | 30.9 | 30.9 | 30.7 | 30.9 | 29.9 | 30.2 |
| `coops/8761724` Grand Isle | (28.5) | (28.5) | (28.4) | (28.4) | (28.4) | (27.9) | 28.5 |
| `coops/8771450` Galveston Pier 21 | (49.7) | (49.7) | (49.7) | (49.7) | (49.7) | (49.0) | 49.3 |
| `coops/9410170` San Diego | 24.2 | 24.2 | 23.0 | 22.9 | 22.9 | 20.5 | 18.0 |
| `coops/9435380` South Beach | 36.0 | 35.8 | 34.7 | 34.6 | 35.0 | 30.2 | 29.2 |
| `coops/9449880` Friday Harbor | 57.3 | 57.4 | 56.1 | 55.9 | 56.6 | 43.0 | 40.2 |
| `coops/9455920` Anchorage | 176.4 | 176.5 | 174.7 | 173.4 | 172.5 | 139.2 | 121.8 |
| `coops/9462620` Unalaska | 39.5 | 39.5 | 38.8 | 39.0 | 39.1 | 37.1 | 34.0 |
| `coops/9751639` Charlotte Amalie | 17.4 | 17.3 | 17.4 | 17.4 | 17.3 | 16.8 | 16.2 |

From each step to the next, over the 18 stations whose NOAA years don't include the held-out one, the RMS is: with node factors at each sample, lower at 8 and higher at 1, from −1.8 to +0.1 mm; with one fit of all years, lower at 7 and higher at 1, from −1.3 to +0.2 mm; with robust weights, lower at 7 and higher at 6, from −1.7 to +0.8 mm; and with the store's constituents, lower at 17 and higher at 1, from −33.3 to +0.5 mm. A change under 0.1 mm counts as neither.

## The first three lists alone

A fit starts from every line the engine's catalog names ([`LINES`](../../src/fit/names.ts)). Here each gauge is fitted again from the first three lists alone, the 79 of [`CANDIDATES`](../../src/fit/candidates.ts), at the same cut, over the standard window and over NOAA's years, so the report shows what the rest of the catalog changes. The year before the window was read by neither fit. A figure in brackets is from constants fitted from years that include the held-out one.

| Station | Standard: kept from the three lists | From the catalog | Held-out year: the three lists (mm) | The catalog (mm) | Year before | The three lists (mm) | The catalog (mm) | NOAA's years: kept from the three lists | From the catalog | Held-out year: the three lists (mm) | The catalog (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `coops/1612340` Honolulu | 55 | 76 | 23.6 | 23.5 | 2005 | 23.3 | 23.3 | 42 | 51 | 24.4 | 24.1 |
| `coops/1820000` Kwajalein, Marshall Islands | 57 | 71 | 24.5 | 24.4 | 2005 | 24.9 | 24.6 | 44 | 50 | 25.8 | 25.9 |
| `coops/1770000` Pago Pago, American Samoa | 53 | 70 | 18.5 | 18.4 | 2005 | 20.1 | 19.8 | 36 | 42 | 19.0 | 18.9 |
| `coops/8410140` Eastport | 58 | 214 | 82.8 | 68.3 | 2005 | 79.5 | 69.4 | 45 | 151 | 82.4 | 73.5 |
| `coops/8443970` Boston | 63 | 200 | 61.2 | 57.0 | 2005 | 62.7 | 58.9 | 48 | 134 | 61.2 | 58.4 |
| `coops/8518750` The Battery | 61 | 178 | 72.5 | 71.4 | 2005 | 74.0 | 73.1 | 50 | 121 | 73.4 | 73.6 |
| `coops/8545240` Philadelphia | 62 | 228 | 107.2 | 98.6 | 2005 | 103.6 | 95.4 | 42 | 178 | 108.4 | 101.0 |
| `coops/8574680` Baltimore | 52 | 110 | 77.6 | 77.3 | 2005 | 81.2 | 81.0 | 42 | 68 | 77.9 | 77.7 |
| `coops/8638610` Sewells Point | 59 | 135 | 44.3 | 44.2 | 2005 | 47.8 | 47.7 | 47 | 86 | 44.9 | 44.8 |
| `coops/8665530` Charleston | 64 | 182 | 55.4 | 54.0 | 2005 | 60.0 | 58.7 | 52 | 111 | 57.0 | 56.6 |
| `coops/8724580` Key West | 69 | 183 | 20.1 | 19.7 | 2005 | 31.1 | 30.8 | 55 | 130 | 20.1 | 19.9 |
| `coops/8729840` Pensacola | 57 | 97 | 30.6 | 30.2 | 2005 | 41.1 | 40.9 | 46 | 64 | 30.4 | 29.9 |
| `coops/8761724` Grand Isle | 51 | 70 | 28.7 | 28.5 | 2005 | 38.8 | 38.7 | 36 | 45 | (28.0) | (27.9) |
| `coops/8771450` Galveston Pier 21 | 50 | 79 | 49.8 | 49.3 | 2005 | 53.9 | 53.8 | 34 | 42 | (49.4) | (49.0) |
| `coops/9410170` San Diego | 72 | 169 | 19.3 | 18.0 | 2005 | 18.9 | 17.3 | 66 | 109 | 20.1 | 20.5 |
| `coops/9435380` South Beach | 71 | 191 | 31.7 | 29.2 | 2005 | 32.6 | 30.3 | 65 | 145 | 31.9 | 30.2 |
| `coops/9449880` Friday Harbor | 73 | 215 | 44.6 | 40.2 | 2005 | 42.4 | 38.3 | 66 | 172 | 46.7 | 43.0 |
| `coops/9455920` Anchorage | 73 | 278 | 203.2 | 121.8 | 2005 | 206.4 | 125.0 | 65 | 247 | 209.4 | 139.2 |
| `coops/9462620` Unalaska | 65 | 134 | 34.7 | 34.0 | 2005 | 31.8 | 30.9 | 56 | 85 | 37.7 | 37.1 |
| `coops/9751639` Charlotte Amalie | 63 | 83 | 16.6 | 16.2 | 2005 | 17.1 | 17.1 | 47 | 54 | 16.9 | 16.8 |

With every line of the catalog, over the standard window and on the held-out year, the RMS is lower at 17 and higher at 0 of 20 stations, and falls most at Anchorage, by 81.4 mm. On the year before the window the RMS is lower at 17 and higher at 0 of 20 stations, and falls most at Anchorage, by 81.4 mm. Over NOAA's years, 5 or 6 at a station, on the held-out year the RMS is lower at 13 and higher at 3 of 18 stations (Kwajalein, Marshall Islands +0.2 mm, The Battery +0.2 mm, San Diego +0.4 mm), and falls most at Anchorage, by 70.2 mm. A change under 0.1 mm counts as neither.

## Each station

NOAA's constants, then each fit's difference from them, the fit's minus NOAA's. ±A and ±g are the half-widths of the fit's 95% intervals. A ratio in bold is outside the interval. Where a fit holds a line under another name, the name is in brackets. A fit without the constituent says why: `snr` is under the signal-to-noise limit, `rayleigh` names a constituent the record's span can't separate it from, `correlation` names one the actual sample times can't separate it from, and `seasonal` is Sa or Ssa under twice the standard error of its yearly fits.

### Honolulu (`coops/1612340`)

NOAA: "Vector Average of 5 years, 2014-2018. Sa, Mm, and Mf from 17 years (1998-2018)." NOAA's years, 2014–2018: 43,795 hourly values, 51 constituents kept. Standard, 2006 to 2024: 166,322 hourly values, 76 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 48 | 177.7 | −3.0 | −6.2 | −5.1 | 5.1 | 3.9 | 5.0 | **1.0** | +5.0 | +3.4 | 5.8 | **1.7** | 6.9 |
| SSA | 0 | 0.0 | +14.5 |  |  | 14.5 | 3.9 | 15.7 | **3.7** | +8.6 |  | 8.6 | **2.9** | 16.1 |
| MM | 5 | 43.4 | snr |  |  |  |  |  |  | snr |  |  |  | 1.5 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 1.6 |
| MF | 6 | 44.3 | snr |  |  |  |  |  |  | +0.2 | −5.9 | 0.7 | 0.2 | 1.4 |
| 2Q1 | 1 | 231.0 | snr |  |  |  |  |  |  | −0.0 | +4.3 | 0.1 | 0.4 | 0.1 |
| Q1 | 14 | 209.6 | −0.5 | −3.8 | +0.5 | 0.5 | 0.5 | 2.1 | 0.7 | −1.2 | −0.3 | 1.2 | **2.2** | 0.4 |
| RHO | 2 | 195.4 | +0.6 | +28.8 | +3.0 | 0.6 | 0.5 | 11.1 | 0.8 | +0.4 | +10.6 | 0.6 | **2.2** | 0.6 |
| O1 | 81 | 215.9 | −0.3 | −0.4 | −0.2 | 0.4 | 0.5 | 0.4 | 0.5 | +0.0 | −0.2 | 0.3 | **1.3** | 0.0 |
| M1 | 5 | 232.5 | −0.2 | −3.6 | −18.2 | 1.6 | 0.3 | 3.9 | **4.7** | +0.1 | −12.7 | 1.1 | **8.4** | 0.3 |
| P1 | 45 | 224.9 | +0.9 | +2.1 | −0.5 | 1.0 | 0.4 | 0.5 | **1.4** | +0.1 | +0.3 | 0.2 | 0.9 | 0.7 |
| S1 | 2 | 210.0 | snr |  |  |  |  |  |  | −1.5 | +17.5 | 1.6 | **2.8** | 0.2 |
| K1 | 149 | 226.8 | −0.1 | −0.1 | +0.0 | 0.1 | 0.5 | 0.2 | 0.2 | +0.3 | −0.2 | 0.7 | **2.5** | 0.3 |
| J1 | 10 | 238.3 | −0.6 | −6.1 | −0.9 | 0.6 | 0.5 | 3.0 | 0.9 | −0.6 | +0.6 | 0.6 | **1.2** | 0.5 |
| OO1 | 5 | 251.7 | +0.5 | +9.1 | −3.3 | 0.5 | 0.7 | 7.8 | 0.5 | +0.9 | +4.5 | 1.0 | **2.7** | 0.4 |
| 2N2 | 4 | 39.9 | −0.1 | −2.1 | +1.3 | 0.1 | 1.0 | 14.0 | 0.1 | +0.2 | −1.8 | 0.2 | 0.2 | 0.0 |
| MU2 | 4 | 7.8 | +0.2 | +4.3 | −0.0 | 0.2 | 1.0 | 13.2 | 0.2 | +0.2 | +1.2 | 0.2 | 0.3 | 0.4 |
| N2 | 33 | 48.8 | +0.3 | +1.0 | +0.8 | 0.6 | 1.0 | 1.6 | 0.5 | +0.4 | −0.3 | 0.4 | 0.5 | 0.2 |
| NU2 | 7 | 56.0 | −0.5 | −7.0 | +1.8 | 0.5 | 1.0 | 8.4 | 0.5 | −0.4 | −0.5 | 0.4 | 0.5 | 0.1 |
| M2 | 171 | 59.4 | +0.4 | +0.3 | +0.2 | 0.9 | 1.0 | 0.3 | 0.8 | −1.1 | +0.0 | 1.1 | **1.4** | 0.2 |
| LAM2 | 1 | 76.2 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |
| L2 | 4 | 49.3 | −0.5 (2MN2) | −12.3 | +4.6 | 0.6 | 0.9 | 14.7 | 0.5 | −0.4 (2MN2) | +11.8 | 0.9 | **1.4** | 0.5 |
| T2 | 4 | 43.6 | −0.3 | −6.6 | +0.8 | 0.3 | 1.0 | 15.2 | 0.2 | −0.7 | +8.6 | 0.9 | 0.9 | 0.1 |
| S2 | 56 | 54.7 | −0.4 | −0.7 | −0.1 | 0.4 | 1.0 | 1.0 | 0.4 | −0.8 | +1.2 | 1.5 | **2.2** | 0.3 |
| R2 | 1 | 357.3 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |
| K2 | 16 | 45.7 | −0.5 | −2.9 | +0.9 | 0.5 | 1.3 | 4.7 | 0.3 | +0.2 | −2.3 | 0.7 | **1.3** | 0.2 |
| 2SM2 | 1 | 199.8 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |
| 2MK3 | 0 | 0.0 | rayleigh (MO3) |  |  |  |  |  |  | +0.3 (MO3) |  | 0.3 | 0.5 | 0.1 |
| M3 | 1 | 164.1 | +0.1 | +6.8 | +0.9 | 0.1 | 0.2 | 11.3 | 0.1 | +0.2 | +2.4 | 0.2 | 0.5 | 0.1 |
| MK3 | 1 | 342.6 | +0.3 | +28.3 | −0.7 | 0.3 | 0.2 | 10.6 | 0.5 | −0.2 | +4.8 | 0.2 | 0.6 | 0.2 |
| MN4 | 1 | 92.9 | +0.1 | +11.5 | +4.2 | 0.1 | 0.2 | 12.7 | 0.3 | −0.0 | +3.9 | 0.1 | 0.4 | 0.1 |
| M4 | 1 | 195.3 | −0.2 | −23.1 | −5.6 | 0.2 | 0.2 | 18.4 | 0.4 | +0.4 | −34.6 | 0.8 | **5.6** | 0.3 |
| MS4 | 1 | 104.0 | +0.2 | +24.2 | +6.6 | 0.3 | 0.3 | 11.7 | 0.6 | −0.0 | −1.4 | 0.0 | 0.2 | 0.2 |
| S4 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.3 |  | 0.3 | 0.6 | 0.4 |
| M6 | 1 | 229.7 | −0.5 | −48.4 | +2.1 | 0.5 | 0.1 | 16.3 | 0.9 | −0.6 | +0.3 | 0.6 | **1.2** | 0.6 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |
| M8 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.2 |  | 0.2 | 0.4 | 0.1 |

### Kwajalein, Marshall Islands (`coops/1820000`)

NOAA: "Vector Averaged from 5 years 2014-2018. Sa, Mm, and Mf from average of 15 years (2000-2018)" NOAA's years, 2014–2018: 43,099 hourly values, 50 constituents kept. Standard, 2006 to 2024: 162,234 hourly values, 71 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 47 | 48.8 | seasonal |  |  |  |  |  |  | −23.5 | +28.8 | 28.7 | **10.6** | 22.1 |
| SSA | 0 | 0.0 | +32.9 |  |  | 32.9 | 3.8 | 6.6 | **8.7** | +16.5 |  | 16.5 | **7.5** | 30.2 |
| MM | 8 | 15.7 | snr |  |  |  |  |  |  | −0.0 | −1.6 | 0.2 | 0.1 | 0.8 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 3.2 |
| MF | 11 | 16.5 | snr |  |  |  |  |  |  | +0.4 | −2.4 | 0.6 | 0.2 | 1.7 |
| 2Q1 | 2 | 352.7 | +0.1 | +6.4 | +4.1 | 0.2 | 0.5 | 13.4 | 0.3 | −0.2 | +11.7 | 0.4 | **1.5** | 0.1 |
| Q1 | 13 | 26.0 | +0.2 | +1.5 | +0.1 | 0.2 | 0.5 | 2.2 | 0.3 | +0.7 | +0.9 | 0.7 | **1.2** | 0.2 |
| RHO | 3 | 29.2 | −0.2 | −7.2 | +0.2 | 0.2 | 0.5 | 10.3 | 0.3 | −0.5 | −1.2 | 0.6 | 1.0 | 0.3 |
| O1 | 65 | 39.6 | +0.0 | +0.1 | +0.2 | 0.3 | 0.5 | 0.4 | 0.5 | +0.2 | −0.5 | 0.6 | **2.2** | 0.3 |
| M1 | 4 | 84.2 | +0.3 | +7.2 | −20.8 | 1.5 | 0.3 | 4.4 | **4.7** | −0.5 | −27.7 | 1.9 | **10.6** | 0.1 |
| P1 | 32 | 67.0 | +0.7 | +2.3 | +0.4 | 0.8 | 0.4 | 0.7 | **1.1** | +0.4 | −0.7 | 0.6 | **1.6** | 0.2 |
| S1 | 5 | 249.8 | +1.2 | +24.4 | +0.7 | 1.2 | 0.4 | 3.9 | **1.9** | +0.5 | −3.2 | 0.5 | **1.2** | 0.2 |
| K1 | 101 | 65.9 | +0.1 | +0.1 | +0.2 | 0.4 | 0.5 | 0.3 | 0.9 | +0.4 | +1.3 | 2.3 | **8.5** | 0.2 |
| J1 | 6 | 87.5 | −0.4 | −6.6 | −0.3 | 0.4 | 0.5 | 5.0 | 0.6 | −1.0 | +1.9 | 1.0 | **1.7** | 0.5 |
| OO1 | 4 | 126.6 | +0.2 | +4.6 | −4.8 | 0.4 | 0.7 | 10.1 | 0.5 | −0.4 | +1.2 | 0.4 | 0.8 | 0.4 |
| 2N2 | 12 | 119.0 | +0.0 | +0.3 | −0.5 | 0.1 | 0.9 | 4.4 | 0.1 | +0.5 | +0.3 | 0.5 | 0.7 | 0.5 |
| MU2 | 16 | 129.5 | +0.1 | +0.6 | +0.1 | 0.1 | 0.9 | 3.3 | 0.1 | −0.0 | −1.1 | 0.3 | 0.6 | 0.3 |
| N2 | 88 | 126.9 | +0.1 | +0.1 | +0.1 | 0.1 | 0.9 | 0.6 | 0.1 | +1.1 | +0.1 | 1.2 | **1.6** | 0.3 |
| NU2 | 16 | 126.1 | −0.5 | −2.8 | +0.3 | 0.5 | 0.9 | 3.4 | 0.4 | +0.6 | −1.9 | 0.8 | **1.1** | 0.3 |
| M2 | 467 | 128.0 | −0.8 | −0.2 | +0.1 | 1.0 | 0.9 | 0.1 | 0.7 | +0.0 | −0.5 | 3.9 | **6.0** | 0.5 |
| LAM2 | 4 | 122.3 | −0.5 | −13.4 | −9.9 | 0.8 | 0.9 | 15.1 | 0.7 | +0.3 | −2.0 | 0.3 | 0.4 | 0.1 |
| L2 | 15 | 125.0 | −1.4 (2MN2) | −9.0 | +0.8 | 1.4 | 0.9 | 3.6 | **1.4** | +0.5 (2MN2) | +1.7 | 0.7 | 0.9 | 0.5 |
| T2 | 18 | 138.3 | +0.3 | +1.8 | +0.3 | 0.3 | 0.9 | 3.0 | 0.3 | −0.8 | +3.0 | 1.2 | **1.8** | 0.2 |
| S2 | 262 | 148.6 | +0.4 | +0.2 | +0.1 | 0.5 | 0.9 | 0.2 | 0.4 | +2.4 | −0.4 | 2.9 | **3.4** | 0.4 |
| R2 | 2 | 114.6 | +0.9 | +42.7 | +0.7 | 0.9 | 0.9 | 19.0 | 0.8 | −0.4 | −21.6 | 0.8 | **1.2** | 0.4 |
| K2 | 72 | 144.9 | +0.8 | +1.1 | +0.0 | 0.8 | 1.2 | 1.0 | 0.6 | +1.6 | −1.7 | 2.7 | **4.5** | 0.7 |
| 2SM2 | 1 | 9.7 | snr |  |  |  |  |  |  | +0.5 | +3.7 | 0.5 | 0.7 | 0.3 |
| 2MK3 | 1 | 9.4 | rayleigh (MO3) |  |  |  |  |  |  | rayleigh (MO3) |  |  |  | 0.6 |
| M3 | 2 | 320.4 | +0.3 | +16.8 | +1.3 | 0.3 | 0.3 | 6.5 | 0.6 | +0.4 | −3.3 | 0.4 | **1.0** | 0.2 |
| MK3 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |
| MN4 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |
| M4 | 1 | 46.0 | +0.1 | +14.2 | +1.7 | 0.1 | 0.4 | 20.2 | 0.2 | −0.2 | −16.7 | 0.3 | **1.1** | 0.1 |
| MS4 | 1 | 129.1 | +0.4 | +35.3 | −6.9 | 0.4 | 0.4 | 17.6 | 0.5 | +0.7 | −24.7 | 0.9 | **3.6** | 0.4 |
| S4 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| M6 | 1 | 276.1 | −0.0 | −3.2 | +2.7 | 0.1 | 0.2 | 14.0 | 0.2 | −0.1 | +10.5 | 0.2 | **1.3** | 0.0 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.4 |  | 0.4 | 0.7 | 0.3 |
| M8 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |

### Pago Pago, American Samoa (`coops/1770000`)

NOAA: "Vector Averaged of 5 years (2016-2019, 2022). MM, MF from 18 year average (2000-2022) Sa and SSa from 20 year monthly means" NOAA's years, 2016–2019, 2022: 43,403 hourly values, 42 constituents kept. Standard, 2006 to 2024: 151,318 hourly values, 70 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 12 | 205.0 | seasonal |  |  |  |  |  |  | seasonal |  |  |  | 14.6 |
| SSA | 2 | 104.1 | seasonal |  |  |  |  |  |  | seasonal |  |  |  | 1.5 |
| MM | 6 | 17.3 | snr |  |  |  |  |  |  | +0.8 | −2.6 | 0.8 | 0.2 | 2.3 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.7 |
| MF | 10 | 23.8 | +0.4 | +3.7 | −5.8 | 1.1 | 4.1 | 22.7 | 0.3 | −0.9 | −0.4 | 0.9 | 0.3 | 0.4 |
| 2Q1 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| Q1 | 6 | 53.4 | −0.4 | −6.1 | +0.0 | 0.4 | 0.5 | 4.7 | 0.5 | −0.3 | −3.6 | 0.5 | **1.6** | 0.4 |
| RHO | 1 | 44.2 | +0.4 | +36.7 | +10.0 | 0.4 | 0.5 | 19.2 | 0.5 | +0.2 | −0.2 | 0.2 | 0.3 | 0.3 |
| O1 | 29 | 67.2 | +0.3 | +1.1 | +0.2 | 0.3 | 0.5 | 0.9 | 0.5 | −0.3 | +0.9 | 0.6 | **2.1** | 0.1 |
| M1 | 1 | 96.9 | +0.6 | +59.9 | −23.5 | 0.8 | 0.4 | 12.6 | **1.9** | +0.4 | −31.0 | 0.8 | **5.0** | 0.5 |
| P1 | 13 | 73.2 | −0.2 | −1.5 | −1.8 | 0.5 | 0.4 | 1.9 | 0.9 | −0.9 | −0.8 | 0.9 | **1.7** | 0.5 |
| S1 | 3 | 240.2 | −0.2 | −7.2 | +2.8 | 0.3 | 0.4 | 8.9 | 0.3 | −0.1 | −5.2 | 0.3 | **1.1** | 0.3 |
| K1 | 43 | 81.9 | +0.7 | +1.6 | −0.5 | 0.8 | 0.4 | 0.6 | **1.0** | +0.6 | −0.5 | 0.7 | **1.6** | 0.3 |
| J1 | 2 | 64.2 | −0.2 | −11.0 | +5.0 | 0.3 | 0.5 | 14.5 | 0.3 | −0.1 | +8.2 | 0.3 | **1.2** | 0.2 |
| OO1 | 1 | 127.6 | −0.0 | −1.5 | +2.7 | 0.1 | 0.5 | 27.1 | 0.1 | −0.1 | −7.5 | 0.1 | 0.6 | 0.2 |
| 2N2 | 16 | 139.9 | −0.4 | −2.4 | −0.7 | 0.4 | 0.8 | 2.9 | 0.4 | +0.0 | +0.1 | 0.0 | 0.1 | 0.2 |
| MU2 | 18 | 139.8 | +0.2 | +1.0 | +1.1 | 0.4 | 0.8 | 2.5 | 0.4 | +0.5 | +0.6 | 0.5 | 0.7 | 0.1 |
| N2 | 106 | 160.4 | −0.1 | −0.1 | +0.1 | 0.3 | 0.8 | 0.4 | 0.3 | −0.8 | −0.0 | 0.8 | **1.1** | 0.3 |
| NU2 | 20 | 161.3 | +0.3 | +1.7 | +0.5 | 0.4 | 0.8 | 2.2 | 0.4 | −0.5 | +1.5 | 0.7 | **1.1** | 0.1 |
| M2 | 377 | 179.8 | +1.2 | +0.3 | +0.4 | 2.7 | 0.8 | 0.1 | **2.8** | −1.5 | +0.1 | 1.7 | **2.3** | 0.5 |
| LAM2 | 1 | 216.4 | snr |  |  |  |  |  |  | +0.4 | +9.8 | 0.5 | 0.7 | 0.0 |
| L2 | 6 | 182.1 | −0.1 (2MN2) | −2.0 | −0.1 | 0.1 | 0.8 | 7.5 | 0.1 | −0.6 (2MN2) | +13.1 | 1.4 | **2.6** | 0.5 |
| T2 | 3 | 157.5 | +0.5 | +17.6 | +3.0 | 0.6 | 0.8 | 13.0 | 0.6 | +0.6 | −8.6 | 0.8 | **1.2** | 0.2 |
| S2 | 60 | 164.9 | −0.8 | −1.3 | −0.0 | 0.8 | 0.8 | 0.8 | 0.8 | +0.1 | −0.8 | 0.8 | **1.7** | 0.6 |
| R2 | 1 | 183.9 | snr |  |  |  |  |  |  | snr |  |  |  | 0.6 |
| K2 | 16 | 154.1 | −0.1 | −0.8 | −1.3 | 0.4 | 0.9 | 3.1 | 0.4 | +0.0 | −2.0 | 0.6 | **1.2** | 0.1 |
| 2SM2 | 1 | 203.1 | snr |  |  |  |  |  |  | snr |  |  |  | 0.5 |
| 2MK3 | 0 | 0.0 | rayleigh (MO3) |  |  |  |  |  |  | +0.4 (MO3) |  | 0.4 | 0.8 | 0.2 |
| M3 | 4 | 19.5 | +0.1 | +3.1 | +1.9 | 0.2 | 0.2 | 3.3 | 0.6 | +0.1 | −0.0 | 0.1 | 0.2 | 0.2 |
| MK3 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.3 |  | 0.3 | 0.6 | 0.3 |
| MN4 | 1 | 13.8 | +0.1 | +9.9 | +20.2 | 0.4 | 0.2 | 11.3 | **1.8** | −0.3 | +8.2 | 0.3 | 0.7 | 0.2 |
| M4 | 3 | 80.6 | +0.5 | +17.6 | +2.5 | 0.5 | 0.2 | 3.5 | 1.0 | −0.1 | +7.2 | 0.4 | **2.5** | 0.1 |
| MS4 | 1 | 174.3 | +0.7 | +72.4 | +9.2 | 0.8 | 0.2 | 7.3 | **1.3** | +0.3 | +29.2 | 0.7 | **4.7** | 0.4 |
| S4 | 1 | 53.2 | −0.5 | −52.6 | −10.6 | 0.5 | 0.2 | 27.0 | 1.0 | −0.3 | −4.5 | 0.3 | 0.5 | 0.4 |
| M6 | 0 | 0.0 | +0.6 |  |  | 0.6 | 0.2 | 16.7 | **1.1** | +0.5 |  | 0.5 | 0.9 | 0.5 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.5 |  | 0.5 | 0.9 | 0.3 |
| M8 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.0 |

### Eastport (`coops/8410140`)

NOAA: "Vector Average of 5 years (2015-2019). Sa and SSa from 20 year analysis." NOAA's years, 2015–2019: 43,206 hourly values, 151 constituents kept. Standard, 2006 to 2024: 164,781 hourly values, 214 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 10 | 171.5 | seasonal |  |  |  |  |  |  | seasonal |  |  |  | 1.8 |
| SSA | 13 | 126.4 | +3.7 | +28.4 | +8.6 | 4.3 | 7.8 | 26.7 | 0.5 | −3.0 | +3.3 | 3.1 | 0.7 | 2.7 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 10.3 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 12.6 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 11.8 |
| 2Q1 | 2 | 225.8 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| Q1 | 21 | 157.9 | −1.1 | −5.0 | +2.3 | 1.3 | 2.1 | 6.2 | 0.5 | −1.3 | +3.7 | 1.9 | **1.4** | 1.0 |
| RHO | 3 | 157.8 | snr |  |  |  |  |  |  | +0.6 | +4.3 | 0.7 | 0.6 | 0.7 |
| O1 | 118 | 176.3 | −0.4 | −0.3 | −0.4 | 0.8 | 2.2 | 1.0 | 0.4 | −1.4 | +1.0 | 2.4 | **2.2** | 0.6 |
| M1 | 5 | 212.9 | +0.7 | +14.8 | −21.9 | 2.2 | 1.4 | 13.9 | **1.6** | +1.1 | −22.4 | 2.4 | **4.1** | 0.4 |
| P1 | 51 | 196.4 | +0.7 | +1.4 | +0.7 | 1.0 | 1.9 | 2.1 | 0.4 | −0.3 | −0.7 | 0.7 | 0.6 | 0.1 |
| S1 | 7 | 124.9 | +0.5 | +6.6 | −9.6 | 1.3 | 1.9 | 14.4 | 0.7 | +1.2 | −9.7 | 1.8 | **1.5** | 0.1 |
| K1 | 155 | 195.5 | −1.0 | −0.6 | +0.3 | 1.3 | 2.0 | 0.8 | 0.5 | −2.5 | +0.3 | 2.7 | **2.5** | 0.8 |
| J1 | 7 | 207.5 | +1.5 | +22.1 | +3.7 | 1.6 | 2.1 | 14.1 | 0.7 | +1.3 | −5.1 | 1.4 | **1.2** | 0.5 |
| OO1 | 6 | 234.3 | −0.0 | −0.6 | −6.8 | 0.7 | 2.9 | 27.7 | 0.2 | −0.4 | −6.3 | 0.7 | 0.8 | 1.2 |
| 2N2 | 67 | 44.7 | +1.0 | +1.5 | −1.1 | 1.7 | 2.0 | 1.7 | 0.6 | +0.3 | +2.5 | 2.9 | **2.5** | 0.4 |
| MU2 | 15 | 166.5 | +1.6 | +10.6 | +4.0 | 1.9 | 2.0 | 7.0 | 0.8 | +4.6 | +4.6 | 4.8 | **3.7** | 0.1 |
| N2 | 542 | 67.0 | +0.7 | +0.1 | +0.0 | 0.7 | 2.0 | 0.2 | 0.3 | +6.7 | +1.2 | 13.3 | **9.2** | 1.1 |
| NU2 | 125 | 73.6 | +0.6 | +0.5 | +0.8 | 1.8 | 2.0 | 0.9 | 0.9 | +2.6 | +0.6 | 3.0 | **2.1** | 0.8 |
| M2 | 2648 | 98.4 | +3.6 | +0.1 | −0.0 | 3.7 | 2.0 | 0.0 | **1.7** | +20.3 | +0.1 | 20.9 | **16.1** | 1.1 |
| LAM2 | 51 | 122.4 | −2.3 | −4.6 | +0.6 | 2.4 | 2.0 | 2.4 | **1.1** | +1.3 | +2.3 | 2.4 | **1.8** | 0.2 |
| L2 | 157 | 141.0 | −8.8 (2MN2) | −5.6 | −0.8 | 9.1 | 1.9 | 0.7 | **4.4** | −9.5 (2MN2) | −5.0 | 16.4 | **11.2** | 0.3 |
| T2 | 36 | 115.8 | −0.2 | −0.6 | −1.0 | 0.7 | 2.1 | 3.4 | 0.3 | −0.9 | +0.9 | 1.1 | 0.7 | 0.1 |
| S2 | 415 | 138.8 | −0.0 | −0.0 | −0.1 | 0.6 | 2.1 | 0.3 | 0.3 | +2.8 | +0.3 | 3.4 | **2.2** | 0.1 |
| R2 | 8 | 348.5 | +0.3 | +3.8 | +5.2 | 0.8 | 2.1 | 14.5 | 0.4 | −0.6 | +5.7 | 1.0 | 0.6 | 0.3 |
| K2 | 116 | 138.3 | +0.4 | +0.4 | +0.1 | 0.4 | 2.6 | 1.3 | 0.2 | −1.0 | +0.2 | 1.1 | 0.9 | 0.3 |
| 2SM2 | 7 | 70.0 | −0.3 | −5.0 | +7.3 | 0.9 | 2.0 | 17.5 | 0.4 | −0.2 | +1.8 | 0.3 | 0.2 | 0.2 |
| 2MK3 | 5 | 327.1 | +0.6 (MO3) | +12.5 | −0.5 | 0.6 | 0.4 | 4.6 | 0.9 | +0.6 (MO3) | +2.4 | 0.6 | **1.2** | 0.2 |
| M3 | 2 | 216.5 | +0.8 | +40.1 | +4.0 | 0.8 | 0.4 | 7.8 | **1.3** | −0.2 | +3.4 | 0.3 | 0.5 | 0.4 |
| MK3 | 2 | 74.1 | −0.3 | −17.2 | +16.4 | 0.6 | 0.4 | 14.7 | **1.1** | −0.3 | −6.5 | 0.3 | 1.0 | 0.1 |
| MN4 | 22 | 51.7 | +0.5 | +2.2 | +0.5 | 0.5 | 0.3 | 0.7 | 0.8 | +1.2 | +1.7 | 1.4 | **3.9** | 0.2 |
| M4 | 58 | 84.8 | +0.8 | +1.3 | −0.0 | 0.8 | 0.3 | 0.3 | **1.3** | +2.0 | +0.2 | 2.0 | **3.8** | 0.5 |
| MS4 | 18 | 129.2 | +0.2 | +0.9 | −0.1 | 0.2 | 0.3 | 1.0 | 0.3 | +0.7 | +1.7 | 0.9 | **3.2** | 0.1 |
| S4 | 1 | 117.1 | +0.4 | +43.8 | −0.9 | 0.4 | 0.3 | 12.3 | 0.7 | +0.9 | +3.6 | 0.9 | **1.8** | 0.1 |
| M6 | 48 | 274.0 | +0.3 | +0.6 | +0.3 | 0.4 | 0.2 | 0.3 | **1.1** | +2.3 | +1.0 | 2.5 | **5.8** | 0.4 |
| S6 | 1 | 331.0 | snr |  |  |  |  |  |  | −0.7 | +23.6 | 0.7 | **1.3** | 0.6 |
| M8 | 5 | 250.0 | +0.4 | +7.3 | +1.1 | 0.4 | 0.1 | 1.4 | 0.8 | +0.7 | +1.5 | 0.7 | **2.3** | 0.2 |

### Boston (`coops/8443970`)

NOAA: "Vector Average of 5 years (2015-2019). Sa and SSa from 20 year Analysis (2000-2019)" NOAA's years, 2015–2019: 43,185 hourly values, 134 constituents kept. Standard, 2006 to 2024: 164,795 hourly values, 200 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 49 | 136.3 | +9.3 | +19.0 | +3.9 | 10.0 | 9.1 | 8.9 | **1.0** | −2.6 | +0.2 | 2.6 | 0.5 | 5.1 |
| SSA | 22 | 97.5 | +0.6 | +2.9 | +0.3 | 0.7 | 9.1 | 23.0 | 0.1 | −5.0 | +1.7 | 5.1 | 0.9 | 4.1 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 10.1 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 9.1 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 11.1 |
| 2Q1 | 2 | 211.3 | snr |  |  |  |  |  |  | snr |  |  |  | 0.7 |
| Q1 | 19 | 172.1 | +0.7 | +3.5 | −2.5 | 1.1 | 1.7 | 5.0 | 0.5 | +0.8 | −1.5 | 1.0 | 0.9 | 0.4 |
| RHO | 5 | 179.3 | −0.3 | −5.5 | −6.7 | 0.6 | 1.7 | 20.9 | 0.3 | −0.9 | −3.8 | 1.0 | **1.0** | 0.4 |
| O1 | 116 | 187.1 | −0.4 | −0.3 | −0.4 | 0.9 | 1.7 | 0.9 | 0.5 | −1.0 | +0.3 | 1.1 | **1.1** | 0.8 |
| M1 | 5 | 223.2 | +0.4 | +7.5 | −34.7 | 3.1 | 1.1 | 11.9 | **2.9** | +0.7 | −28.7 | 2.8 | **5.8** | 0.3 |
| P1 | 47 | 204.8 | +0.3 | +0.7 | −1.2 | 1.0 | 1.5 | 1.8 | 0.7 | −0.3 | −1.7 | 1.4 | **1.8** | 1.2 |
| S1 | 5 | 131.6 | snr |  |  |  |  |  |  | −2.4 | −18.2 | 2.6 | **2.5** | 1.9 |
| K1 | 143 | 205.6 | −0.8 | −0.6 | −0.8 | 2.2 | 1.6 | 0.7 | **1.2** | −2.3 | −0.6 | 2.7 | **2.5** | 2.1 |
| J1 | 10 | 210.0 | −0.8 | −7.7 | −3.4 | 1.0 | 1.7 | 10.5 | 0.4 | −1.3 | −2.8 | 1.4 | **1.5** | 1.2 |
| OO1 | 4 | 218.7 | snr |  |  |  |  |  |  | +1.0 | +15.2 | 1.6 | **2.0** | 1.4 |
| 2N2 | 41 | 53.7 | +0.4 | +1.0 | −0.4 | 0.5 | 1.1 | 1.5 | 0.3 | −0.1 | +2.7 | 1.9 | **3.0** | 0.3 |
| MU2 | 10 | 53.3 | +0.1 | +0.8 | +5.2 | 0.9 | 1.1 | 6.1 | 0.9 | −0.8 | +9.6 | 1.8 | **2.4** | 1.1 |
| N2 | 305 | 76.7 | +0.9 | +0.3 | +0.2 | 1.2 | 1.1 | 0.2 | 0.8 | +4.2 | +1.3 | 8.2 | **10.1** | 1.6 |
| NU2 | 66 | 84.0 | +0.0 | +0.0 | +0.9 | 1.0 | 1.1 | 0.9 | 1.0 | +0.8 | +1.6 | 2.1 | **2.9** | 0.8 |
| M2 | 1371 | 109.2 | −0.5 | −0.0 | −0.0 | 0.6 | 1.1 | 0.0 | 0.4 | +5.1 | +0.2 | 6.4 | **6.3** | 2.2 |
| LAM2 | 20 | 140.1 | +0.1 | +0.7 | +2.6 | 0.9 | 1.1 | 3.0 | 0.8 | +1.8 | +4.0 | 2.3 | **2.4** | 0.8 |
| L2 | 68 | 160.4 | −4.5 (2MN2) | −6.7 | −0.7 | 4.6 | 1.0 | 0.9 | **4.0** | −7.0 (2MN2) | −4.5 | 8.7 | **8.6** | 1.1 |
| T2 | 18 | 120.1 | +0.1 | +0.6 | +1.5 | 0.5 | 1.1 | 3.5 | 0.4 | −0.2 | +4.2 | 1.3 | **2.0** | 1.0 |
| S2 | 208 | 146.2 | +1.4 | +0.7 | −0.3 | 1.7 | 1.1 | 0.3 | **1.2** | +1.6 | −0.0 | 1.6 | **2.0** | 1.1 |
| R2 | 4 | 13.1 | +0.6 | +14.9 | +3.1 | 0.6 | 1.1 | 13.7 | 0.5 | +0.5 | +2.6 | 0.5 | 0.6 | 0.2 |
| K2 | 59 | 146.1 | −0.7 | −1.2 | −0.1 | 0.7 | 1.4 | 1.3 | 0.5 | −1.4 | −0.5 | 1.5 | **1.7** | 0.7 |
| 2SM2 | 3 | 110.3 | +0.1 | +4.7 | +1.5 | 0.2 | 1.1 | 19.5 | 0.1 | +0.5 | −6.8 | 0.6 | 0.6 | 0.4 |
| 2MK3 | 7 | 204.7 | +0.8 (MO3) | +11.0 | +1.6 | 0.8 | 0.4 | 2.8 | **1.2** | +0.3 (MO3) | +2.8 | 0.5 | **2.3** | 0.1 |
| M3 | 2 | 149.2 | −0.1 | −4.7 | −0.9 | 0.1 | 0.3 | 9.8 | 0.2 | −0.4 | −19.3 | 0.7 | **3.5** | 0.1 |
| MK3 | 6 | 231.8 | −0.3 | −5.6 | −1.2 | 0.4 | 0.4 | 3.6 | 0.5 | −0.8 | −1.0 | 0.8 | **1.5** | 0.4 |
| MN4 | 11 | 13.7 | +0.2 | +1.6 | +0.5 | 0.2 | 0.3 | 1.3 | 0.4 | +0.5 | −0.1 | 0.5 | 0.9 | 0.0 |
| M4 | 23 | 29.0 | +0.0 | +0.1 | +0.9 | 0.4 | 0.3 | 0.6 | **1.4** | +0.2 | −1.6 | 0.7 | **4.4** | 0.2 |
| MS4 | 9 | 74.0 | −0.3 | −2.9 | +2.0 | 0.4 | 0.3 | 1.8 | **1.1** | −0.2 | −2.4 | 0.4 | **2.6** | 0.2 |
| S4 | 2 | 119.3 | −0.2 | −9.8 | −3.0 | 0.2 | 0.3 | 8.7 | 0.3 | −0.2 | −5.2 | 0.3 | **1.1** | 0.2 |
| M6 | 29 | 281.3 | +0.7 | +2.3 | +0.8 | 0.8 | 0.3 | 0.6 | **1.4** | +2.8 | +1.2 | 2.9 | **5.2** | 0.7 |
| S6 | 2 | 246.8 | −0.4 | −21.3 | −3.1 | 0.4 | 0.3 | 12.5 | 0.7 | −0.5 | +1.3 | 0.5 | 1.0 | 0.1 |
| M8 | 6 | 241.3 | −0.2 | −2.7 | −1.8 | 0.2 | 0.2 | 2.4 | 0.7 | +0.2 | −1.0 | 0.2 | 0.8 | 0.2 |

### The Battery (`coops/8518750`)

NOAA: "Vector Average of 5 years 2018-2022. SA and SSA from an average of 16 years 2002-2022." NOAA's years, 2018–2022: 43,822 hourly values, 121 constituents kept. Standard, 2006 to 2024: 166,299 hourly values, 178 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 94 | 144.6 | −2.8 | −2.9 | −0.8 | 3.0 | 11.6 | 7.3 | 0.2 | −5.4 | −6.7 | 12.0 | **1.6** | 0.2 |
| SSA | 32 | 55.3 | −5.6 | −17.4 | +0.6 | 5.6 | 11.6 | 25.2 | 0.5 | −0.4 | −0.6 | 0.6 | 0.1 | 0.5 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.8 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 6.4 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 7.6 |
| 2Q1 | 4 | 234.6 | −1.3 | −31.4 | −16.1 | 1.6 | 1.5 | 30.5 | 0.8 | −2.1 | −20.7 | 2.3 | **2.3** | 0.2 |
| Q1 | 11 | 196.6 | −0.3 | −2.3 | −5.4 | 1.1 | 1.5 | 7.8 | 0.7 | +0.2 | −7.6 | 1.5 | **2.0** | 0.4 |
| RHO | 2 | 143.9 | snr |  |  |  |  |  |  | +0.1 | +50.7 | 1.7 | **2.4** | 0.1 |
| O1 | 51 | 176.3 | +0.6 | +1.1 | −1.2 | 1.2 | 1.5 | 1.6 | 0.7 | +0.8 | −1.5 | 1.5 | **1.7** | 0.2 |
| M1 | 4 | 247.4 | −0.6 | −14.7 | −35.9 | 2.4 | 1.0 | 16.9 | **2.1** | −1.1 | −43.9 | 2.8 | **4.6** | 0.2 |
| P1 | 33 | 178.8 | −0.3 | −0.9 | −0.3 | 0.3 | 1.5 | 2.6 | 0.2 | −1.0 | +1.6 | 1.3 | **1.1** | 0.4 |
| S1 | 13 | 132.1 | −1.2 | −9.1 | +2.2 | 1.3 | 1.5 | 7.3 | 0.8 | −0.2 | +0.8 | 0.3 | 0.3 | 0.1 |
| K1 | 103 | 178.5 | +0.6 | +0.5 | −0.5 | 1.1 | 1.5 | 0.8 | 0.6 | −0.2 | −0.2 | 0.4 | 0.4 | 0.4 |
| J1 | 4 | 196.6 | −0.3 | −7.2 | −1.4 | 0.3 | 1.5 | 22.4 | 0.2 | −0.5 | −5.4 | 0.6 | 0.5 | 0.3 |
| OO1 | 3 | 209.5 | snr |  |  |  |  |  |  | +0.6 | +1.4 | 0.6 | 0.7 | 0.2 |
| 2N2 | 22 | 347.7 | −0.2 | −0.9 | −0.0 | 0.2 | 0.9 | 2.3 | 0.2 | −1.6 | −1.0 | 1.6 | **2.4** | 0.4 |
| MU2 | 23 | 10.0 | −0.9 | −3.9 | −1.3 | 1.0 | 0.9 | 2.3 | 0.9 | −1.1 | −0.2 | 1.1 | **1.6** | 0.1 |
| N2 | 156 | 0.5 | −0.2 | −0.2 | −0.4 | 1.2 | 0.9 | 0.3 | **1.3** | −3.5 | −0.7 | 3.9 | **5.2** | 0.3 |
| NU2 | 26 | 359.7 | +1.3 | +5.0 | −0.9 | 1.4 | 0.9 | 1.8 | **1.3** | +1.7 | +0.1 | 1.7 | **2.5** | 0.5 |
| M2 | 671 | 18.2 | +1.9 | +0.3 | −0.4 | 5.2 | 0.9 | 0.1 | **4.6** | +0.9 | −0.2 | 2.0 | **2.4** | 0.6 |
| LAM2 | 8 | 10.5 | −0.1 | −1.6 | +7.6 | 1.1 | 0.9 | 6.3 | **1.2** | +0.2 | +5.6 | 0.8 | **1.8** | 0.4 |
| L2 | 23 | 21.0 | +1.4 (2MN2) | +6.2 | −0.4 | 1.4 | 0.9 | 2.1 | **1.4** | −3.2 (2MN2) | +4.2 | 3.6 | **4.8** | 0.3 |
| T2 | 12 | 32.4 | +1.9 | +15.4 | −3.4 | 2.0 | 0.9 | 3.6 | **1.8** | +1.0 | −3.8 | 1.3 | **1.9** | 0.3 |
| S2 | 128 | 42.9 | +2.3 | +1.8 | −0.5 | 2.5 | 0.9 | 0.4 | **2.2** | +2.0 | −0.1 | 2.0 | **3.0** | 0.3 |
| R2 | 2 | 299.9 | snr |  |  |  |  |  |  | +1.3 | −33.0 | 2.0 | **4.3** | 0.6 |
| K2 | 36 | 44.5 | +0.0 | +0.1 | −1.1 | 0.7 | 0.8 | 1.3 | 0.8 | −0.2 | −2.9 | 1.8 | **4.3** | 0.4 |
| 2SM2 | 2 | 357.9 | snr |  |  |  |  |  |  | snr |  |  |  | 0.3 |
| 2MK3 | 6 | 44.7 | +0.0 (MO3) | +0.8 | −3.0 | 0.3 | 0.8 | 7.2 | 0.4 | −0.4 (MO3) | +12.6 | 1.3 | **3.6** | 0.5 |
| M3 | 10 | 66.1 | −0.3 | −2.8 | +0.8 | 0.3 | 0.8 | 4.6 | 0.3 | −0.2 | +8.1 | 1.4 | **4.0** | 0.1 |
| MK3 | 8 | 69.5 | +1.3 | +16.6 | +1.2 | 1.3 | 0.8 | 4.7 | **1.5** | +0.4 | +7.5 | 1.1 | **3.2** | 0.7 |
| MN4 | 11 | 265.9 | +0.3 | +2.9 | −1.4 | 0.4 | 0.8 | 3.8 | 0.4 | −0.1 | +3.1 | 0.6 | **1.5** | 0.3 |
| M4 | 24 | 264.1 | +0.4 | +1.6 | −0.7 | 0.5 | 0.8 | 1.8 | 0.4 | +1.0 | +1.1 | 1.1 | **1.5** | 0.2 |
| MS4 | 15 | 258.9 | −0.3 | −1.8 | −0.9 | 0.4 | 0.8 | 3.0 | 0.3 | −0.8 | −0.1 | 0.8 | **1.3** | 0.3 |
| S4 | 11 | 20.8 | −0.0 | −0.3 | −0.3 | 0.1 | 0.8 | 4.0 | 0.1 | +0.1 | +1.7 | 0.4 | 0.9 | 0.3 |
| M6 | 23 | 150.4 | +0.1 | +0.5 | −0.7 | 0.3 | 0.3 | 0.7 | 0.9 | +0.8 | −0.5 | 0.8 | **1.5** | 0.1 |
| S6 | 1 | 272.0 | −0.1 | −12.2 | +8.9 | 0.2 | 0.3 | 19.1 | 0.5 | +0.1 | +6.3 | 0.2 | 0.8 | 0.2 |
| M8 | 2 | 332.2 | +0.5 | +27.3 | +1.5 | 0.5 | 0.2 | 3.5 | **1.0** | +0.8 | +1.4 | 0.8 | **1.6** | 0.7 |

### Philadelphia (`coops/8545240`)

NOAA: "Vector Average of 5 LSHQA (2016-2020). MM, SSA, Sa, MSF from average of 20 years (2001-2020)" NOAA's years, 2016–2020: 43,788 hourly values, 178 constituents kept. Standard, 2006 to 2024: 166,349 hourly values, 228 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 112 | 126.7 | −4.8 | −4.3 | −1.8 | 5.9 | 14.5 | 7.8 | 0.3 | −14.9 | +0.9 | 15.0 | **2.1** | 7.0 |
| SSA | 50 | 52.4 | −5.5 | −10.9 | −10.8 | 10.4 | 14.5 | 18.6 | 0.6 | −9.6 | −0.7 | 9.7 | **1.3** | 9.6 |
| MM | 30 | 37.8 | snr |  |  |  |  |  |  | −4.4 | +12.2 | 7.4 | 0.8 | 16.2 |
| MSF | 29 | 20.6 | snr |  |  |  |  |  |  | −4.1 | +15.7 | 8.4 | 1.0 | 6.3 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 6.0 |
| 2Q1 | 1 | 221.2 | snr |  |  |  |  |  |  | +1.0 | +70.4 | 1.9 | **2.4** | 0.4 |
| Q1 | 13 | 271.5 | −0.5 | −4.1 | −6.5 | 1.5 | 2.6 | 11.8 | 0.5 | −0.2 | +0.5 | 0.2 | 0.2 | 0.2 |
| RHO | 5 | 229.5 | snr |  |  |  |  |  |  | −0.9 | +3.8 | 1.0 | 0.8 | 0.2 |
| O1 | 80 | 264.9 | +0.5 | +0.6 | +0.1 | 0.5 | 2.6 | 1.8 | 0.2 | +3.5 | −2.1 | 4.6 | **3.0** | 0.3 |
| M1 | 2 | 291.3 | +1.4 | +71.5 | +2.7 | 1.4 | 1.6 | 27.2 | 0.8 | +2.1 | +26.2 | 2.5 | **2.8** | 0.1 |
| P1 | 32 | 273.5 | +0.1 | +0.2 | +1.8 | 1.0 | 2.4 | 4.2 | 0.4 | −0.2 | +1.2 | 0.7 | 0.6 | 0.3 |
| S1 | 18 | 236.5 | +1.5 | +8.2 | −0.4 | 1.5 | 2.4 | 7.0 | 0.6 | +2.9 | −3.7 | 3.2 | **2.5** | 0.0 |
| K1 | 105 | 281.1 | −0.7 | −0.6 | −0.2 | 0.7 | 2.5 | 1.4 | 0.3 | +0.9 | −0.4 | 1.2 | 0.8 | 0.2 |
| J1 | 4 | 340.7 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |
| OO1 | 5 | 323.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.5 |
| 2N2 | 15 | 151.2 | +0.8 | +5.4 | +1.9 | 0.9 | 1.4 | 4.9 | 0.6 | −0.4 | +6.2 | 1.7 | **1.9** | 0.2 |
| MU2 | 43 | 305.5 | +2.8 | +6.5 | +1.0 | 2.9 | 1.4 | 1.7 | **1.9** | +4.9 | −0.5 | 5.0 | **5.1** | 0.2 |
| N2 | 138 | 166.5 | −0.8 | −0.5 | −0.1 | 0.8 | 1.4 | 0.6 | 0.5 | −0.9 | +0.7 | 1.8 | **1.9** | 0.4 |
| NU2 | 45 | 163.5 | +1.4 | +3.2 | −1.9 | 2.1 | 1.4 | 1.7 | **1.2** | +1.7 | −2.8 | 2.8 | **2.7** | 0.1 |
| M2 | 826 | 184.2 | +5.5 | +0.7 | −0.4 | 7.7 | 1.4 | 0.1 | **3.8** | +16.4 | −0.2 | 16.8 | **16.9** | 0.7 |
| LAM2 | 26 | 196.8 | −0.1 | −0.5 | −2.4 | 1.1 | 1.4 | 3.0 | 0.8 | +0.8 | −3.3 | 1.7 | **1.9** | 0.1 |
| L2 | 92 | 198.9 | −6.9 (2MN2) | −7.5 | −0.2 | 6.9 | 1.3 | 0.9 | **5.0** | −6.0 (2MN2) | −2.1 | 6.8 | **6.2** | 0.5 |
| T2 | 8 | 211.2 | −0.5 | −6.7 | −0.8 | 0.5 | 1.4 | 10.6 | 0.4 | −0.2 | +6.6 | 0.9 | **1.1** | 0.1 |
| S2 | 91 | 224.3 | +1.1 | +1.2 | −0.1 | 1.1 | 1.4 | 0.9 | 0.8 | +2.0 | −0.5 | 2.1 | **2.0** | 0.4 |
| R2 | 2 | 197.3 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| K2 | 30 | 223.0 | −0.3 | −0.9 | −0.6 | 0.4 | 1.6 | 3.0 | 0.2 | −0.7 | −0.4 | 0.8 | 0.8 | 0.0 |
| 2SM2 | 3 | 105.4 | snr |  |  |  |  |  |  | −0.6 | −18.3 | 1.1 | 0.9 | 0.0 |
| 2MK3 | 24 | 294.8 | +1.4 (MO3) | +6.0 | +1.6 | 1.6 | 0.7 | 1.6 | **1.6** | +0.8 (MO3) | −0.1 | 0.8 | **1.3** | 0.5 |
| M3 | 2 | 287.7 | −0.5 | −25.5 | +9.8 | 0.6 | 0.7 | 25.3 | 0.6 | +0.8 | +43.8 | 1.9 | **7.2** | 0.3 |
| MK3 | 23 | 331.1 | +0.3 | +1.3 | −2.7 | 1.1 | 0.7 | 1.7 | **1.5** | +1.0 | −2.9 | 1.6 | **4.3** | 0.2 |
| MN4 | 31 | 235.9 | +0.3 | +1.0 | −0.5 | 0.4 | 0.7 | 1.2 | 0.4 | +0.4 | −0.0 | 0.4 | 0.7 | 0.1 |
| M4 | 83 | 252.5 | +1.3 | +1.5 | −0.6 | 1.6 | 0.7 | 0.4 | **1.6** | +2.8 | −0.7 | 3.0 | **4.8** | 0.2 |
| MS4 | 22 | 300.6 | +0.2 | +1.1 | −0.2 | 0.3 | 0.7 | 1.7 | 0.3 | +0.9 | −0.8 | 0.9 | **1.5** | 0.1 |
| S4 | 1 | 262.9 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| M6 | 50 | 246.2 | +1.5 | +3.0 | −1.3 | 1.9 | 0.5 | 0.5 | **2.4** | +3.6 | −1.9 | 4.0 | **6.6** | 0.2 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| M8 | 16 | 327.0 | +0.4 | +2.4 | −2.2 | 0.7 | 0.3 | 0.9 | **2.5** | +0.9 | −1.3 | 1.0 | **3.4** | 0.2 |

### Baltimore (`coops/8574680`)

NOAA: "Vector Average of 5 years (2017-2021). Sa and SSa from average of 19 years (2001-2021). Other long period constituents are not stable." NOAA's years, 2017–2021: 43,750 hourly values, 68 constituents kept. Standard, 2006 to 2024: 166,164 hourly values, 110 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 133 | 132.6 | −7.7 | −5.8 | +5.7 | 14.9 | 12.0 | 5.6 | **1.0** | −12.6 | +0.4 | 12.6 | **2.0** | 11.9 |
| SSA | 39 | 49.5 | −2.2 | −5.5 | −0.2 | 2.2 | 12.1 | 18.7 | 0.2 | −2.2 | +4.2 | 3.6 | 0.4 | 0.7 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 1.7 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 13.5 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.8 |
| 2Q1 | 3 | 277.2 | snr |  |  |  |  |  |  | −0.5 | +40.8 | 2.0 | **2.1** | 0.1 |
| Q1 | 13 | 358.5 | −1.8 | −13.7 | −4.1 | 2.0 | 1.9 | 9.5 | 0.9 | −1.2 | −9.0 | 2.3 | **2.1** | 0.3 |
| RHO | 2 | 339.1 | snr |  |  |  |  |  |  | +0.5 | +10.0 | 0.6 | 0.5 | 0.6 |
| O1 | 54 | 14.0 | +0.7 | +1.2 | +2.1 | 2.1 | 1.9 | 1.9 | **1.1** | +0.8 | +1.8 | 1.9 | **2.0** | 0.3 |
| M1 | 3 | 67.7 | +0.4 | +13.6 | −22.9 | 1.3 | 1.2 | 20.5 | **1.1** | −0.5 | −22.1 | 1.2 | **1.7** | 0.3 |
| P1 | 20 | 2.2 | −0.3 | −1.4 | −1.2 | 0.5 | 1.8 | 5.2 | 0.2 | −0.2 | −0.0 | 0.2 | 0.2 | 0.1 |
| S1 | 18 | 291.6 | −0.3 | −1.6 | +3.2 | 1.0 | 1.8 | 5.8 | 0.6 | +1.6 | +5.7 | 2.5 | **2.2** | 0.4 |
| K1 | 64 | 7.0 | +0.6 | +0.9 | −0.7 | 1.0 | 1.8 | 1.6 | 0.5 | +1.8 | −1.1 | 2.2 | **1.7** | 0.3 |
| J1 | 3 | 341.2 | snr |  |  |  |  |  |  | −0.1 | +6.1 | 0.3 | 0.4 | 0.1 |
| OO1 | 3 | 26.3 | snr |  |  |  |  |  |  | −0.2 | +10.2 | 0.6 | 0.7 | 0.2 |
| 2N2 | 4 | 294.9 | +0.8 | +21.1 | −0.9 | 0.8 | 0.6 | 7.3 | **1.1** | −0.3 | −1.6 | 0.3 | 0.4 | 0.2 |
| MU2 | 3 | 310.3 | −0.6 | −20.8 | +6.2 | 0.7 | 0.6 | 14.7 | 0.8 | −1.0 | +11.3 | 1.1 | **1.8** | 0.3 |
| N2 | 35 | 313.1 | +0.2 | +0.5 | −0.3 | 0.3 | 0.6 | 1.0 | 0.4 | −1.3 | −0.9 | 1.4 | **2.1** | 0.1 |
| NU2 | 6 | 311.4 | +0.3 | +4.2 | −3.8 | 0.5 | 0.6 | 5.6 | 0.7 | +0.6 | −3.9 | 0.8 | **1.5** | 0.1 |
| M2 | 152 | 336.3 | +2.7 | +1.8 | +0.0 | 2.7 | 0.6 | 0.2 | **3.5** | +1.5 | −0.1 | 1.5 | **2.6** | 0.4 |
| LAM2 | 4 | 12.9 | −0.4 | −10.5 | −2.0 | 0.4 | 0.6 | 9.8 | 0.5 | −0.7 | −11.3 | 1.0 | **2.1** | 0.5 |
| L2 | 8 | 357.6 | +0.3 (2MN2) | +3.4 | +1.2 | 0.3 | 0.6 | 4.2 | 0.3 | −0.8 (2MN2) | +1.7 | 0.8 | **1.3** | 0.3 |
| T2 | 2 | 333.3 | +0.1 | +3.8 | +5.6 | 0.2 | 0.6 | 17.0 | 0.3 | +0.0 | +19.8 | 0.7 | **2.3** | 0.3 |
| S2 | 24 | 8.3 | −0.1 | −0.5 | +0.6 | 0.3 | 0.6 | 1.5 | 0.4 | −0.4 | +0.4 | 0.5 | 0.7 | 0.4 |
| R2 | 1 | 90.0 | snr |  |  |  |  |  |  | +0.3 | +1.4 | 0.3 | 0.5 | 0.0 |
| K2 | 9 | 8.9 | −0.2 | −2.2 | +0.2 | 0.2 | 0.6 | 4.2 | 0.2 | −1.2 | −5.2 | 1.4 | **2.4** | 0.5 |
| 2SM2 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.5 |
| 2MK3 | 4 | 160.1 | +0.6 (MO3) | +13.8 | +6.7 | 0.7 | 0.3 | 4.0 | **1.7** | +0.5 (MO3) | +6.5 | 0.7 | **3.3** | 0.3 |
| M3 | 1 | 101.5 | +0.4 | +44.9 | +0.0 | 0.4 | 0.3 | 12.0 | 0.8 | −0.3 | +21.4 | 0.4 | **1.7** | 0.4 |
| MK3 | 5 | 180.2 | +0.0 | +0.3 | −0.3 | 0.0 | 0.3 | 3.6 | 0.1 | +0.2 | −2.4 | 0.3 | **1.4** | 0.1 |
| MN4 | 4 | 212.6 | −0.4 | −9.7 | +3.7 | 0.5 | 0.3 | 4.0 | 0.9 | −0.7 | +2.8 | 0.8 | **1.4** | 0.5 |
| M4 | 9 | 243.7 | +0.1 | +1.4 | +0.1 | 0.1 | 0.3 | 1.6 | 0.2 | −0.6 | +6.4 | 1.1 | **7.1** | 0.3 |
| MS4 | 2 | 277.0 | +0.5 | +26.3 | +0.3 | 0.5 | 0.3 | 5.8 | 0.9 | +0.5 | +6.0 | 0.6 | **2.0** | 0.5 |
| S4 | 1 | 39.5 | −0.3 | −25.8 | −0.2 | 0.3 | 0.3 | 20.0 | 0.5 | −0.4 | +4.7 | 0.4 | 0.8 | 0.2 |
| M6 | 3 | 356.4 | −0.0 | −0.5 | −1.0 | 0.1 | 0.2 | 3.3 | 0.3 | −0.1 | −0.8 | 0.1 | 0.5 | 0.2 |
| S6 | 1 | 130.4 | −0.7 | −68.3 | +14.2 | 0.7 | 0.2 | 31.6 | **1.3** | snr |  |  |  | 0.6 |
| M8 | 1 | 197.5 | −0.3 | −30.4 | +10.4 | 0.3 | 0.1 | 10.4 | 1.0 | −0.3 | +11.1 | 0.3 | **2.7** | 0.4 |

### Sewells Point (`coops/8638610`)

NOAA: "Vector Average of 5 years LSQHA (2015-2019). Sa and SSa from 19 vector average of 19 years (2000-2019)." NOAA's years, 2015–2019: 43,685 hourly values, 86 constituents kept. Standard, 2006 to 2024: 166,187 hourly values, 135 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 87 | 150.1 | +19.5 | +22.5 | +7.1 | 22.9 | 15.6 | 8.3 | **1.3** | −7.3 | +2.6 | 8.2 | 1.0 | 29.4 |
| SSA | 60 | 45.4 | −5.1 | −8.5 | +6.9 | 8.6 | 15.5 | 16.2 | 0.4 | −7.7 | +4.1 | 8.7 | **1.0** | 4.1 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 8.9 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 10.0 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 14.5 |
| 2Q1 | 2 | 171.7 | snr |  |  |  |  |  |  | −0.3 | +7.3 | 0.4 | 0.3 | 0.3 |
| Q1 | 11 | 209.5 | +0.4 | +3.4 | −0.8 | 0.4 | 1.4 | 7.2 | 0.2 | −1.3 | −5.1 | 1.6 | **1.6** | 0.2 |
| RHO | 3 | 189.5 | +0.9 | +30.8 | −4.2 | 1.0 | 1.4 | 21.0 | 0.6 | −1.1 | +8.4 | 1.2 | **1.4** | 0.2 |
| O1 | 40 | 223.8 | +0.4 | +1.1 | +0.6 | 0.6 | 1.4 | 2.0 | 0.3 | +0.6 | +0.8 | 0.8 | 0.9 | 0.2 |
| M1 | 3 | 243.3 | −0.7 | −24.3 | −12.5 | 0.9 | 0.9 | 23.4 | 0.7 | −0.2 | −19.9 | 1.0 | **2.4** | 0.7 |
| P1 | 15 | 198.0 | +0.2 | +1.3 | +1.4 | 0.4 | 1.2 | 4.7 | 0.3 | −0.2 | −0.8 | 0.3 | 0.3 | 0.4 |
| S1 | 11 | 101.6 | −0.3 | −3.0 | −5.5 | 1.1 | 1.2 | 6.7 | 0.8 | −0.6 | −6.8 | 1.4 | **1.9** | 0.2 |
| K1 | 51 | 199.8 | −0.3 | −0.5 | −1.2 | 1.1 | 1.4 | 1.5 | 0.8 | −1.0 | −0.8 | 1.3 | **1.3** | 0.4 |
| J1 | 3 | 230.8 | snr |  |  |  |  |  |  | −0.4 | −14.8 | 0.8 | **1.1** | 0.1 |
| OO1 | 2 | 197.2 | snr |  |  |  |  |  |  | +0.2 | +32.7 | 1.2 | **2.3** | 0.1 |
| 2N2 | 11 | 11.3 | −0.4 | −3.4 | +0.0 | 0.4 | 0.7 | 3.6 | 0.5 | −1.0 | +6.2 | 1.5 | **2.8** | 0.1 |
| MU2 | 10 | 47.6 | −0.3 | −3.0 | +2.5 | 0.5 | 0.7 | 3.9 | 0.6 | +0.3 | +5.3 | 1.0 | **2.5** | 0.2 |
| N2 | 80 | 27.5 | +0.7 | +0.8 | −0.1 | 0.7 | 0.7 | 0.5 | 0.8 | −0.2 | +1.2 | 1.6 | **4.2** | 0.3 |
| NU2 | 14 | 23.2 | +1.1 | +7.9 | +0.5 | 1.1 | 0.7 | 2.5 | **1.3** | +1.2 | +1.0 | 1.3 | **2.0** | 0.5 |
| M2 | 350 | 47.1 | +1.7 | +0.5 | −0.3 | 2.3 | 0.7 | 0.1 | **2.3** | +4.8 | −0.2 | 4.9 | **7.7** | 0.6 |
| LAM2 | 6 | 57.2 | −0.1 | −1.7 | −2.7 | 0.3 | 0.7 | 6.4 | 0.4 | −0.3 | −4.3 | 0.5 | **1.1** | 0.2 |
| L2 | 15 | 61.2 | −1.0 (2MN2) | −6.7 | −2.4 | 1.2 | 0.6 | 2.6 | **1.3** | −0.7 (2MN2) | −13.6 | 3.6 | **9.0** | 0.2 |
| T2 | 6 | 72.0 | −0.1 | −2.4 | +0.9 | 0.2 | 0.7 | 6.6 | 0.2 | −0.4 | −4.7 | 0.6 | **1.2** | 0.2 |
| S2 | 64 | 76.2 | −0.4 | −0.7 | −0.1 | 0.4 | 0.7 | 0.6 | 0.5 | −0.5 | +0.7 | 0.9 | **1.9** | 0.4 |
| R2 | 1 | 322.8 | snr |  |  |  |  |  |  | +1.0 | −2.3 | 1.0 | **1.6** | 0.1 |
| K2 | 17 | 71.8 | −0.2 | −1.4 | −0.4 | 0.3 | 0.8 | 2.8 | 0.2 | −0.4 | +0.1 | 0.4 | 0.6 | 0.1 |
| 2SM2 | 1 | 62.3 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |
| 2MK3 | 4 | 102.1 | +0.4 (MO3) | +9.2 | +3.8 | 0.5 | 0.4 | 5.7 | 0.7 | −0.4 (MO3) | −5.9 | 0.6 | **2.1** | 0.1 |
| M3 | 3 | 113.2 | −0.2 | −6.6 | −1.6 | 0.2 | 0.4 | 7.6 | 0.3 | −0.6 | +3.6 | 0.6 | **1.1** | 0.2 |
| MK3 | 3 | 74.4 | +0.4 | +13.1 | +0.2 | 0.4 | 0.4 | 6.9 | 0.6 | +0.4 | −1.0 | 0.4 | 0.7 | 0.4 |
| MN4 | 3 | 294.5 | +0.1 | +3.3 | −1.5 | 0.1 | 0.3 | 5.2 | 0.3 | −0.1 | +2.3 | 0.2 | 0.8 | 0.1 |
| M4 | 4 | 308.9 | −0.5 | −13.5 | +3.2 | 0.6 | 0.3 | 4.6 | 0.9 | −0.5 | +3.9 | 0.5 | **1.7** | 0.4 |
| MS4 | 2 | 221.7 | −0.6 | −28.8 | +3.0 | 0.6 | 0.3 | 11.6 | 1.0 | −0.5 | −0.9 | 0.6 | **1.1** | 0.6 |
| S4 | 2 | 360.0 | −0.1 | −7.4 | −0.3 | 0.1 | 0.3 | 9.2 | 0.3 | +0.2 | +2.0 | 0.2 | 0.6 | 0.2 |
| M6 | 2 | 3.2 | +0.3 | +14.9 | −1.5 | 0.3 | 0.1 | 3.4 | 0.6 | +0.6 | +2.6 | 0.6 | **1.5** | 0.3 |
| S6 | 1 | 254.3 | −0.2 | −21.7 | +2.4 | 0.2 | 0.1 | 10.8 | 0.4 | −0.2 | +4.2 | 0.2 | 0.8 | 0.2 |
| M8 | 1 | 81.7 | −0.5 | −46.4 | +5.1 | 0.5 | 0.1 | 9.4 | 0.9 | −0.5 | +11.5 | 0.5 | **2.1** | 0.5 |

### Charleston (`coops/8665530`)

NOAA: "Vector Average of 5 years LSQHA (2017-2021). Sa and SSa from average of 18 years (2001-2021)." NOAA's years, 2017–2021: 43,619 hourly values, 111 constituents kept. Standard, 2006 to 2024: 166,237 hourly values, 182 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 101 | 173.2 | −1.4 | −1.4 | +8.4 | 14.8 | 12.5 | 7.2 | **1.2** | +0.6 | +4.6 | 8.2 | **1.4** | 13.3 |
| SSA | 76 | 49.2 | −2.5 | −3.3 | −4.4 | 6.2 | 12.5 | 9.8 | 0.4 | −5.2 | +4.9 | 8.1 | **1.0** | 7.3 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 3.8 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 3.8 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 3.2 |
| 2Q1 | 1 | 142.7 | snr |  |  |  |  |  |  | +1.5 | +39.3 | 1.8 | **2.7** | 0.7 |
| Q1 | 16 | 199.2 | −0.1 | −0.8 | +2.0 | 0.6 | 1.3 | 4.8 | 0.4 | +1.1 | +0.4 | 1.1 | **1.3** | 0.3 |
| RHO | 2 | 191.2 | snr |  |  |  |  |  |  | +1.3 | −3.0 | 1.3 | **1.6** | 0.6 |
| O1 | 79 | 202.0 | −0.4 | −0.6 | −0.2 | 0.5 | 1.3 | 1.0 | 0.3 | −1.1 | +0.4 | 1.2 | **1.4** | 0.2 |
| M1 | 5 | 219.1 | +0.3 | +5.4 | −22.5 | 2.0 | 0.9 | 9.5 | **2.4** | −0.7 | −8.7 | 1.0 | **1.6** | 0.5 |
| P1 | 34 | 197.5 | +0.3 | +0.9 | −1.0 | 0.7 | 1.3 | 2.2 | 0.5 | +0.4 | −0.1 | 0.4 | 0.4 | 0.2 |
| S1 | 19 | 171.6 | −0.5 | −2.5 | +4.0 | 1.4 | 1.3 | 4.0 | **1.0** | −0.5 | +3.2 | 1.2 | **1.6** | 0.3 |
| K1 | 105 | 198.4 | −0.2 | −0.2 | −0.3 | 0.5 | 1.3 | 0.7 | 0.4 | −0.7 | −0.1 | 0.7 | 0.9 | 0.2 |
| J1 | 7 | 212.8 | −0.4 | −5.9 | +0.7 | 0.4 | 1.3 | 11.4 | 0.3 | −0.8 | +2.4 | 0.8 | 0.9 | 0.4 |
| OO1 | 4 | 227.4 | +0.6 | +16.1 | +0.1 | 0.6 | 1.4 | 16.7 | 0.4 | +0.1 | −4.4 | 0.3 | 0.6 | 0.8 |
| 2N2 | 24 | 345.5 | +0.9 | +3.6 | +0.4 | 0.9 | 1.3 | 2.9 | 0.6 | −1.7 | +0.1 | 1.7 | **2.2** | 0.5 |
| MU2 | 23 | 38.1 | +0.4 | +1.7 | +2.7 | 1.2 | 1.2 | 3.0 | 0.9 | +1.0 | +2.9 | 1.6 | **2.1** | 0.2 |
| N2 | 175 | 354.9 | +0.6 | +0.3 | −0.2 | 0.8 | 1.2 | 0.4 | 0.5 | −4.1 | +0.2 | 4.1 | **5.4** | 0.6 |
| NU2 | 34 | 351.5 | +0.4 | +1.1 | −0.5 | 0.5 | 1.2 | 2.1 | 0.3 | +0.3 | −1.1 | 0.7 | **1.1** | 0.1 |
| M2 | 767 | 10.1 | +2.5 | +0.3 | −0.3 | 4.7 | 1.2 | 0.1 | **2.9** | +3.4 | −0.3 | 5.2 | **4.5** | 0.5 |
| LAM2 | 15 | 358.8 | −0.2 | −1.3 | −1.7 | 0.5 | 1.2 | 4.8 | 0.4 | −1.2 | −2.0 | 1.3 | **1.6** | 0.3 |
| L2 | 42 | 3.5 | −0.4 (2MN2) | −0.9 | +1.7 | 1.3 | 1.2 | 1.7 | 1.0 | −4.8 (2MN2) | −4.7 | 5.8 | **6.3** | 0.3 |
| T2 | 13 | 16.8 | −0.1 | −0.6 | +0.7 | 0.2 | 1.3 | 5.6 | 0.1 | +0.1 | +4.0 | 0.9 | **1.6** | 0.3 |
| S2 | 116 | 36.0 | +0.9 | +0.8 | −0.1 | 0.9 | 1.3 | 0.6 | 0.6 | +2.4 | +0.2 | 2.4 | **3.1** | 0.4 |
| R2 | 8 | 275.7 | −1.0 | −12.5 | −3.3 | 1.1 | 1.3 | 10.3 | 0.7 | −1.2 | −7.2 | 1.5 | **1.6** | 0.3 |
| K2 | 30 | 36.0 | +1.0 | +3.2 | −0.6 | 1.0 | 1.3 | 2.4 | 0.7 | +1.4 | −2.2 | 1.9 | **2.2** | 0.4 |
| 2SM2 | 2 | 79.4 | snr |  |  |  |  |  |  | +0.1 | −6.7 | 0.3 | 0.4 | 0.6 |
| 2MK3 | 11 | 28.3 | +0.5 (MO3) | +4.4 | +1.7 | 0.6 | 0.6 | 3.2 | 0.6 | −2.3 (MO3) | −3.5 | 2.4 | **3.8** | 0.5 |
| M3 | 14 | 116.7 | −0.4 | −3.1 | −1.8 | 0.6 | 0.6 | 2.6 | 0.7 | +1.1 | −1.9 | 1.2 | **1.8** | 0.4 |
| MK3 | 9 | 10.6 | +0.7 | +7.7 | +1.3 | 0.7 | 0.6 | 3.7 | 0.9 | −0.2 | −1.2 | 0.2 | 0.5 | 0.4 |
| MN4 | 16 | 198.8 | +0.4 | +2.6 | −0.8 | 0.5 | 0.5 | 1.8 | 0.6 | −0.1 | −0.3 | 0.2 | 0.3 | 0.3 |
| M4 | 38 | 207.8 | +0.6 | +1.5 | −1.0 | 0.9 | 0.5 | 0.8 | **1.3** | +0.3 | −0.7 | 0.6 | **2.0** | 0.2 |
| MS4 | 11 | 239.7 | −0.0 | −0.2 | −0.4 | 0.1 | 0.5 | 2.8 | 0.1 | −0.1 | +1.4 | 0.3 | **1.1** | 0.2 |
| S4 | 3 | 333.8 | −0.5 | −17.8 | −11.7 | 0.8 | 0.5 | 12.5 | 0.9 | −0.5 | −8.3 | 0.6 | **1.5** | 0.2 |
| M6 | 8 | 129.1 | −0.5 | −6.7 | +0.4 | 0.5 | 0.2 | 1.6 | 1.0 | −0.6 | +1.8 | 0.6 | **2.1** | 0.4 |
| S6 | 1 | 284.2 | −0.5 | −46.2 | +1.9 | 0.5 | 0.2 | 23.0 | 0.8 | −0.4 | +17.8 | 0.5 | **1.7** | 0.5 |
| M8 | 1 | 123.8 | −0.6 | −58.8 | −17.7 | 0.6 | 0.2 | 22.3 | **1.1** | −0.3 | +6.7 | 0.3 | 1.0 | 0.6 |

### Key West (`coops/8724580`)

NOAA: "Vector Average of 5 years (2018-2022). Sa and Ssa from 20 year monthly means analysis (2002-2022), Mf from average of 20 year annual analysis." NOAA's years, 2018–2022: 43,573 hourly values, 130 constituents kept. Standard, 2006 to 2024: 164,819 hourly values, 183 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 95 | 183.1 | +1.6 | +1.7 | +9.2 | 15.5 | 7.1 | 4.2 | **2.2** | +0.9 | +4.1 | 6.9 | **1.8** | 16.4 |
| SSA | 51 | 57.6 | +0.9 | +1.7 | −4.6 | 4.2 | 7.1 | 7.8 | 0.6 | −0.1 | +6.2 | 5.5 | **1.4** | 3.8 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 5.4 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 2.8 |
| MF | 14 | 355.6 | snr |  |  |  |  |  |  | snr |  |  |  | 1.8 |
| 2Q1 | 2 | 324.4 | +0.5 | +23.7 | −5.8 | 0.5 | 0.5 | 11.1 | 0.7 | +1.0 | −1.9 | 1.0 | **1.8** | 0.4 |
| Q1 | 21 | 342.0 | −0.3 | −1.3 | −0.6 | 0.4 | 0.5 | 1.3 | 0.5 | +0.2 | −1.1 | 0.4 | **1.6** | 0.2 |
| RHO | 4 | 337.8 | +0.2 | +4.8 | −0.1 | 0.2 | 0.5 | 6.6 | 0.3 | +0.0 | +5.7 | 0.4 | **1.6** | 0.2 |
| O1 | 89 | 351.9 | −0.2 | −0.2 | +0.1 | 0.3 | 0.5 | 0.3 | 0.5 | −0.2 | +0.3 | 0.4 | **1.5** | 0.3 |
| M1 | 4 | 11.6 | +0.4 | +10.9 | −18.0 | 1.4 | 0.3 | 4.2 | **4.2** | −0.4 | −16.9 | 1.2 | **6.6** | 0.3 |
| P1 | 28 | 357.8 | −0.2 | −0.9 | +0.1 | 0.2 | 0.5 | 1.0 | 0.3 | −0.4 | −0.8 | 0.5 | **1.5** | 0.3 |
| S1 | 7 | 4.3 | +0.7 | +10.4 | +4.8 | 1.0 | 0.5 | 3.7 | **1.3** | −0.5 | +3.6 | 0.6 | **1.6** | 0.4 |
| K1 | 86 | 354.8 | −0.3 | −0.4 | −0.0 | 0.3 | 0.5 | 0.3 | 0.5 | −0.4 | +0.2 | 0.5 | **1.4** | 0.2 |
| J1 | 4 | 353.4 | +0.0 | +1.0 | +0.3 | 0.0 | 0.5 | 6.8 | 0.1 | −0.1 | +3.4 | 0.3 | 1.0 | 0.0 |
| OO1 | 2 | 2.1 | +0.5 | +26.4 | +2.3 | 0.5 | 0.4 | 9.7 | 0.8 | +0.4 | +3.8 | 0.4 | 0.8 | 0.6 |
| 2N2 | 4 | 34.7 | +0.6 | +14.7 | −0.1 | 0.6 | 0.3 | 3.7 | **1.0** | +0.4 | −0.1 | 0.4 | 0.8 | 0.6 |
| MU2 | 5 | 9.1 | −0.4 | −8.4 | +0.6 | 0.4 | 0.3 | 3.7 | 0.7 | −0.5 | −1.1 | 0.6 | **1.0** | 0.4 |
| N2 | 36 | 48.9 | +0.2 | +0.5 | −0.0 | 0.2 | 0.3 | 0.5 | 0.3 | −0.2 | −0.7 | 0.5 | **2.8** | 0.1 |
| NU2 | 7 | 54.1 | +0.3 | +4.6 | +0.6 | 0.3 | 0.3 | 2.3 | 0.6 | +0.3 | −0.1 | 0.3 | 0.5 | 0.3 |
| M2 | 179 | 66.9 | +0.1 | +0.1 | +0.1 | 0.3 | 0.3 | 0.1 | 0.8 | −0.5 | −0.3 | 1.2 | **4.8** | 0.1 |
| LAM2 | 2 | 110.3 | −0.1 | −6.3 | −4.5 | 0.2 | 0.3 | 9.0 | 0.5 | −0.1 | −8.0 | 0.3 | **1.7** | 0.1 |
| L2 | 6 | 85.6 | −0.0 (2MN2) | −0.6 | +1.1 | 0.1 | 0.3 | 2.8 | 0.4 | −0.6 (2MN2) | +7.3 | 0.9 | **4.6** | 0.1 |
| T2 | 4 | 80.8 | −0.3 | −8.4 | −0.8 | 0.3 | 0.3 | 4.6 | 0.6 | −0.4 | −1.9 | 0.4 | 0.8 | 0.2 |
| S2 | 51 | 89.4 | +0.4 | +0.8 | +0.2 | 0.5 | 0.3 | 0.3 | 0.7 | −0.7 | −1.0 | 1.1 | **5.5** | 0.4 |
| R2 | 1 | 312.4 | snr |  |  |  |  |  |  | −0.3 | −3.9 | 0.3 | 0.6 | 0.7 |
| K2 | 15 | 92.0 | −0.3 | −1.8 | −0.3 | 0.3 | 0.3 | 1.1 | 0.5 | −0.5 | −2.6 | 0.9 | **4.4** | 0.3 |
| 2SM2 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.5 |  | 0.5 | 0.9 | 0.4 |
| 2MK3 | 2 | 118.8 | +0.7 (MO3) | +33.2 | +2.9 | 0.7 | 0.2 | 3.4 | **1.3** | +0.5 (MO3) | +0.2 | 0.5 | 1.0 | 0.6 |
| M3 | 1 | 294.6 | −0.5 | −48.4 | −17.8 | 0.5 | 0.2 | 18.0 | 1.0 | −0.3 | −47.8 | 0.7 | **6.9** | 0.5 |
| MK3 | 2 | 122.7 | +0.4 | +19.0 | +0.7 | 0.4 | 0.2 | 3.8 | 0.7 | +0.3 | +0.2 | 0.3 | 0.6 | 0.3 |
| MN4 | 5 | 223.9 | +0.1 | +1.1 | +0.1 | 0.1 | 0.2 | 2.2 | 0.1 | −0.1 | +2.3 | 0.2 | **2.0** | 0.2 |
| M4 | 10 | 243.3 | +0.2 | +2.4 | +0.1 | 0.2 | 0.2 | 1.1 | 0.5 | −0.1 | +1.1 | 0.2 | **2.0** | 0.2 |
| MS4 | 5 | 246.6 | −0.3 | −6.7 | −0.6 | 0.3 | 0.2 | 2.4 | 0.6 | −0.3 | −3.4 | 0.5 | **2.9** | 0.4 |
| S4 | 1 | 338.7 | +0.4 | +41.8 | −2.5 | 0.4 | 0.2 | 7.7 | 0.8 | +0.6 | −4.1 | 0.6 | **1.2** | 0.3 |
| M6 | 1 | 237.0 | +0.2 | +22.1 | +1.9 | 0.2 | 0.1 | 4.8 | 0.4 | +0.3 | −2.8 | 0.3 | **1.1** | 0.1 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.3 |  | 0.3 | 0.5 | 0.2 |
| M8 | 0 | 0.0 | +0.3 |  |  | 0.3 | 0.1 | 21.1 | 0.5 | +0.3 |  | 0.3 | 0.5 | 0.3 |

### Pensacola (`coops/8729840`)

NOAA: "Vector average of 5 years (2018-2022). Sa and Ssa from 20 year monthly analysis (2002-2022)." NOAA's years, 2018–2022: 43,720 hourly values, 64 constituents kept. Standard, 2006 to 2024: 162,785 hourly values, 97 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 113 | 150.4 | −8.3 | −7.4 | +6.1 | 14.2 | 10.6 | 5.9 | **1.0** | −6.7 | +1.6 | 7.4 | **1.3** | 13.2 |
| SSA | 54 | 49.1 | +5.1 | +9.5 | +2.8 | 5.8 | 10.7 | 10.3 | 0.5 | +0.7 | +6.4 | 6.1 | **1.2** | 5.8 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 11.8 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 2.9 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 13.5 |
| 2Q1 | 2 | 33.1 | +0.1 | +5.1 | +18.8 | 0.7 | 0.9 | 24.0 | 0.8 | +1.3 | −21.2 | 1.6 | **3.5** | 0.1 |
| Q1 | 26 | 37.9 | −0.6 | −2.1 | −1.9 | 1.0 | 0.9 | 2.0 | 1.0 | +0.4 | −1.8 | 0.9 | **2.4** | 0.7 |
| RHO | 5 | 33.3 | +0.5 | +10.6 | +4.5 | 0.7 | 0.9 | 9.1 | 0.5 | +0.4 | +2.8 | 0.5 | 0.7 | 0.6 |
| O1 | 122 | 47.9 | +0.6 | +0.5 | +0.1 | 0.6 | 0.9 | 0.4 | 0.6 | +2.1 | −0.1 | 2.1 | **3.4** | 0.5 |
| M1 | 5 | 96.4 | +1.1 | +21.1 | −29.3 | 3.0 | 0.6 | 5.8 | **5.1** | −0.2 | −27.1 | 2.3 | **10.1** | 0.2 |
| P1 | 37 | 63.8 | −0.3 | −0.9 | +0.0 | 0.3 | 0.9 | 1.4 | 0.3 | +0.5 | −1.7 | 1.2 | **3.0** | 0.2 |
| S1 | 1 | 169.6 | snr |  |  |  |  |  |  | +1.3 | +31.0 | 1.5 | **3.4** | 0.5 |
| K1 | 125 | 58.2 | +0.1 | +0.1 | +0.0 | 0.1 | 0.9 | 0.4 | 0.1 | +1.8 | −0.6 | 2.2 | **3.6** | 0.5 |
| J1 | 5 | 89.8 | +0.3 | +5.1 | −5.1 | 0.5 | 0.9 | 9.6 | 0.5 | −0.2 | −0.2 | 0.2 | 0.4 | 0.0 |
| OO1 | 11 | 34.8 | −0.5 | −4.9 | +0.9 | 0.6 | 0.8 | 4.3 | 0.6 | −0.6 | +7.3 | 1.5 | **4.5** | 0.1 |
| 2N2 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.5 |  | 0.5 | 0.9 | 0.5 |
| MU2 | 1 | 300.2 | −0.4 | −35.8 | −27.9 | 0.5 | 0.3 | 30.5 | 0.9 | −0.4 | −13.4 | 0.5 | 0.8 | 0.0 |
| N2 | 3 | 195.9 | −0.0 | −1.2 | −0.7 | 0.1 | 0.3 | 6.6 | 0.1 | +0.1 | −0.7 | 0.1 | 0.3 | 0.2 |
| NU2 | 1 | 173.1 | −0.1 | −6.5 | +3.2 | 0.1 | 0.3 | 21.0 | 0.2 | −0.4 | +3.4 | 0.4 | 0.7 | 0.2 |
| M2 | 17 | 172.1 | +0.2 | +1.0 | +0.2 | 0.2 | 0.3 | 1.1 | 0.3 | +0.9 | −0.9 | 1.0 | **1.8** | 0.1 |
| LAM2 | 1 | 153.8 | snr |  |  |  |  |  |  | −0.4 | +11.9 | 0.4 | 0.8 | 0.3 |
| L2 | 1 | 163.9 | −0.0 (2MN2) | −3.6 | +3.3 | 0.1 | 0.3 | 20.3 | 0.2 | +0.1 (2MN2) | +6.4 | 0.1 | 0.7 | 0.1 |
| T2 | 1 | 131.5 | −0.1 | −10.2 | −3.2 | 0.1 | 0.3 | 21.8 | 0.2 | −0.0 | +3.9 | 0.1 | 0.4 | 0.1 |
| S2 | 5 | 175.9 | +0.3 | +6.8 | +1.0 | 0.4 | 0.3 | 3.7 | 0.6 | +0.5 | +0.5 | 0.5 | 0.9 | 0.2 |
| R2 | 1 | 314.1 | snr |  |  |  |  |  |  | −0.3 | −12.3 | 0.3 | 0.9 | 0.6 |
| K2 | 6 | 186.2 | −0.0 | −0.4 | −0.9 | 0.1 | 0.3 | 3.2 | 0.3 | +0.1 | −1.9 | 0.2 | **1.2** | 0.1 |
| 2SM2 | 1 | 23.4 | snr |  |  |  |  |  |  | −0.6 | −1.3 | 0.6 | **1.1** | 0.6 |
| 2MK3 | 2 | 171.7 | −0.2 (MO3) | −9.3 | +3.9 | 0.2 | 0.1 | 4.7 | 0.8 | −0.2 (MO3) | +2.2 | 0.2 | 0.9 | 0.2 |
| M3 | 0 | 0.0 | +0.3 |  |  | 0.3 | 0.2 | 25.8 | 0.6 | snr |  |  |  | 0.4 |
| MK3 | 2 | 186.2 | −0.2 | −10.5 | +3.6 | 0.2 | 0.1 | 4.8 | 0.7 | −0.2 | +0.6 | 0.2 | 0.4 | 0.4 |
| MN4 | 1 | 297.0 | −0.2 | −17.3 | −3.2 | 0.2 | 0.1 | 8.5 | 0.4 | −0.1 | +2.5 | 0.1 | 0.5 | 0.2 |
| M4 | 2 | 320.0 | −0.6 | −28.2 | +3.2 | 0.6 | 0.1 | 4.9 | **1.1** | −0.4 | +3.0 | 0.4 | **1.2** | 0.5 |
| MS4 | 1 | 324.3 | −0.1 | −12.9 | −6.9 | 0.2 | 0.1 | 8.1 | 0.8 | −0.1 | +2.3 | 0.1 | 0.5 | 0.2 |
| S4 | 1 | 92.7 | −0.5 | −53.8 | +4.0 | 0.5 | 0.1 | 15.3 | **1.0** | −0.6 | +1.8 | 0.6 | **1.3** | 0.5 |
| M6 | 1 | 105.8 | −0.2 | −17.3 | +2.9 | 0.2 | 0.1 | 6.5 | 0.4 | −0.2 | −2.8 | 0.2 | 0.5 | 0.2 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |
| M8 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.0 |

### Grand Isle (`coops/8761724`)

NOAA: "Vector Average of 5 years (2021-2025). Sa and SSa from average of 16 years (2006-2025)." NOAA's years, 2021–2025: 43,819 hourly values, 45 constituents kept. Standard, 2006 to 2024: 162,369 hourly values, 70 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 96 | 150.7 | −11.5 | −12.0 | −1.0 | 11.6 | 9.6 | 6.5 | **1.2** | −1.8 | +2.8 | 5.0 | 0.9 | 8.5 |
| SSA | 67 | 57.1 | +10.4 | +15.5 | −0.2 | 10.4 | 9.7 | 7.1 | **1.1** | −1.0 | +2.0 | 2.5 | 0.4 | 7.3 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 7.0 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 7.1 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 5.2 |
| 2Q1 | 4 | 351.2 | −0.4 | −10.3 | +7.2 | 0.6 | 0.6 | 9.7 | 0.7 | −0.3 | +2.5 | 0.4 | 0.5 | 0.4 |
| Q1 | 28 | 11.4 | −0.2 | −0.9 | −0.7 | 0.4 | 0.6 | 1.3 | 0.6 | −1.3 | +2.0 | 1.6 | **2.5** | 0.0 |
| RHO | 5 | 17.9 | −0.1 | −2.3 | +3.1 | 0.3 | 0.6 | 7.2 | 0.4 | +0.0 | −2.4 | 0.2 | 0.6 | 0.4 |
| O1 | 120 | 27.9 | +0.2 | +0.2 | +0.1 | 0.3 | 0.6 | 0.3 | 0.4 | −3.3 | +0.8 | 3.7 | **5.3** | 0.5 |
| M1 | 5 | 60.1 | −0.1 | −1.2 | −19.4 | 1.7 | 0.4 | 4.7 | **4.1** | +0.2 | −26.3 | 2.3 | **9.9** | 0.2 |
| P1 | 39 | 34.4 | −1.3 | −3.3 | +0.0 | 1.3 | 0.7 | 1.1 | **1.5** | −1.8 | −0.2 | 1.8 | **2.8** | 0.3 |
| S1 | 4 | 344.8 | +0.8 | +19.6 | +11.3 | 1.2 | 0.7 | 8.4 | **1.3** | +0.1 | +2.2 | 0.2 | 0.4 | 0.0 |
| K1 | 122 | 34.8 | +0.1 | +0.1 | −0.0 | 0.1 | 0.6 | 0.3 | 0.1 | −2.6 | +0.8 | 3.1 | **4.3** | 0.1 |
| J1 | 6 | 24.4 | +0.1 | +0.9 | −2.5 | 0.3 | 0.6 | 5.8 | 0.4 | +0.3 | +11.3 | 1.2 | **3.4** | 0.2 |
| OO1 | 4 | 40.9 | +0.9 | +22.8 | −0.6 | 0.9 | 0.4 | 5.1 | **1.4** | +0.9 | +5.4 | 1.0 | **1.5** | 0.6 |
| 2N2 | 1 | 161.6 | −0.0 | −4.8 | +18.4 | 0.3 | 0.3 | 15.4 | **1.2** | −0.1 | +10.9 | 0.2 | **1.3** | 0.3 |
| MU2 | 1 | 137.3 | +0.1 | +8.1 | −5.1 | 0.1 | 0.3 | 13.5 | 0.4 | +0.1 | −2.9 | 0.1 | 0.4 | 0.2 |
| N2 | 5 | 169.2 | +0.1 | +2.7 | +1.7 | 0.2 | 0.3 | 2.8 | 0.6 | −0.2 | +5.2 | 0.5 | **3.3** | 0.2 |
| NU2 | 1 | 190.3 | −0.1 | −8.5 | −3.0 | 0.1 | 0.3 | 15.9 | 0.2 | −0.2 | +4.7 | 0.2 | 0.5 | 0.1 |
| M2 | 17 | 160.9 | −0.4 | −2.1 | +1.1 | 0.5 | 0.3 | 0.9 | **1.2** | −2.0 | +2.4 | 2.1 | **4.7** | 0.4 |
| LAM2 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.3 |
| L2 | 0 | 0.0 | named |  |  |  |  |  |  | named |  |  |  | 0.3 |
| T2 | 1 | 78.0 | −0.3 | −34.7 | +11.8 | 0.4 | 0.2 | 21.7 | 0.6 | −0.6 | +7.6 | 0.6 | **1.2** | 0.3 |
| S2 | 9 | 147.8 | −0.1 | −0.6 | −1.0 | 0.2 | 0.2 | 1.6 | 0.6 | −1.6 | +2.2 | 1.6 | **3.0** | 0.1 |
| R2 | 1 | 304.1 | snr |  |  |  |  |  |  | −0.6 | −21.3 | 0.6 | **1.2** | 0.5 |
| K2 | 1 | 146.2 | −0.4 | −43.5 | −16.0 | 0.5 | 0.2 | 20.1 | 0.8 | −0.7 | −0.5 | 0.7 | **1.3** | 0.5 |
| 2SM2 | 1 | 94.8 | snr |  |  |  |  |  |  | snr |  |  |  | 0.5 |
| 2MK3 | 2 | 202.2 | −0.2 (MO3) | −8.6 | −1.7 | 0.2 | 0.2 | 5.9 | 0.3 | −0.3 (MO3) | +2.8 | 0.3 | 0.7 | 0.2 |
| M3 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |
| MK3 | 2 | 205.0 | −0.2 | −11.7 | −1.7 | 0.2 | 0.2 | 6.5 | 0.4 | −0.3 | +6.8 | 0.4 | **1.7** | 0.2 |
| MN4 | 2 | 335.2 | −0.4 | −22.3 | +5.1 | 0.5 | 0.2 | 7.1 | 0.8 | −0.7 | +1.3 | 0.7 | **1.4** | 0.5 |
| M4 | 3 | 1.6 | −0.0 | −0.9 | +0.9 | 0.1 | 0.2 | 3.7 | 0.3 | −0.3 | +4.0 | 0.4 | **1.8** | 0.1 |
| MS4 | 2 | 6.4 | −0.4 | −17.6 | +2.0 | 0.4 | 0.2 | 6.5 | 0.7 | −0.6 | +1.9 | 0.6 | **1.2** | 0.5 |
| S4 | 1 | 115.7 | −0.3 | −32.4 | +4.3 | 0.3 | 0.2 | 15.5 | 0.6 | −0.1 | +15.1 | 0.3 | **2.2** | 0.2 |
| M6 | 1 | 16.0 | −0.1 | −12.8 | +13.4 | 0.3 | 0.2 | 14.7 | 0.9 | −0.2 | +14.2 | 0.3 | **1.7** | 0.2 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |
| M8 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.1 |

### Galveston Pier 21 (`coops/8771450`)

NOAA: "Vector average of 5 years (2021-2025). Ssa and Sa from 19 one-year LSQHA analyses between 2006-2025." NOAA's years, 2021–2025: 43,821 hourly values, 42 constituents kept. Standard, 2006 to 2024: 166,378 hourly values, 79 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 88 | 154.9 | −25.8 | −29.3 | +3.7 | 26.2 | 12.6 | 11.7 | **2.0** | −7.0 | +4.1 | 9.3 | **1.1** | 15.6 |
| SSA | 92 | 61.3 | +16.3 | +17.7 | +2.7 | 17.0 | 12.7 | 6.7 | **1.3** | +0.7 | +0.5 | 1.0 | 0.1 | 14.0 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 14.9 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 11.0 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 10.6 |
| 2Q1 | 4 | 21.4 | −0.7 | −17.4 | +3.2 | 0.7 | 0.9 | 16.0 | 0.7 | −0.1 | −12.3 | 0.9 | **1.4** | 0.1 |
| Q1 | 27 | 26.7 | +0.6 | +2.2 | −0.1 | 0.6 | 0.9 | 1.9 | 0.6 | 0.0 | −0.0 | 0.0 | 0.0 | 0.4 |
| RHO | 5 | 39.2 | +0.1 | +2.2 | −5.2 | 0.5 | 0.9 | 10.3 | 0.5 | +0.2 | −6.5 | 0.6 | 1.0 | 0.5 |
| O1 | 124 | 45.0 | +1.4 | +1.1 | +0.1 | 1.4 | 0.9 | 0.4 | **1.3** | +0.5 | +0.4 | 0.9 | **1.3** | 0.4 |
| M1 | 4 | 71.9 | +0.6 | +15.6 | −20.5 | 1.7 | 0.6 | 7.6 | **2.7** | +1.2 | −20.7 | 2.0 | **4.8** | 0.1 |
| P1 | 38 | 46.8 | −0.5 | −1.4 | +0.7 | 0.7 | 1.1 | 1.6 | 0.5 | −0.2 | +0.3 | 0.3 | 0.4 | 0.6 |
| S1 | 9 | 326.6 | +0.9 | +9.5 | +0.4 | 0.9 | 1.1 | 6.2 | 0.7 | +0.7 | +9.0 | 1.6 | **2.5** | 0.6 |
| K1 | 130 | 53.3 | +0.0 | +0.0 | +0.2 | 0.4 | 1.0 | 0.4 | 0.4 | +0.3 | +0.7 | 1.5 | **2.4** | 0.4 |
| J1 | 6 | 37.2 | +0.5 | +7.9 | −6.0 | 0.8 | 0.9 | 8.2 | 0.7 | +0.5 | +3.3 | 0.6 | 0.7 | 0.2 |
| OO1 | 7 | 82.0 | −0.0 | −0.4 | −2.8 | 0.3 | 0.7 | 5.4 | 0.5 | −0.1 | +0.6 | 0.1 | 0.2 | 0.3 |
| 2N2 | 4 | 224.2 | −0.5 | −13.7 | +14.7 | 1.1 | 0.7 | 12.1 | **1.2** | −0.3 | +26.3 | 1.8 | **5.2** | 0.2 |
| MU2 | 4 | 227.9 | −0.5 | −13.5 | +1.6 | 0.6 | 0.7 | 12.0 | 0.6 | −0.5 | +4.0 | 0.6 | 0.8 | 0.1 |
| N2 | 22 | 269.5 | −0.1 | −0.5 | −0.6 | 0.3 | 0.7 | 1.9 | 0.3 | +0.1 | +2.7 | 1.0 | **3.2** | 0.6 |
| NU2 | 4 | 277.8 | +0.5 | +11.7 | −5.7 | 0.6 | 0.7 | 9.3 | 0.6 | +0.6 | −4.1 | 0.7 | **1.0** | 0.4 |
| M2 | 85 | 293.5 | −0.3 | −0.4 | −0.2 | 0.5 | 0.7 | 0.5 | 0.4 | −1.0 | +1.2 | 2.0 | **5.1** | 0.2 |
| LAM2 | 1 | 44.9 | snr |  |  |  |  |  |  | +0.2 | +11.1 | 0.3 | 0.7 | 0.1 |
| L2 | 2 | 28.5 | +0.1 (2MN2) | +5.3 | −4.7 | 0.2 | 0.8 | 20.8 | 0.2 | −0.2 (2MN2) | +0.1 | 0.2 | 0.3 | 0.3 |
| T2 | 3 | 315.4 | −0.4 | −12.5 | −11.6 | 0.7 | 0.7 | 15.3 | 0.8 | +0.1 | −15.4 | 0.8 | **2.5** | 0.1 |
| S2 | 24 | 295.4 | +0.1 | +0.6 | −1.8 | 0.8 | 0.7 | 1.7 | **1.1** | +0.5 | −2.3 | 1.1 | **3.0** | 0.1 |
| R2 | 1 | 166.3 | snr |  |  |  |  |  |  | +0.6 | −16.7 | 0.7 | **1.4** | 0.3 |
| K2 | 3 | 4.1 | +0.2 | +6.6 | −3.0 | 0.3 | 0.6 | 10.1 | 0.3 | +0.7 | +15.7 | 1.2 | **3.3** | 0.1 |
| 2SM2 | 1 | 298.0 | snr |  |  |  |  |  |  | +0.1 | +51.8 | 0.9 | **3.1** | 0.5 |
| 2MK3 | 1 | 218.2 | rayleigh (MO3) |  |  |  |  |  |  | −0.3 (MO3) | −27.0 | 0.5 | **1.7** | 0.4 |
| M3 | 1 | 33.3 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| MK3 | 1 | 193.8 | snr |  |  |  |  |  |  | −0.3 | −22.9 | 0.4 | **1.4** | 0.5 |
| MN4 | 2 | 209.0 | +0.2 | +9.4 | −3.0 | 0.2 | 0.4 | 11.5 | 0.3 | −0.1 | +5.8 | 0.2 | **1.1** | 0.1 |
| M4 | 5 | 256.9 | −0.3 | −5.2 | +1.4 | 0.3 | 0.4 | 5.3 | 0.4 | −0.6 | −0.3 | 0.6 | **1.1** | 0.3 |
| MS4 | 2 | 265.9 | +0.4 | +19.7 | +3.9 | 0.4 | 0.4 | 10.2 | 0.6 | +0.3 | +7.0 | 0.4 | **1.6** | 0.4 |
| S4 | 1 | 343.1 | +0.1 | +6.9 | −1.9 | 0.1 | 0.4 | 22.2 | 0.1 | +0.2 | +16.5 | 0.3 | **1.8** | 0.1 |
| M6 | 1 | 273.5 | snr |  |  |  |  |  |  | −0.3 | +9.9 | 0.3 | 0.8 | 0.5 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.3 |
| M8 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |

### San Diego (`coops/9410170`)

NOAA: "Vector Average of 5 years (2017-2021). Sa from average of 20 years (2002-2021), other long period constituents are unstable." NOAA's years, 2017–2021: 43,789 hourly values, 109 constituents kept. Standard, 2006 to 2024: 166,392 hourly values, 169 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 76 | 180.5 | −8.8 | −11.6 | +2.7 | 9.4 | 4.8 | 4.1 | **1.8** | −1.1 | −3.1 | 4.3 | **1.5** | 10.0 |
| SSA | 0 | 0.0 | +12.9 |  |  | 12.9 | 4.9 | 21.4 | **2.7** | +12.3 |  | 12.3 | **4.3** | 14.1 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 2.9 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 4.2 |
| MF | 0 | 0.0 | snr |  |  |  |  |  |  | +6.6 |  | 6.6 | **2.5** | 7.9 |
| 2Q1 | 5 | 186.1 | +0.1 | +2.1 | −0.1 | 0.1 | 0.4 | 4.0 | 0.2 | −0.2 | −2.1 | 0.3 | **1.0** | 0.2 |
| Q1 | 39 | 185.4 | +0.3 | +0.7 | −0.1 | 0.3 | 0.4 | 0.5 | 0.4 | +0.3 | −0.8 | 0.6 | **3.1** | 0.1 |
| RHO | 8 | 184.9 | −0.4 | −5.6 | +2.1 | 0.5 | 0.4 | 2.7 | 0.8 | −0.3 | +0.3 | 0.3 | 0.5 | 0.3 |
| O1 | 214 | 192.6 | +0.3 | +0.2 | +0.0 | 0.4 | 0.4 | 0.1 | 0.6 | +1.0 | −0.1 | 1.0 | **1.8** | 0.5 |
| M1 | 13 | 225.1 | −0.9 | −6.9 | −20.5 | 4.6 | 0.2 | 1.1 | **18.5** | −1.0 | −24.1 | 5.3 | **43.3** | 0.6 |
| P1 | 106 | 205.9 | +0.5 | +0.5 | −0.5 | 1.0 | 0.3 | 0.2 | **2.6** | +0.4 | −1.4 | 2.6 | **12.7** | 0.4 |
| S1 | 5 | 329.0 | +1.6 | +31.7 | −3.2 | 1.6 | 0.3 | 3.0 | **2.6** | +1.6 | −1.7 | 1.6 | **3.1** | 0.3 |
| K1 | 337 | 208.4 | −0.0 | −0.0 | −0.0 | 0.1 | 0.4 | 0.1 | 0.3 | +1.0 | −0.3 | 2.3 | **5.9** | 0.3 |
| J1 | 19 | 220.9 | −0.1 | −0.6 | +0.8 | 0.3 | 0.4 | 1.1 | 0.7 | +0.7 | +0.6 | 0.7 | **1.3** | 0.0 |
| OO1 | 11 | 241.9 | −0.2 | −1.4 | −0.2 | 0.2 | 0.4 | 1.9 | 0.3 | −0.1 | −0.4 | 0.1 | 0.5 | 0.3 |
| 2N2 | 16 | 95.4 | −0.0 | −0.1 | +0.5 | 0.1 | 0.3 | 1.2 | 0.4 | +0.2 | +1.5 | 0.5 | **2.9** | 0.1 |
| MU2 | 15 | 92.0 | −0.1 | −1.0 | +0.1 | 0.1 | 0.3 | 1.3 | 0.2 | +0.1 | −0.3 | 0.1 | 0.5 | 0.0 |
| N2 | 126 | 123.1 | −0.0 | −0.0 | +0.1 | 0.2 | 0.3 | 0.2 | 0.5 | +1.7 | +0.4 | 2.0 | **5.1** | 0.1 |
| NU2 | 25 | 129.7 | −0.7 | −2.6 | +0.1 | 0.7 | 0.3 | 0.8 | **1.1** | −0.5 | −0.5 | 0.6 | **1.5** | 0.4 |
| M2 | 542 | 143.3 | +0.1 | +0.0 | +0.0 | 0.4 | 0.3 | 0.0 | 0.6 | +1.0 | +0.1 | 1.1 | **1.8** | 0.3 |
| LAM2 | 3 | 134.0 | −0.3 | −10.2 | −6.6 | 0.4 | 0.3 | 7.2 | 0.9 | −0.4 | −5.2 | 0.5 | **1.6** | 0.1 |
| L2 | 12 | 124.5 | +0.4 (2MN2) | +3.4 | −0.6 | 0.4 | 0.3 | 1.5 | 0.7 | −0.9 (2MN2) | +16.6 | 3.5 | **21.8** | 0.1 |
| T2 | 14 | 128.1 | −0.7 | −4.9 | +1.4 | 0.8 | 0.3 | 1.5 | **1.1** | −0.5 | +0.6 | 0.5 | 0.9 | 0.6 |
| S2 | 225 | 140.4 | −0.4 | −0.2 | +0.2 | 0.8 | 0.3 | 0.1 | **1.6** | −0.1 | +0.1 | 0.4 | **1.7** | 0.4 |
| R2 | 2 | 155.6 | −0.4 | −18.9 | −29.4 | 1.0 | 0.3 | 12.0 | **2.4** | −0.5 | −20.4 | 0.8 | **3.7** | 0.3 |
| K2 | 66 | 134.5 | +0.3 | +0.4 | +0.1 | 0.3 | 0.4 | 0.3 | 0.4 | +0.0 | −1.0 | 1.2 | **7.8** | 0.3 |
| 2SM2 | 2 | 312.3 | +0.5 | +23.6 | +1.1 | 0.5 | 0.3 | 7.8 | 0.8 | +0.2 | +0.2 | 0.2 | 0.4 | 0.5 |
| 2MK3 | 3 | 192.8 | +0.1 (MO3) | +2.2 | +5.1 | 0.3 | 0.2 | 3.9 | **1.3** | −0.3 (MO3) | −10.4 | 0.6 | **5.1** | 0.0 |
| M3 | 3 | 356.5 | +0.4 | +12.9 | −0.3 | 0.4 | 0.2 | 3.3 | 0.7 | +0.4 | −3.2 | 0.5 | **1.9** | 0.3 |
| MK3 | 2 | 215.5 | +0.2 | +9.8 | −4.6 | 0.3 | 0.2 | 5.3 | 0.9 | +0.1 | −0.8 | 0.1 | 0.3 | 0.1 |
| MN4 | 2 | 213.1 | −0.4 | −21.3 | −0.5 | 0.4 | 0.2 | 6.8 | 0.8 | −0.4 | +3.4 | 0.4 | **1.0** | 0.4 |
| M4 | 3 | 255.5 | −0.3 | −9.0 | +0.7 | 0.3 | 0.2 | 3.9 | 0.5 | −0.3 | +6.4 | 0.4 | **3.2** | 0.2 |
| MS4 | 2 | 203.2 | −0.2 | −11.7 | −0.5 | 0.2 | 0.2 | 6.1 | 0.4 | −0.1 | −6.1 | 0.2 | **2.1** | 0.3 |
| S4 | 1 | 230.2 | +0.0 | +1.2 | −5.6 | 0.1 | 0.2 | 10.8 | 0.5 | +0.1 | +9.1 | 0.2 | **1.8** | 0.1 |
| M6 | 4 | 62.2 | +0.1 | +3.5 | −0.6 | 0.1 | 0.2 | 3.0 | 0.3 | +0.2 | +0.5 | 0.2 | 0.4 | 0.1 |
| S6 | 1 | 68.1 | −0.4 | −38.0 | −5.6 | 0.4 | 0.2 | 20.9 | 0.7 | −0.4 | −10.9 | 0.4 | 0.9 | 0.4 |
| M8 | 0 | 0.0 | +0.2 |  |  | 0.2 | 0.1 | 32.3 | 0.4 | +0.2 |  | 0.2 | 0.3 | 0.2 |

### South Beach (`coops/9435380`)

NOAA: "Mean of six 1-year LSQHA (2007-2012). Sa and Ssa from 20 years of MSL (1994-2013). Mf from mean of six LSQHA (2007-2012)." NOAA's years, 2007–2012: 52,465 hourly values, 145 constituents kept. Standard, 2006 to 2024: 166,053 hourly values, 191 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 122 | 285.9 | −24.4 | −20.0 | −2.2 | 24.7 | 13.2 | 7.7 | **1.8** | −17.4 | −6.5 | 21.6 | **2.5** | 16.0 |
| SSA | 27 | 234.0 | seasonal |  |  |  |  |  |  | −11.0 | +6.7 | 11.3 | **1.6** | 12.1 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 20.3 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 6.3 |
| MF | 25 | 183.0 | snr |  |  |  |  |  |  | −6.2 | −13.3 | 8.0 | 1.0 | 0.4 |
| 2Q1 | 5 | 214.4 | +0.4 | +9.0 | −2.1 | 0.5 | 0.6 | 6.0 | 0.6 | +0.5 | +2.9 | 0.6 | 0.9 | 0.5 |
| Q1 | 46 | 214.2 | +0.8 | +1.7 | −0.2 | 0.8 | 0.6 | 0.7 | **1.0** | +0.3 | −0.4 | 0.4 | 1.0 | 0.4 |
| RHO | 9 | 211.9 | −0.1 | −1.2 | +1.0 | 0.2 | 0.6 | 3.7 | 0.3 | −0.4 | +1.8 | 0.5 | 0.8 | 0.2 |
| O1 | 263 | 221.4 | +2.2 | +0.8 | +0.0 | 2.2 | 0.6 | 0.1 | **2.9** | +1.0 | −0.0 | 1.0 | **1.7** | 0.7 |
| M1 | 15 | 257.9 | +0.4 | +2.9 | −23.0 | 6.1 | 0.4 | 1.4 | **16.2** | +0.3 | −25.0 | 6.6 | **32.0** | 0.3 |
| P1 | 134 | 233.9 | +0.2 | +0.2 | +0.6 | 1.4 | 0.6 | 0.3 | **2.3** | +0.9 | +1.3 | 3.1 | **8.4** | 0.3 |
| S1 | 12 | 5.4 | −1.8 | −14.7 | +1.2 | 1.8 | 0.6 | 3.5 | **2.2** | −2.5 | +3.8 | 2.6 | **4.2** | 0.1 |
| K1 | 434 | 238.1 | +0.6 | +0.1 | −0.1 | 0.8 | 0.6 | 0.1 | 0.8 | −0.4 | +0.1 | 0.7 | **1.3** | 0.6 |
| J1 | 24 | 256.0 | +0.2 | +0.8 | −0.7 | 0.4 | 0.6 | 1.4 | 0.5 | +0.5 | −1.2 | 0.7 | **1.6** | 0.1 |
| OO1 | 14 | 274.4 | −0.1 | −0.4 | −0.6 | 0.2 | 0.5 | 1.9 | 0.3 | +0.5 | −1.4 | 0.6 | **1.3** | 0.0 |
| 2N2 | 21 | 182.5 | +0.1 | +0.3 | −0.1 | 0.1 | 0.4 | 1.0 | 0.1 | −0.1 | +0.7 | 0.3 | **1.2** | 0.4 |
| MU2 | 15 | 203.9 | −0.7 | −4.6 | +2.8 | 1.0 | 0.4 | 1.5 | **1.9** | −1.3 | +4.4 | 1.7 | **4.8** | 0.2 |
| N2 | 184 | 207.5 | +0.2 | +0.1 | −0.1 | 0.3 | 0.4 | 0.1 | 0.5 | −0.6 | +0.3 | 1.0 | **3.1** | 0.3 |
| NU2 | 37 | 210.4 | −0.4 | −1.0 | +0.2 | 0.4 | 0.4 | 0.6 | 0.6 | −0.3 | +0.2 | 0.3 | 0.7 | 0.6 |
| M2 | 887 | 231.2 | +0.9 | +0.1 | +0.0 | 1.0 | 0.4 | 0.0 | **1.5** | −1.5 | +0.2 | 3.4 | **3.7** | 1.4 |
| LAM2 | 7 | 223.2 | −0.5 | −7.2 | +2.5 | 0.6 | 0.4 | 3.3 | 0.8 | −0.1 | +3.0 | 0.4 | **1.6** | 0.1 |
| L2 | 22 | 235.9 | +1.1 (2MN2) | +4.9 | −0.4 | 1.1 | 0.4 | 1.0 | **1.7** | +1.0 (2MN2) | +3.0 | 1.6 | **5.5** | 0.6 |
| T2 | 15 | 251.7 | +0.1 | +0.7 | −0.6 | 0.2 | 0.4 | 1.4 | 0.4 | +0.2 | −0.0 | 0.2 | 0.3 | 0.3 |
| S2 | 242 | 259.3 | +0.2 | +0.1 | −0.0 | 0.2 | 0.4 | 0.1 | 0.4 | −0.8 | +0.0 | 0.8 | **1.5** | 0.4 |
| R2 | 2 | 213.6 | −0.2 | −10.8 | +22.2 | 0.8 | 0.4 | 11.7 | **1.9** | −0.1 | +26.5 | 0.9 | **4.1** | 0.2 |
| K2 | 64 | 250.6 | +0.8 | +1.2 | +0.2 | 0.8 | 0.3 | 0.3 | **1.3** | +1.3 | +0.3 | 1.4 | **2.4** | 0.7 |
| 2SM2 | 2 | 54.2 | +0.4 | +20.8 | −5.7 | 0.5 | 0.4 | 8.7 | 0.7 | +0.6 | −6.0 | 0.6 | **1.2** | 0.4 |
| 2MK3 | 2 | 349.0 | −0.2 (MO3) | −8.5 | +0.7 | 0.2 | 0.2 | 5.9 | 0.3 | +0.3 (MO3) | +12.1 | 0.5 | **5.4** | 0.2 |
| M3 | 0 | 0.0 | +0.6 |  |  | 0.6 | 0.2 | 19.4 | **1.1** | +1.1 |  | 1.1 | **2.1** | 0.5 |
| MK3 | 3 | 196.9 | +0.4 | +13.0 | −6.0 | 0.5 | 0.2 | 3.3 | **1.8** | +0.1 | −7.8 | 0.4 | **4.7** | 0.1 |
| MN4 | 5 | 180.3 | +0.1 | +2.4 | −3.9 | 0.4 | 0.2 | 2.1 | **1.8** | +0.1 | −4.6 | 0.4 | **3.8** | 0.0 |
| M4 | 12 | 198.8 | +1.0 | +8.1 | −1.8 | 1.0 | 0.2 | 0.8 | **2.1** | +0.7 | −0.8 | 0.7 | **1.7** | 0.7 |
| MS4 | 7 | 239.9 | −0.1 | −1.8 | −1.3 | 0.2 | 0.2 | 1.6 | 0.8 | −0.5 | +1.0 | 0.5 | **1.0** | 0.2 |
| S4 | 1 | 349.7 | +0.2 | +23.6 | −3.0 | 0.2 | 0.2 | 8.6 | 0.4 | +0.4 | −8.9 | 0.4 | **2.0** | 0.1 |
| M6 | 8 | 298.3 | −0.1 | −1.8 | −0.3 | 0.1 | 0.1 | 1.1 | 0.3 | +0.3 | +2.3 | 0.5 | **3.9** | 0.3 |
| S6 | 1 | 123.6 | −0.4 | −39.7 | +5.7 | 0.4 | 0.1 | 13.5 | 0.8 | −0.4 | −1.3 | 0.4 | 0.8 | 0.3 |
| M8 | 2 | 260.4 | −0.3 | −17.5 | −3.5 | 0.4 | 0.1 | 4.4 | 0.8 | −0.3 | −1.1 | 0.3 | 0.6 | 0.5 |

### Friday Harbor (`coops/9449880`)

NOAA: "6 Year Vector Averaged (2011-2016). Sa, SSa, and MF from 20 years (1997-2016)." NOAA's years, 2011–2016: 52,487 hourly values, 172 constituents kept. Standard, 2006 to 2024: 166,212 hourly values, 215 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 76 | 274.5 | −24.8 | −32.6 | −12.1 | 28.0 | 12.2 | 13.5 | **2.0** | −13.2 | −0.9 | 13.3 | **2.1** | 15.0 |
| SSA | 22 | 227.5 | seasonal |  |  |  |  |  |  | +0.4 | −5.4 | 2.1 | 0.3 | 26.5 |
| MM | 9 | 168.8 | snr |  |  |  |  |  |  | +3.7 | +13.1 | 4.4 | 0.6 | 0.2 |
| MSF | 7 | 265.1 | snr |  |  |  |  |  |  | snr |  |  |  | 0.3 |
| MF | 21 | 156.4 | snr |  |  |  |  |  |  | −3.2 | +2.6 | 3.3 | 0.6 | 3.8 |
| 2Q1 | 8 | 253.5 | −0.4 | −5.0 | +2.2 | 0.5 | 1.4 | 10.7 | 0.3 | +0.9 | +0.3 | 0.9 | **1.1** | 0.1 |
| Q1 | 73 | 250.7 | −0.1 | −0.2 | −0.2 | 0.3 | 1.4 | 1.1 | 0.1 | +0.2 | −0.9 | 1.2 | **1.9** | 0.1 |
| RHO | 13 | 245.9 | +0.4 | +3.0 | +2.9 | 0.8 | 1.4 | 6.1 | 0.5 | +1.1 | +2.6 | 1.3 | **1.4** | 0.1 |
| O1 | 434 | 258.7 | +1.2 | +0.3 | +0.2 | 2.0 | 1.4 | 0.2 | **1.0** | −0.9 | −0.5 | 4.0 | **5.2** | 0.3 |
| M1 | 25 | 298.0 | +0.6 | +2.4 | −22.1 | 9.7 | 0.9 | 2.0 | **11.0** | +0.4 | −18.9 | 8.3 | **20.0** | 0.6 |
| P1 | 235 | 278.0 | +1.7 | +0.7 | +0.2 | 1.9 | 1.3 | 0.3 | **1.2** | +2.4 | +0.7 | 3.6 | **3.9** | 0.4 |
| S1 | 24 | 26.8 | −0.3 | −1.4 | +10.0 | 4.2 | 1.3 | 3.1 | **3.3** | +0.3 | +9.6 | 4.0 | **6.1** | 0.3 |
| K1 | 760 | 280.4 | −1.6 | −0.2 | −0.0 | 1.6 | 1.4 | 0.1 | **1.1** | +0.1 | −0.4 | 5.5 | **5.9** | 0.7 |
| J1 | 42 | 315.1 | −0.4 | −0.9 | −0.1 | 0.4 | 1.4 | 1.9 | 0.3 | −0.6 | −4.0 | 3.0 | **4.5** | 0.3 |
| OO1 | 30 | 325.7 | −0.8 | −2.5 | +0.2 | 0.8 | 1.8 | 3.6 | 0.4 | −0.4 | +0.8 | 0.6 | 0.8 | 0.1 |
| 2N2 | 13 | 309.4 | +0.8 | +6.1 | +3.7 | 1.2 | 0.5 | 2.2 | **1.7** | +1.3 | +3.1 | 1.5 | **2.4** | 0.3 |
| MU2 | 17 | 266.6 | −0.5 | −2.7 | −0.2 | 0.5 | 0.5 | 1.8 | 0.6 | +0.2 | −1.8 | 0.6 | **1.7** | 0.2 |
| N2 | 120 | 343.0 | +0.0 | +0.0 | +0.1 | 0.2 | 0.5 | 0.2 | 0.3 | +0.3 | −0.4 | 0.9 | **2.5** | 0.2 |
| NU2 | 24 | 350.1 | −0.2 | −0.7 | −0.6 | 0.3 | 0.5 | 1.2 | 0.5 | −0.0 | −0.5 | 0.2 | 0.7 | 0.1 |
| M2 | 557 | 10.6 | +0.2 | +0.0 | −0.1 | 0.6 | 0.5 | 0.1 | 0.8 | +1.6 | −0.0 | 1.7 | **2.8** | 0.1 |
| LAM2 | 8 | 60.0 | −0.2 | −2.0 | +2.0 | 0.3 | 0.5 | 3.8 | 0.5 | −0.1 | −0.5 | 0.1 | 0.2 | 0.2 |
| L2 | 21 | 52.4 | −1.0 (2MN2) | −4.9 | +0.5 | 1.0 | 0.5 | 1.4 | **1.5** | −0.5 (2MN2) | −0.6 | 0.6 | 0.9 | 0.1 |
| T2 | 11 | 39.9 | −0.1 | −1.1 | −1.3 | 0.3 | 0.5 | 2.8 | 0.5 | −0.1 | −1.6 | 0.3 | 1.0 | 0.1 |
| S2 | 132 | 35.7 | −0.4 | −0.3 | −0.0 | 0.4 | 0.5 | 0.2 | 0.6 | +1.3 | −0.1 | 1.3 | **2.1** | 0.1 |
| R2 | 2 | 313.6 | +0.1 | +5.7 | +10.2 | 0.4 | 0.5 | 14.5 | 0.7 | −0.1 | +19.1 | 0.7 | **2.0** | 0.0 |
| K2 | 35 | 44.0 | +0.2 | +0.5 | −0.3 | 0.3 | 0.6 | 1.0 | 0.3 | +1.2 | −2.3 | 1.8 | **4.8** | 0.2 |
| 2SM2 | 2 | 289.1 | +0.2 | +8.0 | −3.9 | 0.2 | 0.5 | 13.8 | 0.3 | +0.4 | −5.6 | 0.4 | 0.7 | 0.2 |
| 2MK3 | 9 | 19.5 | +0.2 (MO3) | +2.1 | −3.8 | 0.6 | 0.2 | 1.3 | **2.9** | +0.3 (MO3) | −5.1 | 0.9 | **8.3** | 0.5 |
| M3 | 1 | 127.1 | +0.5 | +45.1 | +2.8 | 0.5 | 0.2 | 7.0 | 0.9 | −0.3 | −55.1 | 0.8 | **6.8** | 0.3 |
| MK3 | 12 | 27.5 | +0.3 | +2.7 | +1.2 | 0.4 | 0.2 | 0.9 | **1.3** | +0.3 | −0.3 | 0.3 | 0.6 | 0.2 |
| MN4 | 7 | 92.0 | −0.1 | −1.9 | +1.5 | 0.2 | 0.2 | 1.5 | **1.0** | −0.1 | −0.9 | 0.1 | **1.1** | 0.2 |
| M4 | 16 | 124.6 | +0.4 | +2.4 | +0.7 | 0.4 | 0.2 | 0.6 | **1.2** | +0.7 | −3.0 | 1.1 | **9.0** | 0.2 |
| MS4 | 10 | 134.0 | −0.5 | −4.9 | −0.3 | 0.5 | 0.2 | 1.1 | 0.9 | −0.0 | −1.3 | 0.2 | **2.3** | 0.5 |
| S4 | 2 | 157.0 | −0.2 | −10.1 | +2.4 | 0.2 | 0.2 | 5.9 | 0.4 | −0.2 | −4.9 | 0.3 | **1.6** | 0.3 |
| M6 | 5 | 237.2 | +0.0 | +1.0 | −0.6 | 0.1 | 0.1 | 1.3 | 0.5 | +0.0 | −2.1 | 0.2 | **2.5** | 0.1 |
| S6 | 1 | 255.9 | −0.6 | −61.5 | +12.2 | 0.6 | 0.1 | 18.8 | **1.2** | −0.6 | −9.3 | 0.6 | **1.2** | 0.5 |
| M8 | 1 | 105.2 | −0.0 | −3.6 | +3.8 | 0.1 | 0.1 | 4.9 | 0.8 | +0.1 | +3.8 | 0.1 | **1.3** | 0.1 |

### Anchorage (`coops/9455920`)

NOAA: "5-year (2012-2016) Vector Averaged. Mm, Msf, Mf from average of 20 years (1996-2016). Sa and SSa from 20year analysis." NOAA's years, 2012–2016: 43,680 hourly values, 247 constituents kept. Standard, 2006 to 2024: 163,642 hourly values, 278 kept. The engine's catalog has no line that is NOAA's 4MSL12, which no fit or prediction here holds as NOAA's. NOAA also publishes 2 constituents the fit's lines don't have, which aren't compared.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 96 | 217.4 | −11.1 | −11.6 | −9.0 | 18.0 | 14.6 | 9.9 | 0.9 | +7.1 | −11.0 | 20.4 | **2.5** | 14.2 |
| SSA | 24 | 283.0 | seasonal |  |  |  |  |  |  | seasonal |  |  |  | 7.5 |
| MM | 51 | 36.1 | −4.3 | −8.5 | −4.1 | 5.6 | 13.2 | 16.3 | 0.3 | +3.8 | −4.2 | 5.4 | 0.5 | 7.7 |
| MSF | 135 | 39.6 | +3.9 | +2.9 | +0.2 | 3.9 | 14.2 | 5.8 | 0.3 | +1.9 | +2.0 | 5.0 | 0.6 | 5.0 |
| MF | 25 | 94.7 | snr |  |  |  |  |  |  | +4.5 | +10.4 | 6.7 | 0.7 | 11.8 |
| 2Q1 | 5 | 328.4 | snr |  |  |  |  |  |  | +1.2 | +12.2 | 1.7 | **1.7** | 0.4 |
| SIGMA1 | 47 | 24.4 | −7.0 | −14.8 | +8.1 | 9.3 | 2.6 | 3.7 | **2.6** | −6.7 | +5.5 | 7.9 | **7.2** | 0.2 |
| Q1 | 60 | 330.6 | −0.5 | −0.8 | −0.5 | 0.7 | 2.6 | 2.5 | 0.2 | +3.2 | −3.0 | 4.6 | **4.3** | 0.3 |
| RHO | 14 | 296.2 | −0.3 | −1.9 | +6.0 | 1.5 | 2.6 | 10.9 | 0.6 | +2.1 | −4.1 | 2.4 | **2.2** | 0.4 |
| O1 | 371 | 325.0 | +0.1 | +0.0 | +0.2 | 1.4 | 2.6 | 0.4 | 0.5 | +6.2 | −2.0 | 14.4 | **15.4** | 0.5 |
| MP1 | 66 | 67.2 | +6.7 (tau1) | +10.1 | +1.9 | 7.0 | 2.4 | 1.9 | **2.7** | +8.7 (tau1) | +1.1 | 8.8 | **9.3** | 0.3 |
| M1 | 30 | 40.2 | +2.1 | +7.0 | −27.4 | 14.9 | 1.7 | 3.1 | **8.9** | −0.6 | −30.6 | 15.7 | **30.7** | 0.1 |
| CHI1 | 7 | 278.4 | +1.6 | +22.4 | +19.8 | 3.1 | 2.6 | 17.1 | **1.2** | +2.0 | +21.6 | 3.6 | **4.3** | 0.5 |
| TK1 | 9 | 352.9 | +1.4 (pi1) | +15.1 | −5.2 | 1.6 | 2.2 | 12.3 | 0.6 | +1.4 (pi1) | −0.7 | 1.4 | **1.5** | 1.6 |
| P1 | 176 | 340.9 | +2.2 | +1.3 | −0.4 | 2.5 | 2.2 | 0.7 | 1.0 | −3.3 | +2.2 | 7.5 | **8.3** | 0.5 |
| S1 | 3 | 74.2 | +2.6 | +87.7 | +53.8 | 4.6 | 2.2 | 22.7 | **2.4** | +2.5 | +60.8 | 4.8 | **7.3** | 0.3 |
| K1 | 671 | 342.1 | −0.7 | −0.1 | −0.1 | 1.2 | 2.5 | 0.2 | 0.4 | +8.6 | −0.7 | 12.2 | **9.2** | 0.2 |
| KP1 | 4 | 324.7 | +3.4 (phi1) | +85.4 | +26.0 | 4.2 | 2.6 | 19.7 | **1.3** | −0.1 (phi1) | +21.1 | 1.5 | **1.8** | 1.4 |
| THETA1 | 12 | 310.7 | −1.0 | −8.5 | +0.1 | 1.0 | 2.6 | 13.3 | 0.4 | −1.3 | −19.5 | 4.1 | **4.7** | 0.2 |
| J1 | 25 | 65.2 | −1.4 | −5.7 | −3.2 | 2.0 | 2.6 | 6.2 | 0.5 | −0.2 | −11.8 | 5.1 | **6.5** | 0.6 |
| 2PO1 | 18 | 143.0 | −0.5 | −2.6 | +7.0 | 2.2 | 2.6 | 8.5 | 0.8 | −4.4 | +7.3 | 4.8 | **4.7** | 0.7 |
| SO1 | 74 | 151.1 | −0.1 | −0.1 | +2.7 | 3.5 | 2.6 | 2.0 | **1.4** | −2.4 | −1.0 | 2.7 | **2.6** | 0.4 |
| OO1 | 18 | 79.3 | −1.1 | −6.2 | +0.8 | 1.1 | 3.7 | 12.5 | 0.3 | +2.6 | −10.5 | 4.4 | **5.7** | 0.5 |
| 2NS2 | 9 | 167.2 | −1.3 | −13.9 | +8.5 | 1.8 | 1.9 | 14.4 | 0.6 | −0.7 | +6.8 | 1.2 | 0.8 | 0.4 |
| MLN2S2 | 39 | 201.5 | +1.6 (3M2S2) | +4.2 | −179.7 | 79.6 | 1.9 | 2.7 | **67.6** | +5.6 (3M2S2) | −177.9 | 83.6 | **111.1** | 0.3 |
| OO2 | 25 | 31.0 | −0.4 | −1.5 | −0.2 | 0.4 | 2.8 | 6.6 | 0.1 | −1.5 | +3.0 | 1.9 | **1.2** | 0.4 |
| MNS2 | 59 | 201.8 | +1.0 (eps2) | +1.7 | −2.4 | 2.7 | 2.0 | 1.9 | **1.3** | +4.4 (eps2) | +0.2 | 4.4 | **3.3** | 0.3 |
| 2ML2S2 | 25 | 43.4 | +2.1 (MnuS2) | +8.6 | −179.7 | 52.1 | 1.9 | 4.1 | **43.8** | +5.2 (MnuS2) | −179.1 | 55.2 | **75.7** | 0.8 |
| 2MS2K2 | 5 | 245.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |
| 2N2 | 57 | 48.1 | −0.7 | −1.1 | +3.9 | 4.0 | 2.0 | 2.0 | **1.9** | +0.9 | +2.7 | 2.9 | **2.2** | 1.0 |
| MU2 | 212 | 234.0 | +5.5 | +2.6 | +0.5 | 5.8 | 2.0 | 0.5 | **2.7** | +7.7 | +2.2 | 11.3 | **6.7** | 0.7 |
| N2 | 597 | 79.2 | −0.2 | −0.0 | −0.1 | 1.0 | 2.0 | 0.2 | 0.5 | +6.7 | −0.5 | 8.6 | **5.0** | 0.2 |
| NU2 | 172 | 82.3 | +1.8 | +1.1 | +0.4 | 2.1 | 2.0 | 0.7 | 0.9 | +3.0 | +1.8 | 6.2 | **4.3** | 0.4 |
| MKL2S2 | 3 | 108.5 | snr |  |  |  |  |  |  | snr |  |  |  | 0.7 |
| OP2 | 7 | 100.5 | +1.5 | +21.9 | −23.6 | 3.5 | 2.4 | 16.3 | **1.4** | +7.5 | −28.2 | 8.9 | **5.8** | 0.7 |
| M2 | 3505 | 105.2 | +1.8 | +0.1 | +0.0 | 1.9 | 2.0 | 0.0 | 0.9 | +20.6 | +0.2 | 23.0 | **15.2** | 1.1 |
| MKS2 | 16 | 300.1 | −2.7 | −16.8 | −2.9 | 2.8 | 2.5 | 10.8 | **1.0** | +2.9 | −6.3 | 3.4 | **2.2** | 1.5 |
| M2KS2 | 7 | 126.9 | snr |  |  |  |  |  |  | −5.2 | −91.7 | 7.3 | **4.4** | 0.4 |
| 2SNMK2 | 1 | 137.7 | snr |  |  |  |  |  |  | snr |  |  |  | 1.2 |
| LAM2 | 93 | 111.1 | +0.4 | +0.4 | −0.6 | 1.1 | 2.0 | 1.2 | 0.5 | +1.5 | −1.6 | 3.1 | **2.2** | 0.2 |
| L2 | 211 | 125.2 | −10.8 (2MN2) | −5.1 | +0.1 | 10.8 | 1.9 | 0.5 | **5.5** | +3.8 (2MN2) | −0.6 | 4.4 | **2.8** | 0.6 |
| T2 | 54 | 128.7 | −1.5 | −2.9 | +1.7 | 2.2 | 2.1 | 2.3 | 0.8 | −0.4 | +2.2 | 2.1 | **1.6** | 0.5 |
| S2 | 977 | 147.4 | −1.2 | −0.1 | +0.0 | 1.2 | 2.1 | 0.1 | 0.6 | +14.9 | −0.3 | 15.5 | **11.0** | 1.3 |
| R2 | 11 | 233.5 | −0.0 | −0.3 | −15.5 | 3.0 | 2.1 | 10.8 | **1.4** | −2.1 | −21.6 | 4.3 | **2.7** | 0.4 |
| K2 | 271 | 138.1 | −0.4 | −0.2 | +0.2 | 1.2 | 2.6 | 0.5 | 0.4 | +9.7 | −0.1 | 9.7 | **7.5** | 0.9 |
| MSN2 | 50 | 335.1 | −1.0 | −2.0 | −1.8 | 1.9 | 2.0 | 2.3 | 0.8 | +2.8 | +1.2 | 3.0 | **2.1** | 0.7 |
| KJ2 | 5 | 314.9 | rayleigh (eta2) |  |  |  |  |  |  | rayleigh (eta2) |  |  |  | 0.5 |
| 2KMSN2 | 2 | 167.5 | snr |  |  |  |  |  |  | snr |  |  |  | 0.6 |
| 2SM2 | 57 | 348.6 | −0.6 | −1.1 | −0.6 | 0.9 | 2.0 | 2.0 | 0.3 | +2.1 | +0.0 | 2.1 | **1.6** | 0.5 |
| SKM2 | 24 | 340.7 | +0.3 | +1.3 | +2.5 | 1.1 | 2.5 | 5.9 | 0.4 | +1.9 | +2.3 | 2.1 | **1.4** | 0.4 |
| NO3 | 41 | 353.7 | +0.3 | +0.8 | −0.1 | 0.3 | 1.5 | 2.1 | 0.2 | −2.4 | +0.7 | 2.4 | **3.6** | 0.3 |
| 2MK3 | 99 | 21.2 | +8.8 (MO3) | +8.9 | −2.1 | 9.6 | 1.5 | 0.8 | **5.6** | −0.1 (MO3) | +0.2 | 0.3 | 0.8 | 0.7 |
| M3 | 18 | 148.0 | +1.0 | +5.6 | −1.9 | 1.2 | 1.3 | 3.8 | 0.7 | −9.0 | +81.9 | 18.9 | **30.6** | 0.1 |
| SO3 | 53 | 31.4 | −0.8 | −1.4 | +0.1 | 0.8 | 1.5 | 1.7 | 0.5 | −2.8 | +7.0 | 6.9 | **14.8** | 0.3 |
| MK3 | 82 | 8.8 | +0.1 | +0.1 | +0.3 | 0.5 | 1.4 | 1.0 | 0.3 | −3.6 | −0.4 | 3.6 | **5.6** | 0.1 |
| SK3 | 42 | 67.6 | +0.4 | +1.0 | +0.7 | 0.7 | 1.4 | 1.9 | 0.4 | +0.6 | +3.2 | 2.4 | **5.8** | 0.5 |
| N4 | 18 | 36.4 | +0.5 | +2.6 | +1.2 | 0.6 | 1.0 | 3.2 | 0.4 | +0.0 | +1.5 | 0.5 | 0.7 | 0.0 |
| 3MS4 | 37 | 161.2 | +0.4 | +1.1 | +1.2 | 0.9 | 1.0 | 1.5 | 0.8 | +2.7 | +2.3 | 3.1 | **3.2** | 0.4 |
| MN4 | 96 | 60.0 | +0.9 | +0.9 | −0.3 | 1.0 | 1.0 | 0.6 | 0.8 | +2.0 | −1.6 | 3.4 | **4.0** | 0.4 |
| 2MLS4 | 28 | 220.8 | +2.5 (Mnu4) | +9.1 | −178.3 | 58.5 | 1.0 | 2.0 | **91.2** | +2.3 (Mnu4) | −178.5 | 58.3 | **137.1** | 0.3 |
| M4 | 271 | 80.7 | −0.1 | −0.0 | +0.2 | 0.9 | 1.0 | 0.2 | 0.8 | +4.6 | −0.5 | 5.3 | **5.4** | 0.5 |
| SN4 | 22 | 146.9 | +0.7 | +3.4 | −0.9 | 0.8 | 1.1 | 2.7 | 0.6 | +0.4 | −2.8 | 1.2 | **1.6** | 0.3 |
| ML4 | 28 | 72.6 | −0.9 (3MN4) | −3.2 | +179.0 | 55.1 | 1.0 | 2.1 | **86.4** | +2.0 (3MN4) | +178.5 | 58.0 | **136.8** | 0.5 |
| MS4 | 175 | 128.2 | +0.5 | +0.3 | +0.3 | 1.0 | 1.1 | 0.4 | 0.8 | +3.7 | −1.1 | 4.9 | **4.7** | 0.3 |
| MK4 | 43 | 122.2 | +0.8 | +1.8 | −0.3 | 0.8 | 1.3 | 1.8 | 0.5 | +2.3 | −3.4 | 3.5 | **4.0** | 0.1 |
| SL4 | 21 | 117.4 | −1.4 (2MSN4) | −6.7 | +178.8 | 40.6 | 1.0 | 3.0 | **60.6** | +1.7 (2MSN4) | +179.7 | 43.7 | **104.1** | 0.1 |
| S4 | 20 | 207.0 | +0.2 | +0.9 | +1.8 | 0.7 | 1.1 | 3.1 | 0.6 | +0.6 | −1.1 | 0.7 | 0.7 | 0.1 |
| MNO5 | 19 | 249.7 | −0.0 | −0.2 | +0.4 | 0.1 | 1.4 | 4.3 | 0.1 | −0.9 | −6.0 | 2.1 | **2.3** | 0.4 |
| 2MO5 | 35 | 268.3 | −0.4 | −1.3 | +0.7 | 0.6 | 1.4 | 2.4 | 0.3 | −1.3 | −7.8 | 4.9 | **5.5** | 0.4 |
| 3MP5 | 22 | 357.4 | −0.6 | −2.6 | +1.3 | 0.7 | 1.2 | 3.1 | 0.4 | +1.5 | +1.7 | 1.6 | **1.5** | 0.2 |
| MNK5 | 21 | 239.1 | +0.6 | +3.0 | −0.7 | 0.7 | 1.3 | 3.5 | 0.4 | +2.4 | −3.2 | 2.7 | **2.4** | 0.6 |
| 2MP5 | 28 | 285.1 | −0.4 | −1.4 | −1.8 | 1.0 | 1.2 | 2.5 | 0.7 | +4.2 | −2.1 | 4.3 | **4.3** | 0.5 |
| 2MK5 | 61 | 256.3 | −0.6 | −1.0 | +0.2 | 0.6 | 1.3 | 1.3 | 0.4 | +0.4 | −2.4 | 2.6 | **3.0** | 0.1 |
| MSK5 | 29 | 324.6 | −0.6 | −2.0 | +2.1 | 1.2 | 1.4 | 2.8 | 0.7 | −0.0 | −3.0 | 1.5 | **1.8** | 0.2 |
| 3KM5 | 10 | 305.5 | +0.6 | +6.0 | −1.3 | 0.6 | 1.7 | 9.3 | 0.3 | +1.6 | −4.4 | 1.8 | **1.7** | 0.0 |
| 2NMLS6 | 24 | 297.7 | +0.3 (3MNS6) | +1.2 | +177.9 | 48.3 | 0.6 | 1.4 | **125.9** | +1.9 (3MNS6) | +179.9 | 49.9 | **181.4** | 0.8 |
| 2NM6 | 21 | 325.4 | +0.8 | +3.6 | +2.3 | 1.1 | 0.6 | 1.6 | **1.4** | +1.2 | +0.3 | 1.2 | **1.7** | 0.5 |
| 2MLNS6 | 31 | 325.1 | +1.7 (4MS6) | +5.5 | −179.7 | 63.7 | 0.6 | 1.0 | **171.4** | +2.6 (4MS6) | −178.2 | 64.6 | **233.5** | 0.2 |
| 2MN6 | 81 | 352.7 | +0.3 | +0.4 | +0.4 | 0.6 | 0.6 | 0.4 | 0.9 | +2.6 | −0.2 | 2.7 | **3.9** | 0.3 |
| 3MLS6 | 30 | 176.1 | +1.9 (2Mnu6) | +6.5 | +180.0 | 61.9 | 0.6 | 1.1 | **162.3** | +1.9 (2Mnu6) | −179.3 | 61.9 | **221.3** | 0.2 |
| M6 | 154 | 18.2 | +0.2 | +0.1 | +0.3 | 0.9 | 0.6 | 0.2 | **1.3** | +4.0 | +0.4 | 4.2 | **6.0** | 0.2 |
| MSN6 | 27 | 48.1 | +0.4 | +1.5 | +0.6 | 0.5 | 0.6 | 1.3 | 0.5 | +2.4 | −4.4 | 3.3 | **5.0** | 0.4 |
| 2ML6 | 25 | 34.3 | −1.6 (4MN6) | −6.4 | +178.8 | 48.4 | 0.6 | 1.4 | **125.7** | +0.0 (4MN6) | +178.3 | 50.0 | **174.8** | 0.3 |
| 2MS6 | 144 | 59.4 | −0.0 | −0.0 | +0.6 | 1.6 | 0.6 | 0.3 | **2.5** | +6.6 | −0.2 | 6.6 | **9.7** | 0.4 |
| 2MK6 | 38 | 46.7 | +1.1 | +2.8 | −0.7 | 1.2 | 0.8 | 1.2 | **1.1** | +3.8 | +0.2 | 3.8 | **5.7** | 0.3 |
| MSL6 | 33 | 70.2 | −2.1 (3MSN6) | −6.4 | −179.5 | 63.9 | 0.6 | 1.1 | **161.6** | +1.9 (3MSN6) | −179.7 | 67.9 | **243.9** | 0.5 |
| 2SM6 | 27 | 114.6 | +0.2 | +0.9 | +1.3 | 0.7 | 0.7 | 1.4 | 1.0 | +2.3 | −1.6 | 2.5 | **3.5** | 0.2 |
| MSK6 | 17 | 91.8 | −0.3 | −1.7 | +1.0 | 0.4 | 0.8 | 2.8 | 0.3 | +2.6 | +0.9 | 2.6 | **3.9** | 0.2 |
| S6 | 2 | 278.4 | +0.3 | +16.4 | −0.6 | 0.3 | 0.7 | 16.6 | 0.4 | +0.5 | −1.2 | 0.5 | 0.8 | 0.3 |
| 2MNO7 | 15 | 245.7 | +0.4 | +2.6 | +0.2 | 0.4 | 1.2 | 4.3 | 0.3 | −1.3 | −0.9 | 1.3 | **1.6** | 0.4 |
| 2NMK7 | 4 | 204.4 | −0.0 | −0.5 | +6.0 | 0.4 | 1.1 | 15.8 | 0.4 | −0.3 | −5.8 | 0.5 | 0.6 | 0.3 |
| 2MSO7 | 25 | 293.2 | −1.4 | −5.4 | +0.5 | 1.4 | 1.2 | 2.9 | **1.0** | −2.6 | +2.4 | 2.8 | **3.2** | 0.1 |
| MSKO7 | 31 | 122.5 | −1.3 | −4.2 | +1.3 | 1.5 | 1.5 | 3.0 | 0.8 | −13.1 | −2.3 | 13.1 | **17.0** | 0.4 |
| 2MN8 | 11 | 292.9 | +1.4 | +12.5 | +2.9 | 1.5 | 0.5 | 2.5 | **1.9** | +1.4 | +0.4 | 1.4 | **2.3** | 0.7 |
| 3MN8 | 33 | 319.3 | +0.4 | +1.1 | +1.3 | 0.8 | 0.5 | 0.9 | **1.4** | +0.7 | +0.1 | 0.7 | **1.1** | 0.1 |
| 4MLS8 | 14 | 128.4 | +0.8 (3Mnu8) | +5.4 | +179.5 | 28.8 | 0.5 | 2.1 | **84.7** | +0.5 (3Mnu8) | −179.3 | 28.5 | **144.2** | 0.1 |
| M8 | 45 | 346.2 | +0.5 | +1.2 | +0.5 | 0.7 | 0.5 | 0.7 | 0.7 | +1.0 | −0.5 | 1.1 | **1.7** | 0.1 |
| 2MSN8 | 24 | 14.0 | +0.3 | +1.1 | +1.9 | 0.8 | 0.6 | 1.3 | **1.4** | +1.6 | −3.9 | 2.3 | **5.5** | 0.2 |
| 3ML8 | 8 | 350.6 | −1.1 | −13.8 | −6.0 | 1.4 | 0.5 | 4.5 | **1.5** | −1.1 | −4.4 | 1.3 | **1.9** | 0.3 |
| 3MS8 | 64 | 26.0 | +0.7 | +1.0 | +0.7 | 1.1 | 0.6 | 0.5 | **1.5** | +2.6 | −1.4 | 3.1 | **5.1** | 0.5 |
| 3MK8 | 14 | 16.8 | +0.9 | +6.4 | −1.7 | 1.0 | 0.7 | 2.7 | **1.0** | +1.5 | −2.9 | 1.7 | **2.5** | 0.2 |
| 2MSL8 | 20 | 30.1 | −0.1 | −0.4 | +1.2 | 0.4 | 0.6 | 1.6 | 0.8 | +0.8 | −0.9 | 0.9 | **1.4** | 0.0 |
| 2MS8 | 23 | 80.3 | +0.2 | +1.1 | +1.4 | 0.6 | 0.6 | 1.4 | **1.0** | +1.7 | −3.2 | 2.1 | **4.3** | 0.5 |
| 2MSK8 | 14 | 62.5 | −0.7 | −4.9 | +1.4 | 0.8 | 0.7 | 3.1 | 0.8 | +0.4 | −3.4 | 0.9 | **2.7** | 0.4 |
| 2M2NK9 | 3 | 144.4 | −0.1 | −1.7 | −1.9 | 0.1 | 0.6 | 11.7 | 0.2 | −0.4 | −17.4 | 0.9 | **2.5** | 0.1 |
| 3MNK9 | 7 | 171.4 | −0.6 | −8.0 | −1.7 | 0.6 | 0.6 | 5.3 | 0.7 | +0.5 | −9.1 | 1.3 | **3.8** | 0.2 |
| 4MK9 | 9 | 201.2 | −0.6 | −6.9 | −2.1 | 0.7 | 0.6 | 4.1 | 0.8 | −0.1 | −7.3 | 1.1 | **3.6** | 0.2 |
| 3MSK9 | 14 | 244.7 | −0.9 | −6.3 | +1.6 | 1.0 | 0.6 | 2.7 | **1.1** | −1.1 | −6.6 | 1.9 | **4.7** | 0.5 |
| 4MN10 | 16 | 273.1 | −0.0 | −0.0 | +2.6 | 0.7 | 0.5 | 1.9 | **1.4** | +0.0 | −0.3 | 0.1 | 0.3 | 0.2 |
| M10 | 17 | 299.2 | +0.5 | +2.9 | +1.3 | 0.6 | 0.5 | 1.7 | 0.8 | +0.6 | +0.1 | 0.6 | 1.0 | 0.2 |
| 3MNS10 | 20 | 315.2 | −0.9 | −4.4 | +2.7 | 1.3 | 0.5 | 1.6 | **1.6** | +0.3 | −1.1 | 0.5 | **1.2** | 0.5 |
| 4MS10 | 34 | 336.3 | −0.2 | −0.7 | +0.2 | 0.3 | 0.5 | 0.9 | 0.3 | +1.4 | −1.0 | 1.5 | **2.3** | 0.1 |
| 3MSL10 | 13 | 346.3 | −0.5 | −4.1 | −1.1 | 0.6 | 0.5 | 2.5 | 0.7 | +0.4 | −3.0 | 0.8 | **2.3** | 0.3 |
| 3M2S10 | 19 | 22.5 | −0.8 | −4.4 | +1.3 | 0.9 | 0.6 | 1.8 | **1.1** | +0.4 | −1.8 | 0.7 | **2.0** | 0.3 |
| 4MSK11 | 9 | 204.0 | +0.1 | +1.0 | +0.6 | 0.1 | 0.6 | 3.8 | 0.1 | +0.4 | −7.6 | 1.3 | **4.0** | 0.5 |
| 4MNS12 | 14 | 276.2 | −0.2 | −1.1 | +3.0 | 0.7 | 0.5 | 2.2 | **1.4** | +1.0 | +0.1 | 1.0 | **1.8** | 0.5 |
| 5MS12 | 18 | 298.3 | −0.4 | −2.2 | −0.4 | 0.4 | 0.5 | 1.7 | 0.5 | +1.2 | +0.7 | 1.2 | **2.0** | 0.3 |
| 4M2S12 | 14 | 343.0 | −0.8 | −5.6 | +1.7 | 0.9 | 0.5 | 2.4 | **1.1** | +0.7 | −1.4 | 0.7 | **1.2** | 0.0 |

### Unalaska (`coops/9462620`)

NOAA: "Vector Average of 5 years (2020-2024). Sa and Mf from mean of 18 years (2005-2024)." NOAA's years, 2020–2024: 43,821 hourly values, 85 constituents kept. Standard, 2006 to 2024: 165,728 hourly values, 134 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 72 | 265.0 | +2.8 | +3.9 | +0.3 | 2.8 | 14.2 | 10.8 | 0.2 | +5.6 | +7.1 | 10.8 | **1.3** | 0.1 |
| SSA | 67 | 201.7 | +5.3 | +7.8 | +0.2 | 5.3 | 14.2 | 11.2 | 0.4 | −29.0 | −3.4 | 29.1 | **3.9** | 0.5 |
| MM | 19 | 160.8 | snr |  |  |  |  |  |  | snr |  |  |  | 0.5 |
| MSF | 9 | 119.5 | snr |  |  |  |  |  |  | snr |  |  |  | 0.4 |
| MF | 23 | 207.9 | snr |  |  |  |  |  |  | +3.8 | −7.7 | 5.1 | 0.6 | 0.3 |
| 2Q1 | 5 | 307.6 | +0.1 | +2.1 | +4.9 | 0.4 | 0.7 | 7.9 | 0.6 | +0.5 | −1.6 | 0.5 | 0.7 | 0.1 |
| Q1 | 43 | 300.5 | −0.2 | −0.4 | −0.8 | 0.6 | 0.7 | 0.9 | 0.8 | +0.5 | −0.1 | 0.5 | 0.8 | 0.1 |
| RHO | 8 | 303.9 | +0.4 | +5.6 | +1.8 | 0.5 | 0.7 | 4.8 | 0.5 | +0.1 | −1.2 | 0.2 | 0.4 | 0.5 |
| O1 | 226 | 307.1 | +0.3 | +0.1 | −0.1 | 0.6 | 0.7 | 0.2 | 0.7 | +0.5 | +0.1 | 0.6 | 0.8 | 0.5 |
| M1 | 13 | 331.3 | +0.0 | +0.2 | −21.8 | 4.9 | 0.4 | 2.0 | **11.0** | +0.2 | −19.9 | 4.5 | **16.6** | 0.3 |
| P1 | 107 | 318.4 | −0.6 | −0.5 | +0.0 | 0.6 | 0.8 | 0.4 | 0.6 | −0.8 | −0.1 | 0.9 | **1.2** | 0.4 |
| S1 | 10 | 121.8 | −1.6 | −16.3 | −7.7 | 2.0 | 0.8 | 5.4 | **1.7** | −1.8 | −23.1 | 4.1 | **7.6** | 0.1 |
| K1 | 335 | 318.9 | −0.2 | −0.1 | +0.0 | 0.2 | 0.7 | 0.1 | 0.2 | +0.4 | +0.3 | 1.7 | **3.1** | 0.1 |
| J1 | 21 | 337.6 | −0.4 | −2.0 | +0.5 | 0.5 | 0.7 | 2.0 | 0.5 | −1.4 | −0.9 | 1.4 | **2.1** | 0.3 |
| OO1 | 12 | 336.4 | −0.1 | −1.2 | −0.4 | 0.2 | 0.5 | 2.5 | 0.2 | +0.1 | +1.4 | 0.3 | 0.8 | 0.1 |
| 2N2 | 20 | 352.0 | −0.4 | −2.1 | +0.2 | 0.4 | 0.4 | 1.2 | 0.6 | −1.6 | −0.5 | 1.6 | **2.7** | 0.4 |
| MU2 | 17 | 331.6 | +0.1 | +0.4 | −0.2 | 0.1 | 0.4 | 1.3 | 0.1 | −0.3 | +1.4 | 0.5 | **1.3** | 0.2 |
| N2 | 107 | 32.5 | +0.3 | +0.3 | −0.1 | 0.4 | 0.4 | 0.2 | 0.5 | −3.8 | +0.8 | 4.1 | **6.6** | 0.4 |
| NU2 | 20 | 42.3 | −0.8 | −3.9 | +0.9 | 0.8 | 0.4 | 1.2 | **1.2** | −0.7 | +0.4 | 0.7 | **1.2** | 0.3 |
| M2 | 269 | 80.1 | −0.4 | −0.2 | −0.0 | 0.4 | 0.4 | 0.1 | 0.7 | −0.6 | +0.6 | 2.8 | **7.1** | 0.3 |
| LAM2 | 2 | 154.6 | −0.5 | −24.9 | −13.5 | 0.6 | 0.4 | 15.2 | 0.9 | −0.2 | −2.4 | 0.2 | 0.3 | 0.4 |
| L2 | 7 | 197.1 | +0.3 (2MN2) | +4.5 | +9.2 | 1.2 | 0.4 | 3.3 | **2.8** | −4.0 (2MN2) | −35.8 | 4.9 | **6.8** | 0.2 |
| T2 | 4 | 337.8 | +0.3 | +7.1 | −2.5 | 0.3 | 0.4 | 5.2 | 0.5 | +0.2 | −2.7 | 0.3 | 0.6 | 0.3 |
| S2 | 24 | 308.6 | +0.2 | +1.0 | −0.2 | 0.3 | 0.4 | 0.9 | 0.4 | +0.6 | +2.4 | 1.2 | **3.4** | 0.1 |
| R2 | 2 | 296.4 | −0.6 | −28.3 | −1.6 | 0.6 | 0.4 | 15.6 | 0.9 | −0.9 | −12.9 | 1.0 | **1.5** | 0.7 |
| K2 | 9 | 340.6 | +0.5 | +5.5 | +0.3 | 0.5 | 0.3 | 2.0 | 0.8 | +0.1 | +0.7 | 0.1 | 0.4 | 0.2 |
| 2SM2 | 1 | 282.4 | +0.2 | +15.1 | +5.8 | 0.2 | 0.4 | 19.8 | 0.3 | −0.1 | −6.5 | 0.1 | 0.3 | 0.1 |
| 2MK3 | 2 | 218.5 | +0.3 (MO3) | +15.6 | +3.8 | 0.3 | 0.2 | 5.2 | 0.7 | +0.5 (MO3) | −10.2 | 0.6 | **4.2** | 0.3 |
| M3 | 4 | 170.2 | −0.3 | −7.7 | −2.9 | 0.4 | 0.2 | 3.7 | 0.8 | −0.1 | −1.2 | 0.1 | 0.8 | 0.4 |
| MK3 | 2 | 221.1 | +0.3 | +15.0 | +0.3 | 0.3 | 0.2 | 5.4 | 0.5 | +0.2 | +1.0 | 0.2 | 0.4 | 0.2 |
| MN4 | 1 | 64.0 | −0.2 | −18.4 | +1.4 | 0.2 | 0.3 | 18.1 | 0.3 | −0.3 | −9.0 | 0.3 | 0.9 | 0.1 |
| M4 | 1 | 88.8 | +0.1 | +12.2 | +5.5 | 0.2 | 0.3 | 13.2 | 0.4 | +0.3 | +0.9 | 0.3 | 0.6 | 0.1 |
| MS4 | 2 | 210.1 | −0.2 | −8.8 | +2.0 | 0.2 | 0.3 | 7.9 | 0.3 | −0.4 | −2.2 | 0.4 | 0.7 | 0.2 |
| S4 | 1 | 315.5 | −0.1 | −13.2 | −4.8 | 0.2 | 0.2 | 16.3 | 0.3 | −0.3 | −6.7 | 0.3 | 0.7 | 0.3 |
| M6 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |
| S6 | 1 | 0.1 | −0.6 | −55.9 | +8.0 | 0.6 | 0.2 | 26.8 | **1.0** | −0.6 | −4.7 | 0.6 | **1.2** | 0.4 |
| M8 | 1 | 72.6 | −0.2 | −19.4 | +6.9 | 0.2 | 0.2 | 11.4 | 0.6 | −0.3 | +10.7 | 0.4 | **1.9** | 0.2 |

### Charlotte Amalie (`coops/9751639`)

NOAA: "Average of 6 LSQHA (2007-2012). Sa and SSa from 20 year analyses (1993-2012). Mm and Msf are not used." NOAA's years, 2007–2012: 51,997 hourly values, 54 constituents kept. Standard, 2006 to 2024: 154,573 hourly values, 83 kept.

| Constituent | NOAA A (mm) | NOAA g (°) | NOAA's years: ΔA (mm) | ΔA (%) | Δg (°) | Vector (mm) | ±A (mm) | ±g (°) | Ratio | Standard: ΔA (mm) | Δg (°) | Vector (mm) | Ratio | NOAA's method: vector (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SA | 64 | 181.2 | −5.8 | −9.0 | +2.3 | 6.3 | 3.7 | 3.5 | **1.6** | −6.8 | +3.9 | 7.9 | **3.3** | 7.9 |
| SSA | 16 | 46.0 | −2.3 | −14.7 | +21.5 | 6.0 | 3.6 | 15.2 | **1.4** | −0.8 | +21.0 | 5.7 | **2.8** | 6.4 |
| MM | 0 | 0.0 | snr |  |  |  |  |  |  | +6.8 |  | 6.8 | **3.3** | 6.1 |
| MSF | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 1.0 |
| MF | 14 | 358.7 | +0.5 | +3.4 | +1.3 | 0.6 | 3.0 | 12.1 | 0.2 | +0.0 | −0.7 | 0.2 | 0.1 | 0.4 |
| 2Q1 | 1 | 196.8 | +0.4 | +44.6 | +7.4 | 0.5 | 0.4 | 15.1 | 0.7 | +0.3 | −3.2 | 0.3 | 0.5 | 0.5 |
| Q1 | 11 | 208.8 | +0.0 | +0.4 | −0.3 | 0.1 | 0.4 | 2.0 | 0.2 | +0.1 | −3.5 | 0.7 | **2.9** | 0.0 |
| RHO | 2 | 214.8 | +0.0 | +2.4 | −8.3 | 0.3 | 0.4 | 10.7 | 0.8 | +0.3 | −4.6 | 0.3 | 0.8 | 0.2 |
| O1 | 60 | 221.6 | +0.4 | +0.7 | −0.0 | 0.4 | 0.4 | 0.4 | 0.7 | +0.3 | +0.5 | 0.5 | **2.0** | 0.3 |
| M1 | 4 | 240.8 | −0.4 | −10.0 | −15.9 | 1.1 | 0.3 | 4.0 | **3.9** | −0.8 | −12.8 | 1.1 | **4.7** | 0.4 |
| P1 | 24 | 231.2 | +0.9 | +3.7 | +0.6 | 0.9 | 0.4 | 0.9 | **1.4** | +1.3 | +0.9 | 1.4 | **2.4** | 0.3 |
| S1 | 3 | 201.1 | −0.4 | −13.9 | −10.6 | 0.7 | 0.4 | 9.1 | **1.2** | −0.5 | −3.9 | 0.6 | 1.0 | 0.5 |
| K1 | 80 | 229.5 | +0.5 | +0.6 | +0.1 | 0.5 | 0.4 | 0.3 | 0.7 | +0.8 | +0.9 | 1.5 | **5.2** | 0.5 |
| J1 | 5 | 235.1 | +0.4 | +8.2 | −1.3 | 0.4 | 0.4 | 4.0 | 0.7 | +0.1 | −4.6 | 0.4 | **1.8** | 0.4 |
| OO1 | 4 | 236.2 | −0.5 | −13.4 | +1.9 | 0.5 | 0.3 | 5.0 | 0.9 | −0.5 | −0.2 | 0.5 | 0.9 | 0.5 |
| 2N2 | 1 | 9.1 | +0.1 | +14.5 | −5.5 | 0.2 | 0.3 | 14.2 | 0.4 | +0.2 | −2.1 | 0.2 | 0.4 | 0.3 |
| MU2 | 2 | 80.8 | −0.4 | −21.1 | +2.4 | 0.4 | 0.3 | 10.3 | 0.7 | −0.7 | +2.2 | 0.7 | **1.4** | 0.6 |
| N2 | 9 | 13.7 | −0.2 | −2.7 | +0.5 | 0.3 | 0.3 | 1.9 | 0.4 | −0.3 | +0.1 | 0.3 | 0.6 | 0.2 |
| NU2 | 2 | 6.6 | +0.3 | +16.0 | +2.4 | 0.3 | 0.3 | 7.0 | 0.6 | +0.0 | −0.2 | 0.0 | 0.0 | 0.2 |
| M2 | 41 | 23.1 | +0.7 | +1.6 | +0.7 | 0.8 | 0.3 | 0.4 | **1.7** | +1.2 | +1.6 | 1.7 | **6.9** | 0.4 |
| LAM2 | 1 | 27.4 | −0.2 | −21.2 | +1.7 | 0.2 | 0.3 | 20.7 | 0.4 | −0.3 | +0.9 | 0.3 | 0.5 | 0.1 |
| L2 | 2 | 41.6 | −0.0 (2MN2) | −2.4 | +1.3 | 0.1 | 0.3 | 8.5 | 0.1 | −0.2 (2MN2) | −8.6 | 0.3 | **1.6** | 0.6 |
| T2 | 1 | 306.1 | snr |  |  |  |  |  |  | −0.4 | −12.3 | 0.5 | 0.8 | 0.5 |
| S2 | 9 | 9.9 | −0.0 | −0.2 | +0.7 | 0.1 | 0.3 | 1.8 | 0.4 | +0.1 | −0.1 | 0.1 | 0.1 | 0.2 |
| R2 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.8 |  | 0.8 | **1.5** | 0.3 |
| K2 | 3 | 5.0 | −0.3 | −11.0 | −2.1 | 0.3 | 0.3 | 5.4 | 0.6 | −0.3 | +2.3 | 0.3 | 0.7 | 0.3 |
| 2SM2 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.3 |
| 2MK3 | 0 | 0.0 | +0.3 (MO3) |  |  | 0.3 | 0.1 | 23.6 | 0.6 | +0.4 (MO3) |  | 0.4 | 0.8 | 0.3 |
| M3 | 1 | 38.6 | +0.1 | +9.3 | −3.1 | 0.1 | 0.1 | 7.7 | 0.4 | +0.1 | −7.3 | 0.2 | **1.7** | 0.1 |
| MK3 | 1 | 179.6 | −0.3 | −26.3 | −3.0 | 0.3 | 0.1 | 10.8 | 0.5 | −0.5 | −9.0 | 0.5 | **1.1** | 0.3 |
| MN4 | 1 | 203.6 | −0.5 | −49.1 | +3.5 | 0.5 | 0.1 | 16.9 | 0.9 | −0.4 | −0.9 | 0.4 | 0.7 | 0.4 |
| M4 | 2 | 302.0 | −0.0 | −1.8 | −2.1 | 0.1 | 0.1 | 4.4 | 0.5 | +0.1 | −0.5 | 0.1 | 0.2 | 0.1 |
| MS4 | 1 | 3.2 | +0.0 | +3.6 | +3.0 | 0.1 | 0.1 | 8.2 | 0.4 | +0.1 | +4.9 | 0.2 | **1.1** | 0.0 |
| S4 | 1 | 106.3 | −0.4 | −38.7 | +8.4 | 0.4 | 0.1 | 13.7 | 0.7 | −0.5 | +23.6 | 0.6 | **2.1** | 0.4 |
| M6 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.3 |  | 0.3 | 0.7 | 0.2 |
| S6 | 0 | 0.0 | snr |  |  |  |  |  |  | snr |  |  |  | 0.2 |
| M8 | 0 | 0.0 | snr |  |  |  |  |  |  | +0.2 |  | 0.2 | 0.4 | 0.2 |
