import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { decide, type Registry, type Request, type Subject } from "../src/rights/decide.ts";
import { parseGrant, type Grant } from "../src/rights/grant.ts";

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

/** A grant parsed from a fixture after `mutate`. */
function variant(name: string, mutate: (json: Json) => void): Grant {
  const json = fixture(name);
  mutate(json);
  return grantOf(json);
}

const A = "urn:openwaters:account:example-customer-a";
const B = "urn:openwaters:account:example-customer-b";
const provider = grantOf(fixture("provider"));
const customerA = grantOf(fixture("customer-a"));
const customerB = grantOf(fixture("customer-b"));
const publicSet = grantOf(fixture("public-set"));
const NOW = new Date("2026-06-01T00:00:00Z");

const date = (iso: string) => new Date(iso);

function station(id = "r1-north", source = "example-restricted"): Subject {
  return { source, id, restricted: true };
}

function request(over: Partial<Request> = {}): Request {
  return {
    recipient: A,
    action: "deliverApi",
    product: "predictions",
    subjects: [station()],
    observed: { from: date("2010-01-01T00:00:00Z"), to: date("2011-01-01T00:00:00Z") },
    purpose: "commercial",
    ...over,
  };
}

function registry(grants: Grant[], revocations: Registry["revocations"] = []): Registry {
  return { grants, revocations };
}

const base = registry([provider, customerA, customerB]);

/** A second provider for `example-restricted-2`, crediting "Second Agency", and A's grant on it. */
const provider2 = variant("provider", (p) => {
  p.uid = "urn:stillwell:grant:example-agency-2:1";
  p.assigner = "urn:stillwell:party:example-agency-2";
  for (const rule of p.permission) {
    rule.target.source = "example-restricted-2";
    rule.duty = [{ action: "attribute", text: "Second Agency" }];
  }
});
const customerA2 = variant("customer-a", (c) => {
  c.uid = "urn:stillwell:grant:example-grant-a:2";
  c.restsOn = [provider2.uid];
  for (const rule of c.permission) {
    rule.target.source = "example-restricted-2";
    rule.duty = [{ action: "attribute", text: "Second Agency" }];
  }
});

