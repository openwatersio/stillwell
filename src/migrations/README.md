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
- The workflow runs each migration the record doesn't have as done, once, whenever it merges, one step at a time, and records its steps in `.state/migrations.json` in the store. A migration partway through its steps goes first, one that was retried after those that weren't and, within each, one with measuring still to do after one without; of the rest it takes them by name.
- A migration named from 20261208 takes no `misplaced` step: it drops rows only once the published list has stood for hours and fails while any waits, so run it from the Ingest workflow after the publish. `npm test` refuses one.
- `touches` is what a migration writes: each source its steps name, `links` for a `links` step and `matches` for a `matches` step, and any other source whose state it depends on, such as one its check compares against. `publish` isn't one: it rebuilds its files from whatever the lists hold, as Compact daily and Monthly do whether or not a migration is waiting. `npm test` requires it of a migration named from 20261208, and the workflow goes by what the steps write as well, so a declaration can add to that and never take from it.
- A failed step fails its run and holds its migration, and every other that touches something it touches, until it's retried or skipped. A migration waiting behind it holds those named after it that share something with it. So two migrations on one source run in name order and neither's steps run between the other's, while the rest go on.
- A migration with a `matches` or `links` step still to run without `--prune` reads every source, so it also waits while any source is held, a `links` one while `matches` is held, and once retried it goes after other retried migrations under way.
- A `compact` step goes on where no live station has values in the days it folds, which Compact daily fails on once its own six days are empty. A step otherwise fails where its command does.
- The workflow reads each migration's steps when a step starts, and the record keeps only a step's number, so edit a migration only before it starts, or to fix the step that failed, keeping every other step as it is.
- A fix merged to `main` retries a failed migration, with no dispatch, where it changes the step that failed: an ingest step's arguments, a check's name or the text of its `verify`, comments and layout included, or the step's timeout. A fix anywhere else, as in an adapter, a shared function or a constant the step reads, retries it when the same pull request says what fixed it in the migration's `fixed`, a line of text beside `description`. A failure records a digest of each step and the `fixed` it had, and a run of `main`'s head, before it plans, retries each failed migration whose failed step or `fixed` differs from those. A change to neither, such as a comment outside the steps, retries nothing, so a step that fails again waits for another fix. A failure recorded without its steps waits for a `retry`.
- A fix that also changes the number of steps, or any step but the one that failed, or that leaves the migration unable to run, isn't retried: the steps before the failed one have run as they were, and a change to those after it is a new migration's work. So a fix leaves every other step's text alone, a comment in a `verify` included. Each run says so beside the failure, and the migration stays failed until its other steps are put back or it's skipped; where another step changed only in its text and still does what it did, a `retry` runs the failed step.
- Each run while a migration is failed names it, and those waiting, in its summary, and an issue titled "Migrations are stopped" opens when the failure lasts ([Operations](../../docs/contributing/operations.md#migrations) says when). Where no merged fix retries it, and no run says an edit isn't retried, run the Migrations workflow with `retry` and the migration's name to run the step again, or `retry` and `all` after a failure they share, such as an outage, or with `skip` to mark the migration done without its remaining steps, a decision to make once they can't or needn't run.
- `baseline` begins the record with the last migration already done, which marks it and every migration named before it done: dispatch the Migrations workflow with `baseline` and that migration, or `none`, or run `node scripts/migrations.ts baseline <id|none>` with the store's credentials. Until a record exists no migration runs, so a store that never had one doesn't run them all, and a "Migrations are stopped" issue says so.
- `.state/migrations.json` holds a row for each migration that has a step recorded: its `id`, the next `step`, its `state` (`running`, `done` or `failed`), the `error`, when it was `updated`, and what it `touches`, with `retried` on one retried since its last step succeeded, and on one that failed since, a digest of each of its `steps` and its `fixed` as they were at the failure. More than one row can be `failed`, and a `running` one can sit beside them. A migration that's waiting and hasn't started has no row; `node scripts/migrations.ts list` says what it waits behind. It prints the record of the store `STILLWELL_STORE` names, and fails where that store has none.
