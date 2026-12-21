import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isTerms, parseTerms, readTerms, type Terms } from "../src/rights/terms.ts";
import {
  ACTIONS,
  DUTY_ACTIONS,
  INCLUDED_IN,
  OPERANDS,
  OPERATORS,
  PRODUCTS,
  PROFILE,
  ORIGINS,
  PRIVATE_EVIDENCE,
  PURPOSES,
  RECORD_KINDS,
  STILLWELL,
} from "../src/rights/vocabulary.ts";

type Json = Record<string, any>;

function fixture(name: string): Json {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/rights/${name}.jsonld`, import.meta.url), "utf8"),
  );
}

/** A public page a test rule rests on. */
const PAGE = { url: "https://example.org/terms", readOn: "2026-01-01" };

/** A Set whose first permission carries a narrowed target, constraints and duties, for tests to mutate. */
function rich(): Json {
  return {
    "@context": [
      "http://www.w3.org/ns/odrl.jsonld",
      "https://stillwell.openwaters.io/ns/rights/v1.jsonld",
    ],
    "@type": "Set",
    uid: "urn:stillwell:terms:example-agency:1",
    profile: PROFILE,
    assigner: "urn:stillwell:party:example-agency",
    permission: [
      {
        action: "deliverApi",
        target: {
          source: "example-restricted",
          product: ["levels", "predictions"],
          observationPeriod: { from: "2000-01-01T00:00:00Z", to: "2020-01-01T00:00:00Z" },
        },
        constraint: [
          { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-01-01T00:00:00Z" },
          { leftOperand: "dateTime", operator: "lt", rightOperand: "2027-01-01T00:00:00Z" },
          { leftOperand: "purpose", operator: "isAnyOf", rightOperand: ["commercial", "research"] },
        ],
        duty: [{ action: "attribute", text: "Example Agency" }],
        evidence: [PAGE],
      },
    ],
    prohibition: [
      { action: "bulkExport", target: { source: "example-restricted" }, evidence: [PAGE] },
    ],
  };
}

function termsOf(json: unknown): Terms {
  const result = parseTerms(json);
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

/** The errors from a clone of the rich Set (or a named fixture) after `mutate`, which must refuse. */
function refused(mutate: (terms: Json) => void, name?: string): string[] {
  const json = name ? fixture(name) : rich();
  mutate(json);
  const result = parseTerms(json);
  assert.ok("errors" in result, "expected the terms to be refused");
  return result.errors;
}

function mentions(errors: string[], term: string) {
  assert.ok(
    errors.some((error) => error.includes(term)),
    `no error names ${term}: ${errors.join("; ")}`,
  );
}

function readContext(): Json {
  return JSON.parse(readFileSync(new URL("../src/rights/v1.jsonld", import.meta.url), "utf8"));
}

function readDoc(): string {
  return readFileSync(new URL("../docs/rights.md", import.meta.url), "utf8");
}

describe("parseTerms", () => {
  it("reads a narrowed permission", () => {
    const terms = termsOf(rich());
    assert.equal(terms.uid, "urn:stillwell:terms:example-agency:1");
    assert.equal(terms.assigner, "urn:stillwell:party:example-agency");
    assert.deepEqual(terms.permissions[0], {
      action: "deliverApi",
      target: {
        source: "example-restricted",
        products: ["levels", "predictions"],
        observed: { from: new Date("2000-01-01T00:00:00Z"), to: new Date("2020-01-01T00:00:00Z") },
      },
      authorized: { from: new Date("2026-01-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") },
      purposes: ["commercial", "research"],
      duties: [{ action: "attribute", text: "Example Agency" }],
      evidence: [PAGE],
      holder: "everyone",
      by: "provider",
    });
    assert.deepEqual(
      terms.prohibitions.map((rule) => rule.action),
      ["bulkExport"],
    );
  });

  it("reads the public set", () => {
    const terms = termsOf(fixture("public-set"));
    assert.deepEqual(
      terms.permissions.map((rule) => rule.action),
      ["derive", "distribute", "reproduce", "display", "grantUse"],
    );
    assert.deepEqual(terms.permissions[0]!.authorized, {});
    assert.equal(terms.permissions[0]!.purposes, undefined);
    assert.ok(isTerms(terms));
  });

  it("refuses an Agreement by name", () => {
    mentions(
      refused((t) => (t["@type"] = "Agreement")),
      '@type "Agreement" is not in this profile',
    );
  });

  it("refuses keys this profile does not define by name", () => {
    for (const key of ["assignee", "restsOn", "revocationWithin", "unconfirmed"])
      mentions(
        refused((t) => (t[key] = "x")),
        `"${key}"`,
      );
  });

  it("refuses an assigner that is not a provider party, and a uid outside the terms grammar", () => {
    for (const assigner of ["urn:stillwell:party:Example", "urn:openwaters:account:abc", "someone"])
      mentions(
        refused((t) => (t.assigner = assigner)),
        assigner,
      );
    for (const uid of [
      "urn:stillwell:grant:example-agency:1",
      "urn:stillwell:terms:unversioned",
      "urn:stillwell:terms:Example-Agency:1",
      "urn:stillwell:terms:example--agency:1",
      "urn:stillwell:terms:example-agency:01",
      "urn:stillwell:terms:example-agency:0",
    ])
      mentions(
        refused((t) => (t.uid = uid)),
        uid,
      );
    assert.equal(
      termsOf({ ...rich(), uid: "urn:stillwell:terms:example-agency:12" }).uid,
      "urn:stillwell:terms:example-agency:12",
    );
  });

  it("leaves a side of authorized open when dateTime has no bound there", () => {
    const json = rich();
    json.permission[0].constraint = [
      { leftOperand: "dateTime", operator: "lt", rightOperand: "2027-01-01T00:00:00Z" },
    ];
    assert.deepEqual(termsOf(json).permissions[0]!.authorized, {
      to: new Date("2027-01-01T00:00:00Z"),
    });
  });

  it("turns gt and lteq into the half-open interval", () => {
    const json = rich();
    json.permission[0].constraint = [
      { leftOperand: "dateTime", operator: "gt", rightOperand: "2026-01-01T00:00:00Z" },
      { leftOperand: "dateTime", operator: "lteq", rightOperand: "2026-12-31T23:59:59Z" },
    ];
    assert.deepEqual(termsOf(json).permissions[0]!.authorized, {
      from: new Date("2026-01-01T00:00:00.001Z"),
      to: new Date("2026-12-31T23:59:59.001Z"),
    });
  });

  it("reads territories and a delete duty", () => {
    const json = rich();
    json.permission[0].constraint.push({
      leftOperand: "spatial",
      operator: "isAnyOf",
      rightOperand: ["CA", "US"],
    });
    json.permission[0].duty.push({ action: "delete", within: "P30D" });
    const rule = termsOf(json).permissions[0]!;
    assert.deepEqual(rule.territories, ["CA", "US"]);
    assert.deepEqual(rule.duties[1], { action: "delete", within: "P30D" });
  });

  it("refuses what is not an object", () => {
    for (const value of [null, [], "terms", 3, undefined]) {
      assert.ok("errors" in parseTerms(value));
    }
  });

  it("refuses an unknown top-level key by name", () => {
    mentions(
      refused((t) => (t.foo = 1)),
      '"foo"',
    );
  });

  it("refuses a wrong context, profile and type", () => {
    mentions(
      refused((t) => (t["@context"] = ["http://www.w3.org/ns/odrl.jsonld"])),
      "@context",
    );
    mentions(
      refused((t) => (t.profile = "https://example.com/other")),
      "https://example.com/other",
    );
    mentions(
      refused((t) => (t["@type"] = "Offer")),
      '"Offer"',
    );
    assert.equal(PROFILE, fixture("public-set").profile);
  });

  it("refuses an unknown action by name", () => {
    mentions(
      refused((t) => (t.permission[0].action = "sell")),
      '"sell"',
    );
  });

  it("refuses an unknown operand by name", () => {
    mentions(
      refused((t) => (t.permission[0].constraint[0].leftOperand = "count")),
      '"count"',
    );
  });

  it("refuses an unknown operator by name", () => {
    mentions(
      refused((t) => (t.permission[0].constraint[0].operator = "neq")),
      '"neq"',
    );
  });

  it("refuses an operator its operand does not take", () => {
    mentions(
      refused((t) => (t.permission[0].constraint[2].operator = "lt")),
      '"lt"',
    );
  });

  it("refuses an unknown product by name", () => {
    mentions(
      refused((t) => (t.permission[0].target.product = ["currents"])),
      '"currents"',
    );
  });

  it("refuses an unknown purpose and territory by name", () => {
    mentions(
      refused((t) => (t.permission[0].constraint[2].rightOperand = ["trading"])),
      '"trading"',
    );
    mentions(
      refused((t) =>
        t.permission[0].constraint.push({
          leftOperand: "spatial",
          operator: "eq",
          rightOperand: "Canada",
        }),
      ),
      '"Canada"',
    );
  });

  it("refuses an unknown duty by name", () => {
    mentions(
      refused((t) => (t.permission[0].duty[0].action = "pay")),
      '"pay"',
    );
  });

  it("refuses a duty on a prohibition and within on a duty that does not take it", () => {
    mentions(
      refused((t) => t.prohibition.push({ ...t.permission[0], action: "bulkExport" })),
      "duty",
    );
    mentions(
      refused((t) => (t.permission[0].duty[0].within = "P30D")),
      '"within"',
    );
  });

  it("refuses an unknown key in a rule, target and duty by name", () => {
    mentions(
      refused((t) => (t.permission[0].price = 1)),
      '"price"',
    );
    mentions(
      refused((t) => (t.permission[0].target.region = "x")),
      '"region"',
    );
    mentions(
      refused((t) => (t.permission[0].duty[0].fee = 1)),
      '"fee"',
    );
  });

  it("refuses a date that is not full ISO 8601 in UTC", () => {
    mentions(
      refused((t) => (t.permission[0].constraint[0].rightOperand = "2026-01-01")),
      '"2026-01-01"',
    );
    mentions(
      refused((t) => (t.permission[0].target.observationPeriod.from = "2000-01-01T00:00:00+02:00")),
      "2000-01-01T00:00:00+02:00",
    );
    mentions(
      refused((t) => (t.permission[0].constraint[0].rightOperand = "2026-02-30T00:00:00Z")),
      "2026-02-30T00:00:00Z",
    );
  });

  it("refuses an interval whose from is after its to", () => {
    mentions(
      refused((t) => {
        t.permission[0].target.observationPeriod = {
          from: "2020-01-01T00:00:00Z",
          to: "2000-01-01T00:00:00Z",
        };
      }),
      "observationPeriod",
    );
    mentions(
      refused((t) => (t.permission[0].constraint[0].rightOperand = "2028-01-01T00:00:00Z")),
      "dateTime",
    );
  });

  it("collects every error", () => {
    const errors = refused((t) => {
      t.foo = 1;
      t.permission[0].action = "sell";
      t.permission[0].target.product = ["currents"];
      t["@type"] = "Offer";
    });
    for (const term of ['"foo"', '"sell"', '"currents"', '"Offer"']) mentions(errors, term);
  });

  it("refuses a territory that is not an assigned ISO 3166-1 code, and accepts one that is", () => {
    const withTerritory = (code: string) => (t: Json) =>
      t.permission[0].constraint.push({
        leftOperand: "spatial",
        operator: "eq",
        rightOperand: code,
      });
    mentions(refused(withTerritory("UK")), '"UK"');
    mentions(refused(withTerritory("ZZ")), '"ZZ"');
    const json = rich();
    withTerritory("GB")(json);
    assert.deepEqual(termsOf(json).permissions[0]!.territories, ["GB"]);
  });

  it("refuses an observationPeriod with neither from nor to", () => {
    mentions(
      refused((t) => (t.permission[0].target.observationPeriod = {})),
      "observationPeriod",
    );
  });

  it("refuses a delete duty whose within has no length, more than nine digits or a fraction", () => {
    for (const within of ["P0D", "PT0S", "P1.5D", "PT1234567890S", `PT${"9".repeat(309)}S`, "soon"])
      mentions(
        refused((t) => t.permission[0].duty.push({ action: "delete", within })),
        within.slice(0, 20),
      );
    const json = rich();
    json.permission[0].duty.push({ action: "delete", within: "P30D" });
    assert.deepEqual(termsOf(json).permissions[0]!.duties[1], { action: "delete", within: "P30D" });
  });

  it("refuses an attribute or notice duty without text, and text that is only whitespace", () => {
    mentions(
      refused((t) => delete t.permission[0].duty[0].text),
      "attribute",
    );
    mentions(
      refused((t) => (t.permission[0].duty[0].text = "  \n")),
      "attribute",
    );
    mentions(
      refused((t) => t.permission[0].duty.push({ action: "notice" })),
      "notice",
    );
    mentions(
      refused((t) => t.permission[0].duty.push({ action: "report", text: "Monthly" })),
      "report",
    );
    const json = rich();
    json.permission[0].duty.push({ action: "report" }, { action: "notice", text: "See terms" });
    assert.equal(termsOf(json).permissions[0]!.duties.length, 3);
  });

  it("refuses a value JSON cannot hold, never throwing", () => {
    const circular: Json = {};
    circular.self = circular;
    for (const value of [BigInt(1), circular])
      for (const key of ["uid", "profile", "assigner", "@type"])
        mentions(
          refused((t) => (t[key] = value)),
          key,
        );
  });

  it("returns errors, never throws, for any value in any slot", () => {
    const circular: Json = {};
    circular.self = circular;
    const values = [undefined, null, 0, -1, NaN, "", "x", [], [null], {}, BigInt(1), circular];
    const paths: ((t: Json, v: unknown) => void)[] = [
      (t, v) => (t.permission = v),
      (t, v) => (t.permission[0] = v),
      (t, v) => (t.permission[0].target = v),
      (t, v) => (t.permission[0].target.product = v),
      (t, v) => (t.permission[0].constraint = v),
      (t, v) => (t.permission[0].constraint[0] = v),
      (t, v) => (t.permission[0].constraint[2].rightOperand = v),
      (t, v) => (t.permission[0].duty = v),
      (t, v) => (t.permission[0].duty[0] = v),
      (t, v) => (t.prohibition = v),
    ];
    for (const path of paths)
      for (const value of values) {
        const json = rich();
        path(json, value);
        const result = parseTerms(json);
        assert.ok("terms" in result || result.errors.length > 0);
      }
  });

  it("refuses a deployment unless the target names exactly one station", () => {
    mentions(
      refused((t) => (t.permission[0].target.deployment = ["2"])),
      "deployment",
    );
    mentions(
      refused((t) => {
        t.permission[0].target.station = ["s1", "s2"];
        t.permission[0].target.deployment = ["2"];
      }),
      "deployment",
    );
    const json = rich();
    json.permission[0].target.station = ["s1"];
    json.permission[0].target.deployment = ["2"];
    assert.deepEqual(termsOf(json).permissions[0]!.target.deployments, ["2"]);
  });

  it("checks the shape of terms with isTerms", () => {
    assert.ok(isTerms(termsOf(rich())));
    for (const value of [
      null,
      {},
      { uid: "x", assigner: "y", permissions: [{}], prohibitions: [] },
    ])
      assert.equal(isTerms(value), false);
  });

  it("maps a target's source and product to Stillwell's own terms", () => {
    // ODRL's context gives both words another meaning, so the profile's context, read second, takes them.
    const context = readContext();
    assert.equal(context["@context"].source["@id"], "sw:source");
    assert.equal(context["@context"].product["@id"], "sw:product");
  });

  it("maps no other term that ODRL's own context defines", () => {
    const odrl = [
      "derive",
      "display",
      "distribute",
      "reproduce",
      "grantUse",
      "attribute",
      "compensate",
      "obtainConsent",
      "dateTime",
      "spatial",
      "purpose",
      "delete",
      "eq",
      "lt",
      "lteq",
      "gt",
      "gteq",
      "isAnyOf",
      "permission",
      "prohibition",
      "duty",
      "constraint",
      "target",
      "assigner",
      "assignee",
      "action",
      "profile",
      "uid",
    ];
    const clash = Object.keys(readContext()["@context"]).filter((key) => odrl.includes(key));
    assert.deepEqual(clash, []);
  });

  it("maps no term that belongs to private grants", () => {
    const context = readContext()["@context"];
    for (const key of ["restsOn", "revocationWithin", "unconfirmed", "question"])
      assert.equal(context[key], undefined);
  });

  it("matches the context's includedIn declarations to the vocabulary", () => {
    const declared = Object.fromEntries(
      readContext()["@graph"].map((entry: Json) => [
        entry["@id"].replace("sw:", ""),
        entry["odrl:includedIn"]["@id"].replace("odrl:", ""),
      ]),
    );
    assert.deepEqual(declared, INCLUDED_IN);
  });

  it("docs/rights.md names every term of the vocabulary", () => {
    const doc = readDoc();
    const terms = [
      ...ACTIONS,
      ...PRODUCTS,
      ...ORIGINS,
      ...OPERANDS,
      ...OPERATORS,
      ...PURPOSES,
      ...DUTY_ACTIONS,
      "origin",
      "evidence",
      "url",
      "readOn",
      "section",
      "digest",
      "private",
      ...PRIVATE_EVIDENCE,
      ...RECORD_KINDS,
      "requested",
    ];
    const missing = terms.filter((term) => !doc.includes(`\`${term}\``));
    assert.deepEqual(missing, []);
  });

  it("docs/rights.md has an example Set that parses", () => {
    const block = /```json\n([\s\S]*?)\n```/.exec(readDoc())?.[1];
    assert.ok(block, "docs/rights.md has no json block");
    termsOf(JSON.parse(block));
  });
});

