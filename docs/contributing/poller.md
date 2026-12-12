# Running the poller

[`server/ingest.ts`](../../server/ingest.ts) is the poller: it polls every public hourly source's live stations into the live store, each at its `min_interval_s` or hourly where it gives none, and writes each source's daily files, `<source>/recent/<YYYY-MM-DD>.parquet` ([workers/live](../../workers/live/README.md)). Each pass runs in a process of its own, [`server/pass.ts`](../../server/pass.ts), two at a time, and each that ends adds a row to the `polls` table.

A pass normally asks for the last 12 hours. Queensland and ECCC read a whole snapshot in the same requests regardless of the time range (`sweepsWhole`). On every pass [`pollSource`](../../src/realtime/poll.ts) uses those snapshots to fill missing times at each station back to the start of the fourth UTC day before today. That leaves two nightly folds for a recovered value to reach the archive. It helps new stations and stations that missed a pass even when the rest of the source succeeded.

Until a first clean pass, or a clean pass after the source's optional `sweepAgain` time, a whole snapshot may also revise older readings and deletes nothing. After that, revisions and withdrawals follow the adapter’s usual rules inside the 12 hours. Older stored readings keep their levels. Held stations stay out of the fetch and each station's current datum epoch limits how far back it can recover.

[`server/export.ts`](../../server/export.ts) writes a source's daily files. In production it runs in the container of the live Worker ([workers/live](../../workers/live/README.md)), which holds the D1 database `stillwell-live` and the store behind its `/store/` URL. It reads station lists from `STILLWELL_STORE`, as `scripts/ingest.ts` does, and doesn't use the response cache, so every pass asks the sources.

Run it against a live store of your own, never the production Worker's: a second poller beside the container's would write the same station-days and daily files. `npx wrangler dev` in [workers/live](../../workers/live) serves one with a local D1 and R2 at `http://localhost:8787/store`, with `STORE_TOKEN` from `.dev.vars`. `STILLWELL_LIVE` is the live store's URL and `STILLWELL_LIVE_TOKEN` its bearer token ([`src/realtime/live.ts`](../../src/realtime/live.ts)):

```bash
STILLWELL_STORE=https://stillwell.openwaters.io STILLWELL_LIVE=<url> STILLWELL_LIVE_TOKEN=<token> node server/ingest.ts kartverket
```

Set `USGS_API_KEY` for USGS and `CCO_API_KEY` and `CCO_REFERER` for CCO, as for `scripts/ingest.ts`, and `STILLWELL_ACCEPT_WITHHELD=1` only to accept a withholding past the limit (see [Withheld stations](sources.md#withheld-stations)); in the container, the Worker's `ACCEPT_WITHHELD` variable set to `1` passes it. With `GITHUB_TOKEN` set, it starts a source's Monthly refresh on a datum change, unless one started in the last day. With `PORT` set, it answers `GET /health` and `GET /log`, its recent output, there. It logs its outbound address at start. With `STILLWELL_RESTART=1`, which the container sets, it stops when a source's host answers none of its connections, for the Worker to start it again ([Egress](../../workers/live/README.md#limits)); a run of your own leaves it unset, since nothing would start it again.

[`workers/api`](../../workers/api/README.md) serves `GET /water-levels/stations/{source}/{id}/levels` ([docs/plans/api.md](../plans/api.md)) from D1 for the last 8 days and from the year files on R2 for older ranges, and `GET /water-levels/stations` from its station list. Its tests run under `node:test` with the cache faked, D1 as SQLite and R2 as a directory of Parquet files.
