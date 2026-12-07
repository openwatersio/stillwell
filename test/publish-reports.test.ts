import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const run = (reports: string, store: string) =>
  execFileSync(process.execPath, ["scripts/publish-reports.ts"], {
    env: { ...process.env, STILLWELL_REPORTS: reports, STILLWELL_STORE: store },
    stdio: "pipe",
  });

test("publishes each report with both files as the JSON the site reads, and skips one missing a file", () => {
  const dir = mkdtempSync(join(tmpdir(), "reports-"));
  try {
    const reports = join(dir, "reports");
    mkdirSync(reports);
    const md = '# Title\n\nA "quoted", tabbed\tline.\n';
    const csv = 'id,name\na/1,"x, y"\n';
    writeFileSync(join(reports, "gesla-coverage.md"), md);
    writeFileSync(join(reports, "gesla-coverage.csv"), csv);
    writeFileSync(join(reports, "ticon-inventory.csv"), csv);
    const before = Date.now();
    run(reports, join(dir, "store"));

    const out = join(dir, "store", ".state", "reports");
    // site/src/lib/reports.ts reads these three fields.
    const published = JSON.parse(readFileSync(join(out, "gesla-coverage.json"), "utf8"));
    assert.deepEqual(Object.keys(published).toSorted(), ["csv", "md", "written"]);
    assert.equal(published.md, md);
    assert.equal(published.csv, csv);
    assert.ok(Date.parse(published.written) >= before - 1000);
    assert.ok(!existsSync(join(out, "ticon-inventory.json")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails when there's no report to publish", () => {
  const dir = mkdtempSync(join(tmpdir(), "reports-"));
  try {
    assert.throws(() => run(join(dir, "none"), join(dir, "store")), /no report/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
