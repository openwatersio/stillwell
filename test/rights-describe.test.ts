import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { summarize } from "../src/rights/describe.ts";
import { parseTerms, type Terms } from "../src/rights/terms.ts";

type Json = Record<string, any>;

function fixture(name: string): Json {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/rights/${name}.jsonld`, import.meta.url), "utf8"),
  );
}

/** The terms read from a fixture after `mutate`, which must parse. */
function termsOf(name: string, mutate: (json: Json) => void = () => {}): Terms {
  const json = fixture(name);
  mutate(json);
  const result = parseTerms(json);
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

/** The public set's `distribute` permission. */
const distribute = (json: Json) =>
  json.permission.find((rule: Json) => rule.action === "distribute");

describe("summarize", () => {
  it("finds redistribution and commercial use in open terms", () => {
    assert.deepEqual(summarize(termsOf("public-set")), {
      redistribution: true,
      commercialUse: true,
    });
  });

  it("finds neither when distribution is limited to non-commercial purposes", () => {
    const terms = termsOf("public-set", (json) => {
      distribute(json).constraint = [
        {
          leftOperand: "purpose",
          operator: "isAnyOf",
          rightOperand: ["research", "education", "personal"],
        },
      ];
    });
    assert.deepEqual(summarize(terms), { redistribution: false, commercialUse: false });
  });

  it("finds commercial use but not redistribution when distribution is for commercial purposes only", () => {
    const terms = termsOf("public-set", (json) => {
      distribute(json).constraint = [
        { leftOperand: "purpose", operator: "eq", rightOperand: "commercial" },
      ];
    });
    assert.deepEqual(summarize(terms), { redistribution: false, commercialUse: true });
  });

  it("finds neither in terms that charge a fee or need consent", () => {
    assert.deepEqual(summarize(termsOf("fee-set")), {
      redistribution: false,
      commercialUse: false,
    });
    for (const duty of [{ action: "compensate" }, { action: "obtainConsent" }])
      assert.deepEqual(
        summarize(termsOf("public-set", (json) => distribute(json).duty.push(duty))),
        { redistribution: false, commercialUse: false },
      );
  });

  it("finds neither when distribution is narrowed to some stations, products or origin", () => {
    const narrowings: ((target: Json) => void)[] = [
      (target) => (target.station = ["s1"]),
      (target) => (target.product = ["levels"]),
      (target) => (target.origin = "computed"),
      (target) => (target.observationPeriod = { from: "2000-01-01T00:00:00Z" }),
    ];
    for (const narrow of narrowings)
      assert.deepEqual(
        summarize(termsOf("public-set", (json) => narrow(distribute(json).target))),
        { redistribution: false, commercialUse: false },
      );
    assert.deepEqual(
      summarize(termsOf("public-set", (json) => (distribute(json).target.origin = "supplied"))),
      { redistribution: true, commercialUse: true },
    );
  });

  it("finds neither when distribution is limited by territory, station count or horizon", () => {
    const limits = [
      { leftOperand: "spatial", operator: "eq", rightOperand: "CA" },
      { leftOperand: "stationCount", operator: "lteq", rightOperand: 10 },
      { leftOperand: "predictionHorizon", operator: "lteq", rightOperand: "P7D" },
    ];
    for (const limit of limits)
      assert.deepEqual(
        summarize(termsOf("public-set", (json) => (distribute(json).constraint = [limit]))),
        { redistribution: false, commercialUse: false },
      );
  });

  it("finds commercial use but not redistribution from an open API delivery permission", () => {
    const terms = termsOf("public-set", (json) => (distribute(json).action = "deliverApi"));
    assert.deepEqual(summarize(terms), { redistribution: false, commercialUse: true });
  });

  it("finds no commercial use when a prohibition reaches commercial distribution", () => {
    const prohibit = (action: string, constraint?: Json[]) => (json: Json) =>
      json.prohibition.push({ action, target: { source: "example-open" }, constraint });
    const commercial = [{ leftOperand: "purpose", operator: "eq", rightOperand: "commercial" }];
    assert.deepEqual(summarize(termsOf("public-set", prohibit("distribute", commercial))), {
      redistribution: true,
      commercialUse: false,
    });
    assert.deepEqual(summarize(termsOf("public-set", prohibit("deliverApi", commercial))), {
      redistribution: true,
      commercialUse: false,
    });
    const research = [{ leftOperand: "purpose", operator: "eq", rightOperand: "research" }];
    assert.deepEqual(summarize(termsOf("public-set", prohibit("distribute", research))), {
      redistribution: true,
      commercialUse: true,
    });
  });

  it("finds no redistribution when publishing the whole source is prohibited outright", () => {
    const prohibit = (action: string) => (json: Json) =>
      json.prohibition.push({ action, target: { source: "example-open" } });
    assert.equal(summarize(termsOf("public-set", prohibit("publish"))).redistribution, false);
    assert.deepEqual(summarize(termsOf("public-set", prohibit("distribute"))), {
      redistribution: false,
      commercialUse: false,
    });
    assert.equal(
      summarize(
        termsOf("public-set", (json) =>
          json.prohibition.push({
            action: "publish",
            target: { source: "example-open", station: ["s1"] },
          }),
        ),
      ).redistribution,
      true,
    );
  });

  it("finds neither in terms with no permission", () => {
    const terms = termsOf("public-set", (json) => (json.permission = []));
    assert.deepEqual(summarize(terms), { redistribution: false, commercialUse: false });
  });
});
