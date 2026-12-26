import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { deriveLicense } from "../src/rights/derive.ts";
import { parseTerms, readTerms, type Terms } from "../src/rights/terms.ts";
import { sources } from "../src/sources/index.ts";

const AT = new Date("2026-06-01T00:00:00Z");
const NON_COMMERCIAL = {
  leftOperand: "purpose",
  operator: "isAnyOf",
  rightOperand: ["research", "education", "personal", "navigation"],
};
const COMMERCIAL = { leftOperand: "purpose", operator: "eq", rightOperand: "commercial" };

type Json = Record<string, unknown>;

/** A rule on the example source, with public evidence, or a decision beside it for a decision record. */
function rule(action: string, more: Json = {}, kind = "terms"): Json {
  const { target, ...rest } = more;
  const page = { url: "https://example.org/terms", readOn: "2026-05-01" };
  return {
    action,
    target: { source: "example", ...(target as Json | undefined) },
    evidence: kind === "decision" ? [page, { private: "decision", readOn: "2026-05-01" }] : [page],
    ...rest,
  };
}

/** A parsed record of the example source. */
function record(permission: Json[], prohibition: Json[] = [], kind = "terms"): Terms {
  const result = parseTerms({
    "@context": [
      "http://www.w3.org/ns/odrl.jsonld",
      "https://stillwell.openwaters.io/ns/rights/v1.jsonld",
    ],
    "@type": "Set",
    uid: `urn:stillwell:${kind}:example:1`,
    profile: "https://stillwell.openwaters.io/ns/rights/v1",
    assigner: `urn:stillwell:party:${kind === "decision" ? "stillwell" : "example"}`,
    ...(permission.length > 0 ? { permission } : {}),
    ...(prohibition.length > 0 ? { prohibition } : {}),
  });
  assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
  return result.terms;
}

const yes = { value: true, basis: "terms" };
const no = { value: false, basis: "none" };

