# Live Worker

Runs the poller ([server/ingest.ts](../../server/ingest.ts)) in a Cloudflare Container, gives it the live store, a D1 database the levels API ([workers/api](../api/README.md)) reads, and makes sure it keeps running. Live values reach the year files on R2 through the daily files the poller writes, which Compact daily folds in ([Operations](../../docs/contributing/operations.md)).

## The poller

The container, `Poller`, is a `standard-1` instance (½ vCPU, 4 GiB) built from [Dockerfile](Dockerfile) with the repository as its context, running `server/ingest.ts`. It polls every public hourly source's live stations, each at its `min_interval_s`, hourly where it gives none, one pass at a time per source and two passes at once, each in a process of its own ([server/pass.ts](../../server/pass.ts)) that holds up to about 800 MB. A pass fetches 12 hours back, so a value a source sends late still arrives; a source's first can reach further ([poller](../../docs/contributing/poller.md)). For a source whose adapter sets `fillsLate`, days a gauge sends at once after an outage arrive too:

- **Turns:** each station has a turn every 6 hours, at a time of its own ([`gapsDue`](../../src/realtime/poll.ts)), and the first pass after it fetches the station from the first gap between its values, or from its newest value when that is older than 12 hours ([`gapStart`](../../src/store/recent.ts)). A gap is a break longer than three of the station's intervals and half an hour.
- **Reach:** the fetch starts no earlier than the start of the fourth UTC day before today, which leaves two nightly folds for a value to reach its year file. A gap the source fills after the station's last turn inside those days, up to 6 hours before they end, stays in the store.
- **Deletes:** a fetch that reaches back adds and replaces values and deletes none.
- **Load:** a pass so asks only a few stations for days of values. The first pass after the poller was down for more than 6 hours asks every station, where the last pass's time is known.
- **Repeats:** a gap the source never fills, and the days before a new station's first value, are fetched again each turn until they are older than the reach. A pass that fails, or fails the station, uses up the turn it was past.

Every pass that ends writes a row to `polls`. A clean pass ran to the end without a block and had at least one station that neither failed nor went stale.

- **A source whose metadata sets `poller: "hourly"`**, as CCO does, has one hourly group. The poller reserves each pass in D1 before launching its child. It allows two minutes for the reply on top of the hour, even when the poller records an earlier start on its own clock. Reservations are at least 62 minutes apart. Passes start at least an hour apart. The poller also waits a full hour after the child exits so a slower pass cannot shorten the gap between visits to a site. The adapter can retry a failed request within that visit. A lost reply or an interrupted pass consumes the reservation. A blocked source also rests for an hour after its recorded finish. If the store cannot confirm the claim, the poller retries the store in five minutes without asking the source.
- **A station in another datum** fails its pass and prompts the poller to start that source's Monthly refresh. A separate `refresh/<source>` reservation in D1 spaces attempts at least an hour apart across restarts. If the station still fails, the poller checks the past day's dispatched runs again, including earlier attempts of a rerun. It waits for a pending plan and retries a failed, timed-out or cancelled plan even while keepalive is running. A successful plan counts for 24 hours from the run's original start, even if a later job failed. A cancelled attempt counts for a source only when its refresh already succeeded.
- **A station a source withholds** has its live values deleted, within the limit every other withholding keeps; the Worker's `ACCEPT_WITHHELD` variable set to `1` accepts more, as `--accept-withheld` does.
- **Its output.** It answers `GET /health` and `GET /log`, its last 300 lines. The Worker serves `/log` to holders of `STORE_TOKEN`, and logs it every 10 minutes.

## The live store

D1's `stillwell-live` database ([schema.sql](schema.sql)) holds today and the previous 8 UTC days, one row per station per UTC day, the day's values as a JSON array, and a row per pass in `polls`. A pass reads the station-days it covers, merges and QCs them as `refreshStation` does, and writes back only those that changed. A day leaves as one delete per station. The window is about 15 million values, a few hundred MB against D1's 10 GB limit: the live stations send about 1.92 million values a day, most from USGS's gages every 15 minutes.

Containers have no bindings of their own, so the poller reaches D1 and R2 through this Worker, which answers [store.ts](store.ts) under `/store/` on its workers.dev address to requests bearing `STORE_TOKEN`, so no D1 token or R2 key sits in the container. The Worker writes only daily files to R2.

## The daily files

`<source>/recent/<YYYY-MM-DD>.parquet` holds a source's live stations' values for one UTC day, with the year files' columns plus `station` and `epoch`, written from D1 by [server/export.ts](../../server/export.ts):

- **Today's file** is rewritten at 5 past each hour, so it's up to an hour behind the API.
- **The previous 6 days** are rewritten on the first run after midnight UTC and on restart so late revisions reach them. From 00:40 UTC, when the fold starts, the poller excludes the sixth day back. A day with no values writes an empty file.
- **Failed uploads** leave the other days to run unless a request times out. A timeout ends that child and frees its slot. A separate child can still handle the routine days. The poller retries unfinished days alongside today's file while another nightly fold can still read them. If a round started before 00:05 UTC and ran past it, the poller catches up once as soon as the final days finish, provided it's still before 00:40. For each source it tries the sixth day back first if still due.
- **Retention.** [Compaction](../../docs/contributing/ingest.md) keeps each daily file for at least 30 days and until it has accounted for that version in the year files.