describe("parseTerms, the licensing vocabulary", () => {
  const permission = (t: Json) => t.permission[0];

  it("reads the fee set", () => {
    const terms = termsOf(fixture("fee-set"));
    const rule = terms.permissions[0]!;
    assert.equal(rule.target.origin, "supplied");
    assert.equal(rule.predictionHorizon, "P7D");
    assert.equal(rule.stationCount, 100);
    assert.deepEqual(
      rule.duties.map((duty) => duty.action),
      ["attribute", "notice", "compensate", "obtainConsent", "refresh"],
    );
    assert.deepEqual(rule.duties[4], { action: "refresh", within: "P1D" });
    assert.deepEqual(rule.evidence, [
      {
        url: "https://example.org/fee-agency/licence",
        readOn: "2026-11-02",
        section: "3.1",
        digest: "sha256:0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0",
      },
    ]);
    assert.deepEqual(terms.prohibitions[0]!.evidence, [
      { url: "https://example.org/fee-agency/licence", readOn: "2026-11-02", section: "4.2" },
    ]);
    assert.ok(isTerms(terms));
  });

  it("leaves origin out when a target has none", () => {
    assert.equal(termsOf(rich()).permissions[0]!.target.origin, undefined);
  });

  it("reads an origin of supplied or computed, and refuses any other by name", () => {
    for (const origin of ORIGINS) {
      const json = rich();
      permission(json).target.origin = origin;
      assert.equal(termsOf(json).permissions[0]!.target.origin, origin);
    }
    mentions(
      refused((t) => (permission(t).target.origin = "derived")),
      '"derived"',
    );
    mentions(
      refused((t) => (permission(t).target.origin = 1)),
      "origin",
    );
  });

  it("refuses a computed origin on a target of observed products only", () => {
    for (const product of [["levels"], ["extremes"], ["levels", "extremes"]])
      mentions(
        refused((t) => {
          permission(t).target.product = product;
          permission(t).target.origin = "computed";
        }),
        "computed",
      );
    const json = rich();
    permission(json).target.origin = "computed";
    assert.equal(termsOf(json).permissions[0]!.target.origin, "computed");
  });

  it("reads a predictionHorizon, and refuses another operator or a duration that is not one", () => {
    const horizon = (operator: string, right: unknown) => (t: Json) =>
      permission(t).constraint.push({
        leftOperand: "predictionHorizon",
        operator,
        rightOperand: right,
      });
    const json = rich();
    horizon("lteq", "P1Y")(json);
    assert.equal(termsOf(json).permissions[0]!.predictionHorizon, "P1Y");
    mentions(refused(horizon("lt", "P1Y")), '"lt"');
    mentions(refused(horizon("eq", "P1Y")), '"eq"');
    for (const right of ["P0D", "PT0S", "P1.5D", "PT1234567890S", "a week", 7])
      mentions(refused(horizon("lteq", right)), JSON.stringify(right).slice(0, 20));
    mentions(
      refused((t) => {
        horizon("lteq", "P1D")(t);
        horizon("lteq", "P2D")(t);
      }),
      "predictionHorizon",
    );
  });

  it("reads a stationCount, and refuses another operator or a count that is not a positive integer", () => {
    const count = (operator: string, right: unknown) => (t: Json) =>
      permission(t).constraint.push({ leftOperand: "stationCount", operator, rightOperand: right });
    const json = rich();
    count("lteq", 1)(json);
    assert.equal(termsOf(json).permissions[0]!.stationCount, 1);
    mentions(refused(count("gteq", 10)), '"gteq"');
    for (const right of [0, -1, 1.5, "10", 2 ** 53, NaN, null])
      mentions(refused(count("lteq", right)), "stationCount");
  });

  it("reads compensate with nothing else, and refuses text or within on it", () => {
    const json = rich();
    permission(json).duty.push({ action: "compensate" });
    assert.deepEqual(termsOf(json).permissions[0]!.duties[1], { action: "compensate" });
    mentions(
      refused((t) => permission(t).duty.push({ action: "compensate", text: "100 a year" })),
      "compensate",
    );
    mentions(
      refused((t) => permission(t).duty.push({ action: "compensate", within: "P30D" })),
      '"within"',
    );
  });

  it("reads obtainConsent with or without text, and refuses blank text or within on it", () => {
    for (const duty of [
      { action: "obtainConsent" },
      { action: "obtainConsent", text: "Write to the agency" },
    ]) {
      const json = rich();
      permission(json).duty.push(duty);
      assert.deepEqual(termsOf(json).permissions[0]!.duties[1], duty);
    }
    mentions(
      refused((t) => permission(t).duty.push({ action: "obtainConsent", text: " " })),
      "obtainConsent",
    );
    mentions(
      refused((t) => permission(t).duty.push({ action: "obtainConsent", within: "P1D" })),
      '"within"',
    );
  });

  it("reads refresh with a within, and refuses one without it, with text, or with no length", () => {
    const json = rich();
    permission(json).duty.push({ action: "refresh", within: "PT6H" });
    assert.deepEqual(termsOf(json).permissions[0]!.duties[1], {
      action: "refresh",
      within: "PT6H",
    });
    mentions(
      refused((t) => permission(t).duty.push({ action: "refresh" })),
      "refresh",
    );
    mentions(
      refused((t) => permission(t).duty.push({ action: "refresh", within: "P1D", text: "x" })),
      "refresh",
    );
    for (const within of ["P0D", "daily"])
      mentions(
        refused((t) => permission(t).duty.push({ action: "refresh", within })),
        within,
      );
  });

  it("maps compensate and obtainConsent to ODRL and refresh to the profile", () => {
    const context = readContext()["@context"];
    assert.equal(context.compensate, undefined);
    assert.equal(context.obtainConsent, undefined);
    for (const term of [
      "refresh",
      "origin",
      "predictionHorizon",
      "stationCount",
      "evidence",
      "url",
      "readOn",
      "section",
      "digest",
    ])
      assert.equal(context[term]?.["@id"], `sw:${term}`, term);
  });

  it("refuses evidence that is not a list of well-formed citations", () => {
    const cite = (entry: unknown) => (t: Json) => (permission(t).evidence = [entry]);
    const good = { url: "https://example.org/terms", readOn: "2026-02-28" };
    const json = rich();
    cite(good)(json);
    assert.deepEqual(termsOf(json).permissions[0]!.evidence, [good]);
    mentions(
      refused((t) => (permission(t).evidence = [])),
      "evidence",
    );
    mentions(
      refused((t) => (permission(t).evidence = good)),
      "evidence",
    );
    mentions(refused(cite({ ...good, url: "http://example.org/terms" })), "http://example.org");
    mentions(refused(cite({ ...good, url: "https://" })), '"https://"');
    mentions(refused(cite({ ...good, readOn: "2026-02-30" })), "2026-02-30");
    mentions(refused(cite({ ...good, readOn: "2026-2-3" })), "2026-2-3");
    mentions(refused(cite({ ...good, section: "" })), "section");
    mentions(refused(cite({ ...good, digest: "sha256:ABC" })), "sha256:ABC");
    mentions(refused(cite({ ...good, digest: `md5:${"0".repeat(64)}` })), "md5:");
    mentions(refused(cite({ ...good, page: 3 })), '"page"');
    mentions(refused(cite({ readOn: "2026-02-28" })), "url");
    mentions(refused(cite(null)), "evidence");
    mentions(
      refused((t) => (t.prohibition[0].evidence = [{ ...good, readOn: "yesterday" }])),
      "yesterday",
    );
  });

  it("returns errors, never throws, for any value in a new slot", () => {
    const circular: Json = {};
    circular.self = circular;
    const values = [undefined, null, 0, NaN, "", [], [null], [{}], {}, BigInt(1), circular];
    const paths: ((t: Json, v: unknown) => void)[] = [
      (t, v) => (permission(t).target.origin = v),
      (t, v) => (permission(t).evidence = v),
      (t, v) => (permission(t).evidence = [v]),
      (t, v) =>
        permission(t).constraint.push({
          leftOperand: "stationCount",
          operator: "lteq",
          rightOperand: v,
        }),
      (t, v) =>
        permission(t).constraint.push({
          leftOperand: "predictionHorizon",
          operator: "lteq",
          rightOperand: v,
        }),
      (t, v) => permission(t).duty.push({ action: "refresh", within: v }),
    ];
    for (const path of paths)
      for (const value of values) {
        const json = rich();
        path(json, value);
        const result = parseTerms(json);
        assert.ok("terms" in result || result.errors.length > 0);
      }
  });
});

