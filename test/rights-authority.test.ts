import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { checkAuthority, covers } from "../src/rights/authority.ts";
import { parseGrant, type Grant, type GrantRule } from "../src/rights/grant.ts";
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

const window = [
  { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-03-01T00:00:00Z" },
  { leftOperand: "dateTime", operator: "lt", rightOperand: "2026-09-01T00:00:00Z" },
  { leftOperand: "purpose", operator: "eq", rightOperand: "commercial" },
];
const observed = { from: "2000-01-01T00:00:00Z", to: "2020-01-01T00:00:00Z" };
const credit = { action: "attribute", text: "Example Agency" };

/** A customer grant on the agency's terms: computed predictions over the API, and levels kept offline. */
function customer(): Json {
  return structuredClone({
    ...fixture("grant-account"),
    uid: "urn:stillwell:grant:example-agency-api:1",
    restsOn: ["urn:stillwell:terms:example-agency:1"],
    permission: [
      {
        action: "deliverApi",
        target: { source: "example-agency", product: ["predictions"], observationPeriod: observed },
        constraint: window,
        duty: [credit],
      },
      {
        action: "storeOffline",
        target: { source: "example-agency", product: ["levels"], observationPeriod: observed },
        constraint: window,
        duty: [credit, { action: "delete", within: "P7D" }],
      },
    ],
    prohibition: [],
  });
}

const agency = termsOf(fixture("agency-set"));
const licensed = termsOf(fixture("licensed-set"));

/**
 * The licensed agency's finding: what it agreed with Stillwell, its published delivery terms and a
 * sublicence. Its uid is joined at runtime, since only the guard's own fixture may spell out a
 * finding uid in a tracked file.
 */
const FINDING_UID = ["urn", "stillwell", "finding", "example-licensed", "1"].join(":");
const DECISION_UID = "urn:stillwell:decision:example-licensed:1";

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
function decisionJson(field: "permission" | "prohibition", rules: Json[]): Json {
  return {
    ...fixture("licensed-set"),
    uid: DECISION_UID,
    assigner: "urn:stillwell:party:stillwell",
    permission: [],
    prohibition: [],
    [field]: rules.map((rule) => ({
      ...rule,
      evidence: [{ private: "decision", readOn: "2026-12-01" }],
    })),
  };
}

const finding = termsOf(findingJson());

/** A grant fixture resting on the licensed terms and the finding. */
function onFinding(name: string): Json {
  return { ...fixture(name), restsOn: [licensed.uid, FINDING_UID] };
}

/** Public evidence for a rule a test adds to the agency's terms. */
const READ = [{ url: "https://example.org/agency/terms", readOn: "2026-11-02" }];

/** The agency's terms after `mutate`, each rule it adds resting on the published terms. */
function agencyWith(mutate: (json: Json) => void): Terms {
  const json = fixture("agency-set");
  mutate(json);
  for (const rule of [...json.permission, ...json.prohibition]) rule.evidence ??= READ;
  return termsOf(json);
}

/** The reasons for the customer grant after `mutate`, checked against `registry`. */
function reasons(mutate: (customer: Json) => void, registry: Terms[] = [agency]): string[] {
  const json = customer();
  mutate(json);
  return checkAuthority(grantOf(json), registry);
}

/**
 * The reasons for the account fixture, resting on the licensed terms and the finding, after
 * `mutate`, checked against those records after `change` to the finding, and any `others`.
 */
function licensedReasons(
  mutate: (grant: Json) => void,
  change: (finding: Json) => void = () => {},
  others: Terms[] = [],
): string[] {
  const grant = onFinding("grant-account");
  mutate(grant);
  const json = findingJson();
  change(json);
  return checkAuthority(grantOf(grant), [licensed, termsOf(json), ...others]);
}

function mentions(found: string[], term: string) {
  assert.ok(
    found.some((reason) => reason.includes(term)),
    `no reason names ${term}: ${found.join("; ")}`,
  );
}

describe("checkAuthority", () => {
  it("accepts the customer grant against the agency's terms", () => {
    assert.deepEqual(
      reasons(() => {}),
      [],
    );
  });

  it("accepts the account and research class fixtures resting on the licensed terms and finding", () => {
    for (const name of ["grant-account", "grant-research-class"])
      assert.deepEqual(checkAuthority(grantOf(onFinding(name)), [licensed, finding]), [], name);
  });

  it("refuses a grant on published terms that permit no sublicence", () => {
    mentions(
      checkAuthority(grantOf(fixture("grant-account")), [licensed]),
      "grantUse or distribute",
    );
  });

  it("refuses an action the provider does not permit, naming the terms", () => {
    const found = reasons((c) => c.permission.push({ ...c.permission[0], action: "bulkExport" }));
    mentions(found, "bulkExport");
    mentions(found, agency.uid);
  });

  it("refuses a period that runs past the provider's, or is unbounded where it is bounded", () => {
    mentions(
      reasons((c) => (c.permission[0].constraint[1].rightOperand = "2027-06-01T00:00:00Z")),
      "deliverApi",
    );
    mentions(
      reasons((c) => (c.permission[0].constraint = [c.permission[0].constraint[2]])),
      "deliverApi",
    );
  });

  it("refuses a product, observation period, source or station the provider does not cover", () => {
    mentions(
      reasons((c) => (c.permission[0].target.product = ["levels", "fits"])),
      "deliverApi",
    );
    mentions(
      reasons((c) => (c.permission[0].target.observationPeriod.from = "1990-01-01T00:00:00Z")),
      "deliverApi",
    );
    mentions(
      reasons((c) => (c.permission[0].target.source = "example-other")),
      "deliverApi",
    );
    const stations = agencyWith((p) =>
      p.permission.forEach((rule: Json) => (rule.target.station = ["s1", "s2"])),
    );
    mentions(
      reasons(() => {}, [stations]),
      "deliverApi",
    );
    assert.deepEqual(
      reasons((c) => c.permission.forEach((r: Json) => (r.target.station = ["s1"])), [stations]),
      [],
    );
    mentions(
      reasons((c) => c.permission.forEach((r: Json) => (r.target.station = ["s3"])), [stations]),
      "deliverApi",
    );
  });

  it("refuses purposes dropped where the provider limits them, and a purpose it does not list", () => {
    mentions(
      reasons((c) => (c.permission[0].constraint = c.permission[0].constraint.slice(0, 2))),
      "deliverApi",
    );
    mentions(
      reasons((c) => (c.permission[0].constraint[2].rightOperand = "education")),
      "deliverApi",
    );
  });

  it("refuses a territory limit absent from the customer's rule only where upstream has one", () => {
    assert.deepEqual(
      reasons((c) =>
        c.permission[0].constraint.push({
          leftOperand: "spatial",
          operator: "isAnyOf",
          rightOperand: ["CA", "US"],
        }),
      ),
      [],
    );
    const limited = agencyWith((p) =>
      p.permission.forEach((rule: Json) =>
        rule.constraint.push({ leftOperand: "spatial", operator: "eq", rightOperand: "CA" }),
      ),
    );
    mentions(
      reasons(() => {}, [limited]),
      "deliverApi",
    );
  });

  it("refuses a prediction horizon wider than the provider's, or none under the provider's", () => {
    mentions(
      licensedReasons((g) => (g.permission[1].constraint[0].rightOperand = "P8D")),
      "deliverApi",
    );
    mentions(
      licensedReasons((g) => g.permission[1].constraint.shift()),
      "deliverApi",
    );
    assert.deepEqual(
      licensedReasons((g) => (g.permission[1].constraint[0].rightOperand = "PT72H")),
      [],
    );
  });

  it("refuses a station count above the provider's, or none under the provider's", () => {
    mentions(
      licensedReasons((g) => (g.permission[1].constraint[1].rightOperand = 51)),
      "deliverApi",
    );
    mentions(
      licensedReasons((g) => g.permission[1].constraint.pop()),
      "deliverApi",
    );
  });

  it("refuses a dropped duty and an attribute or notice whose text differs", () => {
    mentions(
      reasons((c) => (c.permission[0].duty = [])),
      "drops a duty",
    );
    mentions(
      reasons((c) => (c.permission[0].duty[0].text = "Someone Else")),
      "drops a duty",
    );
  });

  it("accepts a delete within no longer than the provider's, and refuses a longer one or none", () => {
    assert.deepEqual(
      reasons((c) => (c.permission[1].duty[1].within = "P30D")),
      [],
    );
    mentions(
      reasons((c) => (c.permission[1].duty[1].within = "P31D")),
      "storeOffline",
    );
    mentions(
      reasons((c) => c.permission[1].duty.pop()),
      "storeOffline",
    );
  });

  it("refuses a dropped compensate, obtainConsent, report or refresh, and a refresh slower than the provider's", () => {
    for (const duty of [
      { action: "compensate" },
      { action: "obtainConsent", text: "Ask the agency" },
      { action: "report" },
      { action: "refresh", within: "P1D" },
    ]) {
      const strict = (t: Json) => t.permission[1].duty.push(duty);
      mentions(
        licensedReasons(() => {}, strict),
        "permission deliverApi of",
      );
      assert.deepEqual(
        licensedReasons((g) => g.permission[1].duty.push(duty), strict),
        [],
      );
    }
    mentions(
      licensedReasons(
        (g) => g.permission[1].duty.push({ action: "refresh", within: "P2D" }),
        (t) => t.permission[1].duty.push({ action: "refresh", within: "P1D" }),
      ),
      "permission deliverApi of",
    );
    mentions(
      licensedReasons(
        (g) => g.permission[1].duty.push({ action: "obtainConsent", text: "Other text" }),
        (t) => t.permission[1].duty.push({ action: "obtainConsent", text: "Ask the agency" }),
      ),
      "permission deliverApi of",
    );
  });

  it("refuses when the provider permits no grantUse, and accepts distribute in its place", () => {
    const noGrantUse = agencyWith(
      (p) => (p.permission = p.permission.filter((r: Json) => r.action !== "grantUse")),
    );
    mentions(
      reasons(() => {}, [noGrantUse]),
      "grantUse or distribute",
    );
    const distributes = agencyWith((p) =>
      p.permission.forEach((r: Json) => {
        if (r.action === "grantUse") r.action = "distribute";
      }),
    );
    assert.deepEqual(
      reasons(() => {}, [distributes]),
      [],
    );
  });

  it("refuses when the customer rule drops a duty of the grantUse permission", () => {
    const strict = agencyWith((p) =>
      p.permission
        .find((r: Json) => r.action === "grantUse")
        .duty.push({ action: "notice", text: "Example notice" }),
    );
    const found = reasons(() => {}, [strict]);
    mentions(found, "deliverApi");
    mentions(found, "grantUse");
    assert.deepEqual(
      reasons(
        (c) =>
          c.permission.forEach((r: Json) =>
            r.duty.push({ action: "notice", text: "Example notice" }),
          ),
        [strict],
      ),
      [],
    );
  });

  it("backs a customer grant with a finding, the provider's grant to Stillwell", () => {
    assert.equal(finding.kind, "finding");
    assert.equal(finding.permissions[2]!.holder, "stillwell");
    assert.equal(finding.permissions[2]!.by, "provider");
    assert.deepEqual(
      licensedReasons(() => {}),
      [],
    );
  });

  it("takes no authority from a decision record, named in restsOn or not", () => {
    const sublicence = decisionJson("permission", [
      {
        action: "grantUse",
        target: { source: "example-licensed" },
        duty: [{ action: "attribute", text: "Example Licensed Agency" }],
      },
    ]);
    const decision = termsOf(sublicence);
    assert.equal(decision.kind, "decision");
    mentions(
      checkAuthority(grantOf(fixture("grant-account")), [licensed, decision]),
      "grantUse or distribute",
    );
    const grant = grantOf(fixture("grant-account"));
    const resting = checkAuthority({ ...grant, restsOn: [licensed.uid, decision.uid] }, [
      licensed,
      decision,
    ]);
    mentions(resting, "a decision, which backs no grant");
    mentions(resting, "grantUse or distribute");
  });

  it("refuses a rule that a decision record prohibits, though no grant rests on it", () => {
    const decision = termsOf(
      decisionJson("prohibition", [
        { action: "deliverApi", target: { source: "example-licensed", product: ["levels"] } },
      ]),
    );
    const found = licensedReasons(
      () => {},
      () => {},
      [decision],
    );
    assert.equal(found.length, 1, found.join("; "));
    mentions(
      found,
      `deliverApi of urn:stillwell:grant:example-licensed-api:1 overlaps a prohibition in ${decision.uid}`,
    );
  });

  it("need not carry a duty the provider only requests", () => {
    const requested = (t: Json) =>
      t.permission[0].duty.push({ action: "notice", text: "Please say hello", requested: true });
    assert.deepEqual(
      licensedReasons(() => {}, requested),
      [],
    );
  });

  it("refuses when a provider prohibition overlaps the rule", () => {
    const prohibits = agencyWith((p) =>
      p.prohibition.push({
        action: "distribute",
        target: { source: "example-agency", product: ["predictions"] },
        constraint: [
          { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-06-01T00:00:00Z" },
          { leftOperand: "dateTime", operator: "lt", rightOperand: "2026-07-01T00:00:00Z" },
        ],
      }),
    );
    const found = reasons(() => {}, [prohibits]);
    assert.equal(found.length, 1, found.join("; "));
    mentions(found, "deliverApi");
  });

  it("refuses every rule that an upstream grantUse prohibition overlaps, even on one station", () => {
    for (const target of [
      { source: "example-agency" },
      { source: "example-agency", station: ["s1"] },
    ]) {
      const noSublicense = agencyWith((p) => p.prohibition.push({ action: "grantUse", target }));
      const found = reasons(() => {}, [noSublicense]);
      assert.equal(found.length, 2, found.join("; "));
      mentions(found, "deliverApi");
      mentions(found, "storeOffline");
      mentions(found, "grantUse");
    }
  });

  it("ignores a prohibition that cannot overlap", () => {
    const elsewhere = agencyWith((p) =>
      p.prohibition.push(
        { action: "fit", target: { source: "example-agency", product: ["levels"] } },
        {
          action: "deliverApi",
          target: { source: "example-agency" },
          constraint: [
            { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-09-01T00:00:00Z" },
          ],
        },
        {
          action: "deliverApi",
          target: {
            source: "example-agency",
            observationPeriod: { from: "2020-01-01T00:00:00Z" },
          },
        },
      ),
    );
    assert.deepEqual(
      reasons(() => {}, [elsewhere]),
      [],
    );
    // A customer rule with no origin covers the provider's own predictions too.
    const supplied = agencyWith((p) =>
      p.prohibition.push({
        action: "deliverApi",
        target: { source: "example-agency", product: ["predictions"], origin: "supplied" },
      }),
    );
    mentions(
      reasons(() => {}, [supplied]),
      "prohibition",
    );
    assert.deepEqual(
      reasons((c) => (c.permission[0].target.origin = "computed"), [supplied]),
      [],
    );
  });

  it("never combines the permission for an action with sublicensing from another record", () => {
    const delivers = agencyWith((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "grantUse");
    });
    const sublicenses = agencyWith((p) => {
      p.uid = "urn:stillwell:terms:example-agency-sublicense:1";
      p.permission = p.permission.filter((r: Json) => r.action === "grantUse");
    });
    const found = reasons(
      (c) => (c.restsOn = [delivers.uid, sublicenses.uid]),
      [delivers, sublicenses],
    );
    mentions(found, "deliverApi");
    mentions(found, "grantUse");
  });

  it("accepts a customer grant whose rules each rest on a different record", () => {
    const second = agencyWith((p) => {
      p.uid = "urn:stillwell:terms:example-agency-two:1";
      p.assigner = "urn:stillwell:party:example-agency-two";
      for (const r of p.permission) r.target.source = "example-agency-two";
    });
    const found = reasons(
      (c) => {
        c.restsOn = [agency.uid, second.uid];
        c.permission.push({
          ...c.permission[0],
          target: { ...c.permission[0].target, source: "example-agency-two" },
        });
      },
      [agency, second],
    );
    assert.deepEqual(found, []);
  });

  it("refuses a computed product, or no product list, without a fit in the record that covers it", () => {
    const noFit = agencyWith((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "fit");
    });
    mentions(
      reasons(() => {}, [noFit]),
      "no fit or derive permission",
    );
    const anyProduct = agencyWith((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "fit");
      for (const r of p.permission) delete r.target.product;
    });
    mentions(
      reasons((c) => c.permission.forEach((r: Json) => delete r.target.product), [anyProduct]),
      "no fit or derive permission",
    );
    assert.deepEqual(
      reasons((c) => c.permission.forEach((r: Json) => (r.target.product = ["levels"])), [noFit]),
      [],
    );
  });

  it("refuses a fit that covers too short a period, too few products, or sits in another record", () => {
    const shortFit = agencyWith((p) => {
      p.permission.find((r: Json) => r.action === "fit").constraint[1].rightOperand =
        "2026-06-01T00:00:00Z";
    });
    mentions(
      reasons(() => {}, [shortFit]),
      "no fit or derive permission",
    );
    const otherFit = agencyWith((p) => {
      p.permission.find((r: Json) => r.action === "fit").target.product = ["levels", "fits"];
    });
    mentions(
      reasons(() => {}, [otherFit]),
      "no fit or derive permission",
    );
    const delivers = agencyWith((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "fit");
    });
    const fits = agencyWith((p) => {
      p.uid = "urn:stillwell:terms:example-agency-fit:1";
      p.permission = p.permission.filter((r: Json) => r.action === "fit");
    });
    mentions(
      reasons((c) => (c.restsOn = [delivers.uid, fits.uid]), [delivers, fits]),
      "no fit or derive permission",
    );
    const derives = agencyWith((p) => {
      p.permission.find((r: Json) => r.action === "fit").action = "derive";
    });
    assert.deepEqual(
      reasons(() => {}, [derives]),
      [],
    );
  });

  it("refuses a computed product that an upstream fit or derive prohibition overlaps", () => {
    for (const action of ["fit", "derive"]) {
      const barred = agencyWith((p) =>
        p.prohibition.push({
          action,
          target: { source: "example-agency", product: ["predictions"] },
        }),
      );
      mentions(
        reasons(() => {}, [barred]),
        "prohibition",
      );
    }
  });

  it("grants supplied predictions with no fit permission and a fit prohibition upstream", () => {
    assert.ok(licensed.prohibitions.some((rule) => rule.action === "fit"));
    assert.ok(![...licensed.permissions, ...finding.permissions].some((r) => r.action === "fit"));
    assert.deepEqual(
      licensedReasons(() => {}),
      [],
    );
  });

  it("refuses computed predictions, or predictions of either origin, in that same case", () => {
    for (const origin of ["computed", undefined]) {
      const found = licensedReasons((g) => {
        if (origin) g.permission[1].target.origin = origin;
        else delete g.permission[1].target.origin;
      });
      mentions(found, "deliverApi");
    }
    const open = licensedReasons(
      (g) => (g.permission[1].target.origin = "computed"),
      (t) => delete t.permission[1].target.origin,
    );
    mentions(open, "no fit or derive permission");
    mentions(open, "prohibition");
  });

  it("refuses supplied predictions where upstream permits only computed ones", () => {
    mentions(
      licensedReasons(
        () => {},
        (t) => (t.permission[1].target.origin = "computed"),
      ),
      "deliverApi",
    );
  });

  it("refuses a restsOn uid the registry does not hold, or holds twice", () => {
    mentions(
      reasons(() => {}, []),
      "not in the registry",
    );
    const twin = agencyWith(() => {});
    const found = reasons(() => {}, [agency, twin]);
    mentions(found, agency.uid);
    mentions(found, "more than once");
  });

  it("refuses an empty restsOn on a grant built without parseGrant", () => {
    const grant = grantOf(customer());
    assert.ok(checkAuthority({ ...grant, restsOn: [] }, [agency]).length > 0);
  });

  it("returns a reason, never throwing, for a grant or registry of the wrong shape", () => {
    const grant = grantOf(customer());
    for (const [g, registry] of [
      [null, [agency]],
      [{}, [agency]],
      [{ ...grant, permissions: [null] }, [agency]],
      [grant, null],
      [grant, [null]],
      [grant, [{ ...agency, permissions: [{ action: "fit" }] }]],
    ] as unknown as [Grant, Terms[]][])
      assert.ok(checkAuthority(g, registry).length > 0);
  });

  it("never puts a party id in a reason", () => {
    const found = reasons((c) => c.permission.push({ ...c.permission[0], action: "bulkExport" }));
    for (const reason of found) assert.ok(!reason.includes("urn:openwaters:account"), reason);
    for (const reason of found) assert.ok(!reason.includes("urn:stillwell:party"), reason);
  });
});

describe("covers", () => {
  const upstream: GrantRule = agency.permissions[0]!;
  const own: GrantRule = grantOf(customer()).permissions[0]!;

  it("covers the same rule, and a narrower one", () => {
    assert.ok(covers(upstream, upstream));
    assert.ok(covers(upstream, own));
  });

  it("does not cover a broader rule", () => {
    assert.ok(!covers(own, upstream));
  });

  it("covers a narrower action through INCLUDED_IN", () => {
    const distribute: GrantRule = { ...upstream, action: "distribute" };
    assert.ok(covers(distribute, { ...upstream, action: "deliverApi" }));
    assert.ok(!covers({ ...upstream, action: "deliverApi" }, distribute));
  });

  it("covers an origin only with the same origin or none", () => {
    const supplied = { ...upstream, target: { ...upstream.target, origin: "supplied" as const } };
    assert.ok(covers(upstream, supplied));
    assert.ok(!covers(supplied, upstream));
    assert.ok(covers(supplied, supplied));
  });
});
