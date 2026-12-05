# IGN Coruña clock offset spans

IGN's hourly Coruña levels run off two neighboring gauges in six spans, by 5 to 20 minutes. The store flags those spans `suspect`, one erratum each, and leaves the rest of 2000 to 2023 to ordinary QC.

## Method

Three instruments read this water: IGN's ACOR1, IEO's gauge (UHSLC 830) and Puertos del Estado's REDMAR gauge (`cmems/CorunaTG`); see [the identity report](ign-coruna-identity-2026-11-22.md). [`lags.mjs`](ign-coruna-windows-2026-11-28/lags.mjs) fits each pair to each other for every week and month of 2000 to 2023. It reads the second series between its hours by cubic interpolation at lags of up to 90 minutes, one minute apart, and takes the lag where the difference of the two has the least spread. Its output is [`lags.json`](ign-coruna-windows-2026-11-28/lags.json); a positive lag means the first series of the pair is late.

## Rule

- A reference has no vote in a week while it is unsteady: over the 13 weeks centred on that week, its lag against IGN ranges over 20 minutes or more while the other reference's ranges under 10. Each needs 4 weeks of data in those 13. A week with one reference's fit alone keeps its vote.
- A week counts where every reference with a vote puts IGN at least 8 minutes off, in one direction.
- Counting weeks at most 1 week apart form a run.
- A run needs 4 or more counting weeks.
- A span is a run widened through the weeks beside it, a week at a time and across at most 1 week, where every reference with a vote puts IGN at least 5 minutes off in the run's direction. Widened runs that come within a week of each other are one span. A span runs from the start of its first week to the end of its last.

[`spans.mjs`](ign-coruna-windows-2026-11-28/spans.mjs) applies the rule and `lags.mjs` writes the spans into `lags.json`; a test applies it to the committed weeks and holds the flagged spans to the result. The 8-minute, 4-week and 5-minute thresholds are decisions. A 10-minute threshold with the same run rules would drop or shorten several spans. IEO's gauge and REDMAR's differ from each other about as often as IGN differs from IEO, so where both vote, one of them alone does not count against IGN.

The unsteady test takes IEO's vote away in 105 weeks of 2001 to 2005 and 2017, and never REDMAR's. It changes the spans only in 2004, where it joins April to November and lets the span start in November 2003. Windows of 13 or 17 weeks give the same spans with thresholds from 15 to 30 minutes for the unsteady reference and 8 to 15 for the other, in the seven pairs tried; a 9-week window leaves some weeks of 2004 unflagged.

The widening follows the shape of the offsets: each builds over weeks before it crosses 8 minutes and ends in a step back to about 0 (see below), so a span cut at 8 minutes starts after the clock had already drifted. It moves the start of every span and the end of none but 2011's, by a week, and joins the two spans of late 2000 across the two weeks between them, where IGN is 5 and 6 minutes early against IEO. With 4 minutes instead of 5, the spans of 2000, February 2006, November 2007 and October 2011 would start 1 to 8 weeks earlier; with 6, those of 2003, February 2006, November 2007 and October 2011 would start 1 to 7 weeks later. [Monthly fits against a harmonic prediction](ign-coruna-identity-2026-11-22/monthly-clock.json) from the constants of IEO's long record, which take nothing from REDMAR, put IGN 10 minutes early, to the nearest 10 minutes, in every month from October 2003 to November 2004 and on time in September 2003 and December 2004.

## Spans

| Erratum | Span (to before the second date) | IGN against its neighbors | Compared with |
| --- | --- | --- | --- |
| `ign-coruna-clock-2000-09` | 2000-09-30 to 2001-01-20 | 5 to 16 minutes early | IEO |
| `ign-coruna-clock-2003-11` | 2003-11-08 to 2004-11-27 | 5 to 12 minutes early | REDMAR; IEO votes in three weeks and disagrees in one, 24 April |
| `ign-coruna-clock-2006-02` | 2006-02-11 to 2006-05-06 | 5 to 15 minutes late | IEO, REDMAR |
| `ign-coruna-clock-2006-10` | 2006-10-14 to 2007-03-10 | 6 to 19 minutes late | IEO, REDMAR |
| `ign-coruna-clock-2007-11` | 2007-11-10 to 2008-01-19 | 5 to 13 minutes late | IEO, REDMAR |
| `ign-coruna-clock-2011-10` | 2011-10-15 to 2012-05-26 | 5 to 20 minutes late | IEO, REDMAR |

From October 2011 the offset against both references grows steadily from 5 minutes to 20 by mid May 2012, then returns to about 0 in the week of 26 May. Against REDMAR the offsets in 2004, 2006 and 2007 also build and end in a step back. This is the shape of a drifting clock that is reset.

At 19 to 20 minutes the difference from a reference has a spread of 11 to 20 cm, and 1.4 to 1.8 cm once the offset is removed. IGN's levels change by 46 cm an hour (RMS), so 10 minutes is about 8 cm.

The spans hold 24,528 of the 209,544 values, and ordinary QC flags one more outside them, at midnight on 1 October 2019.

## Outside the spans

- Of 1,081 weeks with REDMAR data, 1,080 fit it within 10 minutes. The other, the week of 28 September 2019, is 11 minutes late, where IEO is 7.
- Of 18 weeks with IEO's gauge alone, 17 fit within 10 minutes; the week of 6 April 2002 is at −13.
- 8 weeks meet the weekly test in runs too short to make a span: in 2001, 2002, July 2005 and September 2006.
- No week with a reference has IGN 25 minutes or more from every one. Eight of 1,253 weeks have no reference.

## Limits

- Smaller offsets continue between the spans. From July 2005 to October 2008, in the 30 months outside them, IGN is 4 to 10 minutes late against REDMAR but between 3 minutes early and 9 late against IEO, 5 or less in 27, and the harmonic fits put it 10 minutes late to the nearest 10. IEO's gauge is itself up to 9 minutes late against REDMAR's then, so no reference settles those months, and they stay unflagged.
- From 29 November to 20 December 2003 IEO puts IGN within a minute of its own time, but the unsteady test takes its vote away, since its 13-week window reaches IEO's erratic January and February 2004. IEO votes only in the span's first two weeks, 5 and 8 minutes early, and on 24 April 2004, 1 minute; the widened weeks from 22 November to late March rest on REDMAR alone, 5 to 7 minutes, and on the harmonic fits.
- An unflagged value is not a certified time: the rule asks every reference with a vote to agree that IGN is off.
- The references have no certified clocks. IEO's and UHSLC's records are one instrument.
- IGN has not confirmed its historical time convention (`ign-coruna-clock`), and no timestamp is corrected.

## CMEMS copy

CMEMS's `Coruna2TG` is IGN's gauge, but in the weeks starting 3 and 10 August 2020 it runs 31 to 57 minutes late against IGN, REDMAR and IEO alike, and in August and September 2022 up to 34 minutes late against REDMAR, while IGN fits REDMAR and IEO as usual. Its spans, `cmems-coruna-clock-2020` and `cmems-coruna-clock-2022`, are errors of the copy and do not carry to IGN's own record. These copy figures come from the same fit run on the copy, which `lags.mjs` does not include.

## Reproduce

Backfill `ign` into a local store, then:

```bash
node docs/results/ign-coruna-windows-2026-11-28/lags.mjs <store> <output.json>
```

The references are read from the public store, so a later run reflects any change there.
