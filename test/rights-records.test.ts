import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sources } from "../src/sources/index.ts";
import { parseTerms } from "../src/rights/terms.ts";

const dir = new URL("../src/sources/", import.meta.url);
const records = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/rights.jsonld`, dir)))
  .map((d) => d.name);

describe("source rights records", () => {
  it("include at least one", () => {
    assert.ok(records.length > 0, "no src/sources/<id>/rights.jsonld");
  });

  for (const id of records)
    it(`${id} parses, names its own source and rests every rule on public evidence`, () => {
      const json = JSON.parse(readFileSync(new URL(`${id}/rights.jsonld`, dir), "utf8"));
      const result = parseTerms(json);
      assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
      const { terms } = result;
      assert.equal(terms.source, id);
      assert.ok(id in sources, `${id} is not a registered source`);
      assert.equal(terms.uid.split(":")[3], id);
      for (const [i, rule] of [...terms.permissions, ...terms.prohibitions].entries()) {
        const at = `rule ${i} (${rule.action})`;
        const evidence = rule.evidence ?? [];
        assert.ok(evidence.length > 0, `${at} has no evidence`);
        assert.ok(
          evidence.every((entry) => !("private" in entry)),
          `${at} rests on private evidence`,
        );
        assert.notEqual(rule.by, "stillwell", `${at} is Stillwell's decision`);
        assert.ok(
          evidence.some((entry) => "digest" in entry && entry.digest !== undefined),
          `${at} has no evidence with a digest`,
        );
      }
    });
});
