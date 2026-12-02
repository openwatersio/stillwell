# The test of which values a fit reads

What a harmonic fit should read from a record sampled more often than hourly, how each way of reading it is measured, and what a way has to show to be chosen. It was written before any of its fits ran. [`scripts/fit-sampling.ts`](../scripts/fit-sampling.ts) runs it into [its results](results/fit-sampling.md), and [`scripts/stamp-count.ts`](../scripts/stamp-count.ts) counts what each way can read of the store.

## Why

A fit of hourly values is agency practice: NOAA's hourly heights are "every tenth 6-minute interval value" ([Computational Techniques for Tidal Datums Handbook](https://tidesandcurrents.noaa.gov/publications/Computational_Techniques_for_Tidal_Datums_handbook.pdf), §2.6), and Rijkswaterstaat's analyses read 10-minute values thinned to hourly. Other practice differs. The IOC's manuals, Pugh (1987, Appendix 1) and the Canadian Tidal Manual (§3.6) low-pass a record before taking hourly values, and UTide, TASK-2000 and hatyan can fit a record at its own interval. No published study fits one real record each way and compares the constants or the predictions made from them, so the choice is measured here.

## The ways

Each reads a station's final values, after flags and datum epochs are applied, and treats a value as the level at its stamp.

| Name      | Reads                                                                                                                                                                               |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hour`    | Values stamped on a UTC hour.                                                                                                                                                       |
| `nearest` | For each UTC hour, the value nearest it within 30 minutes, at its own time.                                                                                                         |
| `pugh`    | Hourly values of the record through Pugh's filter, which passes periods over 2 hours: his weights for 5-minute values, read along a line between them at the record's own interval. |
| `butter`  | Hourly values of the record through a zero-phase Butterworth low-pass of order 6 with a 2-hour cutoff.                                                                              |
| `godin`   | Hourly values of the record through Godin's three running means for its interval, the last of an hour and one step.                                                                 |
| `mean60`  | The mean of the values within 30 minutes of each hour.                                                                                                                              |
| `pick30`  | For each UTC half hour, the value nearest it within 15 minutes, at its own time.                                                                                                    |
| `mean30`  | The mean of the values within 15 minutes of each half hour, stamped at the mean of their times.                                                                                     |
| `native`  | Every value, for a record of 5-minute values or coarser; 5-minute means of a finer one.                                                                                             |

A filtered or averaged way is also scored with each constant's amplitude divided by the filter's response at its speed, named with `+c`, as Foreman's programs, t_tide and UTide correct for a filter. A constant whose response is under 0.2 is left out of the corrected set. A filter reads across gaps of up to an hour along a straight line, and gives no value where its window holds a longer one.

## The gauges

Gauges with a held-out year that has nine tenths of its hours and five years of final values before it, chosen before any fit for what they hold: the 20 CO-OPS gauges of the [fit calibration](results/fit-calibration.md), whose 6-minute values NOAA analyzed itself; CO-OPS gauges in harbors with a seiche; 1-minute gauges of the WSV, LINZ and REFMAR; 10-minute gauges of Rijkswaterstaat, Kartverket and ISPRA; 15-minute gauges of BODC; and gauges with a tide under 10 cm. The script lists them.

Every way is fitted to the five years before the held-out year. The ways still standing are then fitted to 19 years at the CO-OPS gauges, which is the length the store fits.

## The scores

All on the held-out year, which no fit read.

- **Full-rate RMS.** Observed minus predicted at every final value of the year, at the record's own interval, less the part slower than a day (the Godin filter of the [fit's score](fits.md#scores), from the hourly means of the residual). Two ways are compared by the difference of their residual variances and its standard error from 30-day blocks.
- **Hourly RMS.** The fit's stored score, on values stamped on the hour, for comparison with it.
- **High and low waters.** Turns of the observed and the predicted record, both at the record's interval through the same 2-hour low-pass and the same picker: the mean and RMS of the time and height differences.
- **Agency constants.** At the CO-OPS gauges, the vector difference of each constant from NOAA's.
- **The fold.** The RMS of the observed record above twelve cycles a day; the lines `native` keeps above twelve cycles a day; and the vector difference of each constant from `native`'s, by species.
- **Cost.** The values fitted, the hours of the record each way can use, the seconds a fit takes and the memory it peaks at.

## The rule

Written before the fits ran.

1. **One rule for every record.** A way is chosen for all stations. A way that reads nothing from a record stamped off the hour, or that needs a decision per station, isn't chosen.
2. **Accuracy first.** Way X is better than way Y where the full-rate RMS, as a mean over the gauges, is lower by 0.5 mm or more and by twice its standard error across gauges; or where it is lower by 2 mm or more at a tenth of the gauges or more and higher by 1 mm or more at none. The same holds with turn times in place of the RMS, at 1 minute of RMS in place of 2 mm.
3. **A filter has to earn its losses.** A way that drops fitted lines, or reads under 98% of the hours `nearest` reads, is chosen only where it is better than `nearest` by rule 2.
4. **A finer rate has to earn its cost.** A way that fits more than one value an hour is chosen only where it is better than the best hourly way by rule 2.
5. **Otherwise the least change.** Among ways none of which is better than another by rule 2, the one chosen is the one that changes the fewest stored fits, then the one that costs least.
6. **Against NOAA.** A way whose constants are further from NOAA's than `hour`'s by 1 mm or more, as an RMS of vector differences over a gauge's constants, at a quarter of the CO-OPS gauges or more, isn't chosen without an explanation of the difference.

Whatever is chosen, the results say what `hour` loses: the stations and years it reads nothing from, and the hours it loses to a missing value on the hour.
