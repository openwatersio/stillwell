import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import jsonld from "jsonld";
import { readTerms } from "../src/rights/terms.ts";
import {
  ACTIONS,
  DUTY_ACTIONS,
  INCLUDED_IN,
  OPERANDS,
  OPERATORS,
  ORIGINS,
  PRIVATE_EVIDENCE,
  PRODUCTS,
  PROFILE,
  PURPOSES,
} from "../src/rights/vocabulary.ts";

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

/** A record as N-Quads, converted in safe mode. */
async function toRdf(record: unknown): Promise<string> {
  const options = { documentLoader, safe: true, format: "application/n-quads" };
  return (await jsonld.toRDF(record as jsonld.JsonLdDocument, options as any)) as unknown as string;
}

/** A record read from its file, which must pass Stillwell's own reader first. */
function recordAt(file: URL): any {
  const text = readFileSync(file, "utf8");
  const result = readTerms(text);
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return JSON.parse(text);
}

/** The first json example in docs/rights.md. */
function docsExample(): any {
  const doc = readFileSync(new URL("../docs/rights.md", import.meta.url), "utf8");
  return JSON.parse(doc.split("```json\n")[1]!.split("```")[0]!);
}

/** The profile's own terms: every key of `v1.jsonld`'s context but keywords and prefixes, each mapped into `sw:`. */
function contextTerms(): string[] {
  const context = JSON.parse(readFileSync(CONTEXTS[`${PROFILE}.jsonld`]!, "utf8"))["@context"];
  return Object.entries(context)
    .filter(([key, value]) => !key.startsWith("@") && typeof value !== "string")
    .map(([key, value]) => {
      assert.equal((value as Node)["@id"], `sw:${key}`, `${key} is the profile's`);
      return key;
    });
}

/** Every IRI, property and literal an expanded node holds, at any depth. */
function termsIn(node: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(node)) for (const item of node) termsIn(item, into);
  else if (node && typeof node === "object")
    for (const [key, value] of Object.entries(node)) {
      into.add(key);
      if ((key === "@id" || key === "@value") && typeof value === "string") into.add(value);
      else termsIn(value, into);
    }
  return into;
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
      const record = recordAt(file);
      const node = await expand(record);
      assert.ok((await toRdf(record)).length > 0, "converts to RDF in safe mode");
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

describe("the profile's terms as JSON-LD", () => {
  it("expands a narrowed target, its constraints and its duties", async () => {
    const record = recordAt(new URL("narrowed-set.jsonld", fixtures));
    const node = await expand(record);
    const values = (nodes: Node[]) => nodes.map((value) => value["@value"]);
    const [api, offline] = node[`${ODRL}permission`] as Node[];

    const target = one(api!, `${ODRL}target`);
    assert.deepEqual(values(target[`${SW}origin`]), ["supplied"]);
    assert.deepEqual(values(target[`${SW}station`]), ["example-1001", "example-1002"]);
    const period = one(target, `${SW}observationPeriod`);
    assert.deepEqual(values(period[`${SW}from`]), ["2000-01-01T00:00:00Z"]);
    assert.deepEqual(values(period[`${SW}to`]), ["2021-01-01T00:00:00Z"]);
    assert.deepEqual(values(one(offline!, `${ODRL}target`)[`${SW}deployment`]), [
      "example-1001.d2",
    ]);
    const computed = one(node[`${ODRL}prohibition`][0], `${ODRL}target`);
    assert.deepEqual(values(computed[`${SW}origin`]), ["computed"]);

    for (const [i, rule] of [api!, offline!].entries())
      record.permission[i].constraint.forEach((source: Node, j: number) => {
        const constraint = rule[`${ODRL}constraint`][j];
        assert.equal(one(constraint, `${ODRL}leftOperand`)["@id"], `${ODRL}${source.leftOperand}`);
        assert.equal(one(constraint, `${ODRL}operator`)["@id"], `${ODRL}${source.operator}`);
        assert.deepEqual(values(constraint[`${ODRL}rightOperand`]), [source.rightOperand].flat());
      });

    assert.equal(one(api![`${ODRL}duty`][1], `${ODRL}action`)["@id"], `${SW}report`);
    const deletion = one(offline!, `${ODRL}duty`);
    assert.equal(one(deletion, `${ODRL}action`)["@id"], `${ODRL}delete`);
    assert.deepEqual(values(deletion[`${SW}within`]), ["P30D"]);
  });

  it("reads and expands the record in docs/rights.md", async () => {
    const record = docsExample();
    const read = readTerms(JSON.stringify(record));
    assert.ok("terms" in read, "errors" in read ? read.errors.join("; ") : "");
    const node = await expand(record);
    assert.equal(node["@id"], record.uid);
    const rule = one(node, `${ODRL}permission`);
    assert.equal(one(rule, `${ODRL}action`)["@id"], `${SW}deliverApi`);
    assert.equal(
      one(one(rule, `${ODRL}constraint`), `${ODRL}leftOperand`)["@id"],
      `${ODRL}purpose`,
    );
    assert.ok(one(node, `${ODRL}prohibition`)[`${SW}evidence`]);
    assert.ok((await toRdf(record)).length > 0);
  });

  it("finds every term of the vocabulary and the context in some fixture or record", async () => {
    const seen = new Set<string>();
    for (const [, file] of records) termsIn(await expand(recordAt(file)), seen);
    const iri = (term: string) => [`${ODRL}${term}`, `${SW}${term}`];
    const expected: [string, string[]][] = [
      ...[...ACTIONS, ...DUTY_ACTIONS, ...OPERANDS, ...OPERATORS].map(
        (term): [string, string[]] => [term, iri(term)],
      ),
      ...[...PRODUCTS, ...ORIGINS, ...PURPOSES, ...PRIVATE_EVIDENCE].map(
        (term): [string, string[]] => [term, [term]],
      ),
      ...contextTerms().map((term): [string, string[]] => [term, [`${SW}${term}`]]),
    ];
    const missing = expected
      .filter(([, forms]) => !forms.some((form) => seen.has(form)))
      .map(([term]) => term);
    assert.deepEqual(missing, []);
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
    const headers = readFileSync(new URL("../site/public/_headers", import.meta.url), "utf8");
    assert.match(
      headers,
      /^\/ns\/\*\n  Access-Control-Allow-Origin: \*\n  Content-Type: application\/ld\+json$/m,
    );
  });
});
