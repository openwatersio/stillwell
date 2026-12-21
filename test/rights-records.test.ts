import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { describe, it } from "node:test";
import { sources } from "../src/sources/index.ts";
import { readTerms, type Terms } from "../src/rights/terms.ts";
import type { RecordKind } from "../src/rights/vocabulary.ts";

const root = new URL("../", import.meta.url);
const dir = new URL("src/sources/", root);
const adapters = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
/** The adapters with a record of each committed kind, and the file name it is kept in. */
const files: [string, RecordKind][] = [
  ["rights.jsonld", "terms"],
  ["decisions.jsonld", "decision"],
];
/** The one file allowed to hold a finding record: a synthetic fixture. */
const FINDING_FIXTURE = "test/fixtures/rights/finding-set.jsonld";

/** The record in `src/sources/<id>/<file>`, which must read. */
function recordOf(id: string, file: string): Terms {
  const result = readTerms(readFileSync(new URL(`${id}/${file}`, dir), "utf8"));
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

/** Every git-tracked JSON or JSON-LD file under a megabyte, outside node_modules and lockfiles. */
function trackedJson(): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", "*.json", "*.jsonld"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter((path) => path !== "")
    .filter((path) => !path.split("/").includes("node_modules"))
    .filter((path) => !/(^|\/)(package-lock|npm-shrinkwrap)\.json$/.test(path))
    .filter((path) => existsSync(new URL(path, root)))
    .filter((path) => statSync(new URL(path, root)).size <= 1024 * 1024);
}

describe("source rights records", () => {
  it("include at least one", () => {
    assert.ok(adapters.some((id) => existsSync(new URL(`${id}/rights.jsonld`, dir))));
  });

  for (const id of adapters)
    for (const [file, kind] of files) {
      if (!existsSync(new URL(`${id}/${file}`, dir))) continue;
      it(`${id}/${file} is a ${kind} record of its own source`, () => {
        const terms = recordOf(id, file);
        assert.equal(terms.kind, kind);
        assert.equal(terms.source, id);
        assert.ok(id in sources, `${id} is not a registered source`);
        assert.equal(terms.uid.split(":")[3], id);
        for (const [i, rule] of [...terms.permissions, ...terms.prohibitions].entries()) {
          const at = `rule ${i} (${rule.action})`;
          if (kind === "terms")
            assert.ok(
              (rule.evidence ?? []).some((entry) => "url" in entry && entry.digest !== undefined),
              `${at} has no evidence with a digest`,
            );
        }
      });

      it(`${id}/${file} credits the source as its adapter does`, () => {
        const attribution = sources[id]!.metadata.attribution;
        for (const rule of recordOf(id, file).permissions)
          for (const duty of rule.duties ?? [])
            if (duty.action === "attribute") assert.equal(duty.text, attribution, rule.action);
      });
    }

  it("hold no finding record in any tracked JSON file but the synthetic fixture", () => {
    const tracked = trackedJson();
    assert.ok(tracked.includes(FINDING_FIXTURE), "the scan sees the fixture");
    const found = tracked
      .filter((path) => path !== FINDING_FIXTURE)
      .filter((path) =>
        readFileSync(new URL(path, root), "utf8").includes("urn:stillwell:finding:"),
      );
    assert.deepEqual(found, []);
  });
});
