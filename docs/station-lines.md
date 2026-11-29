# Finding one station's missing constituents

A worked example at Anchorage (`coops/9455920`) of finding, for one station, the constituents a standard fit leaves out. The method is the one [Zetler and Cummings (1967)](https://elischolar.library.yale.edu/journal_of_marine_research/1089) used there: fit the standard list, take the spectrum of the residual, name each line that stands above the continuum, fit again, and repeat. Two checks are used and both are reported. The residual of the years the fit read finds the lines. Years the fit never read say whether adding them helps.

The tables are in [results/station-lines-anchorage-clear-3.md](results/station-lines-anchorage-clear-3.md), which `scripts/station-lines.ts` writes, and every figure here is from them. A second run that treats nodal sidelines another way is in [results/station-lines-anchorage.md](results/station-lines-anchorage.md). The code has had no review.

## The record and the standard fit

- **Fitted years.** 2002 to 2020, 165,309 hourly final values, 99.2% of the hours. The spectrum of 19 years has bins of 0.00216°/h, close to the 0.00221°/h of the lunar node, so a constituent's nodal sidelines fall in bins of their own.
- **Years after.** 2021 to 2025, which no fit here reads.
- **Standard fit.** The store's 79 candidates under its selection keep 77. M1 isn't separated from NO1, nor 2MK3 from MO3.
- **Error.** The RMS of the tidal-band residual is 194.8 mm over the fitted years and 209.3 mm over the years after. High and low waters are off by 278.0 mm in height and 10.5 minutes in time (RMS).

## How a line is found

- **Continuum.** The running median of the spectrum's power over 0.04 cycles a day either side, over ln 2.
- **Bar.** A line stands where its bin holds 14.4 times the continuum or more. White noise through the same taper and continuum has any bin that high in 5% of spectra. A bin beside a stronger line, or one the stronger lines' leakage could fill, isn't counted.
- **Name.** The catalog's name nearest the line within one bin, if the record separates that name from every line in the fit by a whole cycle. The engine's catalog has 382 names.
- **Names at one frequency.** The order is the store's candidates, NOAA's 59 compounds, the catalog's other lines that aren't compounds, then compounds of the fewest waves. Each such choice is then tested by fitting the other names.
- **Lines the catalog doesn't name.** Fitted free: constant amplitude, no nodal correction, at the frequency the astronomical arguments give nearest the line.
- **Cut.** Every fit drops a line whose ratio is under 2, as the store's does. None was dropped.

![The residual's spectrum after the standard fit](results/station-lines/anchorage-clear-3-standard.svg)

## What each pass did

| Fit                                                | Lines | Fitted years, RMS (mm) | Years after, RMS (mm) | High and low water height (mm) | time (min) |
| -------------------------------------------------- | ----- | ---------------------- | --------------------- | ------------------------------ | ---------- |
| Standard                                           | 77    | 194.8                  | 209.3                 | 278.0                          | 10.5       |
| NOAA's 120 published constants                     | 120   | 160.4                  | 179.3                 | 255.5                          | 8.2        |
| After pass 1: 171 catalog lines named              | 248   | 114.5                  | 131.2                 | 208.7                          | 6.0        |
| After pass 2: 28 more                              | 276   | 113.1                  | 129.6                 | 207.5                          | 5.9        |
| Every catalog line in one pass, ratio 7.7          | 291   | 114.1                  | 131.1                 | 207.2                          | 5.9        |
| After pass 4: 518 lines fitted free                | 794   | 94.1                   | 114.6                 | 194.3                          | 4.8        |
| After passes 5 to 7: 172 more, and 4 catalog names | 970   | 93.5                   | 114.3                 | 193.9                          | 4.7        |

- **The standard fit's residual has 721 lines over the bar.** 171 take a catalog name, 13 lie on a line the fit already holds, and 537 have no name in the catalog. The largest are 3MS8 at 66 mm, 2MK2 at 66, NKM2 at 47, MLN2S2 at 45, NO3 at 40 and 3MS4 at 39.
- **Naming from the catalog takes three passes and 11 seconds.** The second pass finds 28 lines the first pass's larger lines hid, and the third finds none it can name. The error on the years after falls from 209.3 to 129.6 mm.
- **Every one of the 199 added lines helps or does nothing on the years after.** Leaving one out makes the years after worse by more than 0.05 mm for 129 of them and changes nothing for the other 70. None helps by being left out. The largest single effects are 2MK2 at 11.8 mm, 3MS8 at 7.6 and NKM2 at 7.5. The smallest added line is 0.9 mm and the lowest ratio is 8.
- **The catalog isn't the end.** With 276 catalog lines fitted, 787 lines still stand, 767 of them unnamed. Fitting those free takes four more passes and brings the years after from 129.6 to 114.3 mm, in every one of the five years. The free lines under 1 mm (175 of 690) are worth 0.1 mm together, those under 2 mm (420) 0.9 mm, and those under 5 mm (610) 3.9 mm. The 80 of 5 mm or more carry most of it.
- **What the unnamed lines are.** 421 of the 690 sit at a sum or difference of M2, S2, N2, K2, K1 and O1 that the catalog lacks: 2M2+O1−S2 at 41.911°/h is 21.8 mm, 3M2+S2+O1 at 130.895°/h is 13.7 mm, and 2S2−M2−O1 at 17.073°/h is 13.4 mm. The rest have no such sum of eight terms or fewer.

## Nodal sidelines

- **The corrections don't fit Anchorage's M2.** A line one cycle of the node above M2 stands 28 mm over the standard fit's residual, and stays through every pass. Lines one cycle from S2 (15 mm), O1 (11), K1 (10), P1 (10) and M4 (10) do the same. The nodal correction gives each constituent the sidelines the equilibrium tide has, and in shallow water the real ones differ.
- **Fitting them free makes predictions worse.** The run that lets a free line stand one cycle from a catalog line ends at 83.8 mm over the fitted years and 127.1 mm over the years after, against 93.5 and 114.3 for the run that asks for three cycles. The pass that does the damage adds the second sideline of M2, S2 and K1 beside the first: the years after go from 115.7 to 126.9 mm while the fitted years improve from 88.0 to 84.2. Nineteen years separate a sideline from its constituent by 1.02 cycles, which is enough to see it and not enough to fix two of them beside a constituent that already carries a correction.
- **So the three-cycle rule is the run reported here.** It was chosen after seeing that result on these same five years, which is a use of the years after as more than a test.

## Names at one frequency

Fifty of the 276 lines share a frequency with another catalog name of another nodal correction. Fitting each under its other names:

- **Most don't matter.** For 34 no other name changes the years after by 0.1 mm either way.
- **A wrong name for a large line is costly, and the fitted years show it.** KO2 for M2 raises the fitted years' residual sum of squares 9.4 times and the years after by 402 mm, KQ2 for N2 by 27 mm, KP2 for S2 by 16, SP1 for K1 by 16, MK1 for O1 by 3.2.
- **Four names the order got wrong, by a little.** 2MK3 for MO3 is better by 0.25 mm on the years after, 2MS2 for mu2 by 0.16, 2MSN4 for SL4 by 0.13 and M(SK)2 for MA2 by 0.11. The first three also have the lower residual over the fitted years, so the fitted years would have picked them; M(SK)2 has the higher.
- **L2 and 2MN2.** With NKM2 in the fit as a line of its own, L2 leaves 0.12% less residual than 2MN2 and is 0.17 mm better on the years after. Both together are 0.03 mm better again.

## Against NOAA's 120

NOAA publishes 120 constituents for Anchorage, from a five-year analysis of 2012 to 2016, and the catalog has all 120 names.

- **Found.** 115 of the 120 are in the fit of catalog lines.
- **Not found.** Five, of 7, 5, 3, 2 and 1 mm in NOAA's constants (M2(KS)2, 2MS2K2, MKL2S2, 2KM(SN)2 and 2SN(MK)2). None has a line over the bar.
- **Kept and not NOAA's.** 161 lines, 32 of them of 10 mm or more: 2MK2 at 67 mm, NKM2 at 52, MA2 at 43, M1B at 31, 2MP3 at 27, NK3 at 25.
- **Scored on the same years.** NOAA's constants as published give 179.3 mm on 2021 to 2025, the store's standard fit 209.3, and the catalog lines named from peaks 129.6.

## Against every catalog line in one pass

The same years fitted once with every catalog line the record separates, under the naming rules of the [comparison](fit-comparison.md):

- **Error.** 131.1 mm on the years after at ratios of 2 and 7.7, against 129.6 for the peak-by-peak fit. Over the fitted years, 114.1 against 113.1.
- **Lines.** 303 at a ratio of 2 and 291 at 7.7, against 276.
- **Where they differ.** At 7.7 the one-pass fit has 35 lines the peaks didn't call for, and lacks 20 the peak-by-peak fit has. Of the 20, 14 are the other name of a line the one-pass fit holds under the naming rules (L2 for 2MN2, NO1 and M1B for M1, MLN2S2 for 3M2S2, and the compounds with L2 as a parent), MSm and MSqm are long-period lines the ratio of 7.7 drops, and four are small compounds.
- **So the two agree to 1.5 mm,** and neither reaches the lines beyond the catalog, which are worth another 15 mm.

## What still stands

![The residual's spectrum after the final fit](results/station-lines/anchorage-clear-3-final.svg)

332 lines stand over the bar in the final residual, and "until no line stands" isn't reached.

- **64 are within three cycles of the node of a catalog line,** the sidelines above, and 20 of those lie on the fitted line itself.
- **260 are above 90°/h with no astronomical frequency within a bin.** They sit between the species from the sixth up, at up to 9 mm. Hourly values fold everything above 12 cycles a day back into the band, so these may be aliases of higher harmonics. That is not checked here; the 6-minute record would say.

## Time

On one core, with the station's normal equations for the catalog already accumulated (about a minute a station, once):

- **Catalog passes:** 9 seconds for all three, 12 for the name trials, 17 for each added line's own effect, 3 for the two one-pass fits.
- **The bar:** 389 seconds on 300 series of white noise, once for each length of window, not for each station.
- **Free lines:** 654 seconds, because each pass accumulates the equations again with the new columns, about 1,900 of them by the end.

So the catalog part costs under a minute a station and the part beyond the catalog about eleven.

## What one station doesn't show

- **Whether the bar is right.** It is set on white noise. Near the large lines the continuum rises into cusps, where a bin over the bar may be noise. The free lines under 1 mm, worth 0.1 mm together, suggest the bar lets through lines that do nothing.
- **Shorter records.** A 19-year spectrum resolves the node. A year's resolves 0.041°/h, where most of these lines merge with a neighbor.
- **Other stations.** Anchorage has the largest shallow-water tide of the 56 gauges. Where the standard fit's residual has few lines, the procedure adds few.
- **The free lines' frequencies.** Each is the simplest sum of the astronomical arguments within 0.15 of a bin. Another sum a little further off would drift from it by up to 22° over five years.

## What a second reading found

An independent reading of this example raised points that the results above support:

- **Much of the error on the years after is M2 drifting.** The semidiurnal residual of the final fit rises through the five years: 52, 70, 64, 83 and 81 mm. A line list can't remove a constituent that changes.
- **The search can't see both sidelines of a pair.** A peak within two bins of a stronger one isn't counted, and the sidelines one cycle of the node either side of M2 are 2.04 bins apart. So the second of a pair turns up a pass after the first, and the result under [nodal sidelines](#nodal-sidelines) doesn't separate "two sidelines" from "the second, found late". A trend in M2 over the record also puts energy at those sidelines.
- **Lines above 90°/h are largely aliases.** Of the 260 unnamed lines there, 122 are within a bin of 360°/h less a sum of M2, S2, N2, K2, K1 and O1 of species 13 to 20, against 6% of random frequencies, and 12 of the 15 largest are. NOAA's hourly heights are the 6-minute value on the hour, so those harmonics fold back. A line fitted at the folded frequency is right on the hour and wrong between hours, and the scores here are taken on the hour.
- **The bar lets noise through near large lines.** Six of the lab's 72 decoys, at frequencies with no tide expected, ended as free lines of 2.0 to 5.5 mm.
- **The free lines' frequencies carry little.** Most frequencies have a sum of the astronomical arguments within 0.15 of a bin, so snapping to one tests nothing.
- **For named lines the peak search adds nothing over fitting the catalog once** (129.6 against 131.1 mm). What it adds is the free lines, where the three points above apply.

## The test across stations

Written before any of these results were read. Each criterion is reported as passed or failed in [results/station-test.md](results/station-test.md).

- **A. Arms at every gauge.** The standard 79; every catalog line in one pass; catalog names peak by peak; peak by peak with free lines. Reported: the RMS on the years after, overall and by species, each arm's paired difference per gauge, and the standard error across gauges.
- **B. Horizon.** Where the record allows, a fit is scored 1 to 5 and 6 to 10 years after its window. Passes if an arm's gain over the standard at 6 to 10 years is at least half its gain at 1 to 5.
- **C. Two windows.** At long records the procedure runs on two windows. Passes if at least 80% of the added amplitude squared is in lines both windows select.
- **D. Kinds of station.** Open coast with a small tide passes with at most 10 lines added and a change on the years after within 0.3 mm. Over every gauge, including dredged estuaries, rivers and ice, passes if no gauge is worse than the one-pass catalog arm by more than 0.5 mm and at most 2% of decoys are fitted.
- **E. Synthetic tide.** A known set of lines with the gauge's phase-randomized residual, made at 6 minutes with species 13 to 20 and read on the hour. Passes if added lines not in the truth are at most 10% by count and 1 mm in all, and no line at a folded frequency is kept.
- **F. Aliasing on real data.** At gauges with 6-minute records: whether the lines above 90°/h are at true frequencies above 180°/h, with scores at 6-minute instants.
- **G. Sidelines.** At about ten large-tide gauges: no treatment, the pair of sidelines, an empirical nodal factor, and the pair with a trend. Passes if one treatment is best at 8 of 10.
- **H. Short records.** Windows of 1, 2 and 5 years of long records: choosing from the window itself against the station's long-record set cut down to what the window separates.
- **I. NOAA's names.** NOAA's 120 names fitted over 2012 to 2016 and over 2002 to 2020, each constant compared with NOAA's, and both scored.

## Across stations: A, B and D

The search run at 121 gauges, those of the lab's 127 with the years for it (the comparison's 56 and 71 added from UHSLC, REFMAR and SMHI), on each gauge's latest 19-year window with five years after it, and at 110 of them on a window five years earlier with ten years after it. Free lines are kept three cycles from every catalog line. Tables: [results/station-test.md](results/station-test.md). Differences are means over gauges with the standard error over gauges, in millimeters on the years after.

| Arm                            | Lines (median) | Less the standard fit | SE   | Gauges better by 0.5 | worse by 0.5 |
| ------------------------------ | -------------- | --------------------- | ---- | -------------------- | ------------ |
| Every catalog line in one pass | 260            | −5.98                 | 1.08 | 74                   | 1            |
| Catalog names, peak by peak    | 134            | −5.84                 | 1.07 | 73                   | 0            |
| Peak by peak with free lines   | 173            | −6.03                 | 1.17 | 77                   | 8            |

- **A.** Naming peaks from the catalog gives the one-pass fit's accuracy to 0.14 mm (SE 0.06, the peak search the worse) with about half the lines. Free lines add 0.20 mm (SE 0.18) over the catalog names: better at 25 gauges by half a millimeter or more, worse at 15. The gain is in the third-diurnal species and up (−0.68 mm) and the loss in the semidiurnal (+0.24).
- **B. Passed, for every arm.** The gain over the standard fit 6 to 10 years after the window is 105% to 106% of the gain at 1 to 5 years: 5.5 mm against 5.2 for the one-pass fit, 5.8 against 5.5 with free lines. At Anchorage, fitted 1997 to 2015, the one-pass fit gains 75 mm in years 1 to 5 and 74 in years 6 to 10.
- **C, from the same runs.** Catalog names: 96% of the added amplitude squared is in lines both windows select, and 101 of 105 gauges reach 80%. The four that don't add 2 to 15 lines each (Papeete, Toyama, Charlotte Amalie, St. John's). Free lines: 76%, and 72 of 107 gauges reach 80%. Passed for catalog names over all gauges together and failed at four of them; failed for free lines.
- **D. Failed with free lines, on each count.**
  - Small tide: Honolulu gets 4 catalog lines and 19 free ones and is 1.25 mm worse on the years after; Kwajalein gets 4 and 12 with no change. With catalog names alone both pass: 4 lines, no change.
  - Worse than the one-pass fit by more than 0.5 mm: 16 of 121 gauges with free lines, the largest Nantes (+12.1 mm), Le Pellerin (+7.5), La Coruña (+6.4) and Balboa (+4.2). With catalog names alone, 10 gauges, the largest the three on the Loire (Nantes +4.7, Le Pellerin +4.0, Cordemais +1.5).
  - Decoys: a free line was fitted on 200 of 8,712, 2.3%, against 2% allowed.
- **Time.** A window takes a median 27 seconds on one core and 714 at most. All 231 windows took 3.0 core-hours.

**M2 at Anchorage, checked in the lab.** The 79 fitted over 2002 to 2020 give M2 a phase of 105.01°, and over 2021 to 2025, 106.50°. By five-year fits it is 104.0° in 1995 to 1999 and 106.3° in 2020 to 2024.

What this shows about the method beyond Anchorage: the catalog's lines carry the gain, at 1 to 5 years and at 6 to 10, whether they are found peak by peak or fitted at once. The free lines help where the tide is as nonlinear as Anchorage's and fail every criterion set for them elsewhere. A Vancouver, Washington gauge, a NOAA record of Wilmington or Prudhoe Bay, and a gauge with a documented datum or clock change aren't in this run: the store copy the lab reads can't take new NOAA gauges, so Wilmington, Astoria and Prudhoe Bay are UHSLC's records.

## I. NOAA's names fitted here

NOAA's 120 names for Anchorage fitted by plain least squares in the lab, scored on 2021 to 2025. Tables: [results/station-agency-anchorage.md](results/station-agency-anchorage.md).

| Constants                                           | Years after | Diurnal | Semidiurnal |
| --------------------------------------------------- | ----------- | ------- | ----------- |
| NOAA's, as published                                | 179.3       | 63.2    | 122.3       |
| NOAA's names fitted over NOAA's years, 2012 to 2016 | 176.5       | 59.5    | 120.5       |
| NOAA's names fitted over 2002 to 2020               | 171.5       | 51.0    | 116.3       |
| The store's 79 over 2002 to 2020                    | 209.3       | 51.5    | 114.1       |
| Every catalog line over 2002 to 2020                | 131.1       |         |             |

- **Convention accounts for 2.8 mm of NOAA's 179.3,** the record's length and years for another 5.0. The list accounts for the rest: NOAA's 120 names fitted over the same 19 years as the catalog's lines leave 171.5 mm against 131.1.
- **Constants that differ.** Of NOAA's 112 constants of 5 mm or more, 21 are more than 5° or 5% from the fit over NOAA's own years. The largest are 4MSL12, half a cycle from the catalog's 6MSN12 at that speed (16 mm apart); M1, 28° (15 mm); Sa, Mm, Ssa and Mf, which NOAA takes from 20 years; and SIGMA1 and RP1, where NOAA's convention differs from the catalog's.
- **The diurnal band.** NOAA's published diurnal error of 63.2 mm becomes 51.0 with the same names fitted here over 19 years, the same as the 79's 51.5.

## H. Short records

At the 121 gauges, the last 1, 2 and 5 years of the 19-year window fitted alone and scored on the same five years after. Two ways of choosing lines: from the short window itself, with every catalog line under the naming rules and a ratio of 2, and from the lines the 19 years keep, fitting those the short window separates. Tables: [results/station-short.md](results/station-short.md). Differences are from the 79 chosen from the same short window, with the standard error over gauges.

| Window                 | Catalog, from the window | SE   | Worse by 0.5 | The 19 years' set | SE   | Worse by 0.5 | The set less the window's own | SE   |
| ---------------------- | ------------------------ | ---- | ------------ | ----------------- | ---- | ------------ | ----------------------------- | ---- |
| 1 year, 0.9 of a cycle | −5.72                    | 1.21 | 18           | −5.61             | 1.09 | 8            | +0.11                         | 0.23 |
| 1 year, a whole cycle  | −3.97                    | 0.92 | 20           | −3.75             | 0.80 | 9            | +0.23                         | 0.19 |
| 2 years                | −4.46                    | 0.93 | 14           | −4.26             | 0.83 | 3            | +0.20                         | 0.19 |
| 5 years                | −5.26                    | 1.03 | 5            | −5.39             | 1.05 | 4            | −0.13                         | 0.03 |

- **Choosing from the short window does as well as knowing the long record's set.** At 1 and 2 years the two differ by 0.1 to 0.2 mm, within a standard error. At 5 years the long record's set is better by 0.13 mm.
- **The long record's set harms fewer gauges at 1 and 2 years** (8 and 3 against 18 and 14). So what a short window gets wrong is which small lines it keeps at a ratio of 2, at gauges with little to gain. The [comparison](fit-comparison.md#the-rule-applied) has higher cuts doing the same job: at two years 7 of 69 added gauges are worse at a ratio of 12 and 10 at a ratio of 2.
- **A short record costs more than a short list.** Against the 19-year fit of the catalog, the same list fitted over 5 years is 1.3 mm worse on the years after, over 2 years 3.4 mm, and over 1 year 4.4 to 6.1 mm. The 79 are 6.5 to 10.1 mm worse.
- **One outlier.** Balboa over one year at 0.9 of a cycle is 26.2 mm worse than the 79, where a whole cycle is 2.9 mm worse.

## The Loire

Nantes, Le Pellerin and Cordemais are where the peak search does worse than the one-pass fit, by 4.7, 4.0 and 1.5 mm.

- **The loss is semidiurnal:** 4.0, 4.3 and 1.7 mm of it. The other species differ by under a millimeter.
- **The two fits differ there in two things.** The one-pass fit holds 57 to 77 more lines, which stood under the bar in the residual. And it names the line at L2's frequency 2MN2 and fits 2MK2 beside 2N2, where the peak search starts from the 79's names and adds NKM2 or 2MK2 only if a peak calls for it. The [naming rules](fit-rules.md) are worth 1 to 5 mm at gauges like these. These runs don't separate the two, and the same pattern shows at a smaller size on the North Sea (Husum, IJmuiden and Vlissingen, 0.8 to 0.9 mm).
- **No measure here flags them beforehand.** Their standard fit has 230 to 368 lines over the bar and the same error inside and outside the fitted years (ratio 1.00 to 1.01), which is what Philadelphia and Astoria show, where the two fits agree. The ratio does pick out Hamburg (1.26) and Bayonne (1.20), gauges whose tide changed between the fitted years and the years after.

## The candidate rules

What the results leave to choose between, with the gauges each harms. A gauge is harmed where its error on the years after is half a millimeter or more above the 79's. The lists are from the latest windows of the 121 gauges, at a ratio of 2.

- **Every catalog line the record separates, under the naming rules, in one pass.**
  - 19 years: −5.98 mm (SE 1.08). Harms Bayonne (+0.6).
  - 5 years: −5.26 (1.03). Harms Bayonne (+2.9), Puerto Montt (+0.8), Wellington (+0.6), Townsville (+0.5) and Callao (+0.5).
  - 2 years: −4.46 (0.93). Harms Bayonne (+3.1), Prince Rupert (+2.0), Zanzibar (+1.5), Port Louis (+1.5), Unalaska (+1.2), Townsville (+1.2), Balboa (+1.1), Wellington (+0.9), Callao (+0.9), Valparaiso (+0.7), Spring Bay (+0.7), Pointe des Galets (+0.7), La Coruña (+0.6) and Kwajalein (+0.5).
- **The cut, by length of record.** The cut doesn't move the mean. It moves how many lines are carried and how many small-tide gauges are harmed under five years, so a higher cut for shorter records is the candidate: the comparison has 12 as the tied arm of the fewest lines from two years up.
- **0.9 of a cycle of separation under two years.**
  - 1 year with the catalog: −5.72 mm (SE 1.21) against −3.97 at a whole cycle. Harms 18 gauges: Balboa (+26.2), Zanzibar (+2.7), Townsville (+2.4), Port Louis (+2.0), Valparaiso (+1.6), Wellington (+1.5), Kwajalein (+1.4 and +1.1 in its two records), Unalaska (+1.3), Callao (+1.3), Spring Bay (+1.1), Papeete (+1.0), La Coruña (+1.0), Cocos (+1.0), Pointe des Galets (+0.8), Rarotonga (+0.7), Sydney (+0.6) and Honolulu (+0.5).
  - 1 year with the 79 alone: −1.62 (0.46), better at 46 gauges and worse at one.
  - Half a year is measured in the comparison only: −12.8 and −21.0 mm on its two sets of gauges.
- **Not candidates:** lines beyond the catalog, the peak search in place of the one-pass fit, the yearly-phase filter, and a list chosen per gauge from the residual.

## Follow-ups

- **Nodal sidelines.** Whether a constituent's sidelines should be fitted as a pair, scaled by an empirical factor as Rijkswaterstaat's hatyan does, or fitted with a trend in the constituent, at about ten large-tide gauges, with the search's two-bin blind spot fixed first. This is a question about nodal corrections, not about the list.
- **Aliasing.** Hourly records can't tell a harmonic above 12 cycles a day from its fold. The 6-minute records would show which of Anchorage's lines above 90°/h are folds.
- **A synthetic tide** with a known set of lines would measure how many lines the bar adds that aren't there.
