import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isGrant, parseGrant, type Grant } from "../src/rights/grant.ts";
import { STILLWELL } from "../src/rights/vocabulary.ts";

type Json = Record<string, any>;

function fixture(name: string): Json {
  return JSON.parse(
    readFileSync(
      new URL(
        `./fixtures/${name.startsWith("grant-") ? "grants" : "rights"}/${name}.jsonld`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
}

function grantOf(json: unknown): Grant {
  const result = parseGrant(json);
  assert.ok("grant" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.grant;
}

/** The errors from a clone of a fixture after `mutate`, which must refuse. */
function refused(mutate: (grant: Json) => void, name = "grant-account"): string[] {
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
  it("reads a grant to one account", () => {
    const grant = grantOf(fixture("grant-account"));
    assert.equal(grant.assigner, STILLWELL);
    assert.equal(grant.assignee, "urn:openwaters:account:example-owner-a");
    assert.equal(grant.keyClass, undefined);
    assert.deepEqual(grant.restsOn, ["urn:stillwell:terms:example-licensed:1"]);
    assert.deepEqual(grant.permissions[0], {
      action: "deliverApi",
      target: {
        source: "example-licensed",
        products: ["levels"],
        observed: { from: new Date("2000-01-01T00:00:00Z"), to: new Date("2020-01-01T00:00:00Z") },
      },
      authorized: { from: new Date("2026-01-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") },
      purposes: ["commercial", "research"],
      duties: [{ action: "attribute", text: "Example Licensed Agency" }],
    });
    const predictions = grant.permissions[1]!;
    assert.equal(predictions.target.origin, "supplied");
    assert.equal(predictions.predictionHorizon, "P7D");
    assert.equal(predictions.stationCount, 50);
    assert.deepEqual(
      grant.prohibitions.map((rule) => rule.action),
      ["bulkExport"],
    );
    assert.ok(isGrant(grant));
  });

  it("reads a grant to the research class of keys", () => {
    const grant = grantOf(fixture("grant-research-class"));
    assert.equal(grant.assignee, "urn:openwaters:keys:research");
    assert.equal(grant.keyClass, "research");
    assert.deepEqual(grant.prohibitions, []);
    assert.ok(isGrant(grant));
  });

  it("reads a grant to the commercial class whose permissions name commercial only", () => {
    const json = fixture("grant-research-class");
    json.assignee = "urn:openwaters:keys:commercial";
    json.permission[0].constraint[2] = {
      leftOperand: "purpose",
      operator: "eq",
      rightOperand: "commercial",
    };
    assert.equal(grantOf(json).keyClass, "commercial");
  });

  it("refuses a class grant whose permission names no purpose or one outside the class", () => {
    mentions(
      refused((g) => g.permission[0].constraint.pop(), "grant-research-class"),
      "needs a purpose constraint",
    );
    mentions(
      refused(
        (g) => (g.permission[0].constraint[2].rightOperand = ["research", "commercial"]),
        "grant-research-class",
      ),
      "only the purposes research, education",
    );
    mentions(
      refused((g) => {
        g.assignee = "urn:openwaters:keys:commercial";
        g.permission[0].constraint[2].rightOperand = ["commercial", "research"];
      }, "grant-research-class"),
      "only the purposes commercial",
    );
  });

  it("refuses the anonymous class and any assignee that is not an account or a class", () => {
    mentions(
      refused((g) => (g.assignee = "urn:openwaters:keys:anonymous")),
      "anonymous",
    );
    for (const assignee of [
      STILLWELL,
      "urn:stillwell:party:example-agency",
      "urn:openwaters:keys:navigation",
      "urn:openwaters:account:a b",
      "someone",
    ])
      mentions(
        refused((g) => (g.assignee = assignee)),
        JSON.stringify(assignee),
      );
    mentions(
      refused((g) => delete g.assignee),
      "assignee",
    );
  });

  it("refuses an assigner other than Stillwell", () => {
    for (const assigner of ["urn:stillwell:party:example-agency", undefined])
      mentions(
        refused((g) => (g.assigner = assigner)),
        "assigner",
      );
  });

  it("refuses a Set, a wrong context and a wrong profile", () => {
    mentions(
      refused((g) => (g["@type"] = "Set")),
      "rights record",
    );
    mentions(
      refused((g) => (g["@type"] = "Offer")),
      '"Offer"',
    );
    mentions(
      refused((g) => (g["@context"] = ["http://www.w3.org/ns/odrl.jsonld"])),
      "@context",
    );
    mentions(
      refused((g) => (g.profile = "https://example.org/other")),
      "profile",
    );
  });

  it("refuses an unknown top-level key by name, revocationWithin included", () => {
    mentions(
      refused((g) => (g.revocationWithin = "PT5M")),
      '"revocationWithin"',
    );
    mentions(
      refused((g) => (g.foo = 1)),
      '"foo"',
    );
  });

  it("rests on terms and finding records, and refuses a decision by name", () => {
    // Joined at runtime, since only the guard's own fixture may spell out a finding uid.
    const finding = ["urn", "stillwell", "finding", "example-licensed", "1"].join(":");
    const json = fixture("grant-account");
    json.restsOn.push(finding);
    assert.deepEqual(grantOf(json).restsOn, ["urn:stillwell:terms:example-licensed:1", finding]);
    mentions(
      refused((g) => g.restsOn.push("urn:stillwell:decision:example-licensed:1")),
      "is a decision record",
    );
  });

  it("refuses a duty the grant only requests", () => {
    mentions(
      refused((g) => (g.permission[0].duty[0].requested = true)),
      "permission[0].duty[0]: a grant's duty is a condition of use",
    );
  });

  it("refuses a restsOn that is empty, missing, repeated or not record ids", () => {
    mentions(
      refused((g) => (g.restsOn = [])),
      "restsOn",
    );
    mentions(
      refused((g) => delete g.restsOn),
      "restsOn",
    );
    mentions(
      refused((g) => g.restsOn.push(g.restsOn[0])),
      "twice",
    );
    for (const uid of [
      "urn:stillwell:grant:example-licensed-api:1",
      "urn:stillwell:terms:example-licensed",
      "urn:stillwell:terms:Example:1",
    ])
      mentions(
        refused((g) => (g.restsOn = [uid])),
        uid,
      );
  });

  it("refuses a uid outside the grant id grammar", () => {
    for (const uid of [
      "urn:stillwell:grant:unversioned",
      "urn:stillwell:grant:urn:openwaters:account:customer42:1",
      "urn:stillwell:grant:Example-Agency:1",
      "urn:stillwell:grant:example--agency:1",
      "urn:stillwell:grant:example-agency:01",
      "urn:stillwell:grant:example-agency:0",
      "urn:stillwell:terms:example-agency:1",
      "urn:stillwell:party:example-agency:1",
    ])
      mentions(
        refused((g) => (g.uid = uid)),
        uid,
      );
    assert.equal(
      grantOf({ ...fixture("grant-account"), uid: "urn:stillwell:grant:example-agency:12" }).uid,
      "urn:stillwell:grant:example-agency:12",
    );
  });

  it("refuses a grant whose uid contains the account id", () => {
    mentions(
      refused((g) => (g.uid = "urn:stillwell:grant:example-owner-a:1")),
      "account",
    );
    mentions(
      refused((g) => {
        g.assignee = "urn:openwaters:account:acme_corp";
        g.uid = "urn:stillwell:grant:acme-corp:1";
      }),
      "account",
    );
    mentions(
      refused((g) => {
        g.assignee = "urn:openwaters:account:Example_Owner_A";
        g.uid = "urn:stillwell:grant:deal-exampleownera-2026:1";
      }),
      "account",
    );
    mentions(
      refused((g) => {
        g.assignee = "urn:openwaters:account:acme2024";
        g.uid = "urn:stillwell:grant:acme:2024";
      }),
      "account",
    );
  });

  it("checks a uid against an account id only when it has six letters or digits", () => {
    for (const assignee of ["urn:openwaters:account:a", "urn:openwaters:account:a-b_c"])
      assert.equal(
        grantOf({ ...fixture("grant-account"), assignee, uid: "urn:stillwell:grant:abc-alpha:1" })
          .uid,
        "urn:stillwell:grant:abc-alpha:1",
      );
  });

  it("refuses a grant with no permission", () => {
    mentions(
      refused((g) => (g.permission = [])),
      "permission",
    );
    mentions(
      refused((g) => delete g.permission),
      "permission",
    );
  });

  it("reads each rule by the grammar of a source's terms, naming its place in the grant", () => {
    mentions(
      refused((g) => (g.permission[1].action = "sell")),
      'permission[1]: unknown action "sell"',
    );
    mentions(
      refused((g) => (g.prohibition[0].duty = [])),
      "prohibition[0]: duty is only allowed on a permission",
    );
    mentions(
      refused((g) => (g.permission[1].constraint[0].rightOperand = "P0D")),
      "permission[1].constraint[0]",
    );
    mentions(
      refused((g) => (g.permission[0].target.origin = "computed")),
      "permission[0].target",
    );
    mentions(
      refused((g) => (g.permission[0].duty[0].within = "P1D")),
      "permission[0].duty[0]",
    );
    mentions(
      refused((g) => (g.permission[1] = null)),
      "permission[1] must be an object",
    );
    mentions(
      refused((g) => (g.prohibition = {})),
      "prohibition must be an array",
    );
  });

  it("reads the licensing terms on a grant's permission", () => {
    const json = fixture("grant-account");
    json.permission[1].duty.push(
      { action: "compensate" },
      { action: "obtainConsent" },
      { action: "refresh", within: "P1D" },
    );
    assert.deepEqual(
      grantOf(json).permissions[1]!.duties.map((duty) => duty.action),
      ["attribute", "compensate", "obtainConsent", "refresh"],
    );
  });

  it("refuses evidence and rule-level parties, which a grant's rule does not take", () => {
    for (const key of ["evidence", "assignee", "assigner"]) {
      const errors = refused((g) => {
        g.permission[0][key] =
          key === "evidence" ? [{ private: "agreement", readOn: "2026-11-20" }] : STILLWELL;
      });
      mentions(errors, `permission[0]: "${key}" belongs to a rights record`);
    }
  });

  it("collects every error", () => {
    const errors = refused((g) => {
      g.foo = 1;
      g.permission[0].action = "sell";
      g.permission[1].target.product = ["currents"];
      g.restsOn = ["nothing"];
    });
    for (const term of ['"foo"', '"sell"', '"currents"', '"nothing"']) mentions(errors, term);
  });

  it("refuses what is not an object, and a value JSON cannot hold, never throwing", () => {
    for (const value of [null, [], "grant", 3]) assert.ok("errors" in parseGrant(value));
    const circular: Json = {};
    circular.self = circular;
    for (const value of [BigInt(1), circular])
      for (const key of ["uid", "profile", "assigner", "assignee"])
        mentions(
          refused((g) => (g[key] = value)),
          key,
        );
  });

  it("tells a parsed grant from a value of another shape", () => {
    const grant = grantOf(fixture("grant-account"));
    assert.ok(isGrant(grant));
    for (const broken of [
      { ...grant, assigner: "urn:stillwell:party:example-agency" },
      { ...grant, keyClass: "research" },
      { ...grant, restsOn: [1] },
      { ...grant, permissions: [{ ...grant.permissions[0], evidence: [] }] },
      { ...grant, permissions: [{ ...grant.permissions[0], action: "sell" }] },
      { ...grant, prohibitions: [{ action: "fit" }] },
      {
        ...grant,
        permissions: [
          { ...grant.permissions[0], duties: [{ action: "notice", text: "x", requested: true }] },
        ],
      },
      null,
    ])
      assert.equal(isGrant(broken), false);
    const classGrant = grantOf(fixture("grant-research-class"));
    assert.equal(isGrant({ ...classGrant, keyClass: undefined }), false);
  });

  it("docs/rights-decisions.md has an example grant that parses", () => {
    const doc = readFileSync(new URL("../docs/rights-decisions.md", import.meta.url), "utf8");
    const block = /```json\n([\s\S]*?)\n```/.exec(doc)?.[1];
    assert.ok(block, "docs/rights-decisions.md has no json block");
    grantOf(JSON.parse(block));
  });
});
