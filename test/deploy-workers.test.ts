import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";

const sha = "a".repeat(40);
const job = parse(readFileSync(".github/workflows/ci.yml", "utf8")).jobs.deploy;
const script = readFileSync("scripts/deploy-workers.sh", "utf8");

function run(vars: NodeJS.ProcessEnv = {}) {
  const root = mkdtempSync(join(tmpdir(), "deploy-"));
  function stub(name: string, code: string) {
    writeFileSync(join(root, name), "#!/bin/bash\nset -eu\n" + code, { mode: 0o755 });
  }
  try {
    for (const worker of ["live", "api", "cron"])
      mkdirSync(join(root, "workers", worker), { recursive: true });
    mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
    stub(
      "git",
      `
case "$*" in
  "rev-parse HEAD") echo "$HEAD_SHA" ;;
  "ls-remote --exit-code origin refs/heads/main")
    printf '%s\\trefs/heads/main\\n' "$MAIN"
    exit "$GIT_STATUS" ;;
  *) exit 2 ;;
esac`,
    );
    stub(
      "timeout",
      `
[[ "$1" = "-k" && "$2" = 15s && "$3" =~ ^[1-9][0-9]*[ms]$ ]]
echo "$3" >> "$RUNNER_TEMP/limits"
shift 3
exec "$@"`,
    );
    stub(
      "node_modules/.bin/wrangler",
      `
w=$(basename "$PWD")
echo "$w $*" >> "$TRACE"
v=11111111-1111-4111-8111-111111111111
case "$*" in
  "deploy --message $GITHUB_SHA")
    if [[ "$w" = "$ERROR_AT" ]]; then exit 124; fi
    if [[ "$w" = "$NO_RECEIPT" ]]; then exit 0; fi
    if [[ "$w" = "$NULL_ID" ]]; then
      echo '{"type":"deploy","version_id":null}' >> "$WRANGLER_OUTPUT_FILE_PATH"
      exit 0
    fi
    entry=$(printf '{"type":"deploy","version":1,"worker_name":"%s","version_id":"%s"}' "$w" "$v")
    echo "$entry" >> "$WRANGLER_OUTPUT_FILE_PATH"
    if [[ "$w" = "$DUPLICATE" ]]; then echo "$entry" >> "$WRANGLER_OUTPUT_FILE_PATH"; fi ;;
  "deployments status --json")
    if [[ "$w" = "$UNREADABLE" ]]; then exit 1; fi
    if [[ "$w" = "$OLD" ]]; then v=22222222-2222-4222-8222-222222222222; fi
    printf '{"versions":[{"version_id":"%s","percentage":%s}]}\\n' "$v" "$SHARE" ;;
  *) exit 2 ;;
esac`,
    );
    const summary = join(root, "summary");
    const trace = join(root, "trace");
    const limits = join(root, "limits");
    writeFileSync(limits, "");
    writeFileSync(trace, "");
    writeFileSync(summary, "");
    const r = spawnSync("bash", ["-c", script], {
      cwd: root,
      encoding: "utf8",
      timeout: 15000,
      env: {
        PATH: root + ":" + process.env.PATH,
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_SHA: sha,
        HEAD_SHA: sha,
        MAIN: sha,
        GIT_STATUS: "0",
        TRACE: trace,
        RUNNER_TEMP: root,
        CLOUDFLARE_API_TOKEN: "test-only",
        CLOUDFLARE_ACCOUNT_ID: "account",
        ERROR_AT: "",
        NO_RECEIPT: "",
        DUPLICATE: "",
        NULL_ID: "",
        OLD: "",
        UNREADABLE: "",
        SHARE: "100",
        ...vars,
      },
    });
    assert.ifError(r.error);
    return {
      status: r.status,
      limits: readFileSync(limits, "utf8").trim().split("\n"),
      output: r.stdout + r.stderr,
      summary: readFileSync(summary, "utf8"),
      calls: readFileSync(trace, "utf8")
        .split("\n")
        .filter((l) => l.includes(" deploy "))
        .map((l) => l.split(" ")[0]),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("Worker deployment", () => {
  it("keeps the push lock and a deadline around the tested revision", () => {
    assert.deepEqual(job.concurrency, {
      group: "deploy",
      "cancel-in-progress": false,
      queue: "max",
    });
    assert.equal(job["timeout-minutes"], 40);
    assert.match(job.if, /github.event_name == 'push' && github.ref == 'refs\/heads\/main'/);
    assert.match(job.if, /github.repository == 'openwatersio\/stillwell'/);
    assert.equal(job.steps.at(-1).run, "bash scripts/deploy-workers.sh");
    assert.equal(job.steps.at(-1).env.CLOUDFLARE_API_TOKEN, "${{ secrets.CLOUDFLARE_API_TOKEN }}");
  });

  it("skips a superseded run without uploading anything", () => {
    const r = run({ MAIN: "b".repeat(40) });
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(r.calls, []);
    assert.match(r.summary, /superseded/i);
  });

  it("refuses a wrong checkout, failed lookup, invalid ref or missing configuration", () => {
    for (const vars of [
      { HEAD_SHA: "c".repeat(40) },
      { GIT_STATUS: "1" },
      { MAIN: "bad" },
      { CLOUDFLARE_API_TOKEN: "" },
      { CLOUDFLARE_ACCOUNT_ID: "" },
    ]) {
      const r = run(vars);
      assert.equal(r.status, 1, r.output);
      assert.deepEqual(r.calls, []);
    }
  });

  it("records all three versions against the tested commit", () => {
    const r = run();
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(r.calls, ["live", "api", "cron"]);
    assert.ok(r.summary.includes(sha));
    assert.match(r.summary, /Worker versions only/);
    assert.deepEqual(r.limits, ["1m", "6m", "1m", "6m", "1m", "6m", "1m"]);
    // Include every kill grace period and allow time for runner overhead.
    const setup = job.steps
      .slice(0, -1)
      .map((step: Record<string, number>) => step["timeout-minutes"]);
    assert.deepEqual(setup, [3, 4, 5]);
    const minutes = r.limits.reduce((sum, limit) => sum + parseInt(limit, 10) + 15 / 60, 0);
    assert.ok(
      minutes + setup.reduce((a: number, b: number) => a + b, 0) + 3 < job["timeout-minutes"],
    );
    assert.equal(r.summary.match(/verified/g)?.length, 3);
    assert.equal(r.summary.match(/11111111-1111-4111-8111-111111111111/g)?.length, 3);
  });

  it("attempts the remaining Workers after a timeout and fails the job", () => {
    for (const worker of ["live", "api", "cron"]) {
      const r = run({ ERROR_AT: worker });
      assert.equal(r.status, 1, r.output);
      assert.deepEqual(r.calls, ["live", "api", "cron"]);
      assert.match(r.summary, new RegExp(worker + ".*failed"));
      assert.equal(r.summary.match(/verified/g)?.length, 2);
    }
  });

  it("fails on a missing receipt, wrong active version, split traffic or failed readback", () => {
    for (const vars of [
      { NO_RECEIPT: "api" },
      { NULL_ID: "live" },
      { DUPLICATE: "cron" },
      { OLD: "live" },
      { SHARE: "50" },
      { UNREADABLE: "cron" },
    ]) {
      const r = run(vars);
      assert.equal(r.status, 1, r.output);
      assert.deepEqual(r.calls, ["live", "api", "cron"]);
      assert.match(r.summary, /failed/);
    }
  });
});
