# Short gaps in the tidal-band score

The Godin filter behind the [tidal-band RMS](../fits.md#scores) reads across gaps of up to 3 hours along a straight line, and scores only hours that have values. [`scripts/gap-check.ts`](../../scripts/gap-check.ts) writes this page from the store's good values on the hour, in each station's first epoch, and the constants the store publishes for it; the Fit column is the `version` of the fit they are from. The levels are predicted with @slackwater/engine@1.0.0-beta.17.

## Hours removed from a record

Runs of hours are removed from a year's record with 30 hours kept between them, and read across whatever their length and number. The score on the hours left is compared with the whole record's on the same hours, where the whole record's own gaps allow one. Each cell is the change in that RMS, in mm, and in brackets the RMS of the hour-by-hour difference. Runs of 3 hours with 30 between them are the densest gaps the filter reads across: it scores no hour whose 71 hold a stretch of 33 with more than 3 missing. Key West's and Grand Isle's 2005 hold hurricanes.

| Station | Year | Fit | RMS, mm | 1 h | 2 h | 3 h | 6 h | 12 h |
|---|---|---|---|---|---|---|---|---|
| `rws/hoekvanholland` Hoek van Holland | 2024 | `fe289cbf63873d2f` | 128.86 | +0.05 (1.31) | −0.10 (2.86) | +0.08 (4.71) | −0.10 (9.28) | −1.67 (17.83) |
| `coops/9455920` Anchorage | 2015 | `623c5d7f97f1e9c4` | 181.85 | −0.05 (4.60) | −0.23 (9.53) | −0.13 (11.65) | −0.46 (22.58) | +1.61 (38.45) |
| `coops/8410140` Eastport | 2015 | `c1a7791ca332f881` | 76.39 | −0.03 (0.62) | −0.02 (1.58) | −0.11 (2.46) | −0.51 (7.82) | −0.76 (14.89) |
| `coops/1612340` Honolulu | 2015 | `0bac74cf06cbbaa8` | 23.32 | −0.01 (0.32) | −0.03 (0.62) | −0.06 (1.05) | −0.17 (2.76) | +0.14 (4.89) |
| `coops/8724580` Key West | 2005 | `00876e2751412ce1` | 31.60 | −0.01 (0.34) | +0.01 (0.60) | −0.01 (0.78) | −0.09 (1.80) | −0.14 (3.36) |
| `coops/8761724` Grand Isle | 2005 | `efe0f5d3fe7370b7` | 33.91 | −0.02 (0.43) | +0.01 (0.78) | −0.07 (1.13) | −0.03 (2.32) | −0.32 (4.20) |

## A record's own gaps

Each year is scored reading across no gap and under the filter's limits. Without the reading across, a single missing hour takes the 70 hours around it out of the score. The last three columns are the calendar month whose returned hours have the largest RMS.

| Station | Year | Fit | Gaps of up to 3 hours | Hours scored, none read across | RMS, mm | Hours scored | RMS, mm | Hours returned | Their RMS, mm | Month | Hours returned in it | Their RMS, mm |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `coops/8724580` Key West | 2005 | `00876e2751412ce1` | 77 | 5030 | 23.34 | 7857 | 31.60 | 2827 | 42.51 | 2005-10 | 355 | 101.21 |
| `coops/8761724` Grand Isle | 2005 | `efe0f5d3fe7370b7` | 162 | 4387 | 30.23 | 7269 | 33.91 | 2882 | 38.84 | 2005-07 | 337 | 69.34 |
