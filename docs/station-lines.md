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
