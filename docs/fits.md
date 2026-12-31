# Harmonic fits

How the store fits harmonic constants to a station's water levels, and why each choice was made. [Running ingest](contributing/ingest.md) covers the `fit` command, [`src/store/files.ts`](../src/store/files.ts) defines every column of the four files it writes, and the code is in [`src/fit/`](../src/fit/).

A fit is a measurement. It is published whatever its size, with what a reader needs to judge it: the window, the files read, each constituent's confidence interval and signal-to-noise ratio, the scatter between years, and a score on a year the fit didn't read. Nothing here decides whether a gauge has enough tide to predict.

## What a fit reads

- **Final values.** A fit reads values its source's adapter counts as final: verified values, and preliminary ones from before the station's `source_qc_start`, which the source will never check. A source that never marks values final declares how long after a year ends its values are read as final (`settles_after_months`) and what the figure rests on (`settles_basis`: `stated`, `measured` or `decided`), both published in `sources.json`, and its README gives the reason. A decided figure doesn't mean the source won't revise the year; a fit is run again when a year it read changes in the store.
- **Flags decide.** A fit reads what the store's flags allow. A value is `kept` under an erratum only where its own evidence supports keeping it, and a value no reader should use is `flagged`, which marks it suspect. The fit records every erratum touching the years it read.
- **One value for each hour, read as the level at its stamp.** For each UTC hour a fit reads the final value nearest it within half an hour, at its own time. That is the value on the hour where the record has one, the value beside it where that one is missing or flagged, and the record's own stamps where they sit off the hour. Flags and datum epochs are applied first, so a value a fit doesn't take never stands in for an hour, and a rejected epoch's value yields to another epoch's for the same hour. One value an hour resolves every constituent below twelve cycles a day and keeps a 19-year fit to about 166,000 values. [What the reading was measured on](#what-the-reading-was-measured-on) compares it with filtering a record before taking hourly values and with fitting more than one value an hour. A fit can't tell an instant from a mean. Where a source's hourly values are means, its amplitudes come out low: a one-hour mean scales a constituent by sinc(f · 1 h), which is 0.989 for M2, 0.958 for M4 and 0.907 for M6. Where a mean is stamped away from the middle of its interval, its phases shift too: a one-hour mean stamped at the start of its hour reads 30 minutes early, which is 14.5° of M2 and 7.5° of K1. Such a series has an erratum or a note in its source's README, and its fit isn't corrected for it.
- **One datum.** Every datum epoch's levels are moved into the station's current datum by the epoch's `to_current`, and an epoch that can't be converted is left out.

### What the reading was measured on

NOAA's hourly heights are every tenth 6-minute value, with no filter ([Computational Techniques for Tidal Datums Handbook](https://tidesandcurrents.noaa.gov/publications/Computational_Techniques_for_Tidal_Datums_handbook.pdf), §2.6), and Rijkswaterstaat's analyses read its 10-minute values thinned to hourly. The IOC's manuals, Pugh (1987, Appendix 1) and the Canadian Tidal Manual (§3.6) low-pass a record before taking hourly values, and UTide, TASK-2000 and hatyan can fit a record at its own interval. No published study fits one record each way and compares the results, so [a test](fit-sampling-test.md) did, with its rule for choosing written before its fits ran: nine ways of reading a record, each fitted by the store's own code to the five years before a held-out year at 54 gauges with 1- to 15-minute values, and scored on that year at the record's own interval. [Its results](results/fit-sampling.md) have each gauge.

- **No way predicts measurably better.** Against values on the hour, the observed-minus-predicted RMS at every value of the held-out year, less its slow part, moves by 0.00 mm (standard error 0.01) for the value nearest each hour, by +0.03 to −0.01 mm for a Butterworth filter, Godin's running means and an hourly mean, each with its constants corrected for the filter's response, and by −0.04 to −0.05 mm (0.01) for two values an hour and for every value. The rule's margin was 0.5 mm. The largest gain at one gauge is 0.44 mm. Over 19 years at the 20 gauges of the calibration, the value nearest each hour is 0.01 mm lower than values on the hour and two values an hour 0.02 mm, and no gauge moves by more than 0.23 mm.
- **Pugh's filter costs lines.** It passes 0.79 of an eighth-diurnal amplitude, 0.43 of a tenth-diurnal and 0.12 of a twelfth-diurnal. Uncorrected, as the pipelines that use it run it, its fits are measurably worse on the held-out year at 15 gauges and better at 12, by up to 4.5 mm. Corrected, it still leaves out up to 15 lines whose response is under 0.2.
- **Filters widen gaps.** A filter gives no value where its window holds a gap of over an hour. At one gauge the Butterworth filter read 84.9% of the hours the nearest values hold, and Pugh's 90.2%.
- **The fold.** With the tide out, the gauges' held-out records hold 2 to 30 mm RMS above twelve cycles a day. A fit of one value an hour folds that into its band as noise: its constants differ from those of a fit of every value by 4.6 mm, as an RMS over gauges of the vector differences added in quadrature over a gauge's lines, where a fit of two values an hour differs by 2.1 mm. The curve predicted from two values an hour, or from every value, is 1.6 to 1.8 mm RMS from the curve predicted from values on the hour at the median gauge, and the two score the same.
- **Lines above twelve cycles a day.** A fit of every value keeps 5MSN14, 5MNK14 or 6MS14 at 28 of the 54 gauges: 8.8 mm at Anchorage, 5.7 mm at Hamburg and Hoek van Holland, 4.9 mm at Vlissingen and Delfzijl, and 3 mm or less at the other 23 that keep one. A fit of one value an hour can't hold them. They are small against those gauges' residuals, which is why no score moves.
- **Cost.** A fit of two values an hour takes about twice as long as one of hourly values, and a fit of every 6-minute value about 14 times. Choosing each hour's value means reading every value of a year file, where values on the hour were chosen in the query: 20 years of a 1-minute gauge read in 1.0 s from a local store against 0.3 s, with 370 MB at peak against 216, and five years over HTTPS in 7 to 8 s either way.
- **Against NOAA.** At 24 CO-OPS gauges the constants are 6.6 mm from NOAA's, as an RMS of vector differences, under every way, to within 0.01 mm.

So a fit reads one value an hour, and the one nearest the hour, since that reads every record under one rule and changes a stored fit only in the hours that have no value on them. [`scripts/stamp-count.ts`](../scripts/stamp-count.ts) counts what reading only values on the hour leaves out of the store ([results](results/stamp-count.md)): of 458,623 year files with a good or preliminary value, 13,345 hold none on the hour, 274 stations hold none in any year, and 11,935 more year files have one for under 97% of their hours. Of the hours with a value, 1.9% have none on the hour, a quarter of those with one within 10 minutes.

## Window

A fit reads up to 19 years, one cycle of the Moon's node (18.6 years) rounded to whole years, as NOAA's tidal datum epoch is ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), pp. 22 and 46). Over a full cycle the nodal modulation of each constituent averages out of the fitted amplitude, whatever the nodal corrections assume about it.

