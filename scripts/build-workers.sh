#!/usr/bin/env bash
# This job has no deployment environment. Keep the output outside the Docker context.
set -euo pipefail
out="$RUNNER_TEMP/worker-build"
mkdir "$out"
for worker in live api cron; do
  bundle="$RUNNER_TEMP/bundle-$worker"
  node_modules/.bin/wrangler deploy --cwd "workers/$worker" --dry-run --containers-rollout=none --outdir "$bundle"
  # An extra Wasm or data module would need its own reviewed transfer path.
  for file in "$bundle"/*; do
    case "${file##*/}" in
      index.js|index.js.map|README.md) ;;
      *) echo "Unexpected module $file" >&2; exit 1 ;;
    esac
  done
  cp "$bundle/index.js" "$out/$worker.js"
done

image="stillwell-live-poller:$GITHUB_SHA"
docker build --platform linux/amd64 --provenance=false -f workers/live/Dockerfile -t "$image" .
# Load all three entry points up to their input checks, without a store,
# arguments or network access. Exercise the native DuckDB binding as well.
docker run --rm --network none --platform linux/amd64 "$image" node --input-type=module -e '
  import assert from "node:assert/strict";
  import { DuckDBInstance } from "@duckdb/node-api";
  await assert.rejects(import("./server/ingest.ts"), /set STILLWELL_STORE to the store/);
  await assert.rejects(import("./server/pass.ts"), /usage: pass\.ts/);
  await assert.rejects(import("./server/export.ts"), /usage: export\.ts/);
  (await DuckDBInstance.create(":memory:")).closeSync();
'
docker save --output "$out/poller.tar" "$image"

# Exercise the separately pinned publisher before a merge. Stand in for the
# digest only the push can supply, then check that the bundle bytes survive.
npm ci --prefix scripts/publisher --ignore-scripts --no-audit --no-fund
publisher="$PWD/scripts/publisher/node_modules/.bin/wrangler"
node scripts/prepare-workers.ts
cd "$RUNNER_TEMP/publish/live"
printf -v image 'registry.cloudflare.com/%032d/stillwell-live-poller@sha256:%064d' 1 1
jq --arg image "$image" --slurpfile poller container.json '.containers = [$poller[0] + {image: $image}]' wrangler.json > pinned.json
mv pinned.json wrangler.json
for worker in live api cron; do
  cd "$RUNNER_TEMP/publish/$worker"
  "$publisher" deploy --no-bundle --dry-run --outdir "$RUNNER_TEMP/check-$worker"
  cmp "$out/$worker.js" "$RUNNER_TEMP/check-$worker/index.js"
done
