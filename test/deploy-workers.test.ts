import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { prepare, publishConfig } from "../scripts/prepare-workers.ts";
import { readdirSync, symlinkSync } from "node:fs";

const sha = "a".repeat(40);
const { workers, deploy: job, test } = parse(readFileSync(".github/workflows/ci.yml", "utf8")).jobs;
const script = readFileSync("scripts/deploy-workers.sh", "utf8");

function run(vars: NodeJS.ProcessEnv = {}) {
  const root = mkdtempSync(join(tmpdir(), "deploy-"));
  function stub(name: string, code: string) {
    writeFileSync(join(root, name), "#!/usr/bin/env bash\nset -eu\n" + code, { mode: 0o755 });
  }
  try {
    inputs(root);
    prepare(process.cwd(), root);
    mkdirSync(join(root, "publisher/node_modules/.bin"), { recursive: true });
    stub(
      "docker",
      String.raw`
[[ "$1 $2" = "image inspect" ]]
case "$3" in
  "stillwell-live-poller:$GITHUB_SHA") echo "[{\"Size\":$SIZE,\"RootFS\":{\"Layers\":[1,2,3,4,5,6,7,8,9,10]}}]" ;;
  "registry.cloudflare.com/account/stillwell-live-poller:$GITHUB_SHA")
    if [[ "$BAD_DIGEST" == yes ]]; then echo '[{"RepoDigests":[]}]'; exit 0; fi
    echo '[{"RepoDigests":["elsewhere@sha256:${"b".repeat(64)}","registry.cloudflare.com/account/stillwell-live-poller@sha256:${"a".repeat(64)}"]}]' ;;
  *) exit 2 ;;
esac`,
    );
    stub(
      "curl",
      String.raw`
[[ "$*" == *"/accounts/account/containers/me" && "$*" != *"$CLOUDFLARE_API_TOKEN"* ]]
read -r header
[[ "$header" == "Authorization: Bearer $CLOUDFLARE_API_TOKEN" ]]
echo "{\"result\":{\"limits\":{\"vcpu_per_deployment\":1,\"memory_mib_per_deployment\":4096,\"disk_mb_per_deployment\":$DISK}}}"`,
    );
    stub("git", '[[ "$*" = "rev-parse HEAD" ]]; echo "$HEAD_SHA"');
    stub(
      "gh",
      `
[[ "$GH_TOKEN" = read && "$*" = "api repos/private/copy/git/ref/heads/main --jq .object.sha" ]]
echo "$MAIN"
exit "$GIT_STATUS"`,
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
      "publisher/node_modules/.bin/wrangler",
      `
[[ -z "\${GH_TOKEN:-}" ]]
w=\$(basename "$PWD")
echo "$w $*" >> "$TRACE"
v=11111111-1111-4111-8111-111111111111
case "$*" in
  "containers push stillwell-live-poller:$GITHUB_SHA")
    [[ "$PUSH" == ok ]] ;;
  "deploy --no-bundle --message $GITHUB_SHA")
    if [[ "$w" == live ]]; then
      jq -e '.containers[0].image == "registry.cloudflare.com/account/stillwell-live-poller@sha256:${"a".repeat(64)}"' wrangler.json
    fi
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
        GH_TOKEN: "read",
        GITHUB_REPOSITORY: "private/copy",
        IMAGE_LOAD: "success",
        DISK: "8000",
        SIZE: "600000000",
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
        BAD_DIGEST: "no",
        PUSH: "ok",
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

function inputs(root: string) {
  const dir = join(root, "worker-build");
  mkdirSync(dir);
  for (const name of ["live.js", "api.js", "cron.js", "poller.tar"])
    writeFileSync(join(dir, name), "throw Error('never executed')");
}

describe("Worker deployment", () => {
  it("keeps project installs and Docker builds away from deployment credentials", () => {
    assert.equal(workers.environment, undefined);
    assert.doesNotMatch(JSON.stringify(workers), /secrets\.|CLOUDFLARE_API_TOKEN/);
    assert.ok(test.needs.includes("workers"));
    assert.equal(test.steps[0].env.WORKERS, "${{ needs.workers.result }}");
    assert.match(test.steps[0].run, /test "\$WORKERS" = success/);
    for (const group of [workers, job])
      assert.equal(group.steps[0].with["persist-credentials"], false);
    assert.equal(job.steps[1].with["package-manager-cache"], false);
    assert.equal(workers.outputs["artifact-id"], "${{ steps.upload.outputs.artifact-id }}");
    assert.equal(job.steps[3].with["artifact-ids"], "${{ needs.workers.outputs.artifact-id }}");
    assert.equal(job.steps[5]["continue-on-error"], true);
    assert.equal(job.steps.at(-1).env.IMAGE_LOAD, "${{ steps.load.outcome }}");
    assert.equal(workers.steps[3].run, "bash scripts/build-workers.sh");
    assert.match(job.steps[2].run, /cd "\$RUNNER_TEMP\/publisher"\s+npm ci --ignore-scripts/);
    assert.match(job.steps[5].run, /! -L .*archive/);
    assert.match(job.steps[5].run, /docker load/);
    assert.doesNotMatch(JSON.stringify(job.steps.slice(0, -1)), /secrets\./);
    assert.doesNotMatch(script, /docker (build|run)|npx |npm /);
    const pkg = JSON.parse(readFileSync("scripts/publisher/package.json", "utf8"));
    assert.deepEqual(Object.keys(pkg.dependencies), ["wrangler"]);
    assert.match(pkg.dependencies.wrangler, /^\d+\.\d+\.\d+$/);
  });

  it("copies only bundle bytes from the artifact, keeping the checkout bindings", () => {
    const root = mkdtempSync(join(tmpdir(), "release-"));
    try {
      inputs(root);
      for (const file of [".env", "wrangler.json", "package.json", "Dockerfile"])
        writeFileSync(join(root, "worker-build", file), "unexpected");
      prepare(process.cwd(), root);
      for (const name of ["live", "api", "cron"]) {
        const dir = join(root, "publish", name);
        assert.deepEqual(readdirSync(dir).sort(), [
          ...(name === "live" ? ["container.json"] : []),
          "index.js",
          "wrangler.json",
        ]);
        const c = JSON.parse(readFileSync(join(dir, "wrangler.json"), "utf8"));
        assert.equal(c.main, "index.js");
        assert.equal(c.containers, undefined);
        if (name !== "cron") assert.equal(c.d1_databases[0].binding, "LIVE");
        if (name !== "api") assert.ok(c.triggers.crons.length > 0);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("refuses symlinks, commands, alternate environments and unexpected container builds", () => {
    const root = mkdtempSync(join(tmpdir(), "link-"));
    try {
      inputs(root);
      const file = join(root, "worker-build", "live.js");
      rmSync(file);
      symlinkSync("api.js", file);
      assert.throws(() => prepare(process.cwd(), root), /regular/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    for (const key of ["build", "env", "containers", "assets", "unsafe", "rules"])
      assert.throws(
        () => publishConfig(JSON.stringify({ main: "index.ts", [key]: {} }), false),
        /Unsupported/,
      );
    assert.throws(() => publishConfig('{"vars":{"__proto__":{}}}', false), /Invalid/);
    assert.throws(
      () => publishConfig('{"containers":[{"class_name":"Poller","image":"other"}]}', true),
      /Unexpected/,
    );
  });
  it("accepts inline JSONC comments and trailing commas without changing strings", () => {
    const config = publishConfig(
      `{"main":"index.ts", // entry
    "vars":{"url":"https://test/,}/*x*/",}, /* ok */}`,
      false,
    );
    assert.equal(config.vars.url, "https://test/,}/*x*/");
  });
  it("continues with API and cron after a failed image check or push", () => {
    for (const params of [
      { IMAGE_LOAD: "failure" },
      { SIZE: "7300000000" },
      { DISK: "7999" },
      { PUSH: "fail" },
      { BAD_DIGEST: "yes" },
    ]) {
      const r = run(params);
      assert.equal(r.status, 1, r.output);
      assert.deepEqual(r.calls, ["api", "cron"]);
      assert.match(r.summary, /live .*image .*failed/);
    }
  });
  it("keeps the push lock and a deadline around the tested revision", () => {
    assert.deepEqual(job.concurrency, {
      group: "deploy",
      "cancel-in-progress": false,
      queue: "max",
    });
    assert.equal(job["timeout-minutes"], 60);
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
    assert.deepEqual(r.limits, ["1m", "1m", "1m", "6m", "1m", "6m", "1m", "6m", "1m", "6m", "1m"]);
    // Include every kill grace period and allow time for runner overhead.
    const setup = job.steps
      .slice(0, -1)
      .map((step: Record<string, number>) => step["timeout-minutes"]);
    assert.deepEqual(setup, [3, 4, 5, 5, 1, 4]);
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
