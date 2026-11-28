# Choosing a fit's constituents

Which constituents a fit starts from and which it keeps, compared on years the fits didn't read. The criterion is the one in [constituent selection](plans/constituent-selection.md#criterion): a constituent belongs in a fit if it makes predictions of other years more accurate, whatever list it came from. The tables are in [results/fit-comparison.md](results/fit-comparison.md), which `scripts/fit-rules.ts` writes, and every figure here is from them. This page states what they show, and proposes no default.

Twelve ways of choosing are fitted at 56 gauges over windows of half a year, 1, 2, 5 and 19 years, cut from across each record since 1990: 1,043 half-year windows, 791 of a year, 764 of two, 465 of five and 144 of nineteen. Each fit predicts the five years after its window. A difference is an arm's residual RMS less that of the 79 candidates as the fit has them, on the same years, averaged per gauge, in millimeters; negative is better. "Gaining" gauges are the 18 the 59 compounds improve by 1 mm or more in the [residual spectra](residual-spectra.md); the other 38 are "the rest". The fits and scores are those of [names and cuts in a fit](fit-rules.md).

## What each list scores

Mean difference over the gaining gauges, with the rest in brackets.

| Arm                                      | Half a year | 1 year       | 2 years      | 5 years      | 19 years     |
| ---------------------------------------- | ----------- | ------------ | ------------ | ------------ | ------------ |
| The 79 under the naming rules            | −4.7 (−1.2) | −5.5 (−0.1)  | −4.5 (0.0)   | −3.3 (−0.1)  | −3.8 (−0.2)  |
| The 79 and NOAA's 59 compounds           | −4.1 (+0.3) | −9.6 (0.0)   | −10.4 (−0.2) | −11.4 (−0.3) | −10.6 (−0.3) |
| The same under the naming rules          | −9.4 (−1.0) | −16.0 (−0.1) | −15.7 (−0.2) | −15.3 (−0.3) | −15.1 (−0.5) |
| Every catalog line the window separates  | −7.8 (+0.6) | −17.2 (−0.2) | −17.3 (−0.3) | −18.1 (−0.5) | −18.4 (−0.7) |
| The same without lines of unsteady phase |             |              |              | −17.1 (−0.4) | −16.8 (−0.6) |
| The residual's spectrum chooses the list |             |              | −17.3 (−0.1) | −18.0 (−0.1) | −18.1 (−0.2) |

- **The longest list predicts best from a year of data upward.** Every line of the engine's catalog that the window separates, 382 names of which a 19-year window keeps a median 206 at a ratio of 7.7, beats every shorter list at every length from one year. Over 19 years it is better than the 79 at all 52 gauges with a window and worse at none: by 75.8 mm at Anchorage, whose residual is 200.2 mm, 35.9 at Hamburg, 26.8 at Vlissingen, and by 0.1 to 3.1 mm at the rest, 20 of which improve by half a millimeter or more.
- **It costs the open coast nothing down to a year.** Over one year the rest change by a mean −0.15 mm, with 7 better and 3 worse by half a millimeter or more (1.5 mm at most). The 59 compounds alone, the list an agency derived for one estuary, give up 3 to 8 mm of the long list's gain at the gaining gauges at every length.
- **The names matter beside the list.** The naming rules add 4 to 6 mm to the 59's gain at the gaining gauges at every length.
- **Half a year is different.** There the long list is worse than the 79 at 12 of the rest by half a millimeter or more, by up to 14.3 mm. See the separation below.
- **By band.** Over 19 years the long list takes 5.2 mm off the semidiurnal residual and 7.7 mm off the third-diurnal and higher, over all gauges, and 3.6 mm off the height error and 1.2 minutes off the time error of high and low waters.

## The cut, steadiness and the trigger