Compact daily folds the previous 6 whole UTC days into the year files. The poller warns if the sixth day back is still pending after the 00:05 export, and reports a missed fold on the next pass after 00:40 if that day is still pending. It also warns about uploads that finish after that fold starts. A restart loses pending days held in memory. Compaction can recover only files that reached R2. An outage through the last export can still leave a missing day. The site's level chart and source page, the station refresh's epoch discovery, withholding and `scripts/check-files.ts` also read the daily files. The earlier single-child export took about 12 minutes. The split schedule can run two children per source. Between midnight and 00:05 the poller works only on expiring days. It retries those days before routine rewrites at 00:05. A slow child can still exhaust the window before another source gets a slot. A failure that crosses the deadline reports the missed day as soon as the child finishes.

### Recovering a missed fold

Compact daily's `verify` step asks the source about each held row first, or reads the source's bulk file where it has one, and compaction stops holding the rows its answer explains ([Running ingest](../../docs/contributing/ingest.md)). The step's summary lists the station-days it couldn't explain. For `export` or `third`, the year file lacks what the source serves now: run `backfill <source> <station> <Y> <Y+1> --refetch` through Ingest and check the station's rows at those times; the next compaction of the day and the `verify` after it settle them. For `none`, only the export shows what was there.

For an older day that Compact daily still reports as a gap or a disagreement, compare the affected readings across the source with the upstream record, datum epochs, errata and any later refetch. A refetch can withdraw a reading. Even a missing year file can be a partial restore. Check any change of epoch against the datum the source used at the time. Read the whole export and take its SHA-256 digest (`shasum -a 256` on the Parquet file). The summary shows only a sample of discrepancies. The full log gives each affected station, count and time range. Check it and the file before deciding for the entire source and UTC day.

- Once the day is outside the six-day window, if every gap is safe to fill, run `compact <source> --recover-day YYYY-MM-DD --sha256 HASH` through Ingest. It adds missing times for that day and keeps existing readings. Confirm the results in the year files.
- If the archive is correct including every withdrawal, once the date is at least 31 days before today (UTC), run `compact <source> --keep-archive YYYY-MM-DD --sha256 HASH` through Ingest. This deletes that reviewed export.
- For mixed or unexplained gaps, keep the file. Resolve discrepancies against the upstream record before approving the whole day.

Both commands also fold yesterday and refuse a different export for the reviewed day. A held datum or a gap outside the epoch still needs a decision before recovery.

If a pending export disappeared, check whether it can be restored or reconstructed. Compaction records its own deletions before removing files. A missing export without that record needs investigation even if an earlier version reached the archive. Once the date is at least 31 days before today (UTC) and you have verified the archive or documented the loss, `compact <source> --accept-missing YYYY-MM-DD` clears that pending entry. It refuses an export that still exists.

For a missing upload, first check the day's file. If it is current, skip straight to compaction. If the upload failed, a maintainer can repeat the poller's export while D1 still holds that UTC day. Do this only after the last scheduled fold and once any withholding, migration or upload for that source has finished.

Use the deployed revision and the poller's service credentials. From the repository root, with `ORIGIN` and `STORE_TOKEN` from the live Worker in the environment, set `source_id` to the hourly source's ID and `day` to its UTC date (`YYYY-MM-DD`). Run only the poller's exporter. It writes the one daily file through the authenticated Worker. It needs no R2 credentials or container shell.

```bash
STILLWELL_STORE=https://stillwell.openwaters.io STILLWELL_LIVE="$ORIGIN/store" STILLWELL_LIVE_TOKEN="$STORE_TOKEN" node server/export.ts "$source_id" "$day"
```

Check that the exporter printed the requested day. Dispatch [Compact daily](../../.github/workflows/compact-daily.yml) on `main` with `days` covering that day through yesterday. Within the last six days this folds the upload. For an older date, including an upload restored on day seven or eight, the job reports missing timestamps for review. Check the whole day and use `--recover-day` as above to restore confirmed gaps. Read back the year file.

## The cron

- **Every minute** it asks the container's `/health`, which starts it if it isn't running. Cloudflare doesn't promise a container a run time, so one that stopped is back within a minute, and its first passes catch up 12 hours. A source that sets `fillsLate` catches up a longer stop on each station's next turn.
- **At 30 past each hour** it opens an issue titled "Live polling is failing for <source>" for each source with live values or a pass in the last week but no clean pass in 2 hours, and "The live poller has stopped" when no pass has finished in 2 hours, and closes each once that's no longer so, carrying on past a GitHub call that fails or stalls for one of them.
- **At 03:45 UTC** it deletes station-days older than 8 days and passes older than 30 from D1.

## Limits

