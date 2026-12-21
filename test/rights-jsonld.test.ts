import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import jsonld from "jsonld";
import { ACTIONS, INCLUDED_IN, PROFILE } from "../src/rights/vocabulary.ts";

const ODRL = "http://www.w3.org/ns/odrl/2/";
const SW = `${PROFILE}#`;

/**
 * The two contexts a record names, read from disk. `test/fixtures/rights/odrl.jsonld` is a copy of
 * the W3C ODRL 2.2 context as served at http://www.w3.org/ns/odrl.jsonld; the profile's is
 * `src/rights/v1.jsonld`. Any other URL is refused, so expansion never reaches the network.
 */
const CONTEXTS: Record<string, URL> = {
  "http://www.w3.org/ns/odrl.jsonld": new URL("./fixtures/rights/odrl.jsonld", import.meta.url),
  [`${PROFILE}.jsonld`]: new URL("../src/rights/v1.jsonld", import.meta.url),
};

async function documentLoader(url: string) {
  const file = CONTEXTS[url];
  if (!file) throw new Error(`no context is served for ${url}`);
  return { contextUrl: null, documentUrl: url, document: JSON.parse(readFileSync(file, "utf8")) };
}

type Node = Record<string, any>;

/** A record expanded in safe mode, which fails on any term the contexts drop or leave undefined. */
async function expand(record: unknown): Promise<Node> {
  const options = { documentLoader, safe: true } as unknown as jsonld.Options.Expand;
  const expanded = await jsonld.expand(record as jsonld.JsonLdDocument, options);
  assert.equal(expanded.length, 1);
  return expanded[0] as Node;
}

const fixtures = new URL("./fixtures/rights/", import.meta.url);
const sourcesDir = new URL("../src/sources/", import.meta.url);
const records: [string, URL][] = [
  ...readdirSync(fixtures)
    .filter((name) => name.endsWith(".jsonld") && name !== "odrl.jsonld")
    .map((name): [string, URL] => [`fixtures/${name}`, new URL(name, fixtures)]),
  ...readdirSync(sourcesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) =>
      ["rights.jsonld", "decisions.jsonld"]
        .map((file) => new URL(`${d.name}/${file}`, sourcesDir))
        .filter((url) => existsSync(url))
        .map((url): [string, URL] => [url.pathname.split("/src/")[1]!, url]),
    ),
];

/** The one value of a property on an expanded node. */
function one(node: Node, property: string): Node {
  const values = node[property];
  assert.ok(Array.isArray(values) && values.length === 1, `${property} has one value`);
  return values[0];
}

const ODRL_ACTIONS = new Set(ACTIONS.filter((action) => !(action in INCLUDED_IN)));