describe("deriveLicense", () => {
  it("is false for both fields with no record", () => {
    assert.deepEqual(deriveLicense([], AT), { redistribution: no, commercial_use: no });
  });

  it("reads open publish and deliverApi permissions as both fields true", () => {
    const records = [record([rule("publish"), rule("deliverApi")])];
    assert.deepEqual(deriveLicense(records, AT), { redistribution: yes, commercial_use: yes });
  });

  it("reads a distribute permission as covering publish and deliverApi", () => {
    const records = [record([rule("distribute")])];
    assert.deepEqual(deriveLicense(records, AT), { redistribution: yes, commercial_use: yes });
  });

  it("leaves redistribution true under a non-commercial licence", () => {
    const limited = { constraint: [NON_COMMERCIAL] };
    const records = [record([rule("publish", limited), rule("deliverApi", limited)])];
    assert.deepEqual(deriveLicense(records, AT), { redistribution: yes, commercial_use: no });
  });

  it("needs commercial delivery as well as commercial publishing", () => {
    const records = [
      record([rule("publish"), rule("deliverApi", { constraint: [NON_COMMERCIAL] })]),
    ];
    assert.deepEqual(deriveLicense(records, AT).commercial_use, no);
  });

  it("does not read a permission for another action, product or origin", () => {
    for (const permission of [
      rule("fit"),
      rule("storeOffline"),
      rule("publish", { target: { product: ["predictions"] } }),
      rule("publish", { target: { product: ["predictions"], origin: "computed" } }),
    ])
      assert.deepEqual(deriveLicense([record([permission])], AT).redistribution, no);
  });

  it("does not read a permission that is not open to anyone for all it reaches", () => {
    for (const more of [
      { constraint: [{ leftOperand: "spatial", operator: "eq", rightOperand: "CA" }] },
      { constraint: [{ leftOperand: "stationCount", operator: "lteq", rightOperand: 5 }] },
      { duty: [{ action: "compensate" }] },
      { duty: [{ action: "obtainConsent" }] },
      { duty: [{ action: "delete", within: "P30D" }] },
      { target: { observationPeriod: { to: "2020-01-01T00:00:00Z" } } },
      { target: { station: ["a"], deployment: ["d1"] } },
    ])
      assert.deepEqual(
        deriveLicense([record([rule("publish", more)])], AT, "a").redistribution,
        no,
      );
  });

  it("reads a credit, a notice and a refresh duty as leaving a permission open", () => {
    const duty = [
      { action: "attribute", text: "Example Agency" },
      { action: "notice", text: "Licensed under an example licence." },
      { action: "refresh", within: "P30D" },
    ];
    assert.deepEqual(deriveLicense([record([rule("publish", { duty })])], AT).redistribution, yes);
  });

  it("reads a permission only while it is authorized", () => {
    const until = (rightOperand: string) => ({
      constraint: [{ leftOperand: "dateTime", operator: "lt", rightOperand }],
    });
    const lapsed = [record([rule("publish", until("2026-01-01T00:00:00Z"))])];
    const current = [record([rule("publish", until("2027-01-01T00:00:00Z"))])];
    assert.deepEqual(deriveLicense(lapsed, AT).redistribution, no);
    assert.deepEqual(deriveLicense(current, AT).redistribution, yes);
  });

  it("lets a station's own permission govern that station and no other", () => {
    const named = { target: { station: ["a"] }, constraint: [NON_COMMERCIAL] };
    const records = [
      record([
        rule("publish"),
        rule("deliverApi"),
        rule("publish", named),
        rule("deliverApi", named),
      ]),
    ];
    assert.deepEqual(deriveLicense(records, AT).commercial_use, yes);
    assert.deepEqual(deriveLicense(records, AT, "b").commercial_use, yes);
    assert.deepEqual(deriveLicense(records, AT, "a"), { redistribution: yes, commercial_use: no });
  });

  it("lets a station's publish permission govern a source-wide distribute permission", () => {
    const records = [
      record([
        rule("distribute"),
        rule("publish", { target: { station: ["a"] }, constraint: [NON_COMMERCIAL] }),
      ]),
    ];
    assert.deepEqual(deriveLicense(records, AT, "a").commercial_use, no);
  });

  it("does not read a station's permission as the source's default", () => {
    const records = [record([rule("publish", { target: { station: ["a"] } })])];
    assert.deepEqual(deriveLicense(records, AT).redistribution, no);
    assert.deepEqual(deriveLicense(records, AT, "a").redistribution, yes);
  });

  it("removes a prohibition's purposes, and every purpose where it names none", () => {
    const open = [rule("publish"), rule("deliverApi")];
    const commercial = [record(open, [rule("distribute", { constraint: [COMMERCIAL] })])];
    assert.deepEqual(deriveLicense(commercial, AT), { redistribution: yes, commercial_use: no });
    const all = [record(open, [rule("publish")])];
    assert.deepEqual(deriveLicense(all, AT), { redistribution: no, commercial_use: no });
  });

  it("applies a station's prohibition to that station alone", () => {
    const records = [record([rule("publish")], [rule("publish", { target: { station: ["a"] } })])];
    assert.deepEqual(deriveLicense(records, AT, "a").redistribution, no);
    assert.deepEqual(deriveLicense(records, AT, "b").redistribution, yes);
    assert.deepEqual(deriveLicense(records, AT).redistribution, yes);
  });

  it("names a decision record as the basis where the terms do not reach", () => {
    const limited = { constraint: [NON_COMMERCIAL] };
    const terms = record([rule("publish", limited), rule("deliverApi", limited)]);
    const decision = record(
      [rule("publish", {}, "decision"), rule("deliverApi", {}, "decision")],
      [],
      "decision",
    );
    assert.deepEqual(deriveLicense([terms, decision], AT), {
      redistribution: yes,
      commercial_use: { value: true, basis: "decision" },
    });
    assert.deepEqual(deriveLicense([decision], AT).redistribution, {
      value: true,
      basis: "decision",
    });
  });

  it("lets the narrowest of nested station lists govern", () => {
    const records = [
      record([
        rule("distribute", { target: { station: ["a", "b"] } }),
        rule("distribute", { target: { station: ["a"] }, constraint: [NON_COMMERCIAL] }),
      ]),
    ];
    assert.deepEqual(deriveLicense(records, AT, "a").commercial_use, no);
    assert.deepEqual(deriveLicense(records, AT, "b").commercial_use, yes);
  });

  it("lets a permission for levels alone govern a permission for every product", () => {
    const levels = { target: { product: ["levels"] } };
    const fee = [
      record([
        rule("distribute"),
        rule("distribute", { ...levels, duty: [{ action: "compensate" }] }),
      ]),
    ];
    assert.deepEqual(deriveLicense(fee, AT), { redistribution: no, commercial_use: no });
    const limited = [
      record([rule("distribute"), rule("distribute", { ...levels, constraint: [NON_COMMERCIAL] })]),
    ];
    assert.deepEqual(deriveLicense(limited, AT), { redistribution: yes, commercial_use: no });
  });

  it("adds up the purposes of permissions for the same action and target", () => {
    const records = [
      record([
        rule("distribute", { constraint: [NON_COMMERCIAL] }),
        rule("distribute", { constraint: [COMMERCIAL], duty: [{ action: "compensate" }] }),
      ]),
    ];
    assert.deepEqual(deriveLicense(records, AT), { redistribution: yes, commercial_use: no });
    const both = [
      record([
        rule("distribute", { constraint: [NON_COMMERCIAL] }),
        rule("distribute", { constraint: [COMMERCIAL] }),
      ]),
    ];
    assert.deepEqual(deriveLicense(both, AT), { redistribution: yes, commercial_use: yes });
  });

  it("keeps only the purposes two permissions allow where neither is narrower", () => {
    const records = [
      record([
        rule("distribute", { target: { station: ["a"] } }),
        rule("distribute", { target: { product: ["levels"] }, constraint: [NON_COMMERCIAL] }),
      ]),
    ];
    assert.deepEqual(deriveLicense(records, AT, "a"), { redistribution: yes, commercial_use: no });
  });

  it("applies a permission for some of a station's levels beside the one for all of them", () => {
    for (const target of [
      { observationPeriod: { from: "2000-01-01T00:00:00Z" } },
      { station: ["a"], deployment: ["d1"] },
    ]) {
      const part = rule("distribute", { target, constraint: [NON_COMMERCIAL] });
      const records = [record([rule("distribute"), part])];
      assert.deepEqual(deriveLicense(records, AT, "a").commercial_use, no, JSON.stringify(target));
      assert.deepEqual(deriveLicense(records, AT, "a").redistribution, yes);
    }
  });

  it("lets a lapsed station permission govern its station still", () => {
    const lapsed = {
      target: { station: ["a"] },
      constraint: [
        { leftOperand: "dateTime", operator: "lt", rightOperand: "2026-01-01T00:00:00Z" },
      ],
    };
    const records = [record([rule("distribute"), rule("distribute", lapsed)])];
    assert.deepEqual(deriveLicense(records, AT, "a").redistribution, no);
    assert.deepEqual(deriveLicense(records, AT, "b").redistribution, yes);
  });

  it("does not let a rule for computed products reach the supplied levels", () => {
    const computed = { target: { origin: "computed" } };
    const prohibited = [record([rule("distribute")], [rule("distribute", computed)])];
    assert.deepEqual(deriveLicense(prohibited, AT), { redistribution: yes, commercial_use: yes });
    const named = {
      target: { station: ["a"], origin: "computed" },
      duty: [{ action: "compensate" }],
    };
    const permitted = [record([rule("distribute"), rule("distribute", named)])];
    assert.deepEqual(deriveLicense(permitted, AT, "a").redistribution, yes);
  });

  it("includes the start of an authorized span and not its end", () => {
    const span = {
      constraint: [
        { leftOperand: "dateTime", operator: "gteq", rightOperand: "2026-01-01T00:00:00Z" },
        { leftOperand: "dateTime", operator: "lt", rightOperand: "2027-01-01T00:00:00Z" },
      ],
    };
    const records = [record([rule("publish", span)])];
    const on = (at: string) => deriveLicense(records, new Date(at)).redistribution.value;
    assert.deepEqual(
      [
        "2025-12-31T23:59:59.999Z",
        "2026-01-01T00:00:00Z",
        "2026-12-31T23:59:59.999Z",
        "2027-01-01T00:00:00Z",
      ].map(on),
      [false, true, true, false],
    );
  });

  it("ignores a prohibition that is not in force", () => {
    const lapsed = {
      constraint: [
        { leftOperand: "dateTime", operator: "lt", rightOperand: "2026-01-01T00:00:00Z" },
      ],
    };
    const records = [record([rule("publish")], [rule("publish", lapsed)])];
    assert.deepEqual(deriveLicense(records, AT).redistribution, yes);
  });

  it("derives both fields as false for a time that is not an instant", () => {
    const records = [record([rule("distribute")])];
    assert.deepEqual(deriveLicense(records, new Date(NaN)), {
      redistribution: no,
      commercial_use: no,
    });
  });

  it("never lets a decision lift what the terms prohibit", () => {
    const terms = record([rule("distribute")], [rule("distribute", { constraint: [COMMERCIAL] })]);
    const decision = record([rule("distribute", {}, "decision")], [], "decision");
    assert.deepEqual(deriveLicense([terms, decision], AT), {
      redistribution: yes,
      commercial_use: no,
    });
  });

  it("reads a decision for one action beside the terms for the other", () => {
    const terms = record([rule("publish")]);
    const decision = record([rule("deliverApi", {}, "decision")], [], "decision");
    assert.deepEqual(deriveLicense([terms, decision], AT), {
      redistribution: yes,
      commercial_use: { value: true, basis: "decision" },
    });
  });

  it("lets a station's terms govern a source-wide decision", () => {
    const terms = record([
      rule("distribute", { target: { station: ["a"] }, constraint: [NON_COMMERCIAL] }),
    ]);
    const decision = record([rule("distribute", {}, "decision")], [], "decision");
    assert.deepEqual(deriveLicense([terms, decision], AT, "a").commercial_use, no);
    assert.deepEqual(deriveLicense([terms, decision], AT, "b").commercial_use, {
      value: true,
      basis: "decision",
    });
  });

  it("never lets a decision lift a limit the terms put on a purpose", () => {
    const decision = record([rule("distribute", {}, "decision")], [], "decision");
    const lapsed = {
      constraint: [
        { leftOperand: "dateTime", operator: "lt", rightOperand: "2026-01-01T00:00:00Z" },
      ],
    };
    for (const more of [
      { duty: [{ action: "compensate" }] },
      { duty: [{ action: "obtainConsent" }] },
      { constraint: [{ leftOperand: "spatial", operator: "eq", rightOperand: "CA" }] },
      lapsed,
    ])
      assert.deepEqual(
        deriveLicense([record([rule("distribute", more)]), decision], AT),
        { redistribution: no, commercial_use: no },
        JSON.stringify(more),
      );
    const fee = record([
      rule("distribute", { constraint: [NON_COMMERCIAL] }),
      rule("distribute", { constraint: [COMMERCIAL], duty: [{ action: "compensate" }] }),
    ]);
    assert.deepEqual(deriveLicense([fee, decision], AT), {
      redistribution: yes,
      commercial_use: no,
    });
  });

  it("does not let a narrower decision govern the terms it sits inside", () => {
    const terms = record([
      rule("distribute", { target: { station: ["a"] }, duty: [{ action: "compensate" }] }),
    ]);
    const decision = record(
      [rule("publish", { target: { station: ["a"] } }, "decision")],
      [],
      "decision",
    );
    assert.deepEqual(deriveLicense([terms, decision], AT, "a").redistribution, no);
  });

  it("does not read a decision over terms for some deployments or observations of its levels", () => {
    const decision = (target: Json) =>
      record([rule("distribute", { target }, "decision")], [], "decision");
    const limited = { constraint: [NON_COMMERCIAL] };
    const years = record([
      rule("distribute", limited),
      rule("distribute", {
        ...limited,
        target: { observationPeriod: { to: "2000-01-01T00:00:00Z" } },
      }),
    ]);
    assert.deepEqual(deriveLicense([years, decision({})], AT).commercial_use, no);
    const deployment = record([
      rule("distribute", { ...limited, target: { station: ["a"] } }),
      rule("distribute", { ...limited, target: { station: ["a"], deployment: ["d1"] } }),
    ]);
    assert.deepEqual(
      deriveLicense([deployment, decision({ station: ["a"] })], AT, "a").commercial_use,
      no,
    );
  });

  it("reads a decision beside terms that name the supplied levels in so many words", () => {
    const decision = record([rule("distribute", {}, "decision")], [], "decision");
    for (const target of [{ origin: "supplied" }, { product: ["levels"] }]) {
      const terms = record([rule("distribute", { target, constraint: [NON_COMMERCIAL] })]);
      assert.deepEqual(
        deriveLicense([terms, decision], AT).commercial_use,
        { value: true, basis: "decision" },
        JSON.stringify(target),
      );
    }
  });

  it("applies a decision's prohibition to what the terms permit", () => {
    const terms = record([rule("distribute")]);
    const commercial = record(
      [],
      [rule("distribute", { constraint: [COMMERCIAL] }, "decision")],
      "decision",
    );
    assert.deepEqual(deriveLicense([terms, commercial], AT), {
      redistribution: yes,
      commercial_use: no,
    });
    const all = record([], [rule("publish", {}, "decision")], "decision");
    assert.deepEqual(deriveLicense([terms, all], AT), { redistribution: no, commercial_use: no });
  });

  it("does not read a station's decision over source-wide terms for some of its observations", () => {
    const limited = { constraint: [NON_COMMERCIAL] };
    const decision = record(
      [rule("distribute", { target: { station: ["a"] } }, "decision")],
      [],
      "decision",
    );
    for (const station of [undefined, ["a", "b"]]) {
      const target = { station, observationPeriod: { to: "2000-01-01T00:00:00Z" } };
      const terms = record([
        rule("distribute", limited),
        rule("distribute", { ...limited, target }),
      ]);
      assert.deepEqual(deriveLicense([terms, decision], AT, "a").commercial_use, no);
    }
  });

  it("leaves out a permission whose span has not started", () => {
    const later = {
      target: { station: ["a"] },
      constraint: [
        NON_COMMERCIAL,
        { leftOperand: "dateTime", operator: "gteq", rightOperand: "2027-01-01T00:00:00Z" },
      ],
    };
    const records = [record([rule("distribute"), rule("distribute", later)])];
    assert.deepEqual(deriveLicense(records, AT, "a").commercial_use, yes);
    assert.deepEqual(
      deriveLicense(records, new Date("2027-01-01T00:00:00Z"), "a").commercial_use,
      no,
    );
  });

  it("lets a decision settle a purpose until the terms that name it start", () => {
    const terms = record([
      rule("distribute", { constraint: [NON_COMMERCIAL] }),
      rule("distribute", {
        constraint: [
          COMMERCIAL,
          { leftOperand: "dateTime", operator: "gteq", rightOperand: "2027-01-01T00:00:00Z" },
        ],
        duty: [{ action: "compensate" }],
      }),
    ]);
    const decision = record([rule("distribute", {}, "decision")], [], "decision");
    assert.deepEqual(deriveLicense([terms, decision], AT).commercial_use, {
      value: true,
      basis: "decision",
    });
    const started = new Date("2027-01-01T00:00:00Z");
    assert.deepEqual(deriveLicense([terms, decision], started).commercial_use, no);
  });

  it("reads the same target whatever order its lists are in", () => {
    const records = [
      record([
        rule("distribute", { target: { station: ["a", "b"] }, constraint: [NON_COMMERCIAL] }),
        rule("distribute", { target: { station: ["b", "a"] }, constraint: [COMMERCIAL] }),
      ]),
    ];
    assert.deepEqual(deriveLicense(records, AT, "a").commercial_use, yes);
  });

  it("lets a narrower permission govern every purpose, named or not", () => {
    const records = [
      record([
        rule("distribute"),
        rule("distribute", {
          target: { station: ["a"] },
          constraint: [COMMERCIAL],
          duty: [{ action: "compensate" }],
        }),
      ]),
    ];
    assert.deepEqual(deriveLicense(records, AT, "a").redistribution, no);
  });

  it("never reads a finding record", () => {
    const text = readFileSync(
      new URL("fixtures/rights/finding-set.jsonld", import.meta.url),
      "utf8",
    );
    const result = readTerms(text);
    assert.ok("terms" in result);
    assert.equal(result.terms.kind, "finding");
    const stations = result.terms.permissions.flatMap((rule) => rule.target.stations ?? []);
    for (const station of [undefined, ...stations])
      assert.deepEqual(deriveLicense([result.terms], AT, station), {
        redistribution: no,
        commercial_use: no,
      });
  });
});