describe("parseTerms, record invariants", () => {
  const permission = (t: Json) => t.permission[0];
  const ZWSP = "\u200b";

  it("reads the source the record describes", () => {
    assert.equal(termsOf(rich()).source, "example-restricted");
    assert.equal(termsOf(fixture("public-set")).source, "example-open");
    assert.equal(termsOf(fixture("fee-set")).source, "example-fee-agency");
  });

  it("refuses a record whose rules name more than one source, naming both", () => {
    const errors = refused((t) => (t.prohibition[0].target.source = "example-other"));
    mentions(errors, '"example-restricted"');
    mentions(errors, '"example-other"');
  });

  it("refuses a source id the site or store reserves, with the reason", () => {
    for (const source of ["1agency", "reports", "docs-agency", "stations"])
      mentions(
        refused((t) => {
          permission(t).target.source = source;
          t.prohibition[0].target.source = source;
        }),
        `"${source}"`,
      );
    mentions(
      refused((t) => {
        permission(t).target.source = "reports";
        t.prohibition[0].target.source = "reports";
      }),
      "Worker",
    );
  });

  it("refuses a record with no permission and no prohibition", () => {
    mentions(
      refused((t) => {
        t.permission = [];
        t.prohibition = [];
      }),
      "at least one permission or prohibition",
    );
    mentions(
      refused((t) => {
        delete t.permission;
        delete t.prohibition;
      }),
      "at least one permission or prohibition",
    );
  });

  it("refuses a repeated product, by name", () => {
    mentions(
      refused((t) => (permission(t).target.product = ["levels", "predictions", "levels"])),
      '"levels"',
    );
  });

  it("checks optional evidence fields in isTerms", () => {
    const terms = termsOf(fixture("fee-set"));
    assert.ok(isTerms(terms));
    for (const field of ["section", "digest"]) {
      const bad = structuredClone(terms) as any;
      bad.permissions[0].evidence[0][field] = 3;
      assert.equal(isTerms(bad), false, field);
    }
  });

  it("refuses holes in every array it reads", () => {
    const hole = <T>(items: T[], at: number): T[] => {
      const out = [...items];
      delete out[at];
      return out;
    };
    const cases: ((t: Json) => void)[] = [
      (t) => (t["@context"] = hole(t["@context"], 1)),
      (t) => (t.permission = [...t.permission, ,]),
      (t) => (t.prohibition = [, ...t.prohibition]),
      (t) => (permission(t).constraint = [...permission(t).constraint, ,]),
      (t) => (permission(t).duty = [, ...permission(t).duty]),
      (t) => (permission(t).target.product = hole(["levels", "fits", "predictions"], 1)),
      (t) => (permission(t).target.station = hole(["s1", "s2"], 0)),
      (t) => (permission(t).constraint[2].rightOperand = hole(["research", "commercial"], 0)),
    ];
    for (const mutate of cases) refused(mutate);
  });

  it("refuses text with nothing visible in it", () => {
    for (const text of [ZWSP, " \u00a0\u2028", "\u0007", "\ufeff"]) {
      mentions(
        refused((t) => (permission(t).duty[0].text = text)),
        "attribute",
      );
      mentions(
        refused((t) => permission(t).duty.push({ action: "notice", text })),
        "notice",
      );
      mentions(
        refused((t) => permission(t).duty.push({ action: "obtainConsent", text })),
        "obtainConsent",
      );
      mentions(
        refused(
          (t) =>
            (permission(t).evidence = [
              { url: "https://example.org/terms", readOn: "2026-01-01", section: text },
            ]),
        ),
        "section",
      );
    }
    const json = rich();
    permission(json).duty[0].text = `${ZWSP}Example${ZWSP}`;
    termsOf(json);
  });

  it("reports both wrong fields of one constraint and one duty", () => {
    const constraint = refused((t) => {
      permission(t).constraint[0].leftOperand = "count";
      permission(t).constraint[0].operator = "neq";
    });
    mentions(constraint, '"count"');
    mentions(constraint, '"neq"');
    const duty = refused((t) => (permission(t).duty[0] = { action: "pay", text: " " }));
    mentions(duty, '"pay"');
    mentions(duty, "visible");
  });
});

