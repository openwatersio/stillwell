# Fault-scan benchmark

This measures candidate rules for a routine scan of the store for sensor faults that its QC passes as good, using the store's own errata as ground truth. It answers four questions: what each rule finds of the faults the errata record, how much it flags where no erratum is, what it finds across whole sources, and what a Monthly scan would cost. It builds on [evaluation.md](evaluation.md), whose recommendations 5 to 9 it tests, and its rule numbers follow those recommendations. The measurements were taken on 2 December 2026 against the public store and `main` at 0c8985ba, with the scripts in [scripts/](scripts/).

## Summary

- The errata hold 141 `flagged` entries the benchmark could read. Of the 309 erratum-station pairs read (each erratum's own records and the copies it lists), 195 are sensor faults of the five classes a scan can see: plateau, offset, step, attenuation and spike. QC already flags 79% of the plateau values the source passes, and under 10% of every other class.
- No single rule finds more than about half of those 195. A review set of six rules (datum jumps at 0.5 m, month level against history at 0.5 m, level across a gap at 0.5 m, per-station limits at 1 m, long abrupt residual offsets at 1 m and daily range under half the tide's) finds 97 (50%): every one of 12 zero steps, 40 of 57 offset blocks, 17 of 41 plateaus, 9 of 19 spikes, 13 of 27 datum shifts, 5 of 16 attenuations and 1 of 23 offsets under 0.3 m. On 128 tidal control station-years, storm years included, it has a finding in 16 (13%), 2.3 runs per station-year; on 58 river and still-water station-years, in 21 (36%).
- Offsets under 0.3 m are found only by comparing records. Two records of one gauge (a source and a copy) hold their difference to the millimeter, and a step in that difference found every step the overlapping pairs carry, down to 7.9 cm, and none where none is. Neighbors that are other gauges vary by too much: a day off its neighbor by 0.1 m flags 48% of tidal control years.
- Only per-station limits at 2 m beyond the history's 0.1st and 99.9th percentiles flagged nothing but faults on tidal records: one tidal control station-year, which is a fault, no storm window, and only faults in the yield run. Every other rule flags real water somewhere in the controls, mostly storm surges, river floods and barrier gauges, so it writes findings for review rather than flags.
- A scan of three sources (Marine Institute 2022 to 2026, REFMAR 2024, UHSLC 2023; 470 station-years) with the review set gave 48 episodes at 26 stations. Of the 20 largest, 4 are faults with no erratum, 2 more are likely faults, 6 are real river water, 4 sit at the edge of an existing erratum's span, and 4 are unchecked. The controls held two more faults with no erratum.
- A Monthly scan of the current year's 17,180 files would take about 3 to 7 CPU hours at the measured rates, dominated by one harmonic fit per tidal station-year; a first pass over all 460,327 year files, about 100 to 190 CPU hours.

## Ground truth

Every `flagged` erratum on `main` with stations and a span was read from the registry ([scripts/errata-dump.ts](scripts/errata-dump.ts)) and classed by what its `error` describes ([scripts/fault-scan-truth.tsv](scripts/fault-scan-truth.tsv)):

- **plateau**: a held, stuck, fill or out-of-range value, such as Scott Base's held readings or Wangerooge West's −2.40 m.
- **offset**: a block of days to months off the station's zero, such as Kilrush Lough or Boston Light; **offset-small** where it is under 0.3 m, such as Suva's 7.9 cm.
- **datum**: a zero that differs before or after a day, open at one end.
- **step**: a zero step with no erratum, found by other sessions (below).
- **attenuation**: a lost, shrunken or floored tide, such as West Bay Harbour's floor or Petten's foreshore gauges.
- **spike**: single values or erratic scatter, such as Holyhead.
- **clock** and **other**: wrong stamps, and series that aren't the gauge's own water (a marsh well, another station's values). These are scored but left out of the totals, since none of the rules is meant for them.

Twenty more faults the store holds with no erratum on `main` were added from the sessions working them, as cases of their own: the Petten meetraai 16 plateau of 9 to 19 March 2002 (7.09 to 7.14 m held as good), meetraai 17 above 4 m in April 2009, IHNC Lock's repeated readings from November 2020, Nieuwegein doorslag's flow values from April 2021 to 2024, two Petten offsets, Fishing Rock's 2023 swings and its −4.73 m of 23 October 2021, and twelve zero steps (CDEC LIB, USGS 11455315 and 08075500, JODC 7319 and GS18, LINZ RFRT and CPIT, CO-OPS 8721147, USGS 02176603, UHSLC 299), five of them across long gaps. A step's span is 60 days either side of it, since either side may be the wrong one.

| Class        | Erratum-station pairs | Values the source passes | Of those, QC passes |
| ------------ | --------------------: | -----------------------: | ------------------: |
| plateau      |                    41 |                  374,507 |              78,914 |
| offset       |                    57 |                2,668,894 |           2,439,583 |
| offset-small |                    23 |                  418,212 |             418,176 |
| datum        |                    27 |                5,320,508 |           4,861,415 |
| step         |                    12 |                  512,530 |             511,940 |
| attenuation  |                    16 |                  191,513 |             188,284 |
| spike        |                    19 |                  412,837 |             392,383 |
| clock        |                    91 |                  591,571 |             586,334 |
| other        |                    23 |                  660,689 |             656,356 |

Each pair is read over the years its span touches, at most four spread over a long span. `cco-repeated-hour` has no span to read.

## Method

- **Data.** 2,215 year files copied from the public store: each erratum station's span years, two years outside any erratum as history, the years either side of each step, up to two neighbors within 150 km for each judged station-year (never a `same_as` copy of the station or of each other), and the controls ([scripts/fault-scan-plan.py](scripts/fault-scan-plan.py)).
- **Starting flags.** Each series starts over from its source's flags with `fromSource` and no errata spans, so the errata's own flags don't count, and production QC (`qc` with `qcFor`'s options, the residual-jump rule included) runs on it. A fault value counts only where the source passes it (flag under 3) and QC passes it too. Every rule then runs only on values QC passes, as a scan after QC would. Other years and history keep the source's usable values within the limit rule's 20 m of the judged year's median, so a placeholder such as the Marine Institute's −32.76 m stays out ([scripts/fault-scan.ts](scripts/fault-scan.ts)).
- **Detection.** A rule detects an erratum-station pair when it flags at least 10% of the values QC passes in the span, summed over the pair's station-years. Errata spans are whole UTC days, so a pair's values include good ones around the fault, and 10% is the bar a short fault in a long span can still clear.
- **False positives.** Findings on control station-years with no erratum span: the 127 tidal station-years `jumps.ts` was validated on and the evaluation's other three storm years (128 after removing erratum years), 33 river, 6 river-flow and 19 still-water station-years drawn at random (USGS, PEGELONLINE, USACE, RWS, CO-OPS Great Lakes, CRMS lakes), six LINZ 1-minute stations in 2022, the year of the Hunga Tonga tsunami, four 1-minute PEGELONLINE tidal station-years and four Adriatic ISPRA station-years for seiches. The storm windows are the evaluation's twelve. Six river gauges with the low-water envelope intact (IHNC Lock, New Orleans, Six Mile Lake, USGS 02323502 and 08116850, DWR A02100) are the "river flow" group. Some control findings are faults themselves (below), so these counts are upper bounds.
- **Harmonic fit.** One per tidal station-year: the standard set less its long-period terms (so a month-long offset isn't fitted as Sa), on hourly means of values QC passes, refitted once without hours more than five times the residual spread off the first fit.

### Rules

| Rule                      | What it flags                                                                                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R5 jump-and-return        | The store's residual-jump rule, already in `qc`; measured alone against QC without it.                                                                                                                                                                |
| R6a daily range           | A UTC day whose observed range is under k times the predicted, at tides of 0.3 m or more (recommendation 6 as prototyped).                                                                                                                            |
| R6b daily gain            | A day whose gain, 1 + the slope of residual on predicted tide, is under g or over 2 − g: a lost, shrunken or floored tide.                                                                                                                            |
| R7a datum jumps           | GESLA's `datumJumps` on daily means of this and the station's other years read, with threshold J, on every record, not only coastal ones (recommendation 7).                                                                                          |
| R7b neighbor days         | A day whose median difference from each neighbor is more than T off that difference's ±30-day running median, with every neighbor that has the day.                                                                                                   |
| R7c neighbor steps        | Cross-check's `steps` (30-day windows, 0.08 m, three times the spread) on the same daily differences.                                                                                                                                                 |
| R8 tolerant flatline      | Runs within ±2 mm or ±1 cm of their first value lasting 1, 3 or 6 hours, at tidal stations. ±2 mm for 6 hours is what `qcFor` already runs.                                                                                                           |
| R9 per-station limits     | Beyond the history's 0.1st or 99.9th percentile by M (recommendation 9). The history here is two years; the recommendation's is ten.                                                                                                                  |
| R10 long residual offset  | Hourly residual off a baseline (a running median over ±15 or ±45 days, or the year's median) by more than T for 12 hours or more, with gaps up to 6 hours; "abrupt" also needs an edge where the residual steps by T/2 within an hour or meets a gap. |
| R11 erratic               | A 6-hour window whose spread of residual steps is k times the year's typical and over 0.1 m.                                                                                                                                                          |
| R12 clock                 | A 15-day window timed against the year's fit (cross-check's `timing`) more than L minutes off the year's median lag, both bands agreeing.                                                                                                             |
| R13 level across a gap    | At each break of more than two days in the daily medians, the 30 days after against the 30 before; a move of more than T flags the 60 days after.                                                                                                     |
| R14 month against history | A month whose median level is outside the range of the history's monthly medians by more than T: the fit window's mean against the observed.                                                                                                          |

## Results

### Recall against false-positive load

Fault columns: pairs detected of those with values QC passes. Offset includes offset-small and datum. Recall: all five fault classes. Tidal: share of the 128 tidal control station-years with a finding, and runs per station-year. Still: share of the 58 river, river-flow and still-water station-years. Storms: of the 12 storm windows, those with a run. Tsunami: LINZ stations with a run from 15 to 17 January 2022. R10 with a running baseline did worse than with the year's baseline at every threshold and is left out; [scripts/fault-scan-report.py](scripts/fault-scan-report.py) prints every variant.

| Rule                           | Plateau | Offset |  Step | Attenuation | Spike | Recall | Tidal | Runs per tidal year | Still | Storms | Tsunami |
| ------------------------------ | ------: | -----: | ----: | ----------: | ----: | -----: | ----: | ------------------: | ----: | -----: | ------: |
| R5 jump-and-return             |    1/41 |  3/107 |  0/12 |        0/16 |  0/19 |     2% |    0% |                 0.0 |    0% |      0 |       0 |
| R6a range < 0.3                |    0/41 | 11/107 |  0/12 |        1/16 |  3/19 |     8% |    2% |                 0.0 |    0% |      0 |       0 |
| R6a range < 0.5                |    0/41 | 14/107 |  0/12 |        1/16 |  3/19 |     9% |    2% |                 0.0 |    0% |      0 |       0 |
| R6a range < 0.7                |    0/41 | 16/107 |  0/12 |        1/16 |  3/19 |    10% |    9% |                 0.1 |    0% |      0 |       0 |
| R6b gain < 0.5                 |    6/41 | 19/107 |  0/12 |        2/16 |  5/19 |    16% |   12% |                 0.2 |    0% |      0 |       0 |
| R6b gain < 0.7                 |    6/41 | 25/107 |  0/12 |        6/16 |  5/19 |    22% |   29% |                 0.8 |    0% |      0 |       0 |
| R6b gain < 0.8                 |    7/41 | 27/107 |  0/12 |        9/16 |  5/19 |    25% |   44% |                 2.4 |    0% |      2 |       0 |
| R7a datum jumps 0.25 m         |   21/41 | 54/107 | 10/12 |        5/16 | 11/19 |    52% |   22% |                 1.3 |   50% |      1 |       1 |
| R7a datum jumps 0.5 m          |   14/41 | 37/107 |  9/12 |        2/16 |  7/19 |    35% |    4% |                 1.0 |   29% |      1 |       1 |
| R7a datum jumps 0.75 m         |   14/41 | 29/107 |  7/12 |        1/16 |  7/19 |    30% |    3% |                 0.9 |   19% |      1 |       0 |
| R7b neighbor day 0.1 m         |   19/41 | 43/107 |  1/12 |        5/16 |  9/19 |    39% |   48% |                 7.4 |   69% |      5 |       2 |
| R7b neighbor day 0.2 m         |   14/41 | 37/107 |  0/12 |        4/16 |  9/19 |    33% |   29% |                 2.8 |   59% |      3 |       0 |
| R7b neighbor day 0.3 m         |    7/41 | 32/107 |  0/12 |        3/16 |  7/19 |    25% |   23% |                 1.3 |   47% |      2 |       0 |
| R7b neighbor day 0.5 m         |    5/41 | 27/107 |  0/12 |        0/16 |  6/19 |    19% |   12% |                 0.4 |   34% |      1 |       0 |
| R7c neighbor steps             |    0/41 | 24/107 |  6/12 |        2/16 |  4/19 |    18% |   16% |                 0.4 |   64% |      1 |       0 |
| R8 flat ±1 cm 1 h              |   10/41 | 20/107 |  1/12 |        5/16 |  4/19 |    21% |   73% |                63.3 |   12% |      2 |       0 |
| R8 flat ±1 cm 3 h              |    6/41 | 10/107 |  0/12 |        5/16 |  4/19 |    13% |   33% |                10.4 |   12% |      5 |       0 |
| R8 flat ±1 cm 6 h              |    2/41 |  8/107 |  0/12 |        2/16 |  4/19 |     8% |   10% |                 1.7 |   12% |      2 |       0 |
| R8 flat ±2 mm 1 h              |    6/41 | 11/107 |  0/12 |        5/16 |  3/19 |    13% |   35% |                 7.6 |   12% |      3 |       0 |
| R8 flat ±2 mm 3 h              |    6/41 |  5/107 |  0/12 |        1/16 |  1/19 |     7% |    6% |                 0.7 |    9% |      0 |       0 |
| R9 limits 0.25 m               |   11/41 | 34/107 |  6/12 |        3/16 |  7/19 |    31% |   41% |                 1.5 |   41% |      7 |       0 |
| R9 limits 0.5 m                |   10/41 | 30/107 |  6/12 |        2/16 |  6/19 |    28% |   10% |                 0.2 |   19% |      5 |       0 |
| R9 limits 1 m                  |    8/41 | 23/107 |  4/12 |        0/16 |  3/19 |    19% |    5% |                 0.0 |   12% |      4 |       0 |
| R9 limits 2 m                  |    8/41 | 12/107 |  3/12 |        0/16 |  3/19 |    13% |    1% |                 0.0 |    3% |      0 |       0 |
| R9 limits tide + 1 m           |    8/41 | 17/107 |  3/12 |        0/16 |  2/19 |    15% |    4% |                 0.0 |   12% |      4 |       0 |
| R10 year baseline 0.3 m        |    8/41 | 57/107 |  8/12 |        9/16 |  8/19 |    46% |   78% |                 7.6 |   12% |      9 |       0 |
| R10 year baseline 0.3 m abrupt |    8/41 | 47/107 |  8/12 |        9/16 |  7/19 |    41% |   41% |                 2.6 |   12% |      4 |       0 |
| R10 year baseline 0.5 m abrupt |    5/41 | 36/107 |  6/12 |        7/16 |  6/19 |    31% |   20% |                 0.9 |   12% |      1 |       0 |
| R10 year baseline 1 m          |    4/41 | 30/107 |  6/12 |        6/16 |  4/19 |    26% |   16% |                 0.5 |   10% |      4 |       0 |
| R10 year baseline 1 m abrupt   |    4/41 | 28/107 |  5/12 |        2/16 |  4/19 |    22% |    5% |                 0.2 |    9% |      0 |       0 |
| R11 erratic 5×                 |    4/41 |  2/107 |  0/12 |        1/16 |  1/19 |     4% |    6% |                 0.3 |    0% |      0 |       1 |
| R11 erratic 10×                |    0/41 |  0/107 |  0/12 |        0/16 |  0/19 |     0% |    2% |                 0.0 |    0% |      0 |       0 |
| R12 clock 5 min                |    4/41 | 35/107 |  4/12 |        6/16 |  5/19 |    28% |   55% |                 2.1 |   12% |      6 |       0 |
| R12 clock 10 min               |    2/41 | 10/107 |  2/12 |        6/16 |  3/19 |    12% |   35% |                 1.2 |   12% |      5 |       0 |
| R12 clock 20 min               |    1/41 |  7/107 |  1/12 |        4/16 |  2/19 |     8% |   27% |                 0.7 |   12% |      2 |       0 |
| R13 gap 0.3 m                  |   13/41 | 20/107 |  6/12 |        6/16 |  1/19 |    24% |    9% |                 0.5 |   14% |      0 |       1 |
| R13 gap 0.5 m                  |   10/41 | 14/107 |  5/12 |        5/16 |  1/19 |    18% |    4% |                 0.2 |    9% |      0 |       0 |
| R13 gap 1 m                    |    9/41 | 13/107 |  4/12 |        4/16 |  1/19 |    16% |    2% |                 0.0 |    9% |      0 |       0 |
| R14 month 0.3 m                |   11/41 | 30/107 |  8/12 |        3/16 |  7/19 |    30% |    5% |                 1.0 |   22% |      2 |       0 |
| R14 month 0.5 m                |    8/41 | 28/107 |  8/12 |        3/16 |  6/19 |    27% |    2% |                 0.8 |   14% |      1 |       0 |
| R14 month 1 m                  |    7/41 | 18/107 |  8/12 |        1/16 |  2/19 |    18% |    2% |                 0.8 |   12% |      0 |       0 |

What the rules miss and why:

- **Clock.** R12 finds 25 of 91 clock pairs at 5 minutes and 17 at 10, but flags 55% and 35% of tidal control years. Storms and river flow move the tide's phase as much as Petten's 10-minute errors do. Cross-check's 15-day timing report, read against neighbors, stays the tool for clocks.
- **Plateau.** QC catches most plateau values already. What it leaves are runs that move by a centimeter or more, such as Petten meetraai 16's 7.09 to 7.14 m, which a ±1 cm flatline catches only at a load of 10 to 63 runs per tidal year. The R10, R6b and R9 rules catch the meetraai 16 and 17 plateaus; R9 needs them beyond history by its margin.
- **Small offsets.** One of 23 is found by any rule that reads one record; R7c finds 8 of 23 at a load of 64% of still-water years. See copy steps below.
- **Spikes and attenuation.** Few rules reach 10% of a day's values with a handful of bad ones, so these classes score low by construction; the spike rule in QC is the main tool for spikes.

### Storms, tsunami and seiches

Runs overlapping the twelve storm windows (±2 days), for rules with any:

| Rule                   | German Bight 9420020 | Eowyn Galway | Barry Cyremort | Ian MARKH | Sally Pensacola | Sally Dauphin Is. | Delta Dauphin Is. | Zeta Shell Beach | Ida Shell Beach | Barry Carrollton | Barry Berwick |
| ---------------------- | -------------------: | -----------: | -------------: | --------: | --------------: | ----------------: | ----------------: | ---------------: | --------------: | ---------------: | ------------: |
| R10 year 0.5 m abrupt  |                    2 |              |                |           |                 |                   |                   |                  |                 |                  |               |
| R10 year 1 m           |                      |              |              1 |           |               1 |                   |                   |                  |               1 |                  |             1 |
| R14 month 0.5 m        |                      |              |                |           |                 |                   |                   |                  |                 |                1 |               |
| R7a datum jumps 0.5 m  |                      |              |                |           |                 |                   |                   |                  |                 |                1 |               |
| R7b neighbor day 0.5 m |                      |              |                |           |               1 |                   |                   |                  |                 |                  |               |
| R9 limits 1 m          |                      |              |                |         1 |               1 |                   |                   |                  |               1 |                  |             1 |
| R9 limits 2 m          |                      |              |                |           |                 |                   |                   |                  |                 |                  |               |
| R6a range < 0.5        |                      |              |                |           |                 |                   |                   |                  |                 |                  |               |
| R13 gap 0.5 m          |                      |              |                |           |                 |                   |                   |                  |                 |                  |               |

Amy at Galway had no run from any of these. Carrollton is the Mississippi at New Orleans: the river, not the storm, moves its level. At the six LINZ 1-minute stations over the Hunga Tonga tsunami, only R7a at 0.25 and 0.5 m (`linz/PUYT`), R13 at 0.3 m (`linz/MNKT`), R11 at 5× and the 0.1 m neighbor rule (`linz/LOTT`, `linz/MNKT`) had a run. Of the review set, R7a at 0.5 m had one, at `linz/PUYT`. At the review set's thresholds, the four Adriatic station-years had one R9 run at 1 m, and the four 1-minute PEGELONLINE ones had one R9 run at 1 m and four R10 runs from storm surges at `pegelonline/4950020`, `5970094` and `9530010`.

### Cases with no erratum on main

| Case                                      | Class        | Found by, at the review set's thresholds (below)   |
| ----------------------------------------- | ------------ | -------------------------------------------------- |
| Petten meetraai 16, March 2002 plateau    | plateau      | none; R10 at 0.3 m and R6b                         |
| Petten meetraai 17, April 2009 above 4 m  | plateau      | R7a, R9, R10, R13, R14                             |
| IHNC Lock repeated readings, 2020 to 2021 | plateau      | R7a, R10, R13, R14                                 |
| Nieuwegein doorslag flow values           | other        | R7a, R13                                           |
| Petten meetraai 16, 2001 offset           | offset-small | R13                                                |
| Petten meetraai 6, 2003 offset            | offset       | none; R7b and R7c                                  |
| Fishing Rock (`linz/RFRT`) 2023 swings    | offset       | none; R7a at 0.25 m                                |
| Fishing Rock −4.73 m, 23 October 2021     | spike        | none; R7a at 0.25 m                                |
| 12 zero steps                             | step         | all 12: R7a (9), R14 (8), R13 (5), R9 (4), R10 (5) |

Of the five steps across long gaps, R13 finds CO-OPS 8721147, USGS 02176603, LINZ CPIT and UHSLC 299, and JODC GS18 in 2011 only at 0.3 m; R7a at 0.5 m finds CPIT and GS18, and R14 the same two. CO-OPS 8721147 and USGS 02176603, ten years apart across their gaps, are found by R13 alone.

### Copy steps

Two records of one gauge, the source's and a copy (GESLA's, CMEMS's, BOM's or another agency's), hold their difference to the millimeter while both are right, so a step of a centimeter shows. [scripts/copy-steps.ts](scripts/copy-steps.ts) runs cross-check's `steps` on the daily median of their hourly differences, with 10- and 30-day windows and minimum steps of 1, 2 and 5 cm:

| Pair                                           | Year         | Known                                                                          | Found                                                        |
| ---------------------------------------------- | ------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| DWR B95060 and GESLA's copy                    | 2005         | 20 cm to 0 at 2005-10-01 08:00                                                 | 2005-10-01, −20.3 cm, every setting                          |
| CCO West Bay Harbour and CMEMS's copy          | 2024 to 2025 | 9.3 cm from 2024-09-24 to 2025-11-05 (erratum `cmems-west-bay-harbour-offset`) | 2024-09-25, +9.5 cm, and 2025-11-06, −9.8 cm, every setting  |
| UHSLC Suva and BOM's                           | 2023         | 7.9 cm from 11 to 31 August (`uhslc-suva-2023-august-offset`)                  | 2023-08-07, +7.9 cm, and 08-28, −7.9 cm (10-day window)      |
| UHSLC Honiara and BOM's                        | 2023         | 2.9 cm from 1 September, 9.0 cm from 4 October (`uhslc-honiara-2023-offsets`)  | 08-28 −2.9 cm, 09-29 −6.2 cm, 10-28 +10.6 cm (10-day window) |
| BODC and EA Harwich, Lowestoft                 | 2026         | none                                                                           | none                                                         |
| DWR B95580, BODC and EA Cromer, Whitby, Newlyn | 2005, 2026   | B95580 11 cm; Cromer 5 cm                                                      | too few shared days to judge                                 |

The 10-day window places a step within about four days of its time. The BODC 2026 files overlap the EA's for 0 to 117 days, so Cromer's step of 31 March 2026 couldn't be tested. Copies are what the main benchmark leaves out of neighbors, because a copy carries the original's error; for steps, that sameness is what makes them useful. A step at the same instant across a source's gauges, such as DWR's at the 2005 water-year start at eight gauges, would group these findings, but was not measured.

### Yield across whole sources

The review set over Marine Institute 2022 to 2026 (109 station-years), REFMAR 2024 (126) and UHSLC 2023 (235), outside every erratum span:

| Source           | Station-years | With a finding | Runs | Episodes |
| ---------------- | ------------: | -------------: | ---: | -------: |
| Marine Institute |           109 |             14 |  293 |       20 |
| REFMAR           |           126 |             12 |   53 |       22 |
| UHSLC            |           235 |              4 |    7 |        6 |

An episode is the runs of any review rule at one station within three days of each other. Of the 20 largest by rules agreeing and values: 4 are faults with no erratum, 2 more are likely faults, 6 are real river water (Villefranque's flood of 17 October 2024, and the Loire at Nantes, two records, January to May 2024), 4 sit at the edge of an existing erratum's span, where a month or 60-day window reaches past it (Castletownbere, Sligo, Kilrush Lough February 2024, Malin Head), and 4 are unchecked (Kinvara June to September 2022, Kilrush Lough November 2022, Dunmore East November 2024, Ballyglass January 2026). With the faults the controls held, the most convincing are:

1. **Marine Institute Kilrush Lough, 24 August to 4 September 2022.** Holds −5.86 to −5.98 m with no tide for twelve days, 3,237 values; QC flags 687. R9, R10, R14, R6a.
2. **REFMAR Port 2000 HAROPA LH (`refmar/6367`), 1 to 12 January 2024.** Holds −3.01 m from 1 to 7 January (QC flags most) and then −0.33 to −0.40 m from 8 to 11 January with no tide, which QC passes. R6a, R7a, R9, R10, R14.
3. **Marine Institute Dublin Port, 25 to 28 May and 4 to 6 June 2025.** About 2 m low, lows to −3.3 m against −1.6 m on the days around. R6a, R9, R10.
4. **REFMAR Vigie HAROPA LH (`refmar/6366`), 3 and 4 December 2024.** Readings up to 74.4 m; QC flags 95 of 253 and passes values of about 19 to 21 m. R9.
5. **USACE Calcasieu Lock-West (`usace/MVN.Calcasieu_Lock-West`), 11 January to 10 February 2025** (a control). 16.4 to 17.6 m, flagged good by source and QC, at a gauge that otherwise reads under about 1 m; its East gauge reads 0.0 m over the same days, which QC flags. R9 at 2 m, R7a, R13, R14.
6. **CO-OPS Bangor (`coops/8414612`), January to April 2005** (a control). Monthly medians 2.20 m, then 0.06 to 0.35 m from May; mostly preliminary. R7a, R13, R14, R6a.
7. **REFMAR Hiva Oa UHSLC (`refmar/495`), 10 to 22 October 2024.** About 0.8 m low between gaps, with spikes to 4 m. R9, R10, R14.
8. **REFMAR Hiva Oa UHSLC, 4 to 31 December 2024.** A level about 0.6 m above October's after a gap, spikes to 5.96 m. R9, R13. Likely.
9. **Marine Institute Dunmore East Harbour, 20 to 22 October 2024.** Readings to 11.47 m, the tide's range halved and the median 1 to 1.5 m up; QC flags 188 of about 860. Storm Ashley crossed Ireland on 20 October, so part of the rise may be real. Likely.

### Runtime and Monthly cost

Measured on this machine with one worker, per series, every variant above (about 60) and QC run twice: median 0.6 s for hourly data, 0.8 to 2.6 s at 5 to 15 minutes, 6.0 s (at most 14.2 s) at 1 minute. A one-time fit is most of it at tidal stations; rivers and still water need no fit. The store holds 460,327 year files, 17,180 of them for 2026, 254 of those with 1-minute data. A Monthly scan of the current year's files would take about 254 × 6 s + 16,926 × 0.6 to 1.5 s, about 3 to 7 CPU hours, before the saving of running six rules instead of sixty; reading those files is 685 million values. A first pass over all year files would take about 100 to 190 CPU hours, so it would run sharded, once. History limits (R9), monthly medians (R14) and daily medians (R7a, R13) all come from the station's other years; kept per station-year in the years file or analysis file when a file is written, they let the scan read only the files that changed.

## Recommendation

**Rules and thresholds for a Monthly review scan,** run after compaction over each station-year written or changed that month, on values QC passes:

| Rule                               | Threshold                                                         | Where                                                                        |
| ---------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Datum jumps (R7a), on every record | 0.5 m                                                             | tidal records; 0.75 m on rivers and still water, where it flags 19% of years |
| Month against history (R14)        | 0.5 m outside the range of the last ten years' monthly medians    | every record                                                                 |
| Level across a gap (R13)           | 0.5 m                                                             | every record                                                                 |
| Per-station limits (R9)            | 1 m beyond the last ten years' 0.1st or 99.9th percentile         | every record                                                                 |
| Long residual offset (R10)         | 1 m off the year's median residual, 12 hours or more, abrupt edge | tidal records                                                                |
| Daily range (R6a)                  | under half the predicted range                                    | tidal records with a tide of 0.3 m or more                                   |
| Copy steps                         | 2 cm, 10-day windows                                              | every pair of records `same_as` links                                        |

Together the first six find 50% of the fault pairs with findings in 13% of tidal and 36% of still-water control years. A neighbor rule (R7b at 0.5 m) adds 4 pairs and doubles the tidal load, so it waits for copy steps to show how much of the small-offset gap they close. The clock, erratic and tolerant-flatline rules are left out at every threshold measured.

**What sets `suspect` automatically:** two rules, both in per-value QC rather than the scan. One is per-station limits at 2 m beyond the 0.1st and 99.9th percentiles of ten years of history, at tidal records. The other is near-zero placeholders at 5 mm and half the year's range (see the addendum). For the limits rule, on the controls it flagged one tidal station-year (Calcasieu Lock-West, a fault) and no storm window. In the yield run it flagged six station-years, all faults: Kilrush Lough 2022, the two Le Havre gauges, Hiva Oa, and single values QC passed at Royan (8.44 m against a 99.9th percentile of 5.94 m) and Mare (4.74 m against 1.65 m). At still water it flagged 2 of 58 years, IHNC Lock in a 2025 flood and USGS 08073500, so rivers stay review-only. Everything else writes findings. The references keep datum, offset and timing judgments with an analyst or the originator ([ioc-mg83-sea-level-qc-2020.md](sources/ioc-mg83-sea-level-qc-2020.md), section 2.3.2; [cmems-sea-level-rep-quid-2025.md](sources/cmems-sea-level-rep-quid-2025.md), section III.1.4), and every rule but that one flags real water somewhere above.

**The findings file** is the one openwatersio/stillwell#739 designs for unsettled `bad` runs, with these runs beside them. Each row needs:

- station, datum epoch, the rule and the `RULES` or scan version that found it, and the threshold;
- the run's first and last time, values, values QC passes, and the source's flags in it;
- the evidence the rule measured: median level and residual, the step or offset and its sign, the copy or neighbor compared and the difference, the history limits or monthly range;
- the other rules that found the same run, which rank findings for review (the four faults with no erratum each had three to five rules agreeing);
- when it was first found and when the station-year was last refetched;
- what settles it: an erratum, datum epoch or QC override whose span covers it, or a reviewed decision that it is real water, with the reason. A finding within a rule's window of an erratum span (60 days for R13, the month for R14) is settled by that span, so the edge episodes above don't come back.

The errata report lists the unsettled ones, as it does cross-check findings.

## Limitations

- History here is two years, not ten, so R9 and R14 flag more at rivers and still water than they would in production.
- Neighbors are at most two within 150 km, chosen by distance alone, so a neighbor in another estuary or a copy under another name can mislead R7b and R7c.
- The tidal controls hold faults (Calcasieu Lock-West, Bangor 2005, and erratic stretches at barrier gauges), so their counts are upper bounds on false positives.
- Erratum spans are whole days and the ground truth is what the errata record: faults someone noticed. Rules that find what people notice score higher than rules that find what nobody looked for.
- The extra cases come from other sessions' reading of the store and have no erratum yet.
- The yield sources were chosen, not drawn: two with many known faults and one hourly source.
- R7a and R13 read the station's other years; a year read alone, as in the recent window, can't run them.

## Reproducing

From the repository root, with `duckdb` for Python and a copy of the store's `stations.parquet` in `<dir>`:

```bash
node docs/qc/scripts/errata-dump.ts > <dir>/errata.json
```

```bash
python -I docs/qc/scripts/fault-scan-plan.py <dir>/errata.json <dir>/stations.parquet <dir>/plan.json
```

```bash
python -I docs/qc/scripts/fault-scan-plan.py <dir>/errata.json <dir>/stations.parquet <dir>/plan-yield.json "marine-institute:2022-2026,refmar:2024,uhslc:2023"
```

Copy every file in each plan's `fetch` list to `<dir>/obs/<source>/<id>[/<epoch>]/<year>.parquet` with a project User-Agent, list the station-years to judge as `<station> <year>` lines (the plan's `truth`, `extra` and `controls`), then:

```bash
node docs/qc/scripts/fault-scan.ts <dir> <dir>/plan.json <dir>/errata.json <dir>/jobs.txt <dir>/results.jsonl
```

```bash
python -I docs/qc/scripts/fault-scan-report.py <dir>/plan.json <dir>/results.jsonl <dir>/yield.jsonl
```

A run keeps one worker within about 3.5 GB; two at once were stopped by this machine's memory watchdog while other jobs ran.

## Addendum: copy steps at scale, ten-year limits and near-zero placeholders

Three follow-up measurements, on the same store copy and controls.

### Copy steps at scale

**Coverage.** The store links 12,025 pairs of records as one gauge (`same_as`), sharing 234,446 station-years. 11,308 of the 27,032 stations with data (42%) have a linked record that shares a year, which bounds what this detector can see. Coverage is near complete for the coastal agencies and GESLA's copies (BODC, CDEC, ISPRA, JODC, SMHI, BOM, LINZ, CCO 100%; UHSLC 99%; REFMAR, DWR, Marine Institute, EA, SFWMD 94 to 96%; CMEMS 92%; GESLA 77%) and thin inland (CO-OPS 48%, USACE 45%, RWS 44%, CRMS 28%, PEGELONLINE 21%, USGS 9%, BSH and UNAM none). 3,993 pairs share 2026.

**Sample.** 400 pairs drawn with a fixed seed, each over its latest run of up to three shared years, 387 of them with 20 or more shared days (1,044 pair-years). Steps are cross-check's `steps` with 10-day windows, 2 cm and three times the spread, on the daily median of hourly differences of values the store passes, so erratum spans the store already flags are left out ([scripts/copy-scan.py](scripts/copy-scan.py)).

| Pair of sources                   | Pairs | With a step | Steps |
| --------------------------------- | ----: | ----------: | ----: |
| GESLA and UHSLC                   |    62 |           2 |     6 |
| CO-OPS and GESLA                  |    60 |           6 |     7 |
| GESLA and GESLA                   |    50 |           3 |     5 |
| CMEMS and GESLA                   |    37 |           2 |     3 |
| USACE and USGS                    |    31 |          11 |    64 |
| GESLA and USGS                    |    30 |           7 |    23 |
| 14 other source pairs with a step |    40 |          16 |    35 |
| 18 source pairs with none         |    90 |           0 |     0 |
| All                               |   400 |          47 |   143 |

47 pairs (12%) hold 143 steps: 90 under 5 cm, 36 from 5 to 30 cm and 17 of 30 cm or more. None falls within 10 days of an erratum span's edge or a datum epoch's, since the store flags those spans and opens epochs at those changes.

**Hand check of ten.** Six are clean steps that one record holds and the other doesn't:

- USACE Cypress Bayou Lake reads about 0.9 m above USGS 07349815 from 27 May 2025, USGS steady (and adds about 24 readings a day from 31 May that QC flags).
- USACE Parker against USGS 03031500: a block of exactly −6.1 cm (0.2 ft) from 21 February to 31 March 2026.
- CO-OPS Pettegrove Point against GESLA's NOAA copy: −0.15 m from 5 September 2010, then +0.54 m on 11 September, back by 11 October.
- CMEMS Cuxhaven against PEGELONLINE 5990020: about 4 cm on and off, six steps from May 2025 to August 2026.
- CMEMS Honningsvåg moves −2.2 cm on 3 November 2025, against two other records, so the CMEMS copy moved.
- CMEMS Westkapelle against GESLA's RWS copy: a 2.0 cm difference goes to 0.0 on 12 September 2024, exactly.

Two are pairs that don't track each other closely enough to be one sensor (BODC Aberdeen against GESLA's CMEMS copy, ±0.2 m from day to day; DWR B95341Q against B95340), and two of the sample, USACE Jasper against USGS and CMEMS Sheerness against the EA, had steps only while values QC flags were compared and none on what the store passes. Jasper's two records part by up to 1.9 m with the river, so they are not one sensor either.

**Load.** 0.14 steps per pair-year: about 550 a year over the pairs that share 2026, or 45 a month, before steps that several pairs at one gauge share are grouped. USACE and USGS pairs give 64 of the 143. A pair whose daily difference wanders by more than about a centimeter outside its steps is not a copy; judging only pairs whose difference holds to a centimeter would leave out pairs like Jasper and Aberdeen. That gate is not measured here.

### Ten-year limits

Per-station limits with up to ten years of history, the nearest other years of the same datum epoch that no erratum touches, in place of two ([scripts/limits10.py](scripts/limits10.py)). 1,054 judged station-years have them, 796 with the full ten; of the controls, only two GESLA MEDS station-years from 1978 and 2001 have no history.

| Margin beyond the 0.1st to 99.9th percentile | History  | Plateau | Offset | Step | Spike | Recall | Tidal | Still | Storms |
| -------------------------------------------- | -------- | ------: | -----: | ---: | ----: | -----: | ----: | ----: | -----: |
| 0.5 m                                        | 2 years  |   10/41 | 30/107 | 6/12 |  6/19 |    28% |   10% |   19% |      5 |
| 0.5 m                                        | 10 years |   14/41 | 31/107 | 0/12 |  5/19 |    26% |    9% |    5% |      6 |
| 1 m                                          | 2 years  |    8/41 | 23/107 | 4/12 |  3/19 |    19% |    5% |   12% |      4 |
| 1 m                                          | 10 years |   13/41 | 22/107 | 0/12 |  5/19 |    21% |    3% |    2% |      3 |
| 2 m                                          | 2 years  |    8/41 | 12/107 | 3/12 |  3/19 |    13% |    1% |    3% |      0 |
| 2 m                                          | 10 years |   13/41 | 10/107 | 0/12 |  2/19 |    13% |    1% |    0% |      0 |
| tide + 1 m                                   | 10 years |   13/41 | 14/107 | 0/12 |  2/19 |    15% |    1% |    2% |      0 |

At 2 m with ten years, the one tidal control station-year is Calcasieu Lock-West's 16.7 m, a fault; no still-water, river-flow or river station-year has a run, and no storm or tsunami window does. In the yield run it flags five station-years, all faults: Kilrush Lough's −5.9 m in 2022, REFMAR Vigie HAROPA LH's 19 to 21 m on 3 and 4 December 2024, Hiva Oa's 5.74 m on 13 September 2024, and single values at Royan (8.44 m) and Mare (4.74 m). At 1 m it reaches Ian, Sally and Ida. Ten years catch more plateaus than two but no zero step: a step's other side sits in the history and widens the limits, so steps stay with R7a, R13 and R14. This is the threshold that sets `suspect`: 13% recall, every tidal and yield finding a fault, none at still water.

### Near-zero placeholders

CO-OPS Chesapeake Light (`coops/8638979`) holds 101 values of 0.001 to 0.004 m between tidal values of about 2 to 3.5 m from February to July 2003, all preliminary and unflagged. The rule tested flags values within E of 0 m that the store passes, in runs of at most ten, where the median of the other values within an hour either side is more than K times the year's 1st to 99th percentile range from zero ([scripts/near-zero.py](scripts/near-zero.py)).

| Setting        | Chesapeake Light 2003 | Tidal controls (127) | Still, river, flow (58) | Seiche, tsunami, 1-minute (14) | Erratum station-years (321) |  Yield (468) |
| -------------- | --------------------: | -------------------: | ----------------------: | -----------------------------: | --------------------------: | -----------: |
| E 5 mm, K 0.5  |             85 values |                    0 |                       0 |                              0 |               6 values in 4 |            0 |
| E 5 mm, K 0.25 |                    85 |                    0 |                       0 |                  7 values in 2 |                     12 in 6 | 1 value in 1 |
| E 1 cm, K 0.25 |                    85 |                    0 | 1 river year, 10 values |                         9 in 2 |                     22 in 8 |       1 in 1 |

The 16 Chesapeake values it leaves are in runs beside other near-zero values or with too few neighbors within the hour. 102 of the station-years judged have their 1st percentile within 0.3 m of zero, where real low water sits near zero, and none of them is flagged at either K but Chesapeake Light. At K 0.25 the extra values are at two ISPRA gauges of small range (Ancona 2017, Livorno 2015) and one at UHSLC 291 in 2023, unchecked. At K 0.5 the erratum station-year values are 0.0 m readings in CMEMS's and GESLA's copies of Whitby in 2025 and 2026. The rule judges single values, so it belongs in per-value QC beside the limit rule, where it sets `suspect` at E 5 mm and K 0.5, rather than in the scan.
