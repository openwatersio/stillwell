import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { checkAuthority, covers } from "../src/rights/authority.ts";
import { parseGrant, type Grant, type Rule } from "../src/rights/grant.ts";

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

const provider = grantOf(fixture("provider"));

/** The reasons for a clone of `customer-a` after `mutate`, checked against `registry`. */
function reasons(mutate: (customer: Json) => void, registry: Grant[] = [provider]): string[] {
  const json = fixture("customer-a");
  mutate(json);
  return checkAuthority(grantOf(json), registry);
}

function mentions(found: string[], term: string) {
  assert.ok(
    found.some((reason) => reason.includes(term)),
    `no reason names ${term}: ${found.join("; ")}`,
  );
}

function providerWithout(mutate: (json: Json) => void): Grant {
  const json = fixture("provider");
  mutate(json);
  return grantOf(json);
}

describe("checkAuthority", () => {
  it("accepts customer-a and customer-b against the provider", () => {
    assert.deepEqual(checkAuthority(grantOf(fixture("customer-a")), [provider]), []);
    assert.deepEqual(checkAuthority(grantOf(fixture("customer-b")), [provider]), []);
  });

  it("refuses an action the provider does not grant", () => {
    const found = reasons((c) => {
      c.permission.push({ ...c.permission[0], action: "bulkExport" });
    });
    mentions(found, "bulkExport");
    mentions(found, provider.uid);
  });

  it("refuses a period that runs past the provider's", () => {
    mentions(
      reasons((c) => (c.permission[0].constraint[1].rightOperand = "2027-06-01T00:00:00Z")),
      "deliverApi",
    );
  });

  it("refuses an unbounded period where the provider's is bounded", () => {
    mentions(
      reasons((c) => (c.permission[0].constraint = [c.permission[0].constraint[2]])),
      "deliverApi",
    );
  });

  it("refuses a product the provider does not grant", () => {
    mentions(
      reasons((c) => (c.permission[0].target.product = ["levels", "fits"])),
      "deliverApi",
    );
  });

  it("refuses an observation period wider than the provider's", () => {
    mentions(
      reasons((c) => (c.permission[0].target.observationPeriod.from = "1990-01-01T00:00:00Z")),
      "deliverApi",
    );
  });

  it("refuses purposes dropped where the provider limits them", () => {
    mentions(
      reasons((c) => (c.permission[0].constraint = c.permission[0].constraint.slice(0, 2))),
      "deliverApi",
    );
  });

  it("refuses a purpose the provider does not grant", () => {
    mentions(
      reasons((c) => (c.permission[0].constraint[2].rightOperand = ["commercial", "education"])),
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
    const limited = providerWithout((p) =>
      p.permission.forEach((rule: Json) =>
        rule.constraint.push({ leftOperand: "spatial", operator: "eq", rightOperand: "CA" }),
      ),
    );
    mentions(
      reasons(() => {}, [limited]),
      "deliverApi",
    );
  });

  it("refuses a station the provider's station list lacks, and an unlimited station list under a limited one", () => {
    const limited = providerWithout((p) =>
      p.permission.forEach((rule: Json) => (rule.target.station = ["s1", "s2"])),
    );
    mentions(
      reasons(() => {}, [limited]),
      "deliverApi",
    );
    assert.deepEqual(
      reasons((c) => c.permission.forEach((r: Json) => (r.target.station = ["s1"])), [limited]),
      [],
    );
    mentions(
      reasons((c) => c.permission.forEach((r: Json) => (r.target.station = ["s3"])), [limited]),
      "deliverApi",
    );
  });

  it("refuses a different source", () => {
    mentions(
      reasons((c) => (c.permission[0].target.source = "example-research")),
      "deliverApi",
    );
  });

  it("refuses when the attribute duty is dropped", () => {
    mentions(
      reasons((c) => (c.permission[0].duty = [])),
      "deliverApi",
    );
  });

  it("refuses when a duty's text differs", () => {
    mentions(
      reasons((c) => (c.permission[0].duty[0].text = "Someone Else")),
      "deliverApi",
    );
  });

  it("refuses when the provider grants no grantUse", () => {
    const noGrantUse = providerWithout(
      (p) => (p.permission = p.permission.filter((r: Json) => r.action !== "grantUse")),
    );
    mentions(
      reasons(() => {}, [noGrantUse]),
      "deliverApi",
    );
  });

  it("accepts distribute in place of grantUse", () => {
    const distributes = providerWithout((p) =>
      p.permission.forEach((r: Json) => {
        if (r.action === "grantUse") r.action = "distribute";
      }),
    );
    assert.deepEqual(
      reasons(() => {}, [distributes]),
      [],
    );
  });

  it("refuses when a provider prohibition overlaps the rule", () => {
    const prohibits = providerWithout((p) =>
      p.prohibition.push({
        action: "distribute",
        target: { source: "example-restricted", product: ["predictions"] },
        constraint: [
          { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-06-01T00:00:00Z" },
          { leftOperand: "dateTime", operator: "lt", rightOperand: "2026-07-01T00:00:00Z" },
        ],
      }),
    );
    const found = reasons(() => {}, [prohibits]);
    // A distribute prohibition also bars sublicensing, so storeOffline is refused as well.
    assert.equal(found.length, 2, found.join("; "));
    mentions(found, "deliverApi");
    mentions(found, "storeOffline");
  });

  it("refuses every rule that an upstream grantUse prohibition overlaps, even on one station", () => {
    for (const target of [
      { source: "example-restricted" },
      { source: "example-restricted", station: ["s1"] },
    ]) {
      const noSublicense = providerWithout((p) =>
        p.prohibition.push({ action: "grantUse", target }),
      );
      const found = reasons(() => {}, [noSublicense]);
      assert.equal(found.length, 2, found.join("; "));
      mentions(found, "deliverApi");
      mentions(found, "storeOffline");
      mentions(found, "grantUse");
    }
    const elsewhere = providerWithout((p) =>
      p.prohibition.push({ action: "grantUse", target: { source: "example-research" } }),
    );
    assert.deepEqual(
      reasons(() => {}, [elsewhere]),
      [],
    );
  });

  it("never combines the permission for an action with sublicensing from another grant", () => {
    const delivers = providerWithout((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "grantUse");
    });
    const sublicenses = providerWithout((p) => {
      p.uid = "urn:stillwell:grant:example-agency-sublicense:1";
      p.permission = p.permission.filter((r: Json) => r.action === "grantUse");
    });
    const found = reasons(
      (c) => (c.restsOn = [delivers.uid, sublicenses.uid]),
      [delivers, sublicenses],
    );
    mentions(found, "deliverApi");
    mentions(found, "grantUse");
  });

  it("accepts a customer grant whose rules each rest on a different provider grant", () => {
    const second = providerWithout((p) => {
      p.uid = "urn:stillwell:grant:example-agency-2:1";
      p.assigner = "urn:stillwell:party:example-agency-2";
      for (const r of p.permission) r.target.source = "example-restricted-2";
    });
    const found = reasons(
      (c) => {
        c.restsOn = [provider.uid, second.uid];
        c.permission.push({
          ...c.permission[0],
          target: { ...c.permission[0].target, source: "example-restricted-2" },
        });
      },
      [provider, second],
    );
    assert.deepEqual(found, []);
  });

  it("ignores a prohibition that cannot overlap", () => {
    const elsewhere = providerWithout((p) =>
      p.prohibition.push(
        { action: "deliverApi", target: { source: "example-research" } },
        { action: "fit", target: { source: "example-restricted", product: ["levels"] } },
        {
          action: "deliverApi",
          target: { source: "example-restricted" },
          constraint: [
            { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-09-01T00:00:00Z" },
          ],
        },
      ),
    );
    assert.deepEqual(
      reasons(() => {}, [elsewhere]),
      [],
    );
  });

  it("refuses a restsOn uid the registry does not hold", () => {
    const found = reasons(() => {}, []);
    mentions(found, provider.uid);
  });

  it("refuses an empty restsOn on a grant built without parseGrant", () => {
    const customer = grantOf(fixture("customer-a"));
    assert.ok(checkAuthority({ ...customer, restsOn: [] }, [provider]).length > 0);
  });

  it("refuses a customer grant resting on another customer grant", () => {
    const other = grantOf(fixture("customer-b"));
    const found = reasons((c) => (c.restsOn = [other.uid]), [other]);
    mentions(found, other.uid);
  });

  it("refuses a customer grant that rests on itself", () => {
    const self = grantOf(fixture("customer-a"));
    const found = checkAuthority({ ...self, restsOn: [self.uid] }, [provider, self]);
    mentions(found, self.uid);
  });

  it("refuses a customer grant that rests on a provider grant and a customer grant", () => {
    const other = grantOf(fixture("customer-b"));
    const found = reasons((c) => (c.restsOn = [provider.uid, other.uid]), [provider, other]);
    mentions(found, other.uid);
  });

  it("refuses a rule that a prohibition in an upstream Set overlaps", () => {
    const set = grantOf({
      ...fixture("public-set"),
      prohibition: [{ action: "deliverApi", target: { source: "example-open" } }],
    });
    const customer = grantOf({
      ...fixture("customer-a"),
      restsOn: [set.uid],
      permission: [
        {
          action: "deliverApi",
          target: { source: "example-open", product: ["levels"] },
          duty: [{ action: "attribute", text: "Example Open Agency" }],
        },
      ],
    });
    mentions(checkAuthority(customer, [set]), "prohibition");
  });

  it("names the uid when two registry grants share it", () => {
    const twin = providerWithout(() => {});
    const found = reasons(() => {}, [provider, twin]);
    mentions(found, provider.uid);
    assert.ok(
      found.some((reason) => reason.includes("more than once")),
      found.join("; "),
    );
  });

  it("refuses when the customer rule drops a duty of the grantUse permission", () => {
    const strict = providerWithout((p) =>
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

  it("refuses a grant that is not a customer Agreement, with one reason", () => {
    assert.equal(checkAuthority(provider, [provider]).length, 1);
    assert.equal(checkAuthority(grantOf(fixture("public-set")), [provider]).length, 1);
  });

  it("accepts a customer grant resting on a public Set, and refuses a missing duty", () => {
    const set = grantOf(fixture("public-set"));
    const customer = (duty: Json[]) =>
      grantOf({
        ...fixture("customer-a"),
        restsOn: [set.uid],
        permission: [
          {
            action: "deliverApi",
            target: { source: "example-open", product: ["levels"] },
            duty,
          },
        ],
      });
    assert.deepEqual(
      checkAuthority(customer([{ action: "attribute", text: "Example Open Agency" }]), [set]),
      [],
    );
    mentions(checkAuthority(customer([]), [set]), "deliverApi");
  });

  it("refuses a computed product, or no product list, without a fit in the grant that covers it", () => {
    const noFit = providerWithout((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "fit");
    });
    mentions(
      reasons(() => {}, [noFit]),
      "fitting",
    );
    const anyProduct = providerWithout((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "fit");
      for (const r of p.permission) delete r.target.product;
    });
    mentions(
      reasons((c) => c.permission.forEach((r: Json) => delete r.target.product), [anyProduct]),
      "fitting",
    );
    assert.deepEqual(
      reasons((c) => c.permission.forEach((r: Json) => (r.target.product = ["levels"])), [noFit]),
      [],
    );
  });

  it("refuses a fit that covers too short a period, too few products, or sits in another grant", () => {
    const shortFit = providerWithout((p) => {
      p.permission.find((r: Json) => r.action === "fit").constraint[1].rightOperand =
        "2026-06-01T00:00:00Z";
    });
    mentions(
      reasons(() => {}, [shortFit]),
      "fitting",
    );
    const otherFit = providerWithout((p) => {
      p.permission.find((r: Json) => r.action === "fit").target.product = ["levels", "fits"];
    });
    mentions(
      reasons(() => {}, [otherFit]),
      "fitting",
    );
    const delivers = providerWithout((p) => {
      p.permission = p.permission.filter((r: Json) => r.action !== "fit");
    });
    const fits = providerWithout((p) => {
      p.uid = "urn:stillwell:grant:example-agency-fit:1";
      p.permission = p.permission.filter((r: Json) => r.action === "fit");
    });
    mentions(
      reasons((c) => (c.restsOn = [delivers.uid, fits.uid]), [delivers, fits]),
      "fitting",
    );
    const derives = providerWithout((p) => {
      p.permission.find((r: Json) => r.action === "fit").action = "derive";
    });
    assert.deepEqual(
      reasons(() => {}, [derives]),
      [],
    );
  });

  it("refuses a computed product that an upstream fit or derive prohibition overlaps", () => {
    for (const action of ["fit", "derive"]) {
      const barred = providerWithout((p) =>
        p.prohibition.push({
          action,
          target: { source: "example-restricted", product: ["predictions"] },
        }),
      );
      mentions(
        reasons(() => {}, [barred]),
        "prohibition",
      );
    }
  });

  it("returns a reason, never throwing, for a grant or registry of the wrong shape", () => {
    const customer = grantOf(fixture("customer-a"));
    for (const [grant, registry] of [
      [null, [provider]],
      [{}, [provider]],
      [{ ...customer, permissions: [null] }, [provider]],
      [customer, null],
      [customer, [null]],
      [customer, [{ ...provider, permissions: [{ action: "fit" }] }]],
    ] as unknown as [Grant, Grant[]][])
      assert.ok(checkAuthority(grant, registry).length > 0);
  });

  it("never puts a party id in a reason", () => {
    const found = reasons((c) => {
      c.permission.push({ ...c.permission[0], action: "bulkExport" });
    });
    for (const reason of found) assert.ok(!reason.includes("urn:openwaters:account"), reason);
    for (const reason of found) assert.ok(!reason.includes("urn:stillwell:party"), reason);
  });
});

describe("covers", () => {
  const rule = (json: Json): Rule => grantOf(json).permissions[0]!;
  const a = rule(fixture("provider"));
  const b = rule(fixture("customer-a"));

  it("covers the same rule, and a narrower one", () => {
    assert.ok(covers(a, a));
    assert.ok(covers(a, b));
  });

  it("does not cover a broader rule", () => {
    assert.ok(!covers(b, a));
  });

  it("covers a narrower action through INCLUDED_IN", () => {
    const distribute: Rule = { ...a, action: "distribute" };
    assert.ok(covers(distribute, { ...a, action: "deliverApi" }));
    assert.ok(!covers({ ...a, action: "deliverApi" }, distribute));
  });
});