describe("parseTerms, repeats and parties", () => {
  const permission = (t: Json) => t.permission[0];

  it("refuses Stillwell as the assigner", () => {
    mentions(
      refused((t) => (t.assigner = STILLWELL)),
      `assigner ${JSON.stringify(STILLWELL)}`,
    );
  });

  it("refuses a repeated duty, by action, except notices with different text", () => {
    const duties: Json[][] = [
      [
        { action: "refresh", within: "P1D" },
        { action: "refresh", within: "P2D" },
      ],
      [{ action: "delete" }, { action: "delete", within: "P1D" }],
      [{ action: "attribute", text: "Another credit" }],
      [{ action: "compensate" }, { action: "compensate" }],
      [
        { action: "notice", text: "Same" },
        { action: "notice", text: "Same" },
      ],
    ];
    for (const extra of duties)
      mentions(
        refused((t) => permission(t).duty.push(...extra)),
        `"${extra[0]!.action}"`,
      );
    const json = rich();
    permission(json).duty.push(
      { action: "notice", text: "Not for navigation" },
      { action: "notice", text: "Provisional data" },
    );
    assert.equal(termsOf(json).permissions[0]!.duties.length, 3);
  });

  it("refuses two citations of the same url and section in one rule", () => {
    const cite = { url: "https://example.org/terms", readOn: "2026-01-01", section: "2" };
    mentions(
      refused((t) => (permission(t).evidence = [cite, { ...cite, readOn: "2026-02-01" }])),
      "https://example.org/terms",
    );
    const { section, ...whole } = cite;
    mentions(
      refused((t) => (permission(t).evidence = [whole, whole])),
      "https://example.org/terms",
    );
    const json = rich();
    permission(json).evidence = [cite, { ...cite, section: "3" }, whole];
    assert.equal(termsOf(json).permissions[0]!.evidence!.length, 3);
  });

  it("checks the source in isTerms", () => {
    const set = termsOf(fixture("public-set"));
    assert.ok(isTerms(set));
    assert.equal(isTerms({ ...set, source: "example-other" }), false);
  });

  it("sees the source of a rule that has other errors", () => {
    mentions(
      refused((t) => {
        t.prohibition[0].target.source = "example-other";
        t.prohibition[0].action = "sell";
      }),
      '"example-other"',
    );
  });

  it("treats Hangul fillers and the blank Braille pattern as not visible", () => {
    for (const text of ["\u3164", "\u115f", "\u1160", "\uffa0", "\u2800"])
      mentions(
        refused((t) => (permission(t).duty[0].text = text)),
        "attribute",
      );
  });
});

