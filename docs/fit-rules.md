# Names and cuts in a fit

Two things a fit decides before any list of constituents can be judged: which name a line is fitted under where two names share it or lie closer than the record separates, and how large a fitted line must be to be kept. Both are measured here on 56 gauges, on years the fits didn't read. The tables and the method are in [results/fit-rules.md](results/fit-rules.md), which `scripts/fit-rules.ts` writes; every figure on this page is from those tables. This page states what they show. It changes no fit and proposes no default.

Each rule is fitted over windows of 1, 2, 5 and 19 years cut from across a gauge's record since 1990, and each fit predicts the five years after its window. A difference is a rule's residual RMS less that of the fit as it stands, on the same years, averaged per gauge, in millimeters; negative is better. "Gaining" gauges are the 18 that the 59 compounds improve by 1 mm or more in the [residual spectra](residual-spectra.md), 16 of them with a 19-year window; the other 38 are "the rest", Mausund among them, which has no 19-year fit there to say. The fits are ordinary least squares with the engine's columns and the store's selection. The robust weights the store's fit adds afterwards are not in them.

## L2 and 2MN2

L2 and the compound 2MN2 have one frequency and different nodal corrections. L2's carries a term in the lunar perigee that puts a second line 0.0093°/h above it, a quarter its size. The fit names the line L2. [Parker (2007)](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf) warns that the wrong name leaves the constituent "doubled or halved in predictions for other years" (§2.3.2). Rijkswaterstaat's standard set for the North Sea holds 2MN2 and no L2 ([hatyan](https://github.com/Deltares/hatyan), `get_const_list_hatyan`), and the IHO's list splits the line into L2A and L2B, the second being the line above.

| Rule                                          | 19 years: gaining | rest  | 5 years | rest  | 2 years | rest  | 1 year | rest  |
| --------------------------------------------- | ----------------- | ----- | ------- | ----- | ------- | ----- | ------ | ----- |
| 2MN2 in L2's place                            | −1.77             | +0.07 | −1.22   | +0.04 | −1.85   | +0.07 | −2.37  | +0.07 |
| 2MN2 and the line above it (NKM2)             | −1.86             | −0.03 | −1.05   | +0.07 |         |       |        |       |
| L2 and 2MN2 both                              | −1.87             | −0.04 | −1.05   | +0.09 |         |       |        |       |
| Lines with no correction                      | −1.88             | −0.03 | −1.18   | +0.09 |         |       |        |       |
| L2 inferred from M2 and N2, 2MN2 for the rest | −1.51             | +0.01 | −1.01   | 0.00  | −1.50   | −0.01 | −1.96  | −0.03 |

- Every rule in the table helps the gaining gauges at every length, 14 of 16 by half a millimeter or more over 19 years, and none makes a gauge worse by that much over 19 years. A rule that also leaves out 3L2 helps 13 and makes two of the rest worse.
- Over 19 years the levels say which name a gauge has. Fitted together, San Diego is 11.7 mm of L2 and 1.4 mm of 2MN2, Narvik 24.3 and 1.5, Hamburg 11.0 and 159.8, Anchorage 43.5 and 186.2. The line above L2, fitted with no correction, is 0.26 of the main line at San Diego, which is what L2's correction gives, and 0.02 to 0.05 at Anchorage, Hamburg, Vlissingen, Eastport and Philadelphia.
- How much of a shallow gauge's line is astronomical is not settled by that split, because the compound NKM2 lies on the same line above. The score doesn't depend on it: the three 19-year rules that split the line are within 0.02 mm of each other.
- The inferred L2 is the weakest of the rules that help. A response linear in frequency between N2 and M2 gives Anchorage 124.9 mm of astronomical L2 and Hamburg 60.1 mm, where the 19-year split gives 43.5 and 11.0.
- Over 5 years the pair is not yet split well: fitting both costs two of the rest half a millimeter, and 2MN2 alone does best.

## 2N2 and 2MK2

A line stands in the levels at 27.886°/h, 0.0093°/h below 2N2, which the candidates don't have. A record of 4.42 years separates the two.

| Rule                                           | 19 years: gaining | rest  | 5 years | rest  | 2 years | rest  | 1 year | rest  |
| ---------------------------------------------- | ----------------- | ----- | ------- | ----- | ------- | ----- | ------ | ----- |
| 2MK2 beside 2N2                                | −2.78             | −0.10 | −2.19   | −0.07 |         |       |        |       |
| 2N2 inferred from M2 and N2, 2MK2 for the rest | −2.47             | +0.01 | −1.96   | +0.05 | −2.87   | +0.09 | −3.45  | +0.09 |
| 2MK2 in 2N2's place                            |                   |       |         |       | −0.27   | +2.79 | −0.56  | +3.02 |

- **The name.** The catalog has three names on that line: 2MK2, O2 and NLK2. Fitted with no correction beside lines a nodal cycle either side, the lower sideline is 0.24 of the main line at Anchorage, 0.29 at Hamburg, 0.28 at Vlissingen, 0.23 at Philadelphia and 0.35 at Eastport. 2MK2's correction gives 0.22, NLK2's 0.22 to 0.24 and O2's 0.38. Across a gauge's 5-year windows the line's phase scatters by a median 3.0° as 2MK2, 3.1° as NLK2, 5.3° as O2 and 10.1° with no correction. The scores can't tell the three names apart (within 0.06 mm). 2MK2 is the name of the fewest waves that the modulation fits.
- **Its size.** Over 19 years with both fitted, 2MK2 is larger than 2N2 at 12 of the 16 gaining gauges: 67.4 mm against 57.9 at Anchorage, 65.0 against 24.1 at Hamburg, 45.7 against 32.6 at Vlissingen. A fit of a year or two gives the sum of the two to 2N2, whose correction is M2's.
- **Short records.** Holding 2N2 at what M2 and N2 imply and fitting 2MK2 to the rest keeps most of the gain. It costs three of the rest a millimeter or more over one and two years (Unalaska 1.6, South Beach, San Diego), where the response isn't linear across the three lines and the inferred 2N2 is too large: 21.4 mm at San Diego against 16.2 fitted. Naming the whole line 2MK2 is worse at 26 of the 38.

## Both pairs

| Rule                          | 19 years: gaining | rest  | 5 years | rest  | 2 years | rest  | 1 year | rest  |
| ----------------------------- | ----------------- | ----- | ------- | ----- | ------- | ----- | ------ | ----- |
| 2MN2 with NKM2, 2N2 with 2MK2 | −4.68             | −0.14 | −3.26   | −0.01 |         |       |        |       |
| Both inferred                 | −3.99             | +0.02 | −2.99   | +0.05 | −4.41   | +0.08 | −5.48  | +0.06 |

Over 19 years the fitted rule takes 12.7 mm off Anchorage's residual of 209.3 mm, 8.6 off Hamburg's, 7.8 off Eastport's and 7.7 off Vlissingen's, and makes no gauge worse by half a millimeter. With the 59 compounds also fitted, and those with L2 as a parent swapped for the catalog's names without it, the mean is −5.56 mm and the largest 17.1.

For fits of one and two years the gain depends on the year predicted. Over the gaining gauges a one-year fit under the inferred rule gains 5.1 mm on the first year after its window, 10.4 on the second, 7.6 on the third and 1.6 on the fourth: the two lines of each pair move in and out of step every 4.4 years, and a short fit that gives both one correction is right only when the predicted year is at the same point of that cycle as the fitted one.

## Other names on one line

The catalog holds 51 groups of names with the same Doodson numbers and different corrections, and 41 pairs of lines 0.0093°/h apart. They are listed in the results.

- **Pairs 0.0093°/h apart** are separate lines to a record of 4.42 years or more. Beside 2N2 with 2MK2 and L2 with NKM2 they include N4 with 3MK4, 2NM6 with 4MK6, 2NMK7 with 4MK7 and 2NS2 with 3M(SK)2, which the residual spectra found in the levels. The candidates lack the lower line of each.
- **NO1 and M1.** M1 is equal or better at every length: the rest improve by a mean 0.08 to 0.12 mm, three of them by half a millimeter or more (up to 1.9), and none is worse. Fitting both over 19 years scores the same.
- **MO3 and 2MK3.** No difference either way, 0.2 mm at most at any gauge.
- **mu2 and 2MS2, eps2 and MNS2, tau1 and MP1, 2MK5 and 3MO5, SO3 and MP3, eta2 and KJ2.** A swap changes no gauge by half a millimeter.
- **Fitting both names** is safe only where their corrections differ enough for the record to tell them apart, and the condition number of the fit says which pairs those are. It is 52 for L2 with 2MN2 and 35 for NO1 with M1, which both help. It is 2,890 for mu2 with 2MS2 and for eps2 with MNS2, where fitting both makes three gauges worse by up to 2.7 mm and six by up to 4.8.
- **Compounds with L2 as a parent** take L2's correction, perigee term included. Swapping the eleven of the 59 that have a catalog name of the same speed without L2 improves the gaining gauges by a mean 0.38 mm over 19 years and changes nothing elsewhere.

## The cut

The fit drops a line whose ratio, its amplitude squared over the variance of its amplitude, is under 2. For a line with no signal in white noise that ratio exceeds 2 with probability e⁻¹, 37%. t_tide's cut of 2 is on another ratio and is 7.7 on this one.

- **The score hardly depends on the cut.** With no cut, or cuts of 2, 4, 7.7 and 12, the mean difference over all gauges is within 0.06 mm for windows of 2, 5 and 19 years, for the 79 and for the 138. Over one year with the 138, cuts of 7.7 and 12 are better by 0.15 and 0.19 mm.
- **Dropping the weakest line first** and fitting again, until none fails, gives the same score as dropping every failing line at once, to 0.01 mm. After the Rayleigh test the condition number of these fits has a median of 1.1 to 1.6 by length of window, and its largest is 77, in a one-year window, so few lines' ratios are lowered by a neighbor.
- **Lines with no tide in them.** Decoys were fitted with the candidates at frequencies where no tide is expected. With the 79, a ratio of 2 keeps 32 to 44% of them by length of window, 7.7 keeps 4 to 11%, and 12 keeps 2 to 6%. Decoys inside the rise around a main line, which only 19 and 5-year windows resolve, pass more often: 48 to 49% at 2, 14 to 16% at 7.7 and 8 to 10% at 12. With the 138 every rate is higher, up to 55% at 2 over one year. So the ratio's noise estimate runs low, most of all beside the main lines, and the only cut here that keeps under 2% of null lines is 12 over two years, at 1.5%.
- **What a kept null line costs.** Its amplitude has a standard error of 0.2 mm over 19 years and 0.6 mm over one, which is why the score doesn't move.

## The separation a year gives

Not looked for, and found in the cut experiment: over a window of one calendar year, asking for half a cycle of separation and not a whole one improves the score by a mean 1.44 mm, at 45 of 56 gauges by half a millimeter or more and at none for the worse. A year of 365 days is a few hours short of a cycle between lines a cycle a year apart, so the whole-cycle test leaves out M2's annual neighbors MA2 and MB2 and, by their comparisons, T2, R2, pi1, psi1 and S1. Over 5 years the same relaxation is worse at 15 gauges by up to 7.5 mm, where it lets 3L2 in beside L2 at a condition number of only 4 to 6. The condition number therefore doesn't flag every harmful pair, and the separation asked for is a choice to measure by length of record.

## Which years a short fit reads

Over a gauge's windows of one length, the RMS on the first year after each window has a median standard deviation of 3.5 mm for 5-year windows and 4.0 to 4.1 mm for 1 and 2-year windows, and the largest is a median 1.20 to 1.33 times the smallest. That spread is the same under the naming rules as without them, so it is mostly the predicted year's weather and not the fit. The part that is the fit's is the 4.4-year swing above, which the naming rules remove from the gaining gauges.

## Not established

- **Robust weights.** These fits have none. [Choosing a fit's constituents](fit-comparison.md#robust-weights) measures what they change at twelve gauges over 19 years, and nothing here was refitted with them.
- **How much of a shallow gauge's L2 is astronomical.** The 19-year split, the inferred value and the equilibrium ratio disagree by a factor of three to five, and NKM2 shares the line the split rests on.
- **A rule for short records that costs no gauge.** The inferred 2N2 costs three open-coast gauges a millimeter or more. A response fitted through more than two lines, or the inference applied only where a gauge shows shallow-water lines, was not tried.
- **2MK2's phase against its parents'.** The name rests on the nodal sideline and on steadiness across windows, at five gauges and 24.
- **The cut's false positives beside real lines.** Decoys stand 5 and 8 nodal cycles from a main line or whole cycles a year from one. Some may hold real energy, such as harmonics of a seasonal modulation, which would raise the rates.
- **Other gauges.** 56 gauges, 18 of them gaining, on four coasts. The classes come from the residual spectra of the same gauges.
- **Records before 1990.** Windows of half a year are in [choosing a fit's constituents](fit-comparison.md).
