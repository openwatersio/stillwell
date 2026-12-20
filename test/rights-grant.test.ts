import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseGrant, type Grant } from "../src/rights/grant.ts";
import {
  ACTIONS,
  DUTY_ACTIONS,
  INCLUDED_IN,
  OPERANDS,
  OPERATORS,
  PRODUCTS,
  PROFILE,
  PURPOSES,
  STILLWELL,
} from "../src/rights/vocabulary.ts";

type Json = Record<string, any>;

function fixture(name: string): Json {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/rights/${name}.jsonld`, import.meta.url), "utf8"),
  );
}

function grantOf(json: unknown): Grant {
  const result = parseGrant(json);
  assert.ok("grant" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.grant;
}

/** The errors from a clone of `provider` after `mutate`, which must refuse. */
function refused(mutate: (grant: Json) => void, name = "provider"): string[] {
  const json = fixture(name);
  mutate(json);
  const result = parseGrant(json);
  assert.ok("errors" in result, "expected the grant to be refused");
  return result.errors;
}

function mentions(errors: string[], term: string) {
  assert.ok(
    errors.some((error) => error.includes(term)),
    `no error names ${term}: ${errors.join("; ")}`,
  );
}

describe("parseGrant", () => {
  it("reads the provider grant", () => {
    const grant = grantOf(fixture("provider"));
    assert.equal(grant.type, "Agreement");
    assert.equal(grant.assignee, STILLWELL);
    assert.deepEqual(grant.restsOn, []);
    assert.deepEqual(
      grant.permissions.map((rule) => rule.action),
      ["deliverApi", "fit", "grantUse", "storeOffline"],
    );
    assert.deepEqual(grant.permissions[0], {
      action: "deliverApi",
      target: {
        source: "example-restricted",
        products: ["levels", "predictions"],
        observed: { from: new Date("2000-01-01T00:00:00Z"), to: new Date("2020-01-01T00:00:00Z") },
      },
      authorized: { from: new Date("2026-01-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") },
      purposes: ["commercial", "research"],
      duties: [{ action: "attribute", text: "Example Agency" }],
    });
  });

  it("reads the customer grant", () => {
    const grant = grantOf(fixture("customer-a"));
    assert.equal(grant.assigner, STILLWELL);
    assert.equal(grant.assignee, "urn:openwaters:account:example-customer-a");
    assert.deepEqual(grant.restsOn, ["urn:stillwell:grant:example-agency:1"]);
    assert.deepEqual(
      grant.permissions.map((rule) => rule.action),
      ["deliverApi", "storeOffline"],
    );
    assert.deepEqual(grant.permissions[0]!.target.products, ["predictions"]);
    assert.deepEqual(grant.permissions[0]!.authorized, {
      from: new Date("2026-03-01T00:00:00Z"),
      to: new Date("2026-09-01T00:00:00Z"),
    });
  });

  it("reads the public set", () => {
    const grant = grantOf(fixture("public-set"));
    assert.equal(grant.type, "Set");
    assert.equal(grant.assignee, undefined);
    assert.deepEqual(
      grant.permissions.map((rule) => rule.action),
      ["derive", "distribute", "reproduce", "display", "grantUse"],
    );
    assert.deepEqual(grant.permissions[0]!.authorized, {});
    assert.equal(grant.permissions[0]!.purposes, undefined);
  });

  it("leaves a side of authorized open when dateTime has no bound there", () => {
    const grant = grantOf(
      (() => {
        const json = fixture("provider");
        json.permission[0].constraint = [
          { leftOperand: "dateTime", operator: "lt", rightOperand: "2027-01-01T00:00:00Z" },
        ];
        return json;
      })(),
    );
    assert.deepEqual(grant.permissions[0]!.authorized, { to: new Date("2027-01-01T00:00:00Z") });
  });

  it("turns gt and lteq into the half-open interval", () => {
    const json = fixture("provider");
    json.permission[0].constraint = [
      { leftOperand: "dateTime", operator: "gt", rightOperand: "2026-01-01T00:00:00Z" },
      { leftOperand: "dateTime", operator: "lteq", rightOperand: "2026-12-31T23:59:59Z" },
    ];
    assert.deepEqual(grantOf(json).permissions[0]!.authorized, {
      from: new Date("2026-01-01T00:00:00.001Z"),
      to: new Date("2026-12-31T23:59:59.001Z"),
    });
  });

  it("reads territories and a delete duty", () => {
    const json = fixture("provider");
    json.permission[0].constraint.push({
      leftOperand: "spatial",
      operator: "isAnyOf",
      rightOperand: ["CA", "US"],
    });
    json.permission[0].duty.push({ action: "delete", within: "P30D" });
    const rule = grantOf(json).permissions[0]!;
    assert.deepEqual(rule.territories, ["CA", "US"]);
    assert.deepEqual(rule.duties[1], { action: "delete", within: "P30D" });
  });

  it("refuses what is not an object", () => {
    for (const value of [null, [], "grant", 3]) {
      assert.ok("errors" in parseGrant(value));
    }
  });

  it("refuses an unknown top-level key by name", () => {
    mentions(
      refused((g) => (g.foo = 1)),
      '"foo"',
    );
  });

  it("refuses a wrong context, profile and type", () => {
    mentions(
      refused((g) => (g["@context"] = ["http://www.w3.org/ns/odrl.jsonld"])),
      "@context",
    );
    mentions(
      refused((g) => (g.profile = "https://example.com/other")),
      "https://example.com/other",
    );
    mentions(
      refused((g) => (g["@type"] = "Offer")),
      '"Offer"',
    );
    assert.equal(PROFILE, fixture("provider").profile);
  });

  it("refuses an unknown action by name", () => {
    mentions(
      refused((g) => (g.permission[0].action = "sell")),
      '"sell"',
    );
  });

  it("refuses an unknown operand by name", () => {
    mentions(
      refused((g) => (g.permission[0].constraint[0].leftOperand = "count")),
      '"count"',
    );
  });

  it("refuses an unknown operator by name", () => {
    mentions(
      refused((g) => (g.permission[0].constraint[0].operator = "neq")),
      '"neq"',
    );
  });

  it("refuses an operator its operand does not take", () => {
    mentions(
      refused((g) => (g.permission[0].constraint[2].operator = "lt")),
      '"lt"',
    );
  });

  it("refuses an unknown product by name", () => {
    mentions(
      refused((g) => (g.permission[0].target.product = ["currents"])),
      '"currents"',
    );
  });

  it("refuses an unknown purpose and territory by name", () => {
    mentions(
      refused((g) => (g.permission[0].constraint[2].rightOperand = ["trading"])),
      '"trading"',
    );
    mentions(
      refused((g) =>
        g.permission[0].constraint.push({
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
      refused((g) => (g.permission[0].duty[0].action = "compensate")),
      '"compensate"',
    );
  });

  it("refuses a duty on a prohibition and within on a duty that is not delete", () => {
    mentions(
      refused((g) => g.prohibition.push({ ...g.permission[0], action: "bulkExport" })),
      "duty",
    );
    mentions(
      refused((g) => (g.permission[0].duty[0].within = "P30D")),
      '"within"',
    );
  });

  it("refuses an unknown key in a rule, target and duty by name", () => {
    mentions(
      refused((g) => (g.permission[0].price = 1)),
      '"price"',
    );
    mentions(
      refused((g) => (g.permission[0].target.region = "x")),
      '"region"',
    );
    mentions(
      refused((g) => (g.permission[0].duty[0].fee = 1)),
      '"fee"',
    );
  });

  it("refuses a revocation window under five minutes", () => {
    mentions(
      refused((g) => (g.revocationWithin = "PT1M")),
      "PT1M",
    );
    mentions(
      refused((g) => (g.revocationWithin = "soon")),
      '"soon"',
    );
  });

  it("accepts a revocation window over five minutes", () => {
    const json = fixture("provider");
    json.revocationWithin = "PT1H";
    grantOf(json);
  });

  it("refuses a date that is not full ISO 8601 in UTC", () => {
    mentions(
      refused((g) => (g.permission[0].constraint[0].rightOperand = "2026-01-01")),
      '"2026-01-01"',
    );
    mentions(
      refused((g) => (g.permission[0].target.observationPeriod.from = "2000-01-01T00:00:00+02:00")),
      "2000-01-01T00:00:00+02:00",
    );
    mentions(
      refused((g) => (g.permission[0].constraint[0].rightOperand = "2026-02-30T00:00:00Z")),
      "2026-02-30T00:00:00Z",
    );
  });

  it("refuses an interval whose from is after its to", () => {
    mentions(
      refused((g) => {
        g.permission[0].target.observationPeriod = {
          from: "2020-01-01T00:00:00Z",
          to: "2000-01-01T00:00:00Z",
        };
      }),
      "observationPeriod",
    );
    mentions(
      refused((g) => (g.permission[0].constraint[0].rightOperand = "2028-01-01T00:00:00Z")),
      "dateTime",
    );
  });

  it("refuses parties that do not fit the grant's type", () => {
    mentions(
      refused((g) => (g.assigner = STILLWELL)),
      STILLWELL,
    );
    mentions(
      refused((g) => (g.assignee = "urn:stillwell:party:example-agency")),
      "exactly one",
    );
    mentions(
      refused((g) => (g.assignee = "someone")),
      '"someone"',
    );
    mentions(
      refused((g) => (g.assignee = "urn:openwaters:account:a b"), "customer-a"),
      "a b",
    );
    mentions(
      refused((g) => (g.assigner = "urn:openwaters:account:example-customer-a"), "customer-a"),
      "urn:openwaters:account:example-customer-a",
    );
  });

  it("refuses a Set with an assignee or restsOn, and an Agreement without them", () => {
    mentions(
      refused((g) => (g.assignee = STILLWELL), "public-set"),
      "assignee",
    );
    mentions(
      refused((g) => (g.restsOn = []), "public-set"),
      "restsOn",
    );
    mentions(
      refused((g) => delete g.restsOn),
      "restsOn",
    );
    mentions(
      refused((g) => delete g.assignee),
      "assignee",
    );
  });

  it("collects every error", () => {
    const errors = refused((g) => {
      g.foo = 1;
      g.permission[0].action = "sell";
      g.permission[0].target.product = ["currents"];
      g.revocationWithin = "PT1M";
    });
    for (const term of ['"foo"', '"sell"', '"currents"', "PT1M"]) mentions(errors, term);
  });

  it("refuses a territory that is not an assigned ISO 3166-1 code, and accepts one that is", () => {
    const withTerritory = (code: string) => (g: Json) =>
      g.permission[0].constraint.push({
        leftOperand: "spatial",
        operator: "eq",
        rightOperand: code,
      });
    mentions(refused(withTerritory("UK")), '"UK"');
    mentions(refused(withTerritory("ZZ")), '"ZZ"');
    const json = fixture("provider");
    withTerritory("GB")(json);
    assert.deepEqual(grantOf(json).permissions[0]!.territories, ["GB"]);
  });

  it("refuses an observationPeriod with neither from nor to", () => {
    mentions(
      refused((g) => (g.permission[0].target.observationPeriod = {})),
      "observationPeriod",
    );
  });

  it("refuses a delete duty whose within has no length", () => {
    for (const within of ["P0D", "PT0S"])
      mentions(
        refused((g) => g.permission[0].duty.push({ action: "delete", within })),
        within,
      );
    const json = fixture("provider");
    json.permission[0].duty.push({ action: "delete", within: "P30D" });
    assert.deepEqual(grantOf(json).permissions[0]!.duties[1], { action: "delete", within: "P30D" });
  });

  it("refuses an attribute or notice duty without text, and text that is only whitespace", () => {
    mentions(
      refused((g) => delete g.permission[0].duty[0].text),
      "attribute",
    );
    mentions(
      refused((g) => (g.permission[0].duty[0].text = "  \n")),
      "attribute",
    );
    mentions(
      refused((g) => g.permission[0].duty.push({ action: "notice" })),
      "notice",
    );
    mentions(
      refused((g) => g.permission[0].duty.push({ action: "report", text: "Monthly" })),
      "report",
    );
    const json = fixture("provider");
    json.permission[0].duty.push({ action: "report" }, { action: "notice", text: "See terms" });
    assert.equal(grantOf(json).permissions[0]!.duties.length, 3);
  });

  it("refuses a provider grant that rests on anything, and a customer grant that rests on nothing", () => {
    mentions(
      refused((g) => (g.restsOn = ["urn:stillwell:grant:other-agency:1"])),
      "restsOn",
    );
    mentions(
      refused((g) => (g.restsOn = []), "customer-a"),
      "restsOn",
    );
  });

  it("refuses a uid or restsOn entry outside the grant id grammar", () => {
    for (const uid of [
      "urn:stillwell:grant:unversioned",
      "urn:stillwell:grant:urn:openwaters:account:customer42:1",
      "urn:stillwell:grant:Example-Agency:1",
      "urn:stillwell:grant:example--agency:1",
      "urn:stillwell:grant:example-agency:01",
      "urn:stillwell:grant:example-agency:0",
      "urn:stillwell:party:example-agency:1",
    ])
      mentions(
        refused((g) => (g.uid = uid)),
        uid,
      );
    mentions(
      refused((g) => (g.uid = "urn:stillwell:terms:example-agency:1")),
      "urn:stillwell:terms:example-agency:1",
    );
    mentions(
      refused((g) => (g.uid = "urn:stillwell:grant:example-open:1"), "public-set"),
      "urn:stillwell:grant:example-open:1",
    );
    mentions(
      refused((g) => (g.restsOn = ["urn:stillwell:grant:example-agency"]), "customer-a"),
      "restsOn",
    );
    assert.equal(
      grantOf({ ...fixture("provider"), uid: "urn:stillwell:grant:example-agency:12" }).uid,
      "urn:stillwell:grant:example-agency:12",
    );
  });

  it("refuses a customer grant whose uid contains the account id", () => {
    mentions(
      refused((g) => (g.uid = "urn:stillwell:grant:example-customer-a:1"), "customer-a"),
      "account",
    );
    mentions(
      refused((g) => {
        g.assignee = "urn:openwaters:account:acme_corp";
        g.uid = "urn:stillwell:grant:acme-corp:1";
      }, "customer-a"),
      "account",
    );
    mentions(
      refused((g) => {
        g.assignee = "urn:openwaters:account:Example_Customer_A";
        g.uid = "urn:stillwell:grant:deal-examplecustomera-2026:1";
      }, "customer-a"),
      "account",
    );
    mentions(
      refused((g) => {
        g.assignee = "urn:openwaters:account:acme2024";
        g.uid = "urn:stillwell:grant:acme:2024";
      }, "customer-a"),
      "account",
    );
  });

  it("refuses a value JSON cannot hold, never throwing", () => {
    const circular: Json = {};
    circular.self = circular;
    for (const value of [BigInt(1), circular])
      for (const key of ["uid", "profile", "assigner", "revocationWithin"])
        mentions(
          refused((g) => (g[key] = value)),
          key,
        );
  });

  it("checks a customer grant's uid against an account id only when it has six letters or digits", () => {
    for (const assignee of ["urn:openwaters:account:a", "urn:openwaters:account:a-b_c"])
      assert.equal(
        grantOf({ ...fixture("customer-a"), assignee, uid: "urn:stillwell:grant:abc-alpha:1" }).uid,
        "urn:stillwell:grant:abc-alpha:1",
      );
  });

  it("refuses a duration component of more than nine digits or with a fraction, and one under PT5M", () => {
    for (const within of [
      "PT299.999999999999999S",
      "PT300.5S",
      "PT1234567890S",
      `PT${"9".repeat(309)}S`,
      "PT4M59S",
    ])
      mentions(
        refused((g) => (g.revocationWithin = within)),
        within.slice(0, 20),
      );
    for (const within of ["PT5M", "PT300S", "P1D"]) {
      const json = fixture("provider");
      json.revocationWithin = within;
      grantOf(json);
    }
    mentions(
      refused((g) => g.permission[0].duty.push({ action: "delete", within: "P1.5D" })),
      "P1.5D",
    );
  });

  it("refuses a deployment unless the target names exactly one station", () => {
    mentions(
      refused((g) => (g.permission[0].target.deployment = ["2"])),
      "deployment",
    );
    mentions(
      refused((g) => {
        g.permission[0].target.station = ["s1", "s2"];
        g.permission[0].target.deployment = ["2"];
      }),
      "deployment",
    );
    const json = fixture("provider");
    json.permission[0].target.station = ["s1"];
    json.permission[0].target.deployment = ["2"];
    assert.deepEqual(grantOf(json).permissions[0]!.target.deployments, ["2"]);
  });

  it("maps a target's source and product to Stillwell's own terms", () => {
    // ODRL's context gives both words another meaning, so the profile's context, read second, takes them.
    const context = JSON.parse(
      readFileSync(new URL("../src/rights/v1.jsonld", import.meta.url), "utf8"),
    );
    assert.equal(context["@context"].source["@id"], "sw:source");
    assert.equal(context["@context"].product["@id"], "sw:product");
  });

  it("maps no other term that ODRL's own context defines", () => {
    const context = JSON.parse(
      readFileSync(new URL("../src/rights/v1.jsonld", import.meta.url), "utf8"),
    );
    const odrl = [
      "derive",
      "display",
      "distribute",
      "reproduce",
      "grantUse",
      "attribute",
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
    const clash = Object.keys(context["@context"]).filter((key) => odrl.includes(key));
    assert.deepEqual(clash, []);
  });

  it("matches the context's includedIn declarations to the vocabulary", () => {
    const context = JSON.parse(
      readFileSync(new URL("../src/rights/v1.jsonld", import.meta.url), "utf8"),
    );
    const declared = Object.fromEntries(
      context["@graph"].map((entry: Json) => [
        entry["@id"].replace("sw:", ""),
        entry["odrl:includedIn"]["@id"].replace("odrl:", ""),
      ]),
    );
    assert.deepEqual(declared, INCLUDED_IN);
  });

  it("docs/rights.md names every action, product, operand, operator, purpose and duty", () => {
    const doc = readFileSync(new URL("../docs/rights.md", import.meta.url), "utf8");
    const terms = [
      ...ACTIONS,
      ...PRODUCTS,
      ...OPERANDS,
      ...OPERATORS,
      ...PURPOSES,
      ...DUTY_ACTIONS,
    ];
    const missing = terms.filter((term) => !doc.includes(`\`${term}\``));
    assert.deepEqual(missing, []);
  });

  it("docs/rights.md has an example that parses", () => {
    const doc = readFileSync(new URL("../docs/rights.md", import.meta.url), "utf8");
    const block = /```json\n([\s\S]*?)\n```/.exec(doc)?.[1];
    assert.ok(block, "docs/rights.md has no json block");
    const result = parseGrant(JSON.parse(block));
    assert.ok("grant" in result, "errors" in result ? result.errors.join("; ") : "");
  });
});