const dir = new URL("../src/sources/", import.meta.url);
const FILES = ["rights.jsonld", "decisions.jsonld"];
const FIELDS = ["redistribution", "commercial_use"] as const;
type Field = (typeof FIELDS)[number];
/**
 * The fields a source's records derive otherwise than its adapter states, by source, or by
 * `<source>/<station>` for a station its records name. The table gives no reason. A source whose
 * adapter and records come to agree leaves it.
 */
const DIFFERS: Record<string, Field[]> = {};
/**
 * By `<source>/<station>`, the `commercial_use` the adapter gives a station whose own terms it sets
 * apart from the source's default, and where in the adapter it does. A station not listed here
 * has the default. `redistribution` is the source's alone.
 */
const STATION_OWN: Record<string, { commercial_use: boolean; where: string }> = {};

/** The records kept beside an adapter. */
function recordsOf(id: string): Terms[] {
  return FILES.filter((file) => existsSync(new URL(`${id}/${file}`, dir))).map((file) => {
    const result = readTerms(readFileSync(new URL(`${id}/${file}`, dir), "utf8"));
    assert.ok("terms" in result, "errors" in result ? result.errors.join("; ") : "");
    return result.terms;
  });
}

/**
 * The sources with a terms record. One that loses its record fails here, not by dropping out of
 * the comparison below, and one that gains a record joins the list.
 */
