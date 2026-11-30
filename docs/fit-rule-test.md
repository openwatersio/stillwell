# The test of the fit's candidate rule

The fit starts from every constituent of the engine's catalog that a record separates and keeps those with a signal-to-noise ratio of 12 or more ([fits](fits.md)). This is the test that rule passes before any stored fit is made under it. The criteria below were committed before the test's results were read. The results are in [results/fit-rule-test.md](results/fit-rule-test.md), which `scripts/fit-rule-test.ts` writes.

## What is run

The store's own fit code, `fitSamples`, on the hourly final levels of 121 gauges: 52 of NOAA's, Kartverket's, Rijkswaterstaat's and the German Bight's, and 69 of the University of Hawaii Sea Level Center's, REFMAR's and SMHI's. At each gauge the 19 years before its last five years of final values are fitted, and the last 5, 2 and 1 years of those 19 alone. Each record is fitted twice: by the rule, and from the 79 candidates at a ratio of 2. Every fit is scored on the five years after, which no fit reads: the RMS of the tidal-band residual, in millimeters. A year after with under two thirds of its hours isn't scored, and the results say how many gauges are scored on fewer than five. A gauge's gain is the rule's error less the 79's.

## Criteria

1. **The gain is the one measured beforehand.** The mean gain over the gauges is within one standard error of the figure the same lists gave by ordinary least squares on the same records, at each length. Those figures, with their standard errors over gauges:

   | Record   | Mean gain | SE   |
   | -------- | --------- | ---- |
   | 19 years | −5.92     | 1.08 |
   | 5 years  | −5.27     | 1.04 |
   | 2 years  | −4.53     | 0.93 |
   | 1 year   | −4.27     | 0.93 |

2. **Harm is no wider than measured beforehand.** The gauges the rule leaves worse than the 79 by half a millimeter or more are listed by name at each length. Beforehand they numbered none at 19 years, 4 at 5 years, 10 at 2 years and 16 at 1 year. The test fails at a length where they number more than half as many again (more than 1 at 19 years, 6 at 5, 15 at 2 and 24 at 1), or where any gauge is worse by 10 mm or more.

3. **Against agencies' constants.** Where the store's reference records hold an agency's published constants for a gauge of Rijkswaterstaat or REFMAR, the 19-year fit by the rule is scored beside them on the same five years. The test fails if the rule's error is above the agency's by half a millimeter or more at any such gauge, and the constituents the agency has that the fit doesn't are then listed. Where no such record exists, that is stated.

The fits of the store start with criteria 1 and 2 passed and criterion 3 not run. The store's reference records hold no constants of Rijkswaterstaat or SHOM, so criterion 3 has no gauge to score, and the rule is untested against those agencies' constants. The comparison is run once the store holds them.

## A further check

The results also score NOAA's published constants at its 20 gauges on the same five years as the 19-year fits, and say where the rule's error is above NOAA's by half a millimeter or more. The check isn't one of the criteria, and the results give its outcome beside the verdict.
