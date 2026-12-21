import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sources } from "../src/sources/index.ts";
import { parseTerms, type Terms } from "../src/rights/terms.ts";
import type { RecordKind } from "../src/rights/vocabulary.ts";

const dir = new URL("../src/sources/", import.meta.url);
const adapters = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
/** The adapters with a record of each committed kind, and the file name it is kept in. */
const files: [string, RecordKind][] = [
  ["rights.jsonld", "terms"],
  ["decisions.jsonld", "decision"],
];

/** The record in `src/sources/<id>/<file>`, which must parse. */
function recordOf(id: string, file: string): Terms {
  const json = JSON.parse(readFileSync(new URL(`${id}/${file}`, dir), "utf8"));
  const result = parseTerms(json);
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

describe("source rights records", () => {
  it("include at least one", () => {
    assert.ok(adapters.some((id) => existsSync(new URL(`${id}/rights.jsonld`, dir))));
  });

  for (const id of adapters)
    for (const [file, kind] of files) {
      if (!existsSync(new URL(`${id}/${file}`, dir))) continue;
      it(`${id}/${file} is a ${kind} record of its own source, every rule with evidence`, () => {
        const terms = recordOf(id, file);
        assert.equal(terms.kind, kind);
        assert.equal(terms.source, id);
        assert.ok(id in sources, `${id} is not a registered source`);
        assert.equal(terms.uid.split(":")[3], id);
        for (const [i, rule] of [...terms.permissions, ...terms.prohibitions].entries()) {
          const at = `rule ${i} (${rule.action})`;
          const evidence = rule.evidence ?? [];
          assert.ok(evidence.length > 0, `${at} has no evidence`);
          const cited = evidence.filter((entry) => "url" in entry);
          if (kind === "terms")
            assert.ok(
              cited.some((entry) => entry.digest !== undefined),
              `${at} has no evidence with a digest`,
            );
        }
      });
    }

  it("hold no finding record anywhere under src or the site's public files", () => {
    const roots = ["../src/", "../site/public/"].map((path) => new URL(path, import.meta.url));
    const found = roots
      .filter((root) => existsSync(root))
      .flatMap((root) =>
        readdirSync(root, { recursive: true })
          .map(String)
          .filter((path) => path.endsWith(".jsonld"))
          .map((path) => new URL(path, root)),
      )
      .filter((url) => {
        const text = readFileSync(url, "utf8");
        const result = parseTerms(JSON.parse(text));
        return "terms" in result
          ? result.terms.kind === "finding"
          : text.includes("urn:stillwell:finding:");
      })
      .map((url) => url.pathname);
    assert.deepEqual(found, []);
  });
});