describe("parseTerms, three kinds of record", () => {
  const permission = (t: Json) => t.permission[0];
  const agreed = { private: "agreement", readOn: "2026-10-01" };
  const replied = { private: "correspondence", readOn: "2026-10-01" };
  const decided = { private: "decision", readOn: "2026-10-01" };
  const page = { url: "https://example.org/terms", readOn: "2026-10-01" };
  /** Makes the rich Set a finding record whose first rule rests on `evidence`. */
  const finding =
    (...evidence: unknown[]) =>
    (t: Json) => {
      t.uid = "urn:stillwell:finding:example-agency:1";
      t.prohibition = [];
      permission(t).evidence = evidence;
    };
  /** Makes the rich Set a decision record whose first rule rests on `evidence`. */
  const decision =
    (...evidence: unknown[]) =>
    (t: Json) => {
      t.uid = "urn:stillwell:decision:example-agency:1";
      t.assigner = STILLWELL;
      t.prohibition = [];
      permission(t).evidence = evidence;
    };
  const parsed = (mutate: (t: Json) => void) => {
    const json = rich();
    mutate(json);
    return termsOf(json);
  };
  const parties = (terms: Terms) =>
    [...terms.permissions, ...terms.prohibitions].map(({ holder, by }) => [holder, by]);

  it("reads published terms as the provider's, for everyone", () => {
    for (const terms of [
      termsOf(rich()),
      termsOf(fixture("public-set")),
      termsOf(fixture("fee-set")),
    ]) {
      assert.equal(terms.kind, "terms");
      for (const pair of parties(terms)) assert.deepEqual(pair, ["everyone", "provider"]);
    }
  });

  it("reads a finding record as the provider's, for Stillwell", () => {
    const terms = termsOf(fixture("finding-set"));
    assert.equal(terms.kind, "finding");
    assert.equal(terms.assigner, "urn:stillwell:party:example-fee-agency");
    for (const pair of parties(terms)) assert.deepEqual(pair, ["stillwell", "provider"]);
    assert.deepEqual(terms.permissions[0]!.evidence, [
      { private: "correspondence", readOn: "2026-11-20" },
    ]);
    for (const evidence of [[agreed], [replied], [agreed, page], [agreed, replied]])
      assert.equal(parsed(finding(...evidence)).kind, "finding");
  });

  it("reads a decision record as Stillwell's, for Stillwell", () => {
    const terms = termsOf(fixture("decision-set"));
    assert.equal(terms.kind, "decision");
    assert.equal(terms.assigner, STILLWELL);
    for (const pair of parties(terms)) assert.deepEqual(pair, ["stillwell", "stillwell"]);
    for (const evidence of [[decided], [decided, page], [page, decided, { ...page, section: "2" }]])
      assert.equal(parsed(decision(...evidence)).kind, "decision");
  });

  it("refuses private evidence in published terms", () => {
    for (const entry of [agreed, replied, decided])
      mentions(
        refused((t) => (permission(t).evidence = [entry])),
        "public",
      );
  });

  it("refuses a finding record from Stillwell, or with a rule that rests on no agreement or reply", () => {
    mentions(
      refused((t) => {
        finding(agreed)(t);
        t.assigner = STILLWELL;
      }),
      "assigner",
    );
    for (const evidence of [[page], []])
      mentions(
        refused(finding(...evidence)),
        evidence.length ? "agreement or correspondence" : "evidence",
      );
    mentions(
      refused((t) => {
        finding(agreed)(t);
        delete permission(t).evidence;
      }),
      "needs evidence",
    );
    mentions(refused(finding(agreed, decided)), "decision");
  });

  it("refuses a decision record from a provider, or whose rule does not rest on exactly one decision", () => {
    mentions(
      refused((t) => {
        decision(decided)(t);
        t.assigner = "urn:stillwell:party:example-agency";
      }),
      "assigner",
    );
    mentions(refused(decision(page)), "exactly one decision");
    mentions(
      refused(decision(decided, { ...decided, readOn: "2026-10-02" })),
      "exactly one decision",
    );
    for (const other of [agreed, replied]) mentions(refused(decision(decided, other)), "decision");
    mentions(
      refused((t) => {
        decision(decided)(t);
        delete permission(t).evidence;
      }),
      "needs evidence",
    );
  });

  it("refuses a uid outside the three namespaces", () => {
    mentions(
      refused((t) => (t.uid = "urn:stillwell:grant:example-agency:1")),
      "urn:stillwell:grant:example-agency:1",
    );
  });

  it("refuses rule-level parties as unknown keys", () => {
    for (const key of ["assignee", "assigner"])
      mentions(
        refused((t) => (permission(t)[key] = STILLWELL)),
        `"${key}"`,
      );
  });

  it("reads private evidence of each kind, and refuses a malformed one", () => {
    assert.deepEqual(parsed(finding(agreed)).permissions[0]!.evidence, [agreed]);
    mentions(refused(finding({ private: "rumour", readOn: "2026-10-01" })), '"rumour"');
    const extra = {
      url: "https://example.org/terms",
      section: "2",
      digest: `sha256:${"0".repeat(64)}`,
    };
    for (const [key, value] of Object.entries(extra))
      mentions(refused(finding({ ...agreed, [key]: value })), `"${key}"`);
    mentions(refused(decision({ private: "decision" })), "readOn");
    mentions(refused(decision({ private: "decision", readOn: "2026-13-01" })), "2026-13-01");
    mentions(refused(finding(replied, { ...replied })), "correspondence");
    assert.equal(
      parsed(finding(replied, { ...replied, readOn: "2026-10-02" }, agreed)).permissions[0]!
        .evidence!.length,
      3,
    );
  });

  it("checks kind, parties and evidence together in isTerms", () => {
    const records = ["fee-set", "finding-set", "decision-set"].map((name) =>
      termsOf(fixture(name)),
    );
    for (const terms of records) assert.ok(isTerms(terms));
    const [published, found, decided] = records as [Terms, Terms, Terms];
    const broken: [Terms, (t: any) => void][] = [
      [published, (t) => (t.kind = "finding")],
      [published, (t) => (t.kind = "rumour")],
      [published, (t) => (t.permissions[0].holder = "stillwell")],
      [published, (t) => (t.permissions[0].by = "stillwell")],
      [
        published,
        (t) => (t.permissions[0].evidence = [{ private: "agreement", readOn: "2026-01-01" }]),
      ],
      [published, (t) => (t.assigner = STILLWELL)],
      [published, (t) => (t.uid = "urn:stillwell:decision:example-fee-agency:1")],
      [found, (t) => (t.permissions[0].holder = "everyone")],
      [
        found,
        (t) => (t.permissions[0].evidence = [{ url: "https://example.org", readOn: "2026-01-01" }]),
      ],
      [found, (t) => (t.assigner = STILLWELL)],
      [published, (t) => delete t.permissions[0].evidence],
      [published, (t) => (t.permissions[0].evidence = [])],
      [decided, (t) => delete t.prohibitions[0].evidence],
      [decided, (t) => (t.prohibitions[0].by = "provider")],
      [decided, (t) => (t.assigner = "urn:stillwell:party:example-fee-agency")],
      [
        decided,
        (t) => (t.prohibitions[0].evidence = [{ private: "agreement", readOn: "2026-01-01" }]),
      ],
      [published, (t) => (t.permissions[0].evidence[0].private = "rumour")],
      [found, (t) => (t.permissions[0].evidence[0].url = "https://example.org/terms")],
    ];
    for (const [terms, change] of broken) {
      const copy = structuredClone(terms) as any;
      change(copy);
      assert.equal(isTerms(copy), false, String(change));
    }
  });

  it("maps private to the profile", () => {
    assert.equal(readContext()["@context"].private?.["@id"], "sw:private");
  });
});

