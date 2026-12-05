# Migrations

Each file here is the work a merged change needs done to the public store, which the [Migrations workflow](../../.github/workflows/migrations.yml) runs once, one step at a time, after the merge ([Operations](../../docs/contributing/operations.md#migrations)).

A change to a `flagged` erratum's span or stations, a new one, or one that retires or stops being `flagged`, needs no migration where the source may be redistributed: the [Apply errata workflow](../../docs/contributing/operations.md#errata) requalifies and publishes it, and waits for any migration not yet done that touches the source. A migration is for the rest: a datum epoch or split in a source's `overrides`, a refetch, an erratum whose handling is `corrected`, `dropped` or `refused`, a `flagged` one with no span, which its adapter works out, `delete-years`, `withhold`, `drop`, `matches`, `links` and the bounds.

Name a file `YYYYMMDD-what-it-does.ts`, with the date it's written. A migration runs once after it merges, whatever its name, and migrations that touch the same thing run in name order. The record knows a migration by its name, so never rename or reuse the name of one that has started: a new name runs again, and a failed or unfinished migration whose file is gone stops every migration until it's restored or skipped. It exports a `Migration` from [`src/jobs/migrations.ts`](../jobs/migrations.ts):

```ts
import type { Migration } from "../jobs/migrations.ts";

export default {
  description: "Drop impossible water levels from USACE",
  touches: ["usace"],
  steps: [
    { ingest: "requalify usace 01234,05678 1982 2027", timeout: 240 },
    { ingest: "compact usace --rebuild-bounds" },
    {
      check: "no USACE year file holds a level under -100 m",
      async verify(store) {
        // read back what the steps wrote, and throw when it's wrong
      },
    },
  ],
} satisfies Migration;
```

A step is `ingest` arguments, which run as `node scripts/ingest.ts <arguments>` in the step's source's `store-<source>` concurrency group (`matches` and `links` in the group of that name, as Monthly's jobs do, and a command without a source in `store`), waiting in its queue behind whatever runs there, `drop`, `withhold`, `misplaced` and `delete-years` included, or a `check`, which reads back what the steps before it wrote and throws when the store is wrong. A `timeout` is in minutes: 180 by default for an `ingest` step, 30 for a check, at most 360. A migration's first step is not a check.

- A `withhold` or `drop` step is followed by a `matches --prune` and a `links --prune` step, which take the stations' rows out of `matches.parquet` and `links.parquet`, as the Ingest workflow's prune jobs do after either.
- A step passes no `--accept-*` flag or `--dry-run`, since those accept whatever the source reports when the step runs, long after the review. A requalify with a `--budget`, as `analyze --requalify` always has, takes one of at least its timeout, so it never stops early and succeeds. `npm test` parses each step as `scripts/ingest.ts` would and checks the words its command takes.
- The workflow runs each migration the record doesn't have as done, once, whenever it merges, one step at a time, and records its steps in `.state/migrations.json` in the store. Migrations that share nothing run at the same time, each one step at a time: a run takes one step, and other runs take other migrations' steps while it waits in its group or runs. The order is a migration whose step a run has taken, then one partway through its steps, one that was retried after those that weren't and, within each, one with measuring still to do after one without, then the rest by name. A migration is queued behind any before it that touches something it touches, so it starts once that one is done. One that declares no `touches`, as those named before 20261208 may, or an empty one, runs alone: it is queued behind every migration before it, and every one after it behind it, since nothing says what its checks read.
- A migration named from 20261208 takes no `misplaced` step: it drops rows only once the published list has stood for hours and fails while any waits, so leave the rows to Compact daily, which drops them once the migration is done. `npm test` refuses one.
- `touches` is what a migration writes: each source its steps name, `links` for a `links` step and `matches` for a `matches` step, and any other source whose state it depends on, such as one its check compares against. It is all that keeps another migration's steps from running beside this one's, so a source a check reads and `touches` lacks can be read while another migration writes it. `publish` isn't one: it rebuilds its files from whatever the lists hold, as Compact daily and Monthly do whether or not a migration is waiting. `npm test` requires it of a migration named from 20261208, and the workflow goes by what the steps write as well, so a declaration can add to that and never take from it.
- A failed step fails its run and holds its migration, and every other that touches something it touches, until it's retried or skipped. A migration waiting behind it holds those named after it that share something with it. So two migrations on one source run in name order and neither's steps run between the other's, while the rest go on. A `skip` of a migration whose step a run has taken applies at once: that step goes on, its result isn't recorded, and no later step runs. Until that run ends the migration still counts as before the others, so nothing it holds back starts beside the step, and Apply errata waits as long for what it touches.
- A migration with a `matches` or `links` step still to run without `--prune` reads every source, so it also waits while any source is held, a `links` one while `matches` is held, and once retried it goes after other retried migrations under way. It is queued behind every migration before it that writes a source, and every migration after it that writes one is queued behind it, so no migration writes a source while it measures.
- A `compact` step goes on where no live station has values in the days it folds, which Compact daily fails on once its own six days are empty. A step otherwise fails where its command does.
- The workflow reads each migration's steps when a step starts, and the record keeps only a step's number, so edit a migration only before it starts, or to fix the step that failed, keeping the number and order of its steps, merged to `main` before it's retried.
- Each run while a migration is failed names it, and those waiting, in its summary, and an issue titled "Migrations are stopped" opens when the failure lasts ([Operations](../../docs/contributing/operations.md#migrations) says when). Run the Migrations workflow with `retry` and the migration's name to run the step again, or `retry` and `all` after a failure they share, such as an outage, or with `skip` to mark the migration done without its remaining steps, a decision to make once they can't or needn't run. A skipped migration holds nothing, so Compact daily then drops its sources' rows outside their epoch's span (`misplaced`): where its check found a split wrong, first merge the fix, refresh the source's list, publish, and deal with any values written under the wrong split.
- `baseline` begins the record with the last migration already done, which marks it and every migration named before it done: dispatch the Migrations workflow with `baseline` and that migration, or `none`, or run `node scripts/migrations.ts baseline <id|none>` with the store's credentials. Until a record exists no migration runs, so a store that never had one doesn't run them all, and a "Migrations are stopped" issue says so.
- `.state/migrations.json` holds a row for each migration that has a step recorded: its `id`, the next `step`, its `state` (`running`, `done` or `failed`), the `error`, when it was `updated`, and what it `touches`, with `retried` on one retried since its last step succeeded and `claimed`, the ID of the Migrations run that has taken its step, until that step is recorded. A step whose run ended without recording it, as one cancelled before it started, is taken again by the next run; a row that only that claim began goes with it. More than one row can be `failed`, and `running` ones can sit beside them. A migration that's waiting or queued and hasn't started has no row; `node scripts/migrations.ts list` says what it waits or is queued behind. It prints the record of the store `STILLWELL_STORE` names, and fails where that store has none.

## What CI checks

`npm test` reads every migration with no store. Besides the rules above, a migration named from 20261208 has a `check` step, and only `publish` steps follow its last one, so no write but a `publish` comes after the last read-back.

The `rehearse` job of [CI](../../.github/workflows/ci.yml) runs [`scripts/rehearse.ts`](../../scripts/rehearse.ts) on each pull request that changes a file under `src/` or `scripts/`, against the public store with no credentials, so it only reads. Everything no step still to run writes is in the store already, so the job looks for what is wrong there. It rehearses each migration the record doesn't have as done that the pull request names, by changing its file or a file under `src/sources/` of a source it touches, from the first step the record doesn't have as done:

- A `requalify` step that names stations and reaches into the span of a `flagged` erratum on one of them leaves no year of that span unflagged. Each year of the span the store holds for the station is one a `requalify` step still to run covers, or holds the span's levels `suspect` already. An end year is exclusive, so `1997 2002` stops at 2001. Where the migration's file cites the erratum, by its ID or by checking every erratum of its source, the job fails, since its check reads the span; where it doesn't, the job warns, since the [Apply errata workflow](../../docs/contributing/operations.md#errata) may be what flags the rest. A `backfill` and a step with `--shard` cover nothing, a step that names `all` isn't read, and the job warns of a station whose inventory rows can't answer and of the station-years past the 300 it reads.
- A check throws an `Error` of its own that says what the store holds. One that throws a `TypeError`, a `ReferenceError`, a `RangeError` or a `SyntaxError`, wrapped or not, or whose process dies, fails the job whatever is left to run, even where its steps would have written what it tripped on.
- A check with no `ingest` step left to run before it fails the job where it fails on the store as it is. That is a failed check whose fix the pull request carries: the retry reads the same store.
- A migration the record has failed or under way keeps its file: the job fails where the pull request removes or renames it, and warns where the checkout lacks it for another reason, such as a branch behind `main`.

A migration the record has failed is rehearsed whatever the pull request changes, since its fix can lie in any code its check calls. Where the pull request doesn't name it, what the job finds is a warning, a store it couldn't read included: the failure is `main`'s, not the pull request's. The migrations the pull request names are rehearsed first.

Each check runs in a process of its own for at most 10 minutes, and all of them for 35. One stopped there, or not run because the time was spent, is a warning, and proves nothing. So is a check that passes before its steps have run, since it can't tell their work from none.

What the job can't show:

- That a check expects the right thing of values its own steps write: the day a backfill's first value falls on, the flags a requalify leaves, the hours two records share once one is refetched. A check with steps still to run before it stops at the first thing they haven't written, and the job reports where and goes on. Only a run of the steps shows the rest, which is the local read-back [Rigor](../../CONTRIBUTING.md#rigor) asks for before review.
- What a source's service answers when a step runs.
- Anything about a check that lists the store's files, which HTTPS can't.

Where the store can't be read the job fails with exit status 2 and says it proved nothing; run it again. To rehearse by hand:

```bash
STILLWELL_STORE=https://stillwell.openwaters.io node scripts/rehearse.ts --base origin/main
```