The year after the window is held out. It is the latest year of final values in which half the station's hours can be scored, and the fit never reads it. A source's values are final up to the latest year before the current one in which most of its gauges have no preliminary values, and every year up to that one can be held out. A source's gauges aren't all checked to the same year, so a later year, before the current one, can be held out too where the gauge itself has final values in it and no preliminary ones, other than in a year that ended before its `source_qc_start`. Years between the two that still have preliminary values give the window their final values only, as a gap does, so the window can hold fewer years of values than one ending at the source's year would; it holds the latest. Where such a later year leaves under 183 days before it, the fit goes on to an earlier year. A record with under 183 days before that year isn't fitted, since under half a year can't separate P1 from K1 or K2 from S2 ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), §3.3, pp. 85–86).

### Coverage and fit evidence

New fits publish evidence version 1. During a partial upgrade, untouched legacy rows can have a null `evidence_version` and their constituent rows can have a null `fitted`; consumers treat those as legacy evidence until they are refitted, and every one of them is due for another fit. `calendar_hours` is the full `[since, until)` fit window. `coverage_fraction` is the fraction of its UTC hours represented by an observation; `months_observed`, `longest_run_hours` and `largest_gap_hours` describe those represented hours, including leading and trailing gaps. `condition_number` and `max_pair_correlation` are the engine's diagnostics of the robust fit the constants come from, at the actual sample times. That fit holds none of the inferred constants, which are fixed from M2 and N2. It holds a dropped Sa or Ssa, except where the record couldn't separate it and the rest were fitted again without it. `max_pair_correlation_between` names the pair. Selection holds the correlation to 0.8 in a fit without robust weights, Sa or Ssa, so the published one can be higher. `observations_per_parameter` states how many values support that fit's offset and sine and cosine coefficients. `fitted_score_hours` is the number of fitted-window values that remain after the score filter. `fitted_variance_explained` and `observed_tidal_sd_m` say how well the fit describes the values it read and how much tidal-band variation that score is relative to. The largest constituent and its amplitude are given without a minimum amplitude rule. These are measurements, not a usability decision: sparse and low-amplitude fits remain representable.

A fit row gives two exact snapshot checks. `constituents_count` and `constituents_digest` cover the kept prediction inventory. Its digest is SHA-256 of compact JSON containing one array per row, in `rank` order, with these values in order: `id`, `version`, `fitted`, `name`, `rank`, `inferred`, `amplitude_m`, `phase_deg`. `candidates_count` and `candidates_digest` cover every candidate row, using `id`, `version`, `fitted`, `name`, `rank`, `doodson`, `speed`, `kept`, `inferred`, `reason`, `conflict`, `amplitude_m`, `phase_deg`, `amplitude_ci_m`, `phase_ci_deg`, `snr`, `yearly_amplitude_sd_m`, `yearly_phase_sd_deg`, `yearly_se_m`.

The byte encoding is UTF-8 JSON under ECMAScript's `JSON.stringify` rules: arrays have no whitespace, strings use JSON escaping, timestamps are the UTC ISO strings stored in the rows (including milliseconds), booleans and null use their JSON literals, and finite numbers use ECMAScript's shortest round-tripping decimal representation. Positive and negative zero are both written as `0`. For a cross-language test vector, the kept-constituent JSON `[["x/a","v","2026-01-01T00:00:00.000Z","M2",1,false,1,0]]` has SHA-256 `976850ac48c80c4eb1d5b1aee82ef53a33897c532a15a6b33a2c5516463b9395`.

Every constituent row carries the fit's `id`, `version` and `fitted`. A consumer checks all three and the relevant count and digest before using the kept rows. A datum row also joins on all three; `has_predicted_datums` says whether that matching row has a prediction basis. `predicted_msl_minus_observed_msl_m` is predicted MSL minus observed MSL, in metres, with both heights measured above the row's `datum`; a positive value means the predicted MSL is higher. A missing or mismatched row is an incomplete snapshot, not a shorter prediction.

## Method

One least-squares fit over the whole window, with each constituent's nodal factors and equilibrium argument evaluated at each sample's time inside the design matrix. [Foreman, Cherniawsky and Ballantyne (2009)](https://doi.org/10.1175/2008JTECHO615.1) introduced this for long records: holding the nodal factors constant over a 12-year analysis at Tofino put errors of about 8% in O1, 5% in K1, 2% in M2 and 15% in K2, which evaluating them in the matrix removed. UTide does the same ([Codiga 2011](https://www.po.gso.uri.edu/~codiga/utide/2011Codiga-UTide-Report.pdf), pp. 4 and 6).

NOAA evaluates the factors once a year, at mid-year, for convenience ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), p. 148). Measured on two gauges, that mode makes a 19-year fit of the first three lists about 12 seconds faster of 100 and moves most constants by under 0.3 mm, but lambda2 by 2.1 mm at Cuxhaven. The fits evaluate at every sample.

**Robust weights.** The fit is iteratively reweighted with Cauchy weights, so surges and spikes that QC passes don't pull it, as UTide does by default, after Leffler and Jay (2009) ([Codiga 2011](https://www.po.gso.uri.edu/~codiga/utide/2011Codiga-UTide-Report.pdf), pp. 5 and 20). It costs about four times a plain fit. On the held-out year it lowers the tidal-band RMS by 0.2 mm at Kungsvik and 1.3 mm at Cuxhaven. The [calibration](results/fit-calibration.md#where-the-differences-come-from) measures what the weights do to each constant and to the held-out score at its CO-OPS gauges.

