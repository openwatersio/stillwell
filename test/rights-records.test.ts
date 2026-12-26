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
/** The tracked files allowed to name the finding namespace: the fixture, the doc that defines it and the tests of it. */
const NAMES_FINDINGS = new Set([
  FINDING_FIXTURE,
  "docs/rights.md",
  "test/rights-records.test.ts",
  "test/rights-terms.test.ts",
]);
const MIB = 1024 * 1024;
/** The actions that pass a source's material on to someone else. */
const OUTWARD = new Set([
  "distribute",
  "publish",
  "deliverApi",
  "bulkExport",
  "distributeDerivative",
]);
/**
 * The sources whose adapter's credit isn't one of the provider's own lines, which the record keeps:
 * it's in other words, or, for IMGW, joins two of them. An adapter that takes up one line comes off
 * this list.
 */
const CREDIT_DIFFERS = new Set([
  "bodc",
  "bsh",
  "crms",
  "ea",
  "imas-tasmania",
  "imgw",
  "jma",
  "qld",
  "refmar",
  "sepa",
]);

/** The record in `src/sources/<id>/<file>`, which must read. */
function recordOf(id: string, file: string): Terms {
  const result = readTerms(readFileSync(new URL(`${id}/${file}`, dir), "utf8"));
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

/** Every git-tracked text file of at most a mebibyte, with its text, outside node_modules and lockfiles. */
function trackedText(): [string, string][] {
  return execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * MIB,
  })
    .split("\0")
    .filter((path) => path !== "")
    .filter((path) => !path.split("/").includes("node_modules"))
    .filter(
      (path) =>
        !/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(path),
    )
    .filter((path) => existsSync(new URL(path, root)) && statSync(new URL(path, root)).isFile())
    .filter((path) => statSync(new URL(path, root)).size <= MIB)
    .map((path): [string, Buffer] => [path, readFileSync(new URL(path, root))])
    .filter(([, bytes]) => !bytes.includes(0))
    .map(([path, bytes]): [string, string] => [path, bytes.toString("utf8")]);
}

/** Whether JSON text is a document whose `uid` is in the finding namespace, valid record or not. */
function namesFinding(text: string): boolean {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof json !== "object" || json === null) return false;
  const uid = (json as Record<string, unknown>).uid;
  return typeof uid === "string" && uid.startsWith("urn:stillwell:finding:");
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

      it(`${id}/${file} gives the same credit on every rule that passes the same material on`, () => {
        const outward = recordOf(id, file).permissions.filter((rule) => OUTWARD.has(rule.action));
        const credits = (rule: (typeof outward)[number]) =>
          rule.duties
            .filter((duty) => duty.action === "attribute")
            .map((duty) => JSON.stringify(duty))
            .sort();
        for (const rule of outward) {
          const first = outward.find(
            (other) => JSON.stringify(other.target) === JSON.stringify(rule.target),
          )!;
          assert.deepEqual(credits(rule), credits(first), rule.action);
        }
      });

      it(`${id}/${file} gives each page it cites one digest`, () => {
        const terms = recordOf(id, file);
        const digests = new Map<string, string>();
        for (const rule of [...terms.permissions, ...terms.prohibitions])
          for (const entry of rule.evidence) {
            if (!("url" in entry) || entry.digest === undefined) continue;
            const at = `${entry.url} read on ${entry.readOn}`;
            assert.equal(digests.get(at) ?? entry.digest, entry.digest, at);
            digests.set(at, entry.digest);
          }
      });

      it(`${id}/${file} credits the source as its adapter does, or is listed as differing`, () => {
        const attribution = sources[id]!.metadata.attribution;
        const texts = new Set(
          recordOf(id, file)
            .permissions.filter((rule) => rule.target.stations === undefined)
            .flatMap((rule) => rule.duties)
            .filter((duty) => duty.action === "attribute")
            .map((duty) => duty.text),
        );
        if (texts.size === 0) return;
        assert.equal(
          texts.has(attribution) && texts.size === 1,
          !CREDIT_DIFFERS.has(id),
          `${id}: the record credits ${[...texts].join(" / ")}, the adapter ${attribution}`,
        );
      });
    }

  it("name the finding namespace in no tracked text file but the fixture, its doc and its tests", () => {
    const tracked = trackedText();
    assert.ok(
      tracked.some(([path]) => path === FINDING_FIXTURE),
      "the scan sees the fixture",
    );
    const found = tracked
      .filter(
        ([path, text]) => !NAMES_FINDINGS.has(path) && text.includes("urn:stillwell:finding:"),
      )
      .map(([path]) => path);
    assert.deepEqual(found, []);
  });

  it("hold no finding record in any tracked JSON file but the fixture, however it is spelled", () => {
    const fixture = readFileSync(new URL(FINDING_FIXTURE, root), "utf8");
    const escaped = readTerms(
      fixture.replace("urn:stillwell:finding:", "urn:stillwell:\\u0066inding:"),
    );
    assert.ok("terms" in escaped && escaped.terms.kind === "finding", "an escaped uid still reads");
    const escapedText = fixture.replace("urn:stillwell:finding:", "urn:stillwell:\\u0066inding:");
    assert.ok(namesFinding(escapedText), "an escaped uid is seen");
    assert.ok(
      namesFinding(escapedText.replace(/"readOn": "[^"]*"/, '"readOn": "2026-02-30"')),
      "a finding that does not read is still seen",
    );
    const found = trackedText()
      .filter(([path]) => /\.jsonld?$/.test(path) && path !== FINDING_FIXTURE)
      .filter(([, text]) => namesFinding(text))
      .map(([path]) => path);
    assert.deepEqual(found, []);
  });
});
