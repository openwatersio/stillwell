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
# batch, even if another push arrives while the live image is building.
ref=$(timeout -k 15s 1m git ls-remote --exit-code origin refs/heads/main) ||
  fail "Could not read origin/main"
main=${ref%%$'\t'*}
[[ $main =~ ^[0-9a-f]{40}$ && $ref == "$main"$'\trefs/heads/main' ]] ||
  fail "Invalid origin/main reply"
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
wrangler="$PWD/node_modules/.bin/wrangler"
uuid='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
failed=0
for worker in live api cron; do
  echo "Deploying $worker at $GITHUB_SHA"
  file="$receipts/$worker"
  cd "workers/$worker"
  expected=""
  result="deploy failed"
  if WRANGLER_OUTPUT_FILE_PATH="$file" timeout -k 15s 6m "$wrangler" deploy --message "$GITHUB_SHA"; then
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
  cd ../..
  echo "| $worker | $result | $active |" >> "$GITHUB_STEP_SUMMARY"
  if [[ $result != verified ]]; then
    echo "::error::$worker $result. Active version: $active"
    failed=1
  fi
done
exit "$failed"