- **Egress.** The container's outbound address isn't documented as fixed, and a host can drop every connection from one address while answering another. The poller logs the address Cloudflare's trace page sees it come from at each start. When every station a pass asks gets no answer to a connection, for two of a source's passes in a row, the poller stops, and the cron's next start may leave from another address ([`src/realtime/egress.ts`](../../src/realtime/egress.ts)). It stops only once it has run for half the time since that source's last clean pass, at least 30 minutes and at most 6 hours, and never for a source with no clean pass in 2 days. So one unbroken outage at a source restarts it at most 11 times, subject to the hourly startup hold. A restart ends the running passes and export, as a deploy does, and each source's first pass after the start catches up; so it waits up to 2 minutes for an hourly reservation or pass in progress, and holds until the source's next unreachable pass, with a line in the log, while the first agreed hourly poll waits for a confirmed reservation during the first three hours, while one still runs or failed in the last hour, or while a source whose finished pass was blocked rests. The startup hold includes failed startup requests and deferred claims. After three hours a persistent reservation outage no longer prevents other sources from changing address. A restart still begins a fresh quiet hour. A pass too long to finish in its 50 minutes with no connection answered reports nothing, so it restarts nothing. Workers can't reach SFWMD, which is why the poller runs in a container.
- **D1's 10 GB** can't be raised. A longer window or more sources still fit, but the history doesn't.
- **Schema changes** are normally applied by hand with `wrangler d1 execute`. On both CI and manual deploys to an older database, the first hourly reservation creates only the missing `poll_reservations` table from [schema.sql](schema.sql) and tries once more. If creation fails, agreed hourly polls and datum refreshes wait until the table is available. Check the poller log for reservation errors when bringing a source online. A source with neither live data nor recorded passes is invisible to the per-source alert.
- **Changing versions.** Each poller process starts a fresh quiet hour in D1 for each source with an hourly agreement, even when an old reservation exists or no pass has been recorded. The first poll waits at least 62 minutes. This covers an interrupted legacy pass on roll-forward. Repeated restarts can prevent CCO from polling, trigger the two-hour alert and eventually leave gaps beyond its 12-hour fetch window. A new container retries a missing `/start-hour` route every five minutes without polling CCO. The health endpoint can still succeed. From this directory, use `npx wrangler containers list` to find the application ID for `stillwell-live-poller`. In `npx wrangler containers info ID --json`, compare the digest in `configuration.image` with the image push digest in the deploy log. In `npx wrangler containers instances ID --json`, check for a running instance whose `version` matches the application's `version`. Check the poller's recent passes with `npx wrangler tail` (the Worker logs them every ten minutes).

Avoid rerunning a deployment from a revision with age-only R2 deletion. Before rolling back the live Worker, check its 03:45 UTC job. Keep the D1 cleanup and remove any deletion of daily R2 files from that revision.

For an automated rollback, both the Worker and container must retain the startup route, the full reply allowance and the wait after each pass. Neither the original build nor the earlier reservation implementation qualifies. Revert unrelated changes while keeping these protections. If both components must go back, [pause automatic deployment](../../docs/contributing/operations.md#worker-deployments) and remove the minute trigger from the live Worker. Stop the poller container and verify it has stopped. Leave it stopped for a full hour and avoid `/log`, which calls the container. Deploy a matching Worker and image with the cron list empty in `wrangler.jsonc`. Restore the trigger and automatic deployments only after verifying both versions. A Worker-only rollback can leave the newer container running.

## Cost

About $41 a month for the container, billed for its memory all month, $26, and for the CPU it uses, $13 at the poller's 0.26 vCPU, plus disk. D1 writes come to at most about 58 million rows a month, one per station poll, against the 50 million the Workers Paid plan includes, so $0–8. [Operations](../../docs/contributing/operations.md#costs) has the whole project's.

## Setup

For routine releases use [CI’s isolated Worker build](../../docs/contributing/operations.md#worker-deployments). These manual setup commands build from the local checkout with your own login.

Run these from this directory after `npx wrangler@4 login`. The build needs Docker.

1. **The database.** `npx wrangler@4 d1 create stillwell-live`, put its ID in [wrangler.jsonc](wrangler.jsonc), then `npx wrangler@4 d1 execute stillwell-live --remote --file schema.sql`.
2. **The secrets.** `npx wrangler@4 secret put <name>` for `CCO_API_KEY`, `CCO_REFERER` and `USGS_API_KEY`, the sources' keys, and `GITHUB_TOKEN`, a token that may start the Monthly workflow and write issues in openwatersio/stillwell, and `STORE_TOKEN`, any long random string, such as `openssl rand -hex 32`. A new hourly source with a key adds it here and to the list in [index.ts](index.ts).
3. **The address.** Set `ORIGIN` in [wrangler.jsonc](wrangler.jsonc)'s `vars` to this Worker's workers.dev URL on the account it deploys to, where the container reaches `/store/`.
4. **Deploy.** `npx wrangler@4 deploy`. The cron starts the container within a minute.

The container's output is in the Worker's logs, which `npx wrangler@4 tail` streams.