- **The cut doesn't matter to the score.** With every catalog line, no cut and cuts of 2, 7.7 and 12 are within 0.5 mm of each other at the gaining gauges and 0.3 mm at the rest for every length from one year. The cut sets how many lines a fit carries: over 19 years a median 319 with none, 260 at 2, 206 at 7.7 and 185 at 12.
- **Decoys.** Fitted beside every catalog line, decoys at frequencies with no tide expected pass a ratio of 2 in 44 to 60% of cases by length, 7.7 in 8 to 17% and 12 in 3 to 10%. A list of 200 lines kept at 7.7 would then hold some 15 to 30 with nothing in them, each a fraction of a millimeter.
- **Year-to-year phase as the test.** Dropping lines whose yearly phases scatter by more than 45°, the test [Rijkswaterstaat (1984)](https://open.rijkswaterstaat.nl/publish/pages/83835/760086.pdf) used and [Parker (2007)](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf) prefers, makes predictions worse: by 1.6 mm at the gaining gauges over 19 years and 1.0 over 5, and by 0.2 mm at the rest over 19. It keeps 53% of the decoys that pass 7.7 over 19 years and 66% over 5, so it does not tell noise from tide either. A line can't be judged this way unless a single year separates it, which leaves out the lines a long record adds.
- **The residual's spectrum as a trigger.** The residual spectra's measure, read from the window's last year, picks the gaining gauges almost without error: 36 of 36 windows over 19 years with 1 of 106 at the rest, and 222 of 223 over 2 years with 27 of 535. But the long list is also better at the rest (−0.7 mm over 19 years against −0.2 for the short one), so choosing per gauge gives up accuracy at the gauges it spares and saves only their lines.
- **What the residual still holds.** Over the three years after a 19-year window, the gaining gauges' residual has a median 36.1 mm of line energy in the third-diurnal and higher species and 50 lines beside no fitted constituent under the 79, 14.3 mm and 25 under the 138, and 7.7 mm and 8 under the catalog. The rest go from 15 lines to 1. The catalog is not the end of the lines at the gaining gauges.

## The separation a window gives

The Rayleigh test asks that two lines differ by a whole cycle over the window. Asking for 0.9 of a cycle changes nothing from two years up and a great deal below.

| Arm                                | Half a year: gaining | rest  | 1 year: gaining | rest |
| ---------------------------------- | -------------------- | ----- | --------------- | ---- |
| The 79, 0.9 of a cycle             | −9.8                 | −9.8  | −2.4            | −1.2 |
| Every catalog line, a whole cycle  | −7.8                 | +0.6  | −17.2           | −0.2 |
| Every catalog line, 0.9 of a cycle | −17.3                | −10.6 | −20.1           | −1.4 |

A half year of the calendar is 181 to 184 days and the lines half a year apart, K1 with P1 and S2 with K2 among them, need 182.6. A calendar year of 365 days is a few hours short of separating lines a year apart. At 0.9 of a cycle the 79 improve at 32 of the 38 open-coast gauges over half a year, by a mean 9.8 mm, and at 29 of them over one year, and every catalog line improves the gaining gauges by 17.3 mm over half a year with two of the rest worse. Under a whole cycle the long list over half a year is worse at 12 of the rest. What the separation factor should be below a year, and whether it holds for records that aren't calendar halves, is not settled here: one factor was tried, and [names and cuts](fit-rules.md#the-separation-a-year-gives) shows half a cycle doing harm over 5 years.

## Which years a short fit reads

- **The score depends on the predicted year more than on the fitted one.** Over a gauge's windows of one length, the RMS on the first year after each window has a median standard deviation of 3.4 to 5.0 mm, and it is the same to 0.1 mm under every arm from a year up. Weather sets it, and no list removes it.
- **The kept set depends on the window a great deal when the record is short.** Of the lines any of a gauge's windows kept, every window kept a median 84% over 19 years, 45% over 5, 31% over 2 and 25% over 1, with every catalog line at a ratio of 7.7. For the 79 under the naming rules the shares are 95%, 74%, 60% and 56%. So two fits of different years of one gauge hold different small lines, and their scores are the same.
- **A short window can miss a constituent in two ways.** It can't separate a line from a neighbor: a fit of one or two years gives 2N2 and 2MK2 one name, and its error on later years swings from 1 to 10 mm over 4.4 years at the gaining gauges, which the naming rules remove. Or the line is under the cut in that window's noise, which the scores show costs nothing measurable.
- **Under the naming rules** a one-year fit of the 79 gains 5.1 mm on the first year after it, 10.4 on the second, 7.6 on the third and 1.7 on the fourth. Under every catalog line the gain is 14.5 to 20.4 mm in every one of the five years.

## Robust weights

The fits above are ordinary least squares. The store's fit chooses its lines in such a fit and then fits them again with robust weights. For twelve gauges, the lines two arms keep over the latest 19-year window were fitted again by the engine with robust weights; the results table has each gauge.

## What 56 gauges settle

- That the 79 leave out lines every large-tide gauge here has, that the two naming rules matter, and that a list as long as the catalog does no measurable harm to an open-coast gauge with a year or more of hourly data.
- That neither the ratio's cut nor year-to-year phase improves predictions once the Rayleigh test has been applied, and that both let noise through at rates far above their nominal ones.
- That a per-gauge trigger works and isn't needed for accuracy.

## What they don't

- **Other kinds of gauge.** The 18 gaining gauges are on the North Sea, the Gulf of Maine, Cook Inlet and the Delaware, with one tidal river (Hamburg). There is no gauge from the southern hemisphere, the Mediterranean or the Baltic, none with a mainly diurnal tide beyond the Gulf of Mexico's, none with ice, and none on a river above the estuary, where the tide isn't stationary and more lines may fit weather.
- **Short and broken records.** Every window here has two thirds of its hours and lies in a record of 15 years or more. Records of months with gaps, and the separation factor for them, are untested.
- **The ends of the catalog.** At Anchorage a 19-year fit keeps 288 lines at a ratio of 7.7, more than the 255 the TCD format holds, and eight lines a gauge still stand in the residual. Whether lines beyond the catalog's 382 names repay fitting, and how many, needs lines built from parents and scored the same way.
- **The cost to constants.** A long list changes the constants of the main lines slightly. What that does to datums from constants, or to comparison with agencies' constants, is not measured.
- **Finer sampling.** The levels are hourly, so nothing above 12 cycles a day is seen.

## A wider run

One gauge takes about three minutes on one core: a minute to accumulate its normal equations and two for the three experiments. The basis is built once in under a minute. Several hundred gauges with 36 years each need about 13 MB of year files a gauge from the store and 250 MB a gauge of scratch space that can be dropped as each finishes. On four workers, 400 gauges take about five hours. What it would add is classes: enough gauges of each kind above to say where, if anywhere, the long list costs accuracy, and a false-positive rate by class.
