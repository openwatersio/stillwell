# Cron Worker

GitHub's `schedule` trigger runs this repo's workflows hours late, or skips them. This Cloudflare Worker starts them instead: its Cron Triggers call GitHub's [workflow_dispatch API](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event) on `main`.

| Worker cron (UTC) | Workflow                                                                         | GitHub's own schedule |
| ----------------- | -------------------------------------------------------------------------------- | --------------------- |
| `40 0 * * *`      | Compact daily ([`compact-daily.yml`](../../.github/workflows/compact-daily.yml)) | `45 0 * * *`          |
| `25 1 2 * *`      | Monthly ([`monthly.yml`](../../.github/workflows/monthly.yml)), titled Monthly   | `30 1 2 * *`          |
| `35 3 9 * *`      | Monthly with `refetch`, titled Refetch                                           | `40 3 9 * *`          |
| `20 * * * *`      | Migrations ([`migrations.yml`](../../.github/workflows/migrations.yml)), `next`  | `25 * * * *`          |
| `0 7 * * MON`     | Canary ([`canary.yml`](../../.github/workflows/canary.yml))                      | `5 7 * * MON`         |

Each workflow keeps its `schedule` as a backup, five minutes after the Worker's. Compact daily and Monthly check first whether a dispatched one on `main` already started (in the last 23 hours, or day, with Monthly's matching its title, Monthly or Refetch for every source) and if so run nothing. A failed check runs the backup. Without that check, the second run would queue in each source's `store-<source>` group and run each source's jobs again. When the Worker fails, the schedule still runs, late as it may be.

Canary's dispatch sets `weekly`. Both weekly triggers use the same queue on `main`, so a probe still running at 07:05 finishes before its backup checks the result. A successful or cancelled Weekly Canary since Monday 07:00 UTC stops the second trigger. A failure, a step timeout, or a failed lookup lets the backup run. This workflow skips the probe job off `main`. A branch can change its own workflow, and the source credentials are repository secrets. On `main`, a manual dispatch with the default inputs and an explicit rerun both run the probes. A Manual Canary doesn't count as the weekly probe.

The Bucket check workflow stays on GitHub's schedule only: it writes nothing, and a late weekly run is fine.

The crons are in [wrangler.jsonc](wrangler.jsonc) and the workflows they start in `DISPATCHES` in [index.ts](index.ts). [`test/cron.test.ts`](../../test/cron.test.ts) checks the two match, that each cron is five minutes before its workflow's schedule, and that the workflow takes the inputs sent. Cloudflare's free plan allows five Cron Triggers per account, counting every Worker on it, and this uses five, so `wrangler deploy` fails on the free plan if other Workers on the account have more than one cron.

## Setup

For routine releases use [CI and the Worker recovery procedure](../../docs/contributing/operations.md#worker-deployments). The commands below are for initial setup.

Deploy only once the workflows' checks for a dispatched run are on `main`. Without them, every scheduled run is a second run. These steps need a GitHub org owner for `openwatersio` and access to the Cloudflare account that holds the `stillwell` bucket.

1. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new):
   - **Resource owner**: `openwatersio`
   - **Expiration**: the longest the org allows. Put a reminder in a calendar a week before it expires.
   - **Repository access**: Only select repositories, `openwatersio/stillwell`
   - **Repository permissions**: Actions, Read and write. Metadata, Read-only, is added for you. Nothing else.

   GitHub sends a failed run's email to the user who started it, so the token's owner gets the failure emails for every dispatched run, Monthly's and Canary's included, which have no `alert` job.

   GitHub can't limit a token to some workflows, so whoever holds it can start any workflow on `main`, Ingest with any arguments included, or cancel runs. Keep it only in the Worker's secret.

   If the org requires approval for fine-grained tokens, approve it under the org's Settings, Personal access tokens, Pending requests.

2. Log in to Cloudflare with Wrangler, from this directory:

   ```bash
   cd workers/cron
   ```

   ```bash
   npx wrangler@4 login
   ```

3. Deploy the Worker. It is named `water-levels-cron` and has no URL:

   ```bash
   npx wrangler@4 deploy
   ```

   If Wrangler asks which account, choose the one that holds the `stillwell` bucket.

4. Store the token as the Worker's secret, pasting it when asked:

   ```bash
   npx wrangler@4 secret put GITHUB_TOKEN
   ```

5. Check it works after the next 00:40 UTC. A run of Compact daily with the event `workflow_dispatch` should appear:

   ```bash
   gh run list --repo openwatersio/stillwell --workflow compact-daily.yml --event workflow_dispatch --limit 3
   ```

   The Worker's page in the Cloudflare dashboard lists each cron event under Settings, Triggers, and its log under Observability. A failed dispatch shows there with GitHub's response, such as `401 Bad credentials` for an expired token.

## Changing it

Land `canary.yml` with the `weekly` input on `main` before deploying a Worker that sends it. Until then the old Worker starts a Manual Canary, so the backup can probe too. To roll back, stop sending the input before removing it from the workflow or GitHub will reject the dispatch.

CI redeploys the Worker after you change the crons or `DISPATCHES`. Keep each Worker cron a few minutes before the workflow's own schedule. A cron that starts a workflow at the same minute as its schedule races it, and the two may both run.

## Turning it off

The workflows' schedules keep running without the Worker. Delete it from this directory, then delete the token in GitHub's settings:

```bash
npx wrangler@4 delete
```

Do this before reverting the workflows' checks for a dispatched run, or every scheduled workflow runs twice.

## Replacing the token

Create a new token as in step 1, then run `npx wrangler@4 secret put GITHUB_TOKEN` again. The Worker uses it from its next cron.
