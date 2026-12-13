#!/usr/bin/env bash
# CI holds the deploy group across the head check and all three Workers.
set -euo pipefail

fail() {
  echo "::error::$1" >&2
  exit 1
}

[[ -n ${CLOUDFLARE_ACCOUNT_ID:-} ]] || fail "Missing CLOUDFLARE_ACCOUNT_ID"
[[ -n ${CLOUDFLARE_API_TOKEN:-} ]] || fail "Missing CLOUDFLARE_API_TOKEN"
[[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]] || fail "Invalid push SHA"
head=$(git rev-parse HEAD) || fail "Could not read the checkout"
[[ $head == "$GITHUB_SHA" ]] || fail "Checkout differs from the tested commit"

# An earlier push can finish testing later. Admit one revision for the whole
# batch, even if another push arrives during the rollout.
main=$(timeout -k 15s 1m gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha) ||
  fail "Could not read origin/main"
unset GH_TOKEN
[[ $main =~ ^[0-9a-f]{40}$ ]] || fail "Invalid origin/main reply"
if [[ $main != "$GITHUB_SHA" ]]; then
  echo "Superseded by $main. Skipped all three Workers for $GITHUB_SHA." | tee -a "$GITHUB_STEP_SUMMARY"
  exit 0
fi

{
  echo "### Workers for $GITHUB_SHA"
  echo
  echo "Worker versions only. The poller image rollout and its health are separate checks."
  echo
  echo "| Worker | Result | Active version |"
  echo "| --- | --- | --- |"
} >> "$GITHUB_STEP_SUMMARY"

# Wrangler appends JSON lines to WRANGLER_OUTPUT_FILE_PATH. A fresh file
# per attempt prevents a previous receipt from confirming a failed upload.
receipts=$(mktemp -d "$RUNNER_TEMP/workers.XXXXXX")
wrangler="$RUNNER_TEMP/publisher/node_modules/.bin/wrangler"
# Push only the prebuilt image. Pass Wrangler the immutable reference so
# deploy never sees a Dockerfile or a local build context.
push_image() {
  local tag="stillwell-live-poller:$GITHUB_SHA"
  local repo="registry.cloudflare.com/$CLOUDFLARE_ACCOUNT_ID/stillwell-live-poller"
  local digest
  # The standalone push skips Wrangler's standard-1 disk and account checks.
  # Keep in sync with ensureImageFitsLimits and instanceTypes in wrangler-dist/cli.js.
  [[ $IMAGE_LOAD == success ]] || return 1
  timeout -k 15s 1m docker image inspect "$tag" |
    jq -e '.[0] | (.Size | numbers) * 1.1 + (.RootFS.Layers | arrays | length) * 16777216 <= 8000000000' >/dev/null || return 1
  printf 'Authorization: Bearer %s\n' "$CLOUDFLARE_API_TOKEN" |
    timeout -k 15s 1m curl -fsS -H @- \
      "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/containers/me" |
    jq -e '.result.limits | (.vcpu_per_deployment | numbers) >= 0.5 and (.memory_mib_per_deployment | numbers) >= 4096 and (.disk_mb_per_deployment | numbers) >= 8000' >/dev/null || return 1
  timeout -k 15s 6m "$wrangler" containers push "$tag" || return 1
  # Read the local push receipt. Another publisher can move a registry tag.
  digest=$(timeout -k 15s 1m docker image inspect "$repo:$GITHUB_SHA" |
    jq -er --arg prefix "$repo@" '[.[0].RepoDigests[] | select(startswith($prefix)) | ltrimstr($prefix)] | unique | select(length == 1) | .[0]') || return 1
  [[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  echo "Poller image digest: $digest"
  jq --arg image "$repo@$digest" --slurpfile poller container.json '.containers = [$poller[0] + {image: $image}]' wrangler.json > pinned.json &&
    mv pinned.json wrangler.json
}

uuid='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
failed=0
for worker in live api cron; do
  echo "Deploying $worker at $GITHUB_SHA"
  file="$receipts/$worker"
  cd "$RUNNER_TEMP/publish/$worker"
  expected=""
  result="deploy failed"
  if [[ $worker == live ]] && ! push_image; then
    result="image check or push failed"
  elif WRANGLER_OUTPUT_FILE_PATH="$file" timeout -k 15s 6m "$wrangler" deploy --no-bundle --message "$GITHUB_SHA"; then
    result="receipt check failed"
    if receipt=$(jq -ers 'map(select(.type == "deploy")) | select(length == 1) | .[0].version_id | strings' "$file") &&
        [[ $receipt =~ $uuid ]]; then
      expected=$receipt
      result="version check failed"
    fi
  fi

  # A failed command can still have changed production. Report the active
  # version even then, but require both the command and readback to succeed.
  if active=$(timeout -k 15s 1m "$wrangler" deployments status --json |
      jq -er '.versions | select(length == 1 and .[0].percentage == 100) | .[0].version_id | strings') &&
      [[ $active =~ $uuid ]]; then
    if [[ $active == "$expected" ]]; then
      result=verified
    fi
  else
    active="unknown or split"
  fi
  echo "| $worker | $result | $active |" >> "$GITHUB_STEP_SUMMARY"
  if [[ $result != verified ]]; then
    echo "::error::$worker $result. Active version: $active"
    failed=1
  fi
done
exit "$failed"
