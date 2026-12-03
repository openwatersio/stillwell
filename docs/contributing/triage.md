# Triage rules

A report of something wrong in the store gets one of the outcomes below, chosen by what the data shows. Whoever triages it, a person or an agent, applies the rule for its class and records the outcome where the rule says. A report that fits no class goes to a maintainer, and the answer becomes a rule here. Every rule in [CONTRIBUTING.md](../../CONTRIBUTING.md) applies, [Rigor](../../CONTRIBUTING.md#rigor) first: an outcome that hides a problem is worse than one that leaves it visible.

## The test

The store holds the highest-quality water level readings that exist for each gauge. Every outcome below is judged by that: a change is made when it brings the store closer to it, at whatever size, and refused when it would replace a better reading with a worse one or with none. Size, cost and the number of stations are reasons to schedule a change, not to ask whether to make it.

## Before applying a rule

1. Read the store as it is today. A report describes the store when it was written, and many are fixed or changed by the time they are read.
2. Search the errata, the source's README, open pull requests and issues for the station and the span. A report something already covers is closed with a pointer to it.
3. Reproduce the problem from the store's files with a query that someone else can run. A report that can't be reproduced is closed as not found, with the query.

## Rules by class

### Missing values the source serves

- **Evidence:** a fresh fetch of the span, with `STILLWELL_CACHE` pointed at an empty directory so that no cached response answers it, returns values the store doesn't hold.
- **Outcome:** refetch the span, on two conditions that whoever triages checks before dispatching, since [backfill](ingest.md) checks neither. In every month the run writes, the source's reply loses no stored timestamp whose value isn't `bad`, and replaces no good stored value with one that fails QC's limit rule or its range rule, the outlier check against the series' own range ([`src/qc.ts`](../../src/qc.ts)). A station with a month that fails either condition is left out of the run, by naming only the other stations, and reported. Backfill replaces every month the reply has any value for, though at a source that sets `keepsStored` it keeps the stored levels at times the reply lacks. Pass `--refetch` where backfill would otherwise skip a year as complete.
- **Where it belongs:** the source's scheduled re-read. A source that fills gaps late needs a re-read window in its `schedule`, sized to how late it fills them, so that a gap closes without a report. A gap that needs a hand-dispatched refetch is a sign the window is too short or missing, and the fix is the window. A scheduled re-read doesn't check the two conditions.

### Missing values the source doesn't serve

- **Evidence:** a fresh fetch of the span returns nothing, or the source's own file has no values there.
- **Outcome:** none to the data. Station pages and `missing_years` should show that the years hold no data at the source, not that they are waiting. Check that they do: `missing_years` counts an empty year as had only where the empty answer is sure ([Running ingest](ingest.md)), so a year the source doesn't serve can still show as awaiting backfill. A span the source once served and withdrew is an erratum, because a reader who has the older values needs to know.

### Stored flags older than the source's

- **Evidence:** the source serves a span with different flags than the store holds, such as a year the store holds `preliminary` that the source has since reviewed.
- **Outcome:** the same refetch, under the same conditions. Where the source still serves the span unreviewed, nothing changes in the data, and the source's README says how late it reviews.

### A sensor fault the source publishes as good

- **Evidence, any one of:** levels no gauge at that site can record (beyond the station's own ten-year extremes by more than its tidal range plus 1 m); a sustained difference from an independent record of the same water; a tide that stops or clips while a neighbor's continues; the source's own later flag or notice.
- **Outcome:** a `flagged` erratum over the span the evidence bounds, with a check and a migration, and a report drafted for the agency. Values that only look odd, with none of the evidence above, are not flagged: they go in the README as a known limit.
- **Not an outcome:** a change to a QC rule so that the fault is caught. A fault that a rule should have caught is recorded in [the QC notes](../qc/README.md) as a case for that rule, and rules change on a benchmark over many stations, not on one gauge.

### A step in a gauge's zero

- **Evidence:** the mean, the low-water envelope and the high-water envelope all move by the same amount between two values, or across a data gap, and stay moved. A change in the mean with the low-water envelope in place is river flow or season, not a step.
- **Outcome:** a datum epoch at the step, or at the gap when the data can't date it, so each epoch's files hold one zero, and fits and datums combine epochs only where a `to_current` converts one to the other. An erratum alone is not enough: it leaves both zeros under one label.
- **Size:** steps of 0.5 m or more are settled from the gauge's own record. Smaller steps need a second record of the same water.

### A source changes which sensor or series it publishes

- **Evidence:** two records of one gauge that agreed stop agreeing in offset or gain from a date, and the source's processed product follows the other one.
- **Outcome:** the adapter reads, for each period, the series the source's own processed product follows, with a datum epoch where the two differ in zero. A record never passes between instruments inside one epoch.

### A workflow or migration that fails

- **A network error or timeout at the source:** run it again once: rerun a failed job, or for a migration step dispatch Migrations with `retry`, since re-running a Migrations run does nothing. A second failure is a report.
- **A migration step that fails its check:** the check is a finding. Fix the migration or the data it describes in a pull request, then retry the step. Only a maintainer marks work done without running it, with `skip` or `baseline`.
- **A list refresh that returns no stations, or in which the source retires some:** neither takes a station out of the stored list. An empty fetch leaves the list as it was, and a station the source retires stays, marked inactive. An empty list is a defect in the adapter or a change at the source, and gets a fix that makes each skipped gauge log its reason.

### A defect in a script or a check

- **Outcome:** a pull request with a test. Small ones are batched. A defect in a check that could let a wrong value pass, such as a check that samples part of a span, comes before the others.

## Running workflows

An agent working for a maintainer dispatches, reruns and retries this repository's workflows without asking: an Ingest run for a refetch or a publish that a rule above calls for, a failed job, and `retry` or `next` on Migrations. It watches the run to its end, reads the result back from the public store, and says what it ran in its report. It never asks a maintainer whether to dispatch, and never tells another agent to ask.

`skip` and `baseline` on Migrations mark work as done without running it, so a maintainer runs those.

## What a maintainer decides

- A change to a published column, a QC rule, or what a flag means.
- Deleting values the source no longer serves.
- A source's terms, and any message to an agency.
- A judgment the evidence leaves open after the steps above. The report says what was measured and what would settle it.
- Merging every pull request, which is where an outcome that changes the repository is reviewed.

## Recurring classes

A class that has needed the same outcome three times gets a check that finds the next case without a report: a scheduled scan, a comparison that runs after each Monthly run, or a re-read window. The check's findings are worked in one batch per source. One report and one pull request per gauge is how a class is handled only until its check exists.