describe("parseTerms, requested duties", () => {
  const permission = (t: Json) => t.permission[0];

  it("reads a requested attribute or notice", () => {
    const json = rich();
    permission(json).duty[0].requested = true;
    permission(json).duty.push({ action: "notice", text: "Please credit us", requested: true });
    assert.deepEqual(termsOf(json).permissions[0]!.duties, [
      { action: "attribute", text: "Example Agency", requested: true },
      { action: "notice", text: "Please credit us", requested: true },
    ]);
  });

  it("refuses requested on any other duty, and any value but true", () => {
    for (const duty of [
      { action: "compensate", requested: true },
      { action: "refresh", within: "P1D", requested: true },
      { action: "delete", requested: true },
      { action: "obtainConsent", requested: true },
    ])
      mentions(
        refused((t) => permission(t).duty.push(duty)),
        "requested",
      );
    for (const value of [false, "true", 1, null])
      mentions(
        refused((t) => (permission(t).duty[0].requested = value)),
        "requested",
      );
  });

  it("maps requested to the profile", () => {
    assert.equal(readContext()["@context"].requested?.["@id"], "sw:requested");
  });
});

describe("readTerms", () => {
  const text = (json: unknown) => JSON.stringify(json);
  const errorsOf = (source: string) => {
    const result = readTerms(source);
    assert.ok("errors" in result, "expected the text to be refused");
    return result.errors;
  };

  it("reads a record's text", () => {
    assert.equal(readTermsOk(text(rich())).uid, "urn:stillwell:terms:example-agency:1");
  });

  it("refuses text that is not JSON, never throwing", () => {
    for (const source of ["", "{", "nul", "[1,]", '{"a":1}x'])
      assert.ok(errorsOf(source).length > 0);
    assert.ok("errors" in readTerms(3 as unknown as string));
  });

  it("refuses a repeated key, naming it and where it is", () => {
    const record = text(rich());
    mentions(errorsOf(record.replace('"uid":', '"uid":"x","uid":')), '"uid"');
    const nested = record.replace(
      '"source":"example-restricted",',
      '"source":"a","source":"example-restricted",',
    );
    const errors = errorsOf(nested);
    mentions(errors, '"source"');
    mentions(errors, "permission[0].target");
    mentions(errorsOf(record.replace('"uid":', '"\\u0075id":"x","uid":')), '"uid"');
  });

  it("counts escaped spellings of one key as the same key", () => {
    mentions(errorsOf('{"ab":1,"a\\u0062":2}'), '"ab"');
  });

  it("does not count a key's text inside a string value, or keys in separate objects", () => {
    const json = rich();
    json.permission[0].duty[0].text = '"uid": "x", "uid"';
    readTermsOk(text(json));
    assert.equal(readTermsOk(text(rich())).prohibitions.length, 1);
  });

  it("finds a repeat inside an array of objects", () => {
    const record = text(rich()).replace(
      '"action":"bulkExport"',
      '"action":"bulkExport","action":"publish"',
    );
    mentions(errorsOf(record), "prohibition[0]");
  });
});