describe("rights records as JSON-LD", () => {
  it("reads the vendored ODRL context as the W3C's", () => {
    const context = JSON.parse(readFileSync(CONTEXTS["http://www.w3.org/ns/odrl.jsonld"]!, "utf8"));
    assert.equal(context["@context"].odrl, ODRL);
    assert.equal(context["@context"].Set, "odrl:Set");
  });

  it("refuses a context it does not hold", async () => {
    await assert.rejects(
      expand({ "@context": "https://example.org/other.jsonld", uid: "urn:x:1" }),
    );
  });

  it("refuses a term neither context defines, in safe mode", async () => {
    const json = JSON.parse(readFileSync(new URL("public-set.jsonld", fixtures), "utf8"));
    json.permission[0].target.region = "x";
    await assert.rejects(expand(json));
  });

  for (const [name, file] of records)
    it(`${name} expands to ODRL and the profile`, async () => {
      const record = JSON.parse(readFileSync(file, "utf8"));
      const node = await expand(record);
      assert.deepEqual(node["@type"], [`${ODRL}Set`]);
      assert.equal(node["@id"], record.uid, "uid is the policy's @id");
      assert.deepEqual(one(node, `${ODRL}profile`), { "@id": PROFILE });
      assert.deepEqual(one(node, `${ODRL}assigner`), { "@id": record.assigner });

      for (const [key, property] of [
        ["permission", `${ODRL}permission`],
        ["prohibition", `${ODRL}prohibition`],
      ] as const) {
        const rules: Node[] = node[property] ?? [];
        assert.equal(rules.length, (record[key] ?? []).length, `${key} expands to ${property}`);
        rules.forEach((rule, i) => {
          const source = record[key][i];
          const action = one(rule, `${ODRL}action`)["@id"];
          const namespace = ODRL_ACTIONS.has(source.action) ? ODRL : SW;
          assert.equal(action, `${namespace}${source.action}`);

          const target = one(rule, `${ODRL}target`);
          assert.deepEqual(one(target, `${SW}source`), { "@value": source.target.source });
          if (source.target.product)
            assert.deepEqual(
              target[`${SW}product`].map((value: Node) => value["@value"]).sort(),
              [...source.target.product].sort(),
            );

          (source.constraint ?? []).forEach((_: unknown, j: number) => {
            const constraint = rule[`${ODRL}constraint`][j];
            for (const property of ["leftOperand", "operator", "rightOperand"])
              assert.ok(constraint[`${ODRL}${property}`], `constraint ${j} has odrl:${property}`);
          });
          const left = (rule[`${ODRL}constraint`] ?? []).map(
            (constraint: Node) => one(constraint, `${ODRL}leftOperand`)["@id"],
          );
          for (const operand of left)
            assert.ok(operand.startsWith(ODRL) || operand.startsWith(SW), operand);

          (source.duty ?? []).forEach((duty: Node, j: number) => {
            const expanded = rule[`${ODRL}duty`][j];
            const action = one(expanded, `${ODRL}action`)["@id"];
            assert.ok(action.startsWith(ODRL) || action.startsWith(SW), action);
            if (duty.text) assert.ok(expanded[`${SW}text`], "duty text is the profile's");
            if (duty.within) assert.ok(expanded[`${SW}within`], "within is the profile's");
            if (duty.requested) assert.ok(expanded[`${SW}requested`], "requested is the profile's");
          });

          (source.evidence ?? []).forEach((entry: Node, j: number) => {
            const expanded = rule[`${SW}evidence`][j];
            for (const key of Object.keys(entry))
              assert.ok(expanded[`${SW}${key}`], `evidence ${key} is the profile's`);
          });
        });
      }
    });

  it("expands ODRL's own actions to ODRL and the profile's to the profile", async () => {
    const node = await expand(
      JSON.parse(readFileSync(new URL("public-set.jsonld", fixtures), "utf8")),
    );
    const actions = node[`${ODRL}permission`].map(
      (rule: Node) => one(rule, `${ODRL}action`)["@id"],
    );
    assert.ok(actions.includes(`${ODRL}derive`));
    assert.ok(actions.includes(`${ODRL}grantUse`));
    const fee = await expand(JSON.parse(readFileSync(new URL("fee-set.jsonld", fixtures), "utf8")));
    const duties = fee[`${ODRL}permission`][0][`${ODRL}duty`].map(
      (duty: Node) => one(duty, `${ODRL}action`)["@id"],
    );
    assert.deepEqual(duties, [
      `${ODRL}attribute`,
      `${SW}notice`,
      `${ODRL}compensate`,
      `${ODRL}obtainConsent`,
      `${SW}refresh`,
    ]);
  });
});

describe("the site's copy of the profile's context", () => {
  it("is byte-identical to src/rights/v1.jsonld", () => {
    const served = readFileSync(new URL("../site/public/ns/rights/v1.jsonld", import.meta.url));
    const source = readFileSync(new URL("../src/rights/v1.jsonld", import.meta.url));
    assert.ok(served.equals(source), "copy src/rights/v1.jsonld to site/public/ns/rights/");
  });

  it("is served at the profile's IRI", () => {
    assert.equal(`${PROFILE}.jsonld`, "https://stillwell.openwaters.io/ns/rights/v1.jsonld");
    const config = readFileSync(new URL("../site/wrangler.jsonc", import.meta.url), "utf8");
    assert.ok(config.includes('"stillwell.openwaters.io/ns/*"'), "a route for /ns/ to the site");
  });
});