describe("decide", () => {
  it("permits customer A predictions over the API, with both grants, the credit and the expiry", () => {
    const decision = decide(request(), base, NOW);
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.grants, [provider.uid, customerA.uid].sort());
    assert.deepEqual(decision.duties, [{ action: "attribute", text: "Example Agency" }]);
    assert.deepEqual(decision.until, date("2026-09-01T00:00:00Z"));
  });

  it("denies customer A a bulk export of levels", () => {
    const decision = decide(request({ action: "bulkExport", product: "levels" }), base, NOW);
    assert.equal(decision.effect, "deny");
    assert.deepEqual(decision.grants, []);
    assert.ok(
      decision.reasons.some((reason) => reason.includes("r1-north")),
      decision.reasons.join("; "),
    );
  });

  it("denies customer B and an anonymous caller the restricted station, naming no account", () => {
    const onlyA = registry([provider, customerA]);
    for (const recipient of [B, undefined]) {
      const decision = decide(request({ recipient }), onlyA, NOW);
      assert.equal(decision.effect, "deny");
      assert.ok(decision.reasons.length > 0);
      for (const reason of decision.reasons) {
        assert.ok(!reason.includes(A), reason);
        assert.ok(!reason.includes(B), reason);
        assert.ok(!reason.includes("urn:openwaters:account"), reason);
      }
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

  it("denies under a customer grant revoked before now", () => {
    const revoked = registry(base.grants, [
      { grant: customerA.uid, at: date("2026-05-01T00:00:00Z") },
    ]);
    assert.equal(decide(request(), revoked, NOW).effect, "deny");
  });

  it("permits until a revocation that falls after now", () => {
    const decision = decide(
      request(),
      registry(base.grants, [{ grant: customerA.uid, at: date("2026-07-01T00:00:00Z") }]),
      NOW,
    );
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.until, date("2026-07-01T00:00:00Z"));
  });

  it("denies when the provider grant behind it is revoked", () => {
    const revoked = registry(base.grants, [
      { grant: provider.uid, at: date("2026-05-01T00:00:00Z") },
    ]);
    assert.equal(decide(request(), revoked, NOW).effect, "deny");
  });

  it("permits stations from two providers with both credits and all four grants", () => {
    const subjects = [station("r1-north"), station("r2-south", "example-restricted-2")];
    const decision = decide(
      request({ subjects }),
      registry([provider, customerA, provider2, customerA2]),
      NOW,
    );
    assert.equal(decision.effect, "permit");
    assert.deepEqual(
      decision.grants,
      [provider.uid, customerA.uid, provider2.uid, customerA2.uid].sort(),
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
    const subjects = [station("r1-north"), station("r2-south", "example-restricted-2")];
    const without = variant("customer-a", (c) => {
      c.uid = customerA2.uid;
      c.restsOn = [provider2.uid];
      c.permission = c.permission
        .filter((rule: Json) => rule.action !== "deliverApi")
        .map((rule: Json) => ({
          ...rule,
          target: { ...rule.target, source: "example-restricted-2" },
          duty: [{ action: "attribute", text: "Second Agency" }],
        }));
    });
    const decision = decide(
      request({ subjects }),
      registry([provider, customerA, provider2, without]),
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.equal(decision.reasons.length, 1, decision.reasons.join("; "));
    assert.ok(decision.reasons[0]!.includes("r2-south"));
    assert.ok(!decision.reasons[0]!.includes("r1-north"));
  });

  it("denies a derived product when the provider grants no fit, and permits observations", () => {
    const noFit = variant("provider", (p) => {
      p.permission = p.permission.filter((rule: Json) => rule.action !== "fit");
    });
    const both = variant("customer-a", (c) => {
      for (const rule of c.permission) rule.target.product = ["levels", "predictions"];
    });
    const grants = registry([noFit, both]);
    assert.equal(decide(request({ product: "predictions" }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ product: "levels" }), grants, NOW).effect, "permit");
  });

  it("leaves an open station open, and permits it under a grant only to its holder", () => {
    const open: Subject = { source: "example-open", id: "o1", restricted: false };
    const ask = (recipient: string | undefined, grants: Grant[]) =>
      decide(request({ recipient, product: "levels", subjects: [open] }), registry(grants), NOW);

    for (const recipient of [A, B, undefined]) {
      const decision = ask(recipient, [publicSet, provider, customerA]);
      assert.equal(decision.effect, "open");
      assert.deepEqual(decision.grants, []);
      assert.deepEqual(decision.duties, []);
      assert.equal(decision.reasons.length, 1);
    }

    const onOpen = variant("customer-a", (c) => {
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
    const granted = ask(A, [publicSet, onOpen]);
    assert.equal(granted.effect, "permit");
    assert.deepEqual(granted.grants, [publicSet.uid, onOpen.uid].sort());
    assert.deepEqual(granted.duties, [{ action: "attribute", text: "Example Open Agency" }]);
    assert.equal(ask(B, [publicSet, onOpen]).effect, "open");
  });

  it("permits a research station for research only, leaving other purposes open", () => {
    const researchSet = grantOf({
      "@context": fixture("public-set")["@context"],
      "@type": "Set",
      uid: "urn:stillwell:terms:example-research:1",
      profile: "https://stillwell.openwaters.io/ns/rights/v1",
      assigner: "urn:stillwell:party:example-research-agency",
      permission: ["deliverApi", "fit", "grantUse"].map((action) => ({
        action,
        target: { source: "example-research" },
        constraint: [{ leftOperand: "purpose", operator: "isAnyOf", rightOperand: ["research"] }],
        duty: [{ action: "attribute", text: "Example Research Agency" }],
      })),
    });
    const research = variant("customer-a", (c) => {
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
    const grants = registry([researchSet, research]);
    const subjects: Subject[] = [{ source: "example-research", id: "x1", restricted: false }];

    const permitted = decide(request({ subjects, purpose: "research" }), grants, NOW);
    assert.equal(permitted.effect, "permit");
    assert.deepEqual(permitted.grants, [research.uid, researchSet.uid].sort());
    assert.deepEqual(permitted.duties, [{ action: "attribute", text: "Example Research Agency" }]);
    assert.equal(permitted.until, undefined);

    assert.equal(decide(request({ subjects, purpose: "commercial" }), grants, NOW).effect, "open");
    assert.equal(decide(request({ subjects, purpose: undefined }), grants, NOW).effect, "open");
  });

  it("denies when two grants share a uid, naming it", () => {
    const twin = variant("customer-b", (c) => (c.uid = customerA.uid));
    const decision = decide(request(), registry([provider, customerA, twin]), NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(
      decision.reasons.some((reason) => reason.includes(customerA.uid)),
      decision.reasons.join("; "),
    );
  });

  it("denies a request that names no subject", () => {
    const decision = decide(request({ subjects: [] }), base, NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(decision.reasons.length > 0);
  });

  it("denies a station a prohibition names and permits its neighbours", () => {
    const barred = variant("customer-a", (c) => {
      c.prohibition = [
        {
          action: "deliverApi",
          target: { source: "example-restricted", station: ["r1-barred"] },
        },
      ];
    });
    const grants = registry([provider, barred]);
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
    const open: Subject = { source: "example-open", id: "o1", restricted: false, withheld: true };
    assert.equal(
      decide(request({ product: "levels", subjects: [open] }), registry([publicSet]), NOW).effect,
      "deny",
    );
  });

  it("applies a purpose-limited prohibition to a request stating that purpose or none", () => {
    const anyPurpose = variant("provider", (p) => {
      for (const rule of p.permission)
        rule.constraint = rule.constraint.filter((c: Json) => c.leftOperand !== "purpose");
    });
    const noCommercial = variant("customer-a", (c) => {
      for (const rule of c.permission)
        rule.constraint = rule.constraint.filter((c: Json) => c.leftOperand !== "purpose");
      c.prohibition = [
        {
          action: "distribute",
          target: { source: "example-restricted" },
          constraint: [{ leftOperand: "purpose", operator: "eq", rightOperand: "commercial" }],
        },
      ];
    });
    const grants = registry([anyPurpose, noCommercial]);
    assert.equal(decide(request({ purpose: "commercial" }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ purpose: undefined }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ purpose: "research" }), grants, NOW).effect, "permit");
  });

  it("applies a territory-limited prohibition to a request stating that territory or none", () => {
    const notInUs = variant("customer-a", (c) => {
      c.prohibition = [
        {
          action: "deliverApi",
          target: { source: "example-restricted" },
          constraint: [{ leftOperand: "spatial", operator: "eq", rightOperand: "US" }],
        },
      ];
    });
    const grants = registry([provider, notInUs]);
    assert.equal(decide(request({ territory: "US" }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ territory: undefined }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ territory: "CA" }), grants, NOW).effect, "permit");
  });

  it("holds a computed product to the purposes and territories of the fit permission", () => {
    const researchFit = variant("provider", (p) => {
      const fit = p.permission.find((rule: Json) => rule.action === "fit");
      fit.constraint[2].rightOperand = ["research"];
    });
    const byPurpose = registry([researchFit, customerA]);
    assert.equal(decide(request({ purpose: "commercial" }), byPurpose, NOW).effect, "deny");
    assert.equal(decide(request({ purpose: "research" }), byPurpose, NOW).effect, "permit");

    const canadaFit = variant("provider", (p) => {
      p.permission
        .find((rule: Json) => rule.action === "fit")
        .constraint.push({ leftOperand: "spatial", operator: "eq", rightOperand: "CA" });
    });
    const byTerritory = registry([canadaFit, customerA]);
    assert.equal(decide(request({ territory: "US" }), byTerritory, NOW).effect, "deny");
    assert.equal(decide(request({ territory: undefined }), byTerritory, NOW).effect, "deny");
    assert.equal(decide(request({ territory: "CA" }), byTerritory, NOW).effect, "permit");
  });

  it("denies a computed product when the customer grant prohibits fit or derive", () => {
    for (const action of ["fit", "derive"]) {
      const noFit = variant("customer-a", (c) => {
        c.prohibition = [{ action, target: { source: "example-restricted" } }];
      });
      const decision = decide(request(), registry([provider, noFit]), NOW);
      assert.equal(decision.effect, "deny", action);
    }
  });

  it("denies a station an upstream grantUse prohibition names", () => {
    const noSublicense = variant("provider", (p) => {
      p.prohibition = [
        { action: "grantUse", target: { source: "example-restricted", station: ["r1-barred"] } },
      ];
    });
    const decision = decide(
      request({ subjects: [station("r1-barred")] }),
      registry([noSublicense, customerA]),
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.ok(decision.reasons.some((reason) => reason.includes("r1-barred")));
  });

  it("never takes the fit for a computed product from a grant other than the one that covers it", () => {
    const delivers = variant("provider", (p) => {
      p.permission = p.permission.filter((rule: Json) => rule.action !== "fit");
    });
    const fits = variant("provider", (p) => {
      p.uid = "urn:stillwell:grant:example-agency-fit:1";
      p.permission = p.permission.filter((rule: Json) => rule.action === "fit");
    });
    const both = variant("customer-a", (c) => (c.restsOn = [delivers.uid, fits.uid]));
    const decision = decide(request(), registry([delivers, fits, both]), NOW);
    assert.equal(decision.effect, "deny");
  });

  it("keeps the prohibitions of a recipient's unusable grant, and drops a revoked grant's", () => {
    const strict = variant("customer-a", (c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:2";
      c.permission = [{ ...c.permission[0], action: "bulkExport" }];
      c.prohibition = [
        { action: "deliverApi", target: { source: "example-restricted", station: ["r1-barred"] } },
      ];
    });
    const subjects = [station("r1-barred")];
    const decision = decide(request({ subjects }), registry([provider, customerA, strict]), NOW);
    assert.equal(decision.effect, "deny");
    const revoked = registry(
      [provider, customerA, strict],
      [{ grant: strict.uid, at: date("2026-05-01T00:00:00Z") }],
    );
    assert.equal(decide(request({ subjects }), revoked, NOW).effect, "permit");
  });

  it("denies a purpose or territory outside the profile's lists, naming it", () => {
    for (const over of [{ purpose: "bogus" }, { territory: "ZZ" }]) {
      const decision = decide(request(over), base, NOW);
      assert.equal(decision.effect, "deny");
      const value = Object.values(over)[0]!;
      assert.ok(
        decision.reasons.some((reason) => reason.includes(value)),
        decision.reasons.join("; "),
      );
    }
  });

  it("denies an action or product outside the vocabulary, naming it", () => {
    const open: Subject = { source: "example-open", id: "o1", restricted: false };
    for (const over of [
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
    const open = { source: "example-open", id: "o1" };
    for (const subject of [
      { ...open },
      { ...open, restricted: "no" },
      { ...open, restricted: false, withheld: "yes" },
    ] as unknown as Subject[]) {
      const decision = decide(
        request({ product: "levels", subjects: [subject] }),
        registry([publicSet]),
        NOW,
      );
      assert.equal(decision.effect, "deny", JSON.stringify(subject));
    }
  });

  it("leaves an open station open when a prohibition names it, and denies a restricted one", () => {
    const barred = variant("customer-a", (c) => {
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
        request({
          product: "levels",
          subjects: [{ source: "example-open", id: "o1", restricted }],
        }),
        registry([publicSet, barred]),
        NOW,
      ).effect;
    assert.equal(ask(false), "open");
    assert.equal(ask(true), "deny");
  });

  it("ends a permit when a permission that adds a duty begins", () => {
    const reporting = variant("customer-a", (c) => {
      const later = structuredClone(c.permission[0]);
      later.constraint[0].rightOperand = "2026-07-01T00:00:00Z";
      later.duty.push({ action: "report" });
      c.permission.push(later);
    });
    const decision = decide(request(), registry([provider, reporting]), NOW);
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.until, date("2026-07-01T00:00:00Z"));
  });

  it("ends a permit at a revocation of any grant the recipient holds", () => {
    const other = variant("customer-a", (c) => {
      c.uid = "urn:stillwell:grant:example-grant-a:2";
      c.permission = c.permission.filter((rule: Json) => rule.action === "storeOffline");
      c.prohibition = [
        { action: "deliverApi", target: { source: "example-restricted", station: ["r1-barred"] } },
      ];
    });
    const decision = decide(
      request(),
      registry(
        [provider, customerA, other],
        [{ grant: other.uid, at: date("2026-07-01T00:00:00Z") }],
      ),
      NOW,
    );
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.until, date("2026-07-01T00:00:00Z"));
  });

  it("ends a permit at the start of a prohibition that has not begun", () => {
    const later = variant("customer-a", (c) => {
      c.prohibition = [
        {
          action: "deliverApi",
          target: { source: "example-restricted" },
          constraint: [
            { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-07-15T00:00:00Z" },
          ],
        },
      ];
    });
    const decision = decide(request(), registry([provider, later]), NOW);
    assert.equal(decision.effect, "permit");
    assert.deepEqual(decision.until, date("2026-07-15T00:00:00Z"));
  });

  it("denies a purpose the customer rule does not list, and an unstated one", () => {
    assert.equal(decide(request({ purpose: "education" }), base, NOW).effect, "deny");
    assert.equal(decide(request({ purpose: undefined }), base, NOW).effect, "deny");
  });

  it("ignores a revocation of a uid the registry does not hold", () => {
    const decision = decide(
      request(),
      registry(base.grants, [{ grant: "urn:stillwell:grant:nobody:1", at: NOW }]),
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

  it("denies a derived product when the fit permission is limited to other products", () => {
    const limited = variant("provider", (p) => {
      p.permission.find((rule: Json) => rule.action === "fit").target.product = ["constituents"];
    });
    const decision = decide(request(), registry([limited, customerA]), NOW);
    assert.equal(decision.effect, "deny");
    assert.ok(
      decision.reasons.some((reason) => reason.includes("fitting")),
      decision.reasons.join("; "),
    );
  });

  it("denies a request when a prohibition in an upstream Set bars it", () => {
    const barred = grantOf({
      ...fixture("public-set"),
      prohibition: [{ action: "deliverApi", target: { source: "example-open" } }],
    });
    const onSet = variant("customer-a", (c) => {
      c.restsOn = [barred.uid];
      c.permission = [
        {
          action: "deliverApi",
          target: { source: "example-open", product: ["levels"] },
          duty: [{ action: "attribute", text: "Example Open Agency" }],
        },
      ];
    });
    const subject: Subject = { source: "example-open", id: "o1", restricted: true };
    const decision = decide(
      request({ product: "levels", subjects: [subject] }),
      registry([barred, onSet]),
      NOW,
    );
    assert.equal(decision.effect, "deny");
    assert.deepEqual(decision.grants, []);
  });

  it("matches a territory-limited permission only to a request stating a listed territory", () => {
    const canada = variant("customer-a", (c) => {
      c.permission[0].constraint.push({
        leftOperand: "spatial",
        operator: "isAnyOf",
        rightOperand: ["CA"],
      });
    });
    const grants = registry([provider, canada]);
    assert.equal(decide(request({ territory: "CA" }), grants, NOW).effect, "permit");
    assert.equal(decide(request({ territory: "US" }), grants, NOW).effect, "deny");
    assert.equal(decide(request({ territory: undefined }), grants, NOW).effect, "deny");
  });

  it("denies a matched station beside an unmatched open one, asking for the open one separately", () => {
    const open: Subject = { source: "example-open", id: "o1", restricted: false };
    const decision = decide(request({ subjects: [station(), open] }), base, NOW);
    assert.equal(decision.effect, "deny");
    assert.equal(decision.reasons.length, 1, decision.reasons.join("; "));
    assert.ok(decision.reasons[0]!.includes("example-open station o1"));
    assert.ok(decision.reasons[0]!.includes("separate"));
    assert.ok(!decision.reasons[0]!.includes("r1-north"));
  });
});