/** The record `readTerms` reads from `source`, which must accept it. */
function readTermsOk(source: string): Terms {
  const result = readTerms(source);
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

describe("parseTerms, evidence, urls, text and ids", () => {
  const permission = (t: Json) => t.permission[0];

  it("refuses a rule without evidence, in every kind of record", () => {
    mentions(
      refused((t) => delete permission(t).evidence),
      "evidence",
    );
    mentions(
      refused((t) => delete t.prohibition[0].evidence),
      "evidence",
    );
  });

  it("refuses a url that is not an absolute https IRI as written", () => {
    for (const url of [
      "https://example.org/a b",
      "https://example.org/a\tb",
      "https://example.org/<a>",
      'https://example.org/"a"',
      "https://example.org/{a}",
      "https://example.org/a|b",
      "https://example.org/a\\b",
      "https://example.org/a^b",
      "https://example.org/a`b",
      "https://example.org/a\u0000",
      "https://example.org/a\ud800",
      "https://example.org/a\u200bb",
      "https://example.org/a\ufffe",
      " https://example.org/",
    ])
      mentions(
        refused((t) => (permission(t).evidence = [{ ...PAGE, url }])),
        "url",
      );
  });

  it("needs a letter or number in visible text", () => {
    for (const text of ["\ufe0f", "\u0301\u0301", "...", "\u2014", "\u00a9", "\ud83c\udf0a"])
      mentions(
        refused((t) => (permission(t).duty[0].text = text)),
        "attribute",
      );
    for (const text of ["Cafe\u0301 Agency", "Agence ma\u0302ree", "\u6c34\u4f4d", "2026"]) {
      const json = rich();
      permission(json).duty[0].text = text;
      termsOf(json);
    }
  });

  it("reads station ids by the store's source_id and station folder rules, and deployment ids by the first", () => {
    const json = rich();
    permission(json).target.station = ["Aa0._~-"];
    permission(json).target.deployment = ["dep.1"];
    assert.deepEqual(termsOf(json).permissions[0]!.target.stations, ["Aa0._~-"]);
    for (const id of ["a/b", "a b", "...", "a:b", "é", "recent", ".x", "a.parquet"])
      mentions(
        refused((t) => (permission(t).target.station = [id])),
        JSON.stringify(id),
      );
    mentions(
      refused((t) => {
        permission(t).target.station = ["s1"];
        permission(t).target.deployment = ["a/1"];
      }),
      '"a/1"',
    );
  });
});