const RECORDED = [
  "bodc",
  "bsh",
  "cco",
  "coops",
  "crms",
  "dmi",
  "ea",
  "eccc",
  "eccc-wateroffice",
  "imas-tasmania",
  "imgw",
  "iwls",
  "jma",
  "kartverket",
  "keskkonnaagentuur",
  "linz",
  "marine-institute",
  "meds",
  "pegelonline",
  "qld",
  "sepa",
  "smhi",
  "socib",
  "unam",
  "usgs",
];

/** The sources with a decision record, checked the same way. */
const DECIDED = [
  "bsh",
  "cdec",
  "dwr",
  "eccc",
  "eccc-wateroffice",
  "ispra",
  "iwls",
  "meds",
  "refmar",
  "rws",
  "sfwmd",
  "smhi",
  "unam",
  "usace",
];

describe("each source's records and its adapter's licence", () => {
  it("has a terms record for each source listed as having one, and for no other", () => {
    const found = readdirSync(dir, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/${FILES[0]}`, dir)),
      )
      .map((entry) => entry.name)
      .sort();
    assert.deepEqual(found, RECORDED);
  });

  it("has a decision record for each source listed as having one, and for no other", () => {
    const found = readdirSync(dir, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/${FILES[1]}`, dir)),
      )
      .map((entry) => entry.name)
      .sort();
    assert.deepEqual(found, DECIDED);
  });

  // The day the test runs, so a permission that lapses fails here on that day.
  const now = new Date();
  const checked = new Set<string>();
  for (const id of readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)) {
    const records = recordsOf(id);
    if (records.length === 0) continue;
    const stations = new Set(
      records
        .flatMap((record) => [...record.permissions, ...record.prohibitions])
        .flatMap((rule) => rule.target.stations ?? []),
    );
    for (const station of [undefined, ...stations]) {
      const key = station === undefined ? id : `${id}/${station}`;
      checked.add(key);
      it(`${key} derives what the adapter states, or is listed as differing`, () => {
        const derived = deriveLicense(records, now, station);
        const { license } = sources[id]!.metadata;
        const differing = FIELDS.filter(
          (field) =>
            derived[field].value !==
            ((field === "commercial_use" ? STATION_OWN[key]?.commercial_use : undefined) ??
              license[field]),
        );
        assert.deepEqual(differing, DIFFERS[key] ?? [], JSON.stringify(derived));
      });
    }
  }

  it("lists only a source or station that was checked", () => {
    const listed = [...Object.keys(DIFFERS), ...Object.keys(STATION_OWN)];
    assert.deepEqual(
      listed.filter((key) => !checked.has(key) || (key in STATION_OWN && !key.includes("/"))),
      [],
    );
  });
});