**Confidence intervals** come from the residual spectrum around each constituent's frequency, so correlated noise doesn't shrink them ([Pawlowicz, Beardsley and Lentz 2002](<https://doi.org/10.1016/S0098-3004(02)00013-4>), §4.1). Those authors find the linearized intervals adequate for a signal-to-noise ratio above 10 and "probably not bad" down to 2 or 3.

## Constituents

Every fit starts from every line the engine's catalog names, 378 of them, each defined by its Doodson numbers. A list fixed beforehand, such as a tide-predicting machine's 37, leaves out lines a shallow-water gauge has, and which lines those are differs from gauge to gauge. Starting from the whole catalog and keeping what each record supports measured better on later years at every length of record from one year to nineteen ([what the list was measured on](#what-the-list-was-measured-on)).

The lines are taken in this order, which is the priority between two lines a record can't separate:

1. Foreman's standard set of 45 astronomical and 24 shallow-water constituents, each with the comparison constituent his table gives it ([Foreman 1977](https://waves-vagues.dfo-mpo.gc.ca/Library/54866.pdf), p. 16 and pp. 18–19). Of the 69, the mean (Z0) is fitted as `z0_m`, H1 and H2 enter under the IHO names of the same lines, MA2 and MB2, and OQ2 is left out, which leaves 65 under his names.
2. The constituents NOAA's standard 37 add.
3. The constituents TICON-4's 50 add ([TICON-4 manual](https://doi.org/10.17882/109129)).
4. The 59 shallow-water compounds NOAA publishes for Anchorage beyond its 37, largest there first.
5. The rest of the catalog ([`src/fit/catalog.ts`](../src/fit/catalog.ts)): the lines that aren't shallow-water compounds, by speed, then the compounds, those of the fewest waves first.

The first three are in [`src/fit/candidates.ts`](../src/fit/candidates.ts) with the fourth. Starting every fit from one list makes fits comparable between gauges, and including NOAA's and TICON's names lets a fit be compared with either name for name.

A candidate is kept when it passes three tests:

- **Rayleigh criterion.** The record separates it from its comparison constituent by at least one cycle ([Foreman 1977](https://waves-vagues.dfo-mpo.gc.ca/Library/54866.pdf), §2.1.2, p. 17). [`src/fit/candidates.ts`](../src/fit/candidates.ts) gives each candidate's comparison. S1, psi1, pi1, T2 and R2 sit one cycle a year from K1, P1 and S2 and are tested against them, and MA2 and MB2 against M2, as Foreman's H1 and H2 are. Hourly values of a common year span 8,759 hours, which is under the 8,766 to 8,767 those pairs need, so such a record leaves those seven out and keeps K1, P1, S2 and K2. A leap year's 8,783 hours separate them. gamma2 is compared with MA2, the line of Foreman's H1, and needs 472 days. Three kinds of candidate have no comparison and are tested against every candidate kept before them in the list: K1, M2 and MSf, which Foreman compares with the mean; the candidates NOAA's and TICON's lists add, except MA2 and MB2; and any candidate whose comparison the record's sampling can't resolve. Sa and Ssa are outside this test and are judged as described below.
- **Correlation.** The Rayleigh test reads the record's span, so a long window of scattered months passes lines its values can't tell apart, and the fit gives them large amplitudes that cancel. So no two constituents' coefficients, at the record's own sample times, may correlate above 0.8 (`MAX_PAIR_CORRELATION`): the later of the pair in the candidates' order is left out, with `reason` `correlation` and the other in `conflict`. The limit is Stillwell's own choice, from this comparison. Selection was run with limits from 0.5 to 0.95 on 297 records with values in under 80% of their window's hours and a tide over 5 cm. Against no limit, 0.8 lowered the held-out year's error by over 1 mm at 20 and raised it at 8, 0.7 lowered it at 18 and raised it at 18, and 0.9 lowered it at 16 and raised it at 5 but left Millport's (`bodc/mil`) at 452 mm, where 0.8 gives 230. Those runs are without the second fit that some records with a dropped Sa or Ssa get, described below. With it, 0.8 lowers the error at 18 and raises it at 11: the error covers the tidal band alone, and the second fit corrects the mean level and the slow lines. The limit isn't a guarantee: Blackwater River's (`coops/8729753`), with values in 2% of its hours, rose from 144 to 212 mm. It changed no constant of 479 fits of 1 to 19 years at 121 gauges with near-complete records.
- **Signal to noise.** In a fit without robust weights, its amplitude squared is at least 12 times its variance. UTide's default for including a constituent is 2 ([Codiga 2011](https://www.po.gso.uri.edu/~codiga/utide/2011Codiga-UTide-Report.pdf), pp. 35–36 and 40), which a line with nothing in it passes in 37% of fits of white noise, and the residual's noise runs above the estimate near the large lines. t_tide's cut of 2 is on another ratio and is 7.7 on this one. A candidate of the catalog's rest has no comparison, so it is tested against every candidate kept before it, and a line with the same frequency as one already kept is left out.

The kept candidates are then fitted together with robust weights, and their published signal-to-noise ratio is from that fit. Every candidate has a row in `<source>/constituents.parquet`, kept or not, with the reason and, for a Rayleigh or correlation rejection, the constituent it conflicts with. A reader who wants a stricter or looser set has what is needed to choose one.

**Names for one line.** Several lines of the catalog share a frequency and differ in their nodal correction. A fit that gives such a line the wrong name predicts it wrongly in other years, the constituent "doubled or halved in predictions for other years" ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), §2.3.2). [`src/fit/names.ts`](../src/fit/names.ts) holds the rules:

- **L2's line is fitted as the compound 2MN2.** L2's correction carries a term in the lunar perigee that puts a second line 0.0093°/h above it, a quarter its size, and at gauges with a shallow-water tide the line has no such neighbor. Rijkswaterstaat's standard set holds 2MN2 and no L2 ([hatyan](https://github.com/Deltares/hatyan)), and the IHO's list splits the line into L2A and L2B, which are 2MN2 and NKM2 here. A record that separates lines two turns of the perigee apart, 4.4 years, also takes NKM2.
- **The line 0.0093°/h below 2N2 is fitted as 2MK2**, beside 2N2, by a record of 4.4 years or more.
- **A shorter record can't tell those pairs apart.** It holds L2 and 2N2 at what its M2 and N2 imply, takes their levels out, and fits 2MN2 and 2MK2 to the rest. The inference follows Schureman's, from the equilibrium tide's mean coefficients ([Schureman 1958](https://tidesandcurrents.noaa.gov/publications/SpecialPubNo98.pdf), ¶232 and Table 2), and differs from it in the size: the response, in size as in lag, is taken as linear in frequency through M2 and N2. The inferred constants are tested only through the fit's prediction error, and aren't compared with an L2 or 2N2 fitted from a long record. Such a row is marked `inferred` and has no interval. A record that keeps no M2 or no N2 infers nothing.
- **NO1's line is fitted as M1**, whose correction is the line's own.
- **A compound the catalog builds with L2 as a parent** is fitted under the catalog's name for the same frequency without it, where the catalog has one: 3M2S2 for MLN2S2 and fourteen more, among them chi1 for LP1. MKL2S2, 2MSL8, 3ML8, 3MSL10, 2SML8 and MSKL8 have none, and are fitted under their own names with L2's correction.

A line fitted under another name has a row that says so: `reason` is `named` and `conflict` is the name used.

**Sa and Ssa** are judged differently, because they are mostly weather, steric change and river flow and vary from year to year ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), §3.7.1, p. 119). They are fitted over the whole window, and each year is also fitted by itself. They are kept when the whole-window amplitude is at least twice the standard error of the mean of the yearly fits. The yearly standard error is published either way. Where one is dropped, its average over the record goes into the mean level, `z0_m`. A record that samples the same few months every year can't separate Sa from Ssa, and gives them, the mean level and slow lines such as Sta heights that only make sense together. So where one is dropped from a fit whose largest correlation is above 0.8, the rest are fitted again without it, and the other is judged again. The dropped one's row keeps the constants of the fit it was dropped from, which can be meters high.

**Yearly scatter.** Each calendar year with two thirds of its hours is fitted by itself with one fixed set of constituents, and the standard deviation of M2's, S2's, K1's and O1's amplitude and phase between years is published. Parker's test of harmonic constants is how consistent they are between independent analyses ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), pp. 86–87). Large scatter marks a river-influenced or changing gauge.

### What the list was measured on

Fits of 125 gauges were scored on the five years after each record, which no fit read: 56 of NOAA's, Kartverket's, Rijkswaterstaat's and the German Bight's, and 69 of the University of Hawaii Sea Level Center's, REFMAR's and SMHI's, added after the rule for judging the lists was written down. Differences are a list's tidal-band RMS on those years less that of the first three lists above cut at a ratio of 2, as a mean over gauges with its standard error.

- **The list.** From two years of record up, every catalog line the record separates was the best of the lists tried on both sets of gauges: −6.2 mm (1.8) and −5.5 (1.3) over 19 years, −6.1 (1.7) and −4.7 (1.2) over 5, and −5.7 (1.6) and −3.9 (1.1) over 2. The first three lists with NOAA's 59 compounds gave up 0.5 to 2.7 mm of that. The gain was as large 6 to 10 years after the record as 1 to 5 years after.
- **The cut.** No cut and ratios of 2, 7.7 and 12 scored within 0.12 mm of each other from two years up, so the cut is the one that keeps the fewest lines: a median 186 of the catalog over 19 years at 12, against 262 at 2. Fitted at frequencies where no tide is expected, a line passed 2 in 43 to 58% of fits, 7.7 in 8 to 17% and 12 in 3 to 10%.
- **The names.** At 18 gauges with a large shallow-water tide, 2MN2 for L2 was worth 1.2 to 2.4 mm at every length of record, 2MK2 beside 2N2 2.2 to 3.5 mm, and the two together 4.7 mm over 19 years. M1 for NO1 was equal or better at every gauge.
- **Short records.** Choosing lines from 1, 2 or 5 years alone did as well as knowing the set the gauge's 19 years keep, to within 0.2 mm.
- **In the store's own code.** On 121 of those gauges the fit as the store runs it gained 5.9 mm (1.1) over 19 years, 5.2 (1.0) over 5, 4.5 (0.9) over 2 and 4.2 (0.9) over 1, against the first three lists cut at 2. [The test](fit-rule-test.md) states what the rule had to meet before any stored fit was made under it, and its [results](results/fit-rule-test.md) have each gauge.

What the rule doesn't do:

- **Lines the catalog doesn't name.** At Anchorage several hundred stand in the residual. Fitted at their own frequencies they improved later years there and made 16 of 121 gauges worse.
- **A tide that changes.** No list removes it. `held_out_ratio` shows it ([scores](#scores)).
- **Harm at short records.** A gauge with little to gain can come out worse than under the first three lists cut at 2: by half a millimeter or more at 4 of 121 gauges over 5 years, 12 of 119 over 2 and 16 of 119 over 1, and by 2.8 mm at most. Bayonne, on the Adour, is worse by 2.5 mm over 5 years and 2.3 over 2. Over 19 years no gauge is worse by that much.
- **Agencies' own constants.** NOAA's published constants, scored at 20 of its gauges on the same years, did worse than the rule's 19-year fit at 19 and better by 0.52 mm at Grand Isle, which isn't explained: the cut drops R2 and 2SM2 there, each 1 mm in NOAA's constants, which is about 0.02 mm of the difference, and the first three lists cut at 2 are 0.64 mm above NOAA's. At 6 of the 20 the cut drops a constituent NOAA holds at 5 mm or more: Mm, Mf or MSf at four, OO1 at Philadelphia and 2MS2K2 at Anchorage. The rule is untested against Rijkswaterstaat's and SHOM's constants, which no reference record holds.
- **Hourly values.** A harmonic above twelve cycles a day folds back into the band, and a fit of one value an hour can't hold the three lines the catalog has there. This test scores predictions on the hour only. [The test of which values a fit reads](#what-the-reading-was-measured-on) scores predictions and the times and heights of turns at each record's own interval, at 54 gauges over 5 years. `mean_range_m` and the predicted datums aren't checked by either.
- **Records under a year, and windows with long gaps.** The test's records are 1, 2, 5 and 19 years with two thirds of their hours or more. A fit takes any window that spans half a year with half those hours, and neither a record of 6 to 12 months nor a long window of a few scattered months is scored.

## Nodal corrections

The fits use **Schureman's nodal corrections** ([Schureman 1958](https://tidesandcurrents.noaa.gov/publications/SpecialPubNo98.pdf)), and each fit's row names them in `node_corrections`. A constant means what it was fitted to mean only when a prediction applies the same corrections.

Three families are in use:

| Family    | What it is                                                                                              | Used by                                          |
| --------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Schureman | Closed forms in the lunar orbit's inclination for every astronomical constituent                        | NOAA, the FES tide models, hatyan's default      |
| IHO       | Series for eight constituents in Annex A of the IHO standard list, with rules for compounds             | `@slackwater/engine`'s default                   |
| Foreman   | Sums of each constituent's satellites, with third-degree ones scaled by latitude; none for long periods | t_tide, UTide, the Canadian Hydrographic Service |

### What was measured

Five gauges, each fitted on 19 years under each family and scored on the year after, 2024 at Cuxhaven and 2025 at the others, with the engine's fit and predictor for all three ([`scripts/nodal-families.ts`](../scripts/nodal-families.ts), run with engine 2.0.0):

| Gauge                            | Latitude | Tide                        |
| -------------------------------- | -------- | --------------------------- |
| Kwajalein (`coops/1820000`)      | 8.7°N    | Semidiurnal, M2 0.47 m      |
| Honolulu (`coops/1612340`)       | 21.3°N   | Mixed, M2 0.17 m, K1 0.15 m |
| Pensacola (`coops/8729840`)      | 30.4°N   | Diurnal, K1 and O1 0.12 m   |
| Cuxhaven (`pegelonline/5990020`) | 53.9°N   | Semidiurnal, M2 1.38 m      |
| Kungsvik (`smhi/2130`)           | 59.0°N   | Semidiurnal, M2 0.12 m      |

Sa, Ssa and S1 were left out, since t_tide defines SA and S1 on lines that include the solar perigee.

**No family predicts best everywhere, and the differences are about 1% of the residual at most.** Tidal-band RMS of observed minus predicted levels on the held-out year, fitted and predicted under the same family:

| Gauge     | Schureman | IHO       | Foreman   |
| --------- | --------- | --------- | --------- |
| Kwajalein | 24.67 mm  | 24.58 mm  | 24.69 mm  |
| Honolulu  | 23.64 mm  | 23.54 mm  | 23.46 mm  |
| Pensacola | 30.31 mm  | 30.28 mm  | 30.19 mm  |
| Cuxhaven  | 180.82 mm | 180.73 mm | 181.35 mm |
| Kungsvik  | 59.03 mm  | 59.02 mm  | 58.96 mm  |

Whether a difference is more than one year's noise was tested by the difference of the two residual variances against twice its standard error, taken from 30-day blocks:

| Gauge     | Schureman against IHO | Schureman against Foreman |
| --------- | --------------------- | ------------------------- |
| Kwajalein | within noise          | within noise              |
| Honolulu  | IHO better            | Foreman better            |
| Pensacola | within noise          | within noise              |
| Cuxhaven  | IHO better            | Schureman better          |
| Kungsvik  | within noise          | within noise              |

Foreman's corrections fit Honolulu measurably better than Schureman's, and Schureman's fit Cuxhaven measurably better than Foreman's. IHO's are measurably better than Schureman's at two gauges and never worse. The largest of these differences is 0.5 mm of RMS, at Cuxhaven, on a residual of 181 mm. What weather, seiches and river flow leave in the residual is a hundred times any difference between the families, or more.

**Using the constants under another family.** RMS difference between the curve predicted under the fit's family and the curve the same constants give under another, over the held-out year:

| Fitted under | Predicted under | Kwajalein | Honolulu | Pensacola | Cuxhaven | Kungsvik |
| ------------ | --------------- | --------- | -------- | --------- | -------- | -------- |
| Schureman    | IHO             | 1.6 mm    | 1.2 mm   | 1.7 mm    | 1.4 mm   | 0.7 mm   |
| Schureman    | Foreman         | 4.5 mm    | 3.0 mm   | 3.5 mm    | 7.8 mm   | 7.2 mm   |
| IHO          | Foreman         | 4.4 mm    | 3.4 mm   | 4.1 mm    | 7.6 mm   | 7.2 mm   |

At the two northern gauges most of the difference from Foreman is in Mf and Mm, which Foreman's set gives no nodal modulation. The held-out score above can't see that difference, since its filter removes everything slower than a day: Mf's modulation is about 40% of its amplitude over the nodal cycle ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), p. 41), which Schureman's and IHO's corrections follow and Foreman's don't.

**The constants themselves.** Against Schureman's, IHO's M2, O1, Q1 and Mf agree within 0.13% and J1 within 0.6% at every gauge, and M1 is 5 to 7% smaller. That is with the engine's corrected IHO factors for M2, O1, Mf and J1 ([slackwater#654](https://github.com/openwatersio/slackwater/pull/654), [slackwater#655](https://github.com/openwatersio/slackwater/pull/655)): before 2.0.0, the same fits gave an O1 and Q1 0.8% smaller, an Mf 3.4 to 6% smaller and a J1 8 to 9% smaller. Foreman's differ most in Mf, by 1 to 13%, and in the M1 line, which t_tide calls NO1, by 18 to 55%.

### Why Schureman

Prediction skill doesn't settle the choice: no family is best at every gauge, and the differences are about 1% of the residual at most. These do:

- **It is complete.** Schureman gives a closed form for every astronomical constituent in one public-domain manual. The IHO list gives series for eight, and treats the rest as unity or by rules for compound names.
- **The IHO list isn't meant for this.** It says it "is not intended to be used to produce accurate tidal predictions" ([IHO TWCWG 2017](https://iho.int/uploads/user/Services%20and%20Standards/TWCWG/MISC/TWCWG_Constituent_list.pdf)).
- **It doesn't depend on the gauge.** Foreman's third-degree satellites scale with latitude, and the factor is singular at the equator, where t_tide applies "a crude limiting" ([Pawlowicz, Beardsley and Lentz 2002](<https://doi.org/10.1016/S0098-3004(02)00013-4>), p. 932). One family for every gauge keeps fits comparable.
- **It is what the largest sets to compare with use.** NOAA's constants and predictions use Schureman's factors, as the FES tide models do, so a fit can be compared with either without a term for the family. [Parker (2007)](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf) gives NOAA's reasons for node factors over satellite sums on p. 149.
- **Fitting costs the same.** A 19-year fit of the first three lists takes 24 to 31 seconds under Schureman's or IHO's corrections and 29 to 40 under Foreman's, and the residuals agree within 0.1 mm.

### What it costs

- **Comparison with TICON.** TICON's constants match no one family ([Reference scores](#reference-scores)): its O1, Q1 and Mf agree with a Schureman or IHO fit of the same levels, and its J1 reads 8% below one. Its M1 and OO1 agree with none. A comparison of constants across the two has to allow for that, constituent by constituent.
- **Diurnal gauges.** At Honolulu, Foreman's corrections leave 0.2 mm less RMS in the held-out residual than Schureman's, about 1% of it. At Pensacola they leave 0.1 mm less, which is within noise.
- **Use in t_tide or UTide.** Those predict under Foreman's set, and a Schureman fit used there differs by 3 to 8 mm RMS at these gauges. Direct reuse there would also need t_tide's own definitions of SA, S1 and M1, and only the constituents in its table. A user who needs exact agreement refits the series under Foreman's set, which the store's levels allow.
- **A limit every family shares.** All three assume the nodal modulation the equilibrium tide has. Observed modulation departs from it in shallow water ([Amin 1985](https://doi.org/10.1111/j.1365-246X.1985.tb05138.x); [Feng, Tsimplis and Woodworth 2015](https://doi.org/10.1002/2014JC010312)). A 19-year window averages the modulation out of the fitted amplitude, but a prediction for one year carries the assumption.
- **M1 and L2.** M1 is several lines, defined and corrected differently in each family ([Woodworth 2019](https://os.copernicus.org/articles/15/431/2019/)), and L2 shares its frequency with 2MN2, whose node factor differs ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), pp. 59–60). Their constants depend on the family more than any others. The [calibration](results/fit-calibration.md) shows both against NOAA's constants.

### Other families

The fit's row names its corrections so that constants fitted under another family can be published beside these where a use calls for them, such as Foreman's for t_tide and UTide. A second family adds a second fit of the window to a station's work.

### What is still to measure

Five gauges and one held-out year each. A gauge on the equator, where Foreman's latitude factor is held at 5°, and a second year at each gauge would show how far these results carry.

## Scores

The held-out year is scored the same way for any constants:

- **Tidal-band RMS.** Observed minus predicted at the values a fit reads, one for each hour, each counted in the hour nearest it, after a Godin filter (running means of 24, 24 and 25 hours) removes everything slower than a day. The filter also removes the long-period constituents, so this score can't see them. The filter reads across gaps of up to 3 hours along a straight line, where no 33 hours among the 71 a residual rests on lack more than 3, and scores only hours that have values, so a record that lacks single values, as BODC's lacks one hour in 31 (erratum `bodc-erddap-gaps`), is still scored. Without that, one missing hour takes the 70 hours around it out of the score. [Removing runs of hours from six records](results/gap-bridging.md), 30 hours apart, and reading across them moves the score on the hours left by at most 0.23 mm for runs of up to 3 hours, at Anchorage, where it is 182 mm, and by under 0.1 mm in two years with hurricanes; runs of 12 hours move it by up to 1.7 mm. The hours a record's own gaps return are scored like any others, so a year whose gaps fell in a storm scores higher: Key West's 2005 goes from 23.3 to 31.6 mm, with October's returned hours, the month of Hurricane Wilma, at 101 mm.
- **Variance explained.** One minus the residual's variance over the observed levels', both after the same filter.
- **Bands.** The residual's RMS in the diurnal, semidiurnal, quarter-diurnal and sixth-diurnal bands.
- **High and low waters.** One picker finds the turns of the observed series and of the prediction at the same times, through three neighboring values at their own times, so both are picked the same way, as [Parker (2007)](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf) requires of such a comparison (§3.9.1, pp. 129–130), and the time and height differences of matched turns are reported.

One year decides each score, so an unusual year can move it.

Each fit also says what it leaves in the years it read:

- **The same RMS over the fitted years** (`fitted_rms_m`), and the held-out year's over it (`held_out_ratio`). A fit predicts a later year a little worse than the years it read. A ratio well above one can be a tide that changed between them. Of 121 gauges fitted over 19 years, the ratio was between 1.00 and 1.07 at every gauge but Hamburg, where the Elbe has been deepened and it was 1.26. The held-out year's weather and a fault in its values raise the ratio too, so it marks a station to look at and doesn't say why.
- **Lines left in the residual** (`residual_lines`, `residual_lines_rms_m`). The spectrum of the fitted years' tidal-band residual is read from 0.5 cycles a day up, and a line is a bin whose power is at least ln(bins / 0.05) times the running median around it, the level any bin of white noise reaches in 5% of spectra. Lines that stand are tide the constants don't hold: constituents the catalog doesn't name, or ones whose size or timing changed over the window. The noise near a large constituent rises above the median around it, so a few lines there aren't missing constituents.

### Reference scores

The constants [slackwater-database](https://github.com/openwatersio/slackwater-database) holds for the same gauge are scored on the fit's held-out year by the same code, on the same hours, into `<source>/references.parquet`: a row per fit and record. A reader comparing the two has the fit's score in `<source>/fits.parquet`, the record's here, and the standard error of the difference of their residual variances, taken from 30-day blocks as in [What was measured](#what-was-measured). No row says which is better.

**Which records.** A record counts as the station's gauge on what the store records, never on position or name alone ([`src/fit/reference-links.ts`](../src/fit/reference-links.ts)):

- `id`: the record carries the station's own ID in its source and is within 10 km of it, as a NOAA record does for a CO-OPS station, and a TICON record for the GESLA file it was analyzed from.
- `levels`: the record carries the ID of another series of the gauge (`same_as`) whose hourly levels agree with the station's within 1 cm RMS with no lag in `matches.parquet` ([Stations](stations.md#gauges-in-more-than-one-source)). That comparison covers the latest years in which both series have good or preliminary values, which can be well before their ends where later values are flagged, so it shows the two were one series over those years. It doesn't cover the years the record was analyzed over.

A record reached only through a link nothing has compared isn't scored, since series linked along one estuary can be different gauges. That includes a station's `tide_station` where it was taken from such a link. A record linked either way is scored where the database accepts it or keeps it only as another's duplicate, and one it rejects for its constants, clock, datum or range isn't. A record of a GESLA file whose values are another gauge's has none, and neither does a record of a database source whose IDs name no series in the store (`seriesOf` in [`src/datums.ts`](../src/datums.ts)). A withheld series links nothing.

**Under its own corrections.** Each record is predicted under the nodal corrections its constants were fitted with, where those are known: Schureman's for NOAA. The fit is predicted under its own. Where they aren't known, the record is predicted under the IHO's, which slackwater-database's predictions use by default, and the row says the corrections are assumed (`node_corrections_assumed`). The reference scores predict under Schureman's and the IHO's corrections only, so a record fitted under Foreman's is scored under an assumption.

**TICON's corrections are assumed.** TICON-4's manual names none and refers for its method to [Piccioni et al. (2019)](https://doi.org/10.1002/gdj3.72). Four TICON records, each refitted from its own GESLA file over the span the record gives with the record's constituents ([`scripts/ticon-corrections.ts`](../scripts/ticon-corrections.ts)), come back under no one family:

| Gauge                                                    | Latitude | Span         |
| -------------------------------------------------------- | -------- | ------------ |
| Mornington Island (`mornington_island-h074011a-aus-bom`) | 16.7°S   | 2007 to 2016 |
| Vung Tau (`vung_tau-383a-vnm-uhslc_rq`)                  | 10.3°N   | 1986 to 2002 |
| Winchelsea Island (`winchelsea_is_bc-7935-can-meds`)     | 49.3°N   | 1967 to 1982 |
| Sandy Cove (`sandy_cove_bc-7786-can-meds`)               | 49.3°N   | 2009 to 2025 |

Refitted amplitude over TICON's, across the four:

| Constituent | IHO            | Schureman      | Foreman        |
| ----------- | -------------- | -------------- | -------------- |
| O1          | 1.000          | 0.999 to 1.000 | 0.999 to 1.000 |
| Q1          | 0.998 to 1.000 | 0.998 to 1.000 | 0.995 to 1.007 |
| Mf          | 0.975 to 1.001 | 0.976 to 1.001 | 0.859 to 1.181 |
| J1          | 1.086 to 1.092 | 1.085 to 1.092 | 1.054 to 1.105 |
| M2          | 0.999 to 1.000 | 0.999 to 1.000 | 0.999 to 1.000 |

O1, Q1 and Mf come back under Schureman's corrections and the IHO's, and J1 under none. J1 comes back within 0.2% with the factor constant the IHO list prints, 1.1029, which the engine used before 2.0.0 and corrected to 1.0129 ([slackwater#654](https://github.com/openwatersio/slackwater/pull/654)). M1's phase is 65° to 95° from TICON's under every family, though TICON's manual gives M1 the Doodson number the engine's has, and OO1's is up to 24° off. So no family the engine predicts under reproduces a TICON record, and the M1 line costs one the most: over a year, the curve of TICON's diurnal and faster constants is 16 to 44 mm RMS from the curve of the same family's refit at these gauges, and 3.5 to 7.6 mm without M1 and OO1. The choice between the two families moves that by under 1 mm. These four gauges have a diurnal tide of 0.45 to 0.88 m in K1 and O1; where the diurnal tide is small, as at Kungsvik and Cuxhaven, M1 is too.

**What a row carries.** The record's ID and source, the `@slackwater/database` release its constants were read from, a digest of those constants, how the record is linked, the corrections it was predicted under, and whether the span it says it was analyzed over includes the held-out year (`seen`), which then favors it over the fit. A score describes a record only while its constants have the row's digest. It holds none of the record's values, and is measured against them, so each row also carries the record's license, whether its terms allow commercial use, and its credit.

**When they are taken again.** With the fit, whenever the station is fitted. Without fitting, when a release changes a linked record's constants, its terms or whether its analysis covers the held-out year, a record joins or leaves the gauge, or the link to one changes: the held-out year is read as the fit read it, and the scoring stops if the fit's own score no longer comes out as its row says. Each row carries its fit's `version` and `fitted`, a reader joins on both with `id`, and rows that don't match the fit's are taken again.

## Tidal datums

Each fit with constants has a row of tidal datums in `<source>/datums.parquet`, reduced by [`@slackwater/datums`](https://www.npmjs.com/package/@slackwater/datums) ([`src/fit/datums.ts`](../src/fit/datums.ts)). A row names the fit it was reduced from by `version` and `fitted`, and joins it on `id`, `version` and `fitted`; a row from an earlier fit stays until a reduction of the station's new fit succeeds. It gives every datum as a height in meters above the station's zero: its `datum` in its current epoch, which the fit moved every epoch's levels into. The package's README lists what it computes, which of its rules are its own and which are an agency's, and its limitations. Publish reads the file for three things: `stations.parquet` takes a station's set of tidal datums from its row, where the row is its current fit's ([`stationFit`](../src/fit/datums.ts), [`src/datums.ts`](../src/datums.ts)); it compares a station's LAT, MSL and MLLW in `datums` with its fit's (`datum_differs_from_fit` in `checks.parquet`); and it tests a fixed chart surface, `SKN` or `CD`, against the LAT of the station's own fit before naming it the station's `chart_datum` ([Chart datum](https://stillwell.openwaters.io/docs/guides/datums/#chart-datum)). For that test an earlier fit's row still gives the LAT while the new fit's reduction is due.

**Observed datums** are NOAA's first reduction ([Computational Techniques for Tidal Datums Handbook](https://tidesandcurrents.noaa.gov/publications/Computational_Techniques_for_Tidal_Datums_handbook.pdf), §2.6 and §3.1): MHHW, MHW, MSL, MTL, MLW and MLLW, each a mean over one window, with high and low waters tabulated by the method of NOAA's Tidal Analysis Datum Calculator ([NOAA Technical Report NOS CO-OPS 085](https://tidesandcurrents.noaa.gov/publications/techrpt085.pdf), §2.2).

- **What it reads.** Every measured value from the start of the fit's window to the end of its held-out year, final or not: values flagged good or preliminary. Interpolated, suspect and bad values stay out, so a gap a source filled is a gap here, and the package fills it or not by its own bounds rather than counting the source's fill as observed. Flags combine to the worse of the source's and QC's, and preliminary is worse than interpolated, so a value a source marks both provisional and estimated, as USGS can, is stored as preliminary and read as measured, outside the package's bounds.
- **At what spacing.** Every value at least 4½ minutes after the one before it in its year file, which leaves a 5-, 6- or 10-minute series whole, with each stamp within 15 seconds of its mark, and thins a 1-minute one to every fifth value. Each epoch's files are thinned on their own, so where a rejected epoch's values overlap another's, as they rarely do, both can be read. NOAA tabulates from 6-minute values, and the package takes a tide's height from a cubic over 2.5 to 6.5 hours of a series finer than 15 minutes. Thinning keeps 19 years of a 1-minute gauge within a fit's worker, where the whole series would take about 4 GB.
- **Window.** The longest run of complete UTC calendar months that is a whole number of years, the latest on a tie, within the 19 years up to the last complete month read. A month is complete when every hour has a value, measured or filled. The row gives the window, its months, and its observed and filled hours. The store has no shared epoch: each gauge's window is its own, and none is brought to a National Tidal Datum Epoch through a control station, as NOAA does for a series shorter than 19 years.
- **Gaps.** The fit's constants, predicted under the corrections they were fitted with, fill gaps of up to 23 hours from the prediction plus the residual interpolated across the gap, within the package's bounds: the residual at the two edges agreeing within 0.1 m, and no more than 72 such hours a month.
- **Too little record.** A station with no whole year of complete months, or none with a high and a low water, has a row with its `reason` and no observed datums. That is the package's rule, and no other threshold applies.

**Predicted datums** come from the fit's constants predicted over 19 years, the epoch the package pins (`DATUM_EPOCH`, 2007 through 2025), on top of the fit's `z0_m`, under Schureman's corrections: HAT and LAT, the Large Tide levels HHWLT and LLWLT, MHHW to MLLW of the predicted turns, MHWS and MLWS, NLLW and ALLW, and TLT. Those are the datums a station's chart datum is chosen among, by country ([`src/chart-datum`](../src/chart-datum)). Another 19 years gives other extremes, so the epoch is the same for every station, and the row records it. The prediction rides on the fit window's mean level, so its MSL is `z0_m`, which differs from the observed MSL by the change in mean level between the two windows.

**When they are reduced again.** With the fit, whenever the station is fitted, since a row describes the fit it was reduced from; the earlier fit's row stays until that reduction succeeds. Without fitting, when the version of `@slackwater/datums` or the step's method changes. A fit read under other epochs than the station has now, as one whose refit failed after the source moved the station's zero, has its datums wait for the next fit, since its mean level was read under the old conversions. Reducing a station's 19 years of 6-minute values takes a few seconds, and its heap peaks between 400 and 600 MB; a 1-minute gauge's, thinned to every fifth value, peaks near 750 MB.

### What was measured

Twenty CO-OPS gauges, fitted on 2006 through 2024 from the first three lists cut at a ratio of 2 and held out on 2025, from Kwajalein and Honolulu to Anchorage and Eastport.

**Against NOAA on the same months.** NOAA publishes each month's MHHW, MHW, MSL, MTL, MLW and MLLW from its own tabulation of the same gauge. Averaged over each station's observed window, the reduction here agrees with them as follows, in millimeters (here minus NOAA):

| Datum | Mean | RMS | Largest |
| ----- | ---- | --- | ------- |
| MHHW  | 0    | 4   | 10      |
| MHW   | 0    | 4   | 8       |
| MSL   | 0    | 1   | 1       |
| MTL   | 1    | 4   | 11      |
| MLW   | 1    | 9   | 30      |
| MLLW  | 2    | 9   | 34      |

The largest are at Anchorage (`coops/9455920`), whose mean range is about 8 m, with MLW and MLLW 30 and 34 mm high, and Galveston's Pier 21 (`coops/8771450`), with MLW 18 mm low. Neither is explained. Every other datum at every other gauge is within 10 mm. The windows run from 7 to 19 years.

**Against NOAA's National Tidal Datum Epoch.** NOAA's published datums are for 1983 through 2001, and each gauge's window here is its own latest years, so they differ mostly by the change in mean level: MSL is 3 to 156 mm higher at 18 of the gauges, and 46 and 9 mm lower at Anchorage and Unalaska (`coops/9462620`). The mean range, MHW minus MLW, is within 20 mm of NOAA's at 16 gauges; it is 118 and 121 mm larger at Eastport (`coops/8410140`) and Anchorage, 47 mm larger at Philadelphia (`coops/8545240`) and 36 mm smaller at Boston (`coops/8443970`).

**HAT and LAT.** Predicted from NOAA's own constants over the same 19 years with the same code, HAT and LAT fall within 25 mm of those predicted from the fit's constants at 12 of the 20 gauges. Seven differ by 26 to 70 mm, the most at Eastport, Philadelphia and Boston, where the fit's M2 is 20, 16 and 5 mm larger than NOAA's. At Anchorage the fit's LAT is 176 mm higher; NOAA's constants there have 120 constituents and the fit's 75, and which difference accounts for it isn't measured.

**Against Kartverket.** Twenty-four Kartverket gauges, fitted on up to 19 years before 2025 and held out on 2025, against the datums Kartverket's `stationlevels` gives, as heights above chart datum. Kartverket's MSL is the mean over 1996 to 2014, and its other datums come from constants analysed over 2006 to 2020. MSL here is 5 to 32 mm higher at most gauges and up to 10 mm lower where the land rises fastest (RMS 18 mm at the 23 gauges other than Ny-Ålesund). The difference is sea level change between the two windows: a regional rise of 3.75 mm a year, fitted to these gauges, less the land uplift Kartverket gives for each gauge, times the years between the windows' centers, leaves an RMS of 5.5 mm and at most 13 mm. HAT, LAT, MHWS and MLWS from the prediction differ by an RMS of 23, 24, 18 and 17 mm. Ny-Ålesund (`kartverket/NYA`) is 59 to 85 mm below Kartverket on every datum. Kartverket gives no uplift rate there, and closing the gap in MSL would take about 12 mm a year, so it isn't explained. Kartverket's MHW, MLW, MHWS, MLWS and MHWN are MSL plus or minus M2, or M2 and S2, to within 1 cm at all 33 of its stations, though its descriptions call MHW and MLW the means of all high and low waters over 19 years. They aren't compared.

**Thinning.** At two LINZ gauges recorded every minute, Port Chalmers and Wellington, four years read whole and thinned to every 5 minutes give the same window and the same observed datums within 1 mm.

## Calibration

The [fit calibration](results/fit-calibration.md) fits NOAA CO-OPS reference stations from the store and compares the constants with the ones NOAA publishes for the same gauges, which NOAA analyzed from its own observations of them under Schureman's corrections. It is the fits' independent reference, and it is run again whenever the method changes ([Checks](contributing/checks.md#fit-calibration)). It compares NOAA's own analysis years and the standard 19-year window, takes the method apart one step at a time between NOAA's and the store's, and scores every set of constants on the held-out year. Its summary says what agrees, which constituents differ and why, and what it found wrong.

The [Kartverket calibration](results/kartverket-calibration.md) does the same against the constants Kartverket publishes for its gauges, fitted Kartverket's way: Foreman's corrections at the gauge's latitude, without robust weights, over Kartverket's period. It is a second agency's constants and a second family of nodal corrections through the same engine.

The calibration against NOAA also fits each gauge from the first three lists alone ([`CANDIDATES`](../src/fit/candidates.ts)) at the same cut, and reports what the rest of the catalog changes on the held-out year and on a year neither fit read. A large tide in shallow water has energy on lines those three lists leave in the residual.

## What the IHO asks a publisher to state

IHO Resolution 2/1977 asks for the station's position, the source, dates, time zone and duration of the data analyzed, the datum connection, amplitudes in meters and Greenwich phase lags in degrees, and the organization responsible. The fit gives the mean level its constants ride on (`z0_m`) in the station's datum, and `stations.parquet` gives that datum's offsets to others. [Resolution 1/2019](https://iho.int/uploads/user/Services%20and%20Standards/TWCWG/TWCWG5/TWCWG5_2020_3.2.1_EN_IHO_Reslution_1-2019_v1.0.pdf) adds the dates of the series analyzed and the name of the analysis program. Neither asks for the nodal corrections, which the fit files also give.
