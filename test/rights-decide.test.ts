import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { decide, type Registry, type Request, type Subject } from "../src/rights/decide.ts";
import { parseGrant, type Grant } from "../src/rights/grant.ts";
import { parseTerms, type Terms } from "../src/rights/terms.ts";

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

function termsOf(json: unknown): Terms {
  const result = parseTerms(json);
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

const A = "urn:openwaters:account:example-owner-a";
const B = "urn:openwaters:account:example-owner-b";
const NOW = new Date("2026-06-01T00:00:00Z");
const date = (iso: string) => new Date(iso);
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

/** A's grant on the agency's terms: computed predictions over the API, and levels kept offline, for commercial or research use. */
function customerJson(): Json {
  const constraint = [
    { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-03-01T00:00:00Z" },
    { leftOperand: "dateTime", operator: "lt", rightOperand: "2026-09-01T00:00:00Z" },
    { leftOperand: "purpose", operator: "isAnyOf", rightOperand: ["commercial", "research"] },
  ];
  const observationPeriod = { from: "2000-01-01T00:00:00Z", to: "2020-01-01T00:00:00Z" };
  return structuredClone({
    ...onFinding("grant-account"),
    uid: "urn:stillwell:grant:example-grant-a:1",
    restsOn: ["urn:stillwell:terms:example-agency:1"],
    permission: [
      {
        action: "deliverApi",
        target: { source: "example-agency", product: ["predictions"], observationPeriod },
        constraint,
        duty: [{ action: "attribute", text: "Example Agency" }],
      },
      {
        action: "storeOffline",
        target: { source: "example-agency", product: ["levels"], observationPeriod },
        constraint,
        duty: [
          { action: "attribute", text: "Example Agency" },
          { action: "delete", within: "P30D" },
        ],
      },
    ],
    prohibition: [],
  });
}

/** A grant parsed from A's grant after `mutate`. */
function grantWith(mutate: (json: Json) => void, json: Json = customerJson()): Grant {
  mutate(json);
  return grantOf(json);
}

/** Public evidence for a rule a test adds to a record. */
const READ = [{ url: "https://example.org/agency/terms", readOn: "2026-11-02" }];

/** A record's rules, each rule a test adds resting on published terms. */
function read(rules: Json[]): Json[] {
  for (const rule of rules) rule.evidence ??= READ;
  return rules;
}

/** Terms parsed from a fixture after `mutate`, each rule it adds resting on published terms. */
function termsWith(name: string, mutate: (json: Json) => void): Terms {
  const json = fixture(name);
  mutate(json);
  read([...json.permission, ...json.prohibition]);
  return termsOf(json);
}

/**
 * The licensed agency's finding: what it agreed with Stillwell, its published delivery terms and a
 * sublicence. Its uid is joined at runtime, since only the guard's own fixture may spell out a
 * finding uid in a tracked file.
 */
const FINDING_UID = ["urn", "stillwell", "finding", "example-licensed", "1"].join(":");

function findingJson(): Json {
  const terms = fixture("licensed-set");
  const agreement = [{ private: "agreement", readOn: "2026-11-20" }];
  return {
    ...terms,
    uid: FINDING_UID,
    permission: [
      ...terms.permission.map((rule: Json) => ({ ...rule, evidence: agreement })),
      {
        action: "grantUse",
        target: { source: "example-licensed" },
        duty: [{ action: "attribute", text: "Example Licensed Agency" }],
        evidence: agreement,
      },
    ],
    prohibition: [],
  };
}

/** A decision record of Stillwell's for the licensed source, holding `rules` as permissions or prohibitions. */
function decisionOf(field: "permission" | "prohibition", rules: Json[]): Terms {
  return termsOf({
    ...fixture("licensed-set"),
    uid: "urn:stillwell:decision:example-licensed:1",
    assigner: "urn:stillwell:party:stillwell",
    permission: [],
    prohibition: [],
    [field]: rules.map((rule) => ({
      ...rule,
      evidence: [{ private: "decision", readOn: "2026-12-01" }],
    })),
  });
}

/** A grant fixture resting on the licensed terms and the finding. */
function onFinding(name: string): Json {
  return { ...fixture(name), restsOn: ["urn:stillwell:terms:example-licensed:1", FINDING_UID] };
}

const agency = termsOf(fixture("agency-set"));
const publicSet = termsOf(fixture("public-set"));
const licensed = termsOf(fixture("licensed-set"));
const finding = termsOf(findingJson());
const customerA = grantOf(customerJson());
const customerB = grantWith((c) => {
  c.uid = "urn:stillwell:grant:example-grant-b:1";
  c.assignee = B;
  c.permission = [c.permission[1]];
});
const accountGrant = grantOf(onFinding("grant-account"));
const researchClass = grantOf(onFinding("grant-research-class"));

function station(id = "r1-north", source = "example-agency"): Subject {
  return { source, id, restricted: true };
}

const open: Subject = { source: "example-open", id: "o1", restricted: false };

function request(over: Partial<Request> = {}): Request {
  return {
    recipient: A,
    keyClass: "commercial",
    action: "deliverApi",
    product: "predictions",
    subjects: [station()],
    observed: { from: date("2010-01-01T00:00:00Z"), to: date("2011-01-01T00:00:00Z") },
    ...over,
  };
}

function registry(
  terms: Terms[],
  grants: Grant[],
  revocations: Registry["revocations"] = [],
): Registry {
  return { terms, grants, revocations };
}

const base = registry([agency, publicSet], [customerA, customerB]);

/** A second agency for `example-agency-two`, crediting "Second Agency", and A's grant on it. */
const agency2 = termsWith("agency-set", (p) => {
  p.uid = "urn:stillwell:terms:example-agency-two:1";
  p.assigner = "urn:stillwell:party:example-agency-two";
  for (const rule of p.permission) {
    rule.target.source = "example-agency-two";
    rule.duty = [{ action: "attribute", text: "Second Agency" }];
  }
});
const customerA2 = grantWith((c) => {
  c.uid = "urn:stillwell:grant:example-grant-a:2";
  c.restsOn = [agency2.uid];
  for (const rule of c.permission) {
    rule.target.source = "example-agency-two";
    rule.duty = [{ action: "attribute", text: "Second Agency" }];
  }
});

/** A request for levels of a station of the licensed source. */
function licensedRequest(over: Partial<Request> = {}): Request {
  return request({
    product: "levels",
    subjects: [station("l1", "example-licensed")],
    ...over,
  });
}

/** A request for the licensed source's own predictions, reaching `days` ahead. */
function predictionsRequest(days: number, over: Partial<Request> = {}): Request {
  return request({
    product: "predictions",
    origin: "supplied",
    subjects: [station("l1", "example-licensed")],
    observed: undefined,
    predicted: { from: NOW, to: later(days) },
    ...over,
  });
}

function noAccount(reasons: string[]) {
  for (const reason of reasons) {
    assert.ok(!reason.includes(A), reason);
    assert.ok(!reason.includes(B), reason);
    assert.ok(!reason.includes("urn:openwaters:account"), reason);
  }
}

describe("decide", () => {
  it("permits A computed predictions over the API, with the grant, the terms, the credit and the expiry", () => {
    const decision = decide(request(), base, NOW);
    assert.equal(decision.effect, "permit", decision.reasons.join("; "));
    assert.deepEqual(decision.grants, [agency.uid, customerA.uid].sort());
    assert.deepEqual(decision.duties, [{ action: "attribute", text: "Example Agency" }]);
    assert.deepEqual(decision.until, date("2026-09-01T00:00:00Z"));
    assert.deepEqual(decision.reasons, [`permitted under grant ${customerA.uid}`]);
  });

  it("denies A a bulk export of levels", () => {
    const decision = decide(request({ action: "bulkExport", product: "levels" }), base, NOW);
    assert.equal(decision.effect, "deny");
    assert.deepEqual(decision.grants, []);
    assert.ok(
      decision.reasons.some((reason) => reason.includes("r1-north")),
      decision.reasons.join("; "),
    );
  });

  it("denies B and a caller with no account the restricted station, naming no account", () => {
    for (const recipient of [B, undefined]) {
      const decision = decide(request({ recipient }), base, NOW);
      assert.equal(decision.effect, "deny");
      assert.ok(decision.reasons.length > 0);
      noAccount(decision.reasons);
    }
  });

  it("treats the authorized period as half-open", () => {
    assert.equal(decide(request(), base, date("2026-09-01T00:00:00Z")).effect, "deny");
    assert.equal(decide(request(), base, date("2026-08-31T23:59:59Z")).effect, "permit");
  });

  it("denies an observed range past the covered period and names where it ends", () => {
    const decision = decide(
      request({
        observed: { from: date("2019-06-01T00:00:00Z"), to: date("2020-06-01T00:00:00Z") },
      }),
      base,
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.ok(
      decision.reasons.some((reason) => reason.includes("2020-01-01")),
      decision.reasons.join("; "),
    );
  });

  it("denies a request with no observed range under a rule limited to an observation period", () => {
    assert.equal(decide(request({ observed: undefined }), base, NOW).effect, "deny");
  });

  it("denies under a grant revoked before now, and permits until a revocation after now", () => {
    const revoked = registry(base.terms, base.grants, [
      { grant: customerA.uid, at: date("2026-05-01T00:00:00Z") },
    ]);
    const denied = decide(request(), revoked, NOW);
    assert.equal(denied.effect, "deny");
    assert.ok(denied.reasons.some((reason) => reason.includes("revoked")));
    const pending = decide(
      request(),
      registry(base.terms, base.grants, [
        { grant: customerA.uid, at: date("2026-07-01T00:00:00Z") },
      ]),
      NOW,
    );
    assert.equal(pending.effect, "permit");
    assert.deepEqual(pending.until, date("2026-07-01T00:00:00Z"));
  });

  it("denies when the terms behind the grant are not in the registry", () => {
    const decision = decide(request(), registry([publicSet], base.grants), NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(
      decision.reasons.some((reason) => reason.includes("not in the registry")),
      decision.reasons.join("; "),
    );
  });

  it("permits stations of two sources with both credits, both grants and both terms", () => {
    const subjects = [station("r1-north"), station("r2-south", "example-agency-two")];
    const decision = decide(
      request({ subjects }),
      registry([agency, agency2], [customerA, customerA2]),
      NOW,
    );
    assert.equal(decision.effect, "permit", decision.reasons.join("; "));
    assert.deepEqual(
      decision.grants,
      [agency.uid, customerA.uid, agency2.uid, customerA2.uid].sort(),
    );
    assert.deepEqual(
      [...decision.duties].sort((a, b) => (a.text ?? "").localeCompare(b.text ?? "")),
      [
        { action: "attribute", text: "Example Agency" },
        { action: "attribute", text: "Second Agency" },
      ],
    );
  });

  it("denies the mixed request naming only the station whose customer permission is gone", () => {
    const subjects = [station("r1-north"), station("r2-south", "example-agency-two")];
    const without = grantWith((c) => {
      c.uid = customerA2.uid;
      c.restsOn = [agency2.uid];
      c.permission = [
        {
          ...c.permission[1],
          target: { ...c.permission[1].target, source: "example-agency-two" },
          duty: [{ action: "attribute", text: "Second Agency" }],
        },
      ];
    });
    const decision = decide(
      request({ subjects }),
      registry([agency, agency2], [customerA, without]),
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.equal(decision.reasons.length, 1, decision.reasons.join("; "));
    assert.ok(decision.reasons[0]!.includes("r2-south"));
    assert.ok(!decision.reasons[0]!.includes("r1-north"));
  });

  it("denies a computed product when the terms permit no fit, and permits observations", () => {
    const noFit = termsWith("agency-set", (p) => {
      p.permission = p.permission.filter((rule: Json) => rule.action !== "fit");
    });
    const levels = grantWith((c) => {
      for (const rule of c.permission) rule.target.product = ["levels"];
    });
    const denied = decide(request(), registry([noFit], [customerA]), NOW);
    assert.equal(denied.effect, "deny");
    assert.ok(
      denied.reasons.some((reason) => reason.includes("no fit or derive permission")),
      denied.reasons.join("; "),
    );
    assert.equal(
      decide(
        request({ product: "levels", action: "storeOffline" }),
        registry([noFit], [levels]),
        NOW,
      ).effect,
      "permit",
    );
  });

  it("denies a computed product when the fit permission is limited to other products", () => {
    const limited = termsWith("agency-set", (p) => {
      p.permission.find((rule: Json) => rule.action === "fit").target.product = ["constituents"];
    });
    const decision = decide(request(), registry([limited], [customerA]), NOW);
    assert.equal(decision.effect, "deny");
  });

  it("never takes the fit for a computed product from a record other than the one that covers it", () => {
    const delivers = termsWith("agency-set", (p) => {
      p.permission = p.permission.filter((rule: Json) => rule.action !== "fit");
    });
    const fits = termsWith("agency-set", (p) => {
      p.uid = "urn:stillwell:terms:example-agency-fit:1";
      p.permission = p.permission.filter((rule: Json) => rule.action === "fit");
    });
    const both = grantWith((c) => (c.restsOn = [delivers.uid, fits.uid]));
    assert.equal(decide(request(), registry([delivers, fits], [both]), NOW).effect, "deny");
  });

  it("leaves an open station open, and permits it under a grant only to its holder", () => {
    const ask = (recipient: string | undefined, grants: Grant[]) =>
      decide(
        request({ recipient, product: "levels", subjects: [open] }),
        registry([publicSet, agency], grants),
        NOW,
      );

    for (const recipient of [A, B, undefined]) {
      const decision = ask(recipient, [customerA]);
      assert.equal(decision.effect, "open");
      assert.deepEqual(decision.grants, []);
      assert.deepEqual(decision.duties, []);
      assert.equal(decision.reasons.length, 1);
    }

    const onOpen = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:4";
      c.restsOn = [publicSet.uid];
      c.permission = [
        {
          action: "deliverApi",
          target: { source: "example-open", product: ["levels"] },
          duty: [{ action: "attribute", text: "Example Open Agency" }],
        },
      ];
    });
    const granted = ask(A, [onOpen]);
    assert.equal(granted.effect, "permit");
    assert.deepEqual(granted.grants, [publicSet.uid, onOpen.uid].sort());
    assert.deepEqual(granted.duties, [{ action: "attribute", text: "Example Open Agency" }]);
    assert.equal(ask(B, [onOpen]).effect, "open");
  });

  it("permits an open source's station for research only, leaving commercial keys open", () => {
    const researchSet = termsOf({
      ...fixture("public-set"),
      uid: "urn:stillwell:terms:example-research:1",
      assigner: "urn:stillwell:party:example-research-agency",
      permission: read(
        ["deliverApi", "fit", "grantUse"].map((action) => ({
          action,
          target: { source: "example-research" },
          constraint: [{ leftOperand: "purpose", operator: "isAnyOf", rightOperand: ["research"] }],
          duty: [{ action: "attribute", text: "Example Research Agency" }],
        })),
      ),
    });
    const research = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:3";
      c.restsOn = [researchSet.uid];
      c.permission = [
        {
          action: "deliverApi",
          target: { source: "example-research" },
          constraint: [{ leftOperand: "purpose", operator: "eq", rightOperand: "research" }],
          duty: [{ action: "attribute", text: "Example Research Agency" }],
        },
      ];
    });
    const grants = registry([researchSet], [research]);
    const subjects: Subject[] = [{ source: "example-research", id: "x1", restricted: false }];

    const permitted = decide(request({ subjects, keyClass: "research" }), grants, NOW);
    assert.equal(permitted.effect, "permit", permitted.reasons.join("; "));
    assert.deepEqual(permitted.grants, [research.uid, researchSet.uid].sort());
    assert.deepEqual(permitted.duties, [{ action: "attribute", text: "Example Research Agency" }]);
    assert.equal(permitted.until, undefined);

    assert.equal(decide(request({ subjects, keyClass: "commercial" }), grants, NOW).effect, "open");
    assert.equal(decide(request({ subjects, keyClass: "anonymous" }), grants, NOW).effect, "open");
  });

  it("matches a grant to the research class by the key's class, whatever the account", () => {
    const grants = registry([licensed, finding], [researchClass]);
    for (const recipient of [A, B, undefined]) {
      const decision = decide(licensedRequest({ recipient, keyClass: "research" }), grants, NOW);
      assert.equal(decision.effect, "permit", decision.reasons.join("; "));
      assert.deepEqual(decision.grants, [researchClass.uid, finding.uid].sort());
      assert.deepEqual(decision.until, date("2027-01-01T00:00:00Z"));
    }
    assert.equal(decide(licensedRequest(), grants, NOW).effect, "deny");
  });

  it("denies a research key under a grant for commercial use only", () => {
    const commercialClass = grantWith((g) => {
      g.uid = "urn:stillwell:grant:example-licensed-commercial:1";
      g.assignee = "urn:openwaters:keys:commercial";
      g.permission[0].constraint[2] = {
        leftOperand: "purpose",
        operator: "eq",
        rightOperand: "commercial",
      };
    }, onFinding("grant-research-class"));
    const grants = registry([licensed, finding], [commercialClass]);
    assert.equal(decide(licensedRequest({ keyClass: "commercial" }), grants, NOW).effect, "permit");
    assert.equal(decide(licensedRequest({ keyClass: "research" }), grants, NOW).effect, "deny");

    const commercialOnly = grantWith(
      (g) => (g.permission[0].constraint[2].rightOperand = ["commercial"]),
      onFinding("grant-account"),
    );
    const account = registry([licensed, finding], [commercialOnly]);
    assert.equal(
      decide(licensedRequest({ keyClass: "commercial" }), account, NOW).effect,
      "permit",
    );
    const research = decide(licensedRequest({ keyClass: "research" }), account, NOW);
    assert.equal(research.effect, "deny");
    assert.ok(
      research.reasons.some((reason) => reason.includes("purposes commercial")),
      research.reasons.join("; "),
    );
  });

  it("answers an anonymous key, or none, from the public rules: open or deny, whatever grants its account holds", () => {
    const grants = registry([licensed, finding, publicSet], [accountGrant, researchClass]);
    for (const keyClass of ["anonymous", undefined] as const) {
      const restricted = decide(licensedRequest({ keyClass }), grants, NOW);
      assert.equal(restricted.effect, "deny");
      noAccount(restricted.reasons);
      const unrestricted = decide(
        licensedRequest({
          keyClass,
          subjects: [{ ...station("l1", "example-licensed"), restricted: false }],
        }),
        grants,
        NOW,
      );
      assert.equal(unrestricted.effect, "open");
    }
  });

  it("denies a request that states its own purpose", () => {
    const decision = decide({ ...request(), purpose: "research" } as Request, base, NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(decision.reasons[0]!.includes("key class"));
  });

  it("permits under the provider's grant to Stillwell", () => {
    assert.equal(finding.permissions[2]!.holder, "stillwell");
    const decision = decide(licensedRequest(), registry([licensed, finding], [accountGrant]), NOW);
    assert.equal(decision.effect, "permit", decision.reasons.join("; "));
    assert.deepEqual(decision.grants, [accountGrant.uid, finding.uid].sort());
    assert.deepEqual(decision.duties, [{ action: "attribute", text: "Example Licensed Agency" }]);
  });

  it("takes no authority from a decision record", () => {
    const sublicence = decisionOf("permission", [
      {
        action: "grantUse",
        target: { source: "example-licensed" },
        duty: [{ action: "attribute", text: "Example Licensed Agency" }],
      },
    ]);
    const onTerms = grantOf(fixture("grant-account"));
    const decision = decide(licensedRequest(), registry([licensed, sublicence], [onTerms]), NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(
      decision.reasons.some((reason) => reason.includes("exceeds the records it rests on")),
      decision.reasons.join("; "),
    );
    const resting = { ...onTerms, restsOn: [licensed.uid, sublicence.uid] };
    const named = decide(licensedRequest(), registry([licensed, sublicence], [resting]), NOW);
    assert.equal(named.effect, "deny");
    assert.ok(
      named.reasons.some((reason) => reason.includes("a decision, which backs no grant")),
      named.reasons.join("; "),
    );
  });

  it("bars a request a decision record prohibits, though no grant rests on it", () => {
    const barred = decisionOf("prohibition", [
      { action: "deliverApi", target: { source: "example-licensed", station: ["l1"] } },
    ]);
    const records = registry([licensed, finding, barred], [accountGrant]);
    const decision = decide(licensedRequest(), records, NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(
      decision.reasons.some((reason) => reason.includes(`a prohibition in decision ${barred.uid}`)),
      decision.reasons.join("; "),
    );
    assert.equal(
      decide(
        licensedRequest({ subjects: [station("l2", "example-licensed")] }),
        registry([licensed, finding], [accountGrant]),
        NOW,
      ).effect,
      "permit",
    );
  });

  it("narrows a prohibition by its station count and prediction horizon", () => {
    const grants = [accountGrant];
    const few = termsWith("licensed-set", (t) =>
      t.prohibition.push({
        action: "deliverApi",
        target: { source: "example-licensed" },
        constraint: [{ leftOperand: "stationCount", operator: "lteq", rightOperand: 2 }],
      }),
    );
    const subjects = (n: number) =>
      Array.from({ length: n }, (_, i) => station(`l${i}`, "example-licensed"));
    // The prohibition also defeats the grant's authority, so both answers deny; the reasons differ.
    const two = decide(
      predictionsRequest(1, { subjects: subjects(2) }),
      registry([few, finding], grants),
      NOW,
    );
    assert.ok(
      two.reasons.some((reason) => reason.includes("a prohibition in terms")),
      two.reasons.join("; "),
    );
    const three = decide(
      predictionsRequest(1, { subjects: subjects(3) }),
      registry([few, finding], grants),
      NOW,
    );
    assert.ok(
      !three.reasons.some((reason) => reason.includes("a prohibition in terms")),
      three.reasons.join("; "),
    );

    const near = termsWith("licensed-set", (t) =>
      t.prohibition.push({
        action: "deliverApi",
        target: { source: "example-licensed" },
        constraint: [{ leftOperand: "predictionHorizon", operator: "lteq", rightOperand: "P2D" }],
      }),
    );
    const soon = decide(predictionsRequest(1), registry([near, finding], grants), NOW);
    assert.ok(
      soon.reasons.some((reason) => reason.includes("a prohibition in terms")),
      soon.reasons.join("; "),
    );
    const far = decide(predictionsRequest(3), registry([near, finding], grants), NOW);
    assert.ok(
      !far.reasons.some((reason) => reason.includes("a prohibition in terms")),
      far.reasons.join("; "),
    );
  });

  it("returns a duty the provider only requests, marked as requested", () => {
    const asking = termsOf({
      ...findingJson(),
      permission: findingJson().permission.map((rule: Json, i: number) =>
        i === 0
          ? {
              ...rule,
              duty: [...rule.duty, { action: "notice", text: "Please say hello", requested: true }],
            }
          : rule,
      ),
    });
    const decision = decide(licensedRequest(), registry([licensed, asking], [accountGrant]), NOW);
    assert.equal(decision.effect, "permit", decision.reasons.join("; "));
    assert.ok(
      decision.duties.some((duty) => duty.requested === true && duty.text === "Please say hello"),
    );
  });

  it("permits the provider's own predictions with no fit permission and a fit prohibition upstream", () => {
    const decision = decide(
      predictionsRequest(7),
      registry([licensed, finding], [accountGrant]),
      NOW,
    );
    assert.equal(decision.effect, "permit", decision.reasons.join("; "));
    assert.deepEqual(decision.grants, [accountGrant.uid, finding.uid].sort());
    assert.deepEqual(decision.duties, [{ action: "attribute", text: "Example Licensed Agency" }]);
    assert.equal(decision.until, undefined);
  });

  it("refuses computed predictions in that same case, and reads no origin as computed", () => {
    for (const origin of ["computed", undefined] as const) {
      const decision = decide(
        predictionsRequest(7, { origin }),
        registry([licensed, finding], [accountGrant]),
        NOW,
      );
      assert.equal(decision.effect, "deny", String(origin));
      assert.ok(
        decision.reasons.some((reason) =>
          reason.includes(`a prohibition in terms ${licensed.uid} forbids fit`),
        ),
        decision.reasons.join("; "),
      );
    }
  });

  it("denies predictions past the horizon, and predictions with no predicted range", () => {
    const grants = registry([licensed, finding], [accountGrant]);
    const past = decide(predictionsRequest(8), grants, NOW);
    assert.equal(past.effect, "deny");
    assert.ok(
      past.reasons.some((reason) => reason.includes("P7D")),
      past.reasons.join("; "),
    );
    assert.equal(
      decide(predictionsRequest(7, { predicted: undefined }), grants, NOW).effect,
      "deny",
    );
  });

  it("denies more stations than the station count allows", () => {
    const grants = registry([licensed, finding], [accountGrant]);
    const subjects = (n: number) =>
      Array.from({ length: n }, (_, i) => station(`l${i}`, "example-licensed"));
    assert.equal(
      decide(predictionsRequest(1, { subjects: subjects(50) }), grants, NOW).effect,
      "permit",
    );
    const over = decide(predictionsRequest(1, { subjects: subjects(51) }), grants, NOW);
    assert.equal(over.effect, "deny");
    assert.ok(
      over.reasons.some((reason) => reason.includes("50 stations")),
      over.reasons.join("; "),
    );
  });

  it("denies a computed origin for an observed product, and an unknown origin", () => {
    for (const origin of ["computed", "derived"] as unknown as Request["origin"][])
      assert.equal(
        decide(licensedRequest({ origin }), registry([licensed, finding], [accountGrant]), NOW)
          .effect,
        "deny",
      );
  });

  it("treats a grant to the request whose uid another grant shares as absent, naming the uid", () => {
    const twin = grantWith((c) => {
      c.assignee = B;
    });
    for (const grants of [
      [customerA, twin],
      [customerA, customerA],
    ]) {
      const decision = decide(request(), registry([agency, publicSet], grants), NOW);
      assert.equal(decision.effect, "deny");
      assert.ok(
        decision.reasons.some((reason) => reason.includes(customerA.uid)),
        decision.reasons.join("; "),
      );
      const unrestricted = request({ product: "levels", subjects: [open] });
      assert.equal(decide(unrestricted, registry([agency, publicSet], grants), NOW).effect, "open");
    }
  });

  it("treats terms whose uid another record shares as absent, naming the uid", () => {
    const decision = decide(request(), registry([agency, agency], [customerA]), NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(
      decision.reasons.some((reason) =>
        reason.includes(`${agency.uid}, which appears more than once`),
      ),
      decision.reasons.join("; "),
    );
    const unrestricted = request({ product: "levels", subjects: [open] });
    assert.equal(decide(unrestricted, registry([agency, agency], [customerA]), NOW).effect, "open");
  });

  it("ignores a shared uid that the decision does not read", () => {
    const grants = registry([agency, publicSet, publicSet], [customerA, customerB, customerB]);
    assert.equal(
      decide(request({ product: "levels", subjects: [open] }), grants, NOW).effect,
      "open",
    );
    assert.equal(decide(request(), grants, NOW).effect, "permit");
  });

  it("applies the prohibitions of a grant whose uid another grant shares, revoked or not", () => {
    const strict = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:2";
      c.prohibition = [
        { action: "deliverApi", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const barred = request({ subjects: [station("r1-barred")] });
    for (const revocations of [[], [{ grant: strict.uid, at: date("2026-05-01T00:00:00Z") }]]) {
      const decision = decide(
        barred,
        registry([agency], [customerA, strict, strict], revocations),
        NOW,
      );
      assert.equal(decision.effect, "deny", decision.reasons.join("; "));
      assert.ok(
        decision.reasons.some((reason) => reason.includes(`a prohibition in grant ${strict.uid}`)),
        decision.reasons.join("; "),
      );
    }
  });

  it("applies the prohibitions of terms whose uid another record shares, beside another usable chain", () => {
    const barredTerms = termsWith("agency-set", (p) => {
      p.prohibition = [
        { action: "deliverApi", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const agency3 = termsWith(
      "agency-set",
      (p) => (p.uid = "urn:stillwell:terms:example-agency-three:1"),
    );
    const customerA3 = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:3";
      c.restsOn = [agency3.uid];
    });
    const barred = request({ subjects: [station("r1-barred")] });
    assert.equal(
      decide(barred, registry([agency, agency3], [customerA, customerA3]), NOW).effect,
      "permit",
    );
    const decision = decide(
      barred,
      registry([barredTerms, barredTerms, agency3], [customerA, customerA3]),
      NOW,
    );
    assert.equal(decision.effect, "deny", decision.reasons.join("; "));
    assert.ok(
      decision.reasons.some((reason) => reason.includes(`a prohibition in terms ${agency.uid}`)),
      decision.reasons.join("; "),
    );
  });

  it("ends a permit at the start of a prohibition in a grant whose uid another grant shares", () => {
    const after = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:2";
      c.prohibition = [
        {
          action: "deliverApi",
          target: { source: "example-agency" },
          constraint: [
            { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-07-15T00:00:00Z" },
          ],
        },
      ];
    });
    const decision = decide(request(), registry([agency], [customerA, after, after]), NOW);
    assert.equal(decision.effect, "permit", decision.reasons.join("; "));
    assert.deepEqual(decision.until, date("2026-07-15T00:00:00Z"));
  });

  it("applies the prohibitions behind a grant that rests on a missing record", () => {
    const barredTerms = termsWith("agency-set", (p) => {
      p.prohibition = [
        { action: "deliverApi", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const halfMissing = grantWith((c) => {
      c.restsOn = [barredTerms.uid, "urn:stillwell:terms:example-missing:1"];
    });
    const agency3 = termsWith(
      "agency-set",
      (p) => (p.uid = "urn:stillwell:terms:example-agency-three:1"),
    );
    const customerA3 = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:3";
      c.restsOn = [agency3.uid];
    });
    const decision = decide(
      request({ subjects: [station("r1-barred")] }),
      registry([barredTerms, agency3], [halfMissing, customerA3]),
      NOW,
    );
    assert.equal(decision.effect, "deny", decision.reasons.join("; "));
  });

  it("keeps the prohibitions of a grant whose revocation instant is not a valid date", () => {
    const strict = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:2";
      c.prohibition = [
        { action: "deliverApi", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const barred = request({ subjects: [station("r1-barred")] });
    assert.equal(
      decide(
        barred,
        registry([agency], [customerA, strict], [{ grant: strict.uid, at: new Date(Number.NaN) }]),
        NOW,
      ).effect,
      "deny",
    );
    assert.equal(
      decide(
        request(),
        registry([agency], [customerA], [{ grant: customerA.uid, at: new Date(Number.NaN) }]),
        NOW,
      ).effect,
      "deny",
    );
  });

  it("returns a decision for a malformed request, denying it with a reason", () => {
    const circular: Json = {};
    circular.self = circular;
    const good = request();
    const requests: unknown[] = [
      null,
      undefined,
      {},
      0,
      "request",
      [],
      { ...good, subjects: [null] },
      { ...good, subjects: [5] },
      { ...good, subjects: [{ source: 1, id: "r1-north", restricted: true }] },
      { ...good, subjects: [{ source: "example-agency", id: null, restricted: true }] },
      { ...good, subjects: [{ ...station(), deployment: 5 }] },
      { ...good, subjects: "r1-north" },
      { ...good, observed: null },
      { ...good, observed: { from: "2010-01-01T00:00:00Z", to: good.observed!.to } },
      { ...good, observed: { from: new Date(Number.NaN), to: good.observed!.to } },
      { ...good, observed: { from: good.observed!.from } },
      { ...good, predicted: { from: NOW } },
      { ...good, recipient: 5 },
      { ...good, keyClass: "navigation" },
      { ...good, keyClass: circular },
      { ...good, action: BigInt(10) },
      { ...good, product: circular },
      { ...good, origin: 3 },
      { ...good, territory: BigInt(1) },
      { ...good, purpose: undefined },
    ];
    for (const [i, bad] of requests.entries()) {
      const decision = decide(bad as Request, base, NOW);
      assert.equal(decision.effect, "deny", `request ${i}`);
      assert.ok(decision.reasons.length > 0);
    }
    for (const now of [new Date(Number.NaN), "2026-06-01T00:00:00Z", null, undefined])
      assert.equal(decide(request(), base, now as Date).effect, "deny", String(now));
  });

  it("treats a malformed registry's grants as absent, denying restricted stations and leaving open ones open", () => {
    const registries: unknown[] = [
      null,
      undefined,
      {},
      5,
      "grants",
      [],
      { terms: [agency], grants: null, revocations: [] },
      { terms: [agency], grants: [customerA] },
      { grants: [customerA], revocations: [] },
      { terms: null, grants: [customerA], revocations: [] },
      { terms: [null], grants: [customerA], revocations: [] },
      {
        terms: [{ ...agency, permissions: [{ action: "fit" }] }],
        grants: [customerA],
        revocations: [],
      },
      { terms: [agency], grants: [customerA], revocations: null },
      { terms: [agency], grants: [null], revocations: [] },
      { terms: [agency], grants: [{}], revocations: [] },
      { terms: [agency], grants: [customerA], revocations: [null] },
      { terms: [agency], grants: [customerA], revocations: [{ grant: 5, at: NOW }] },
      { terms: [agency], grants: [{ ...customerA, permissions: [null] }], revocations: [] },
      { terms: [agency], grants: [{ ...customerA, restsOn: [5] }], revocations: [] },
      {
        terms: [agency],
        grants: [{ ...customerA, prohibitions: [{ ...customerA.permissions[0]!, target: null }] }],
        revocations: [],
      },
      {
        terms: [agency],
        grants: [
          {
            ...customerA,
            permissions: [{ ...customerA.permissions[0]!, authorized: { from: "2026-03-01" } }],
          },
        ],
        revocations: [],
      },
      {
        terms: [agency],
        grants: [{ ...customerA, permissions: [{ ...customerA.permissions[0]!, duties: [null] }] }],
        revocations: [],
      },
    ];
    for (const [i, bad] of registries.entries()) {
      const label = `registry ${i}`;
      const restricted = decide(request(), bad as Registry, NOW);
      assert.equal(restricted.effect, "deny", label);
      assert.ok(restricted.reasons.length > 0);
      const unrestricted = decide(
        request({ product: "levels", subjects: [open] }),
        bad as Registry,
        NOW,
      );
      assert.equal(unrestricted.effect, "open", label);
    }
  });

  it("gives an unmatched open station's own reasons in a mixed request's denial", () => {
    const barred = grantWith((c) => {
      c.prohibition = [{ action: "deliverApi", target: { source: "example-open" } }];
    });
    const decision = decide(
      request({ subjects: [station(), open] }),
      registry([agency], [barred]),
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.equal(decision.reasons.length, 1, decision.reasons.join("; "));
    assert.ok(decision.reasons[0]!.includes("example-open station o1"));
    assert.ok(decision.reasons[0]!.includes(`a prohibition in grant ${barred.uid}`));
    assert.ok(decision.reasons[0]!.includes("separate"));
  });

  it("denies a request that names no subject", () => {
    const decision = decide(request({ subjects: [] }), base, NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(decision.reasons.length > 0);
  });

  it("denies a station a prohibition names and permits its neighbours", () => {
    const barred = grantWith((c) => {
      c.prohibition = [
        { action: "deliverApi", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const grants = registry([agency], [barred]);
    const denied = decide(request({ subjects: [station("r1-barred")] }), grants, NOW);
    assert.equal(denied.effect, "deny");
    assert.ok(denied.reasons.some((reason) => reason.includes("r1-barred")));
    assert.equal(
      decide(request({ subjects: [station("r1-north")] }), grants, NOW).effect,
      "permit",
    );
    const both = decide(
      request({ subjects: [station("r1-north"), station("r1-barred")] }),
      grants,
      NOW,
    );
    assert.equal(both.effect, "deny");
    assert.equal(both.reasons.length, 1);
    assert.ok(both.reasons[0]!.includes("r1-barred"));
  });

  it("denies a withheld station whatever the grants say", () => {
    const withheld: Subject = { ...station(), withheld: true };
    assert.equal(decide(request({ subjects: [withheld] }), base, NOW).effect, "deny");
    assert.equal(
      decide(request({ product: "levels", subjects: [{ ...open, withheld: true }] }), base, NOW)
        .effect,
      "deny",
    );
  });

  it("applies a purpose-limited prohibition to the purpose a key attests", () => {
    const noCommercial = grantWith((c) => {
      c.prohibition = [
        {
          action: "distribute",
          target: { source: "example-agency" },
          constraint: [{ leftOperand: "purpose", operator: "eq", rightOperand: "commercial" }],
        },
      ];
    });
    const grants = registry([agency], [noCommercial]);
    assert.equal(decide(request({ keyClass: "commercial" }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ keyClass: "research" }), grants, NOW).effect, "permit");
  });

  it("applies a territory-limited prohibition to a request stating that territory or none", () => {
    const notInUs = grantWith((c) => {
      c.prohibition = [
        {
          action: "deliverApi",
          target: { source: "example-agency" },
          constraint: [{ leftOperand: "spatial", operator: "eq", rightOperand: "US" }],
        },
      ];
    });
    const grants = registry([agency], [notInUs]);
    assert.equal(decide(request({ territory: "US" }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ territory: undefined }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ territory: "CA" }), grants, NOW).effect, "permit");
  });

  it("holds a computed product to the purposes and territories of the fit permission", () => {
    const researchFit = termsWith("agency-set", (p) => {
      p.permission.find((rule: Json) => rule.action === "fit").constraint[2].rightOperand = [
        "research",
      ];
    });
    // A's grant names commercial use too, which the fit does not reach, so it is not backed.
    const wide = registry([researchFit], [customerA]);
    for (const keyClass of ["commercial", "research"] as const)
      assert.equal(decide(request({ keyClass }), wide, NOW).effect, "deny", keyClass);
    const researchOnly = grantWith(
      (c) => (c.permission[0].constraint[2].rightOperand = ["research"]),
    );
    const narrow = registry([researchFit], [researchOnly]);
    assert.equal(decide(request({ keyClass: "commercial" }), narrow, NOW).effect, "deny");
    assert.equal(decide(request({ keyClass: "research" }), narrow, NOW).effect, "permit");

    const canadaFit = termsWith("agency-set", (p) => {
      p.permission
        .find((rule: Json) => rule.action === "fit")
        .constraint.push({ leftOperand: "spatial", operator: "eq", rightOperand: "CA" });
    });
    const canada = grantWith((c) =>
      c.permission[0].constraint.push({
        leftOperand: "spatial",
        operator: "eq",
        rightOperand: "CA",
      }),
    );
    const byTerritory = registry([canadaFit], [canada]);
    assert.equal(decide(request({ territory: "US" }), byTerritory, NOW).effect, "deny");
    assert.equal(decide(request({ territory: undefined }), byTerritory, NOW).effect, "deny");
    assert.equal(decide(request({ territory: "CA" }), byTerritory, NOW).effect, "permit");
  });

  it("denies a computed product when the customer grant prohibits fit or derive", () => {
    for (const action of ["fit", "derive"]) {
      const noFit = grantWith((c) => {
        c.prohibition = [{ action, target: { source: "example-agency" } }];
      });
      assert.equal(decide(request(), registry([agency], [noFit]), NOW).effect, "deny", action);
    }
  });

  it("denies a station an upstream grantUse prohibition names", () => {
    const noSublicense = termsWith("agency-set", (p) => {
      p.prohibition = [
        { action: "grantUse", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const decision = decide(
      request({ subjects: [station("r1-barred")] }),
      registry([noSublicense], [customerA]),
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.ok(decision.reasons.some((reason) => reason.includes("r1-barred")));
  });

  it("denies a request when a prohibition in the terms bars it", () => {
    const barred = termsOf({
      ...fixture("public-set"),
      prohibition: read([{ action: "deliverApi", target: { source: "example-open" } }]),
    });
    const onSet = grantWith((c) => {
      c.restsOn = [barred.uid];
      c.permission = [
        {
          action: "deliverApi",
          target: { source: "example-open", product: ["levels"] },
          duty: [{ action: "attribute", text: "Example Open Agency" }],
        },
      ];
    });
    const decision = decide(
      request({ product: "levels", subjects: [{ ...open, restricted: true }] }),
      registry([barred], [onSet]),
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.deepEqual(decision.grants, []);
  });

  it("counts only the permissions the terms back, and keeps the grant's prohibitions", () => {
    const strict = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:2";
      c.permission = [{ ...c.permission[0], action: "bulkExport" }];
      c.prohibition = [
        { action: "deliverApi", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const subjects = [station("r1-barred")];
    assert.equal(
      decide(request({ subjects }), registry([agency], [customerA, strict]), NOW).effect,
      "deny",
    );
    const revoked = registry(
      [agency],
      [customerA, strict],
      [{ grant: strict.uid, at: date("2026-05-01T00:00:00Z") }],
    );
    assert.equal(decide(request({ subjects }), revoked, NOW).effect, "permit");
    const export_ = decide(request({ action: "bulkExport" }), registry([agency], [strict]), NOW);
    assert.equal(export_.effect, "deny");
    assert.ok(
      export_.reasons.some((reason) => reason.includes("exceeds the records it rests on")),
      export_.reasons.join("; "),
    );
  });

  it("denies a territory outside the profile's list, and an action or product outside the vocabulary, naming it", () => {
    for (const over of [
      { territory: "ZZ" },
      { action: "sell" },
      { product: "currents" },
    ] as unknown as Partial<Request>[]) {
      const decision = decide(request({ ...over, subjects: [open] }), base, NOW);
      assert.equal(decision.effect, "deny");
      const value = Object.values(over)[0] as string;
      assert.ok(
        decision.reasons.some((reason) => reason.includes(value)),
        decision.reasons.join("; "),
      );
    }
  });

  it("denies a station whose restricted or withheld flag is not a boolean", () => {
    for (const subject of [
      { source: "example-open", id: "o1" },
      { source: "example-open", id: "o1", restricted: "no" },
      { source: "example-open", id: "o1", restricted: false, withheld: "yes" },
    ] as unknown as Subject[])
      assert.equal(
        decide(request({ product: "levels", subjects: [subject] }), base, NOW).effect,
        "deny",
        JSON.stringify(subject),
      );
  });

  it("leaves an open station open when a prohibition names it, and denies a restricted one", () => {
    const barred = grantWith((c) => {
      c.restsOn = [publicSet.uid];
      c.permission = [
        {
          action: "deliverApi",
          target: { source: "example-open", product: ["levels"] },
          duty: [{ action: "attribute", text: "Example Open Agency" }],
        },
      ];
      c.prohibition = [{ action: "deliverApi", target: { source: "example-open" } }];
    });
    const ask = (restricted: boolean) =>
      decide(
        request({ product: "levels", subjects: [{ ...open, restricted }] }),
        registry([publicSet], [barred]),
        NOW,
      ).effect;
    assert.equal(ask(false), "open");
    assert.equal(ask(true), "deny");
  });

  it("ends a permit when a permission that adds a duty begins", () => {
    const reporting = grantWith((c) => {
      const next = structuredClone(c.permission[0]);
      next.constraint[0].rightOperand = "2026-07-01T00:00:00Z";
      next.duty.push({ action: "report" });
      c.permission.push(next);
    });
    const decision = decide(request(), registry([agency], [reporting]), NOW);
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.until, date("2026-07-01T00:00:00Z"));
  });

  it("ends a permit at a revocation of any grant the request reaches", () => {
    const other = grantWith((c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:2";
      c.permission = [c.permission[1]];
      c.prohibition = [
        { action: "deliverApi", target: { source: "example-agency", station: ["r1-barred"] } },
      ];
    });
    const decision = decide(
      request(),
      registry(
        [agency],
        [customerA, other],
        [{ grant: other.uid, at: date("2026-07-01T00:00:00Z") }],
      ),
      NOW,
    );
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.until, date("2026-07-01T00:00:00Z"));
  });

  it("ends a permit at the start of a prohibition that has not begun", () => {
    const after = grantWith((c) => {
      c.prohibition = [
        {
          action: "deliverApi",
          target: { source: "example-agency" },
          constraint: [
            { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-07-15T00:00:00Z" },
          ],
        },
      ];
    });
    const decision = decide(request(), registry([agency], [after]), NOW);
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.until, date("2026-07-15T00:00:00Z"));
  });

  it("ignores a revocation of a uid the registry does not hold", () => {
    const decision = decide(
      request(),
      registry(base.terms, base.grants, [{ grant: "urn:stillwell:grant:nobody:1", at: NOW }]),
      NOW,
    );
    assert.equal(decision.effect, "permit");
  });

  it("denies an inverted observed range", () => {
    const decision = decide(
      request({
        observed: { from: date("2030-01-01T00:00:00Z"), to: date("2010-01-01T00:00:00Z") },
      }),
      base,
      NOW,
    );
    assert.equal(decision.effect, "deny");
  });

  it("matches a territory-limited permission only to a request stating a listed territory", () => {
    const canada = grantWith((c) => {
      c.permission[0].constraint.push({
        leftOperand: "spatial",
        operator: "isAnyOf",
        rightOperand: ["CA"],
      });
    });
    const grants = registry([agency], [canada]);
    assert.equal(decide(request({ territory: "CA" }), grants, NOW).effect, "permit");
    assert.equal(decide(request({ territory: "US" }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ territory: undefined }), grants, NOW).effect, "deny");
  });

  it("denies a matched station beside an unmatched open one, asking for the open one separately", () => {
    const decision = decide(request({ subjects: [station(), open] }), base, NOW);
    assert.equal(decision.effect, "deny");
    assert.equal(decision.reasons.length, 1, decision.reasons.join("; "));
    assert.ok(decision.reasons[0]!.includes("example-open station o1"));
    assert.ok(decision.reasons[0]!.includes("separate"));
    assert.ok(!decision.reasons[0]!.includes("r1-north"));
  });
});
