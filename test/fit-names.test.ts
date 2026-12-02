import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { constituents, createTidePredictor } from "@slackwater/engine";
import { CANDIDATES, SHALLOW } from "../src/fit/candidates.ts";
import { REST } from "../src/fit/catalog.ts";
import { inferred, L2_PARENTS, LINES, named } from "../src/fit/names.ts";
import { fitSamples, MIN_SNR } from "../src/fit/window.ts";

const HOUR = 3_600_000;
const YEAR_HOURS = 8766;

describe("LINES", () => {
  it("lists each name once", () => {
    const names = LINES.map((c) => c.name);
    assert.equal(new Set(names).size, names.length);
    assert.equal(names.length, CANDIDATES.length + SHALLOW.length + REST.length);
  });

  it("names catalog constituents of the same speed and Doodson numbers", () => {
    for (const c of REST) {
      const entry = constituents[c.name];
      assert.equal(entry?.name, c.name, c.name);
      assert.ok(Math.abs(entry.speed - c.speed) < 1e-6, `${c.name}: ${entry.speed} vs ${c.speed}`);
      if (entry.coefficients) assert.deepEqual(c.doodson, entry.coefficients, c.name);
      assert.equal(c.comparison, undefined, c.name);
      for (const spelling of c.spellings ?? [])
        assert.ok(
          Math.abs(constituents[spelling]!.speed - c.speed) < 1e-6,
          `${spelling} of ${c.name}`,
        );
    }
  });

  it("holds every line of the catalog", () => {
    const held = new Set(LINES.flatMap((c) => [c.name, ...(c.spellings ?? [])]));
    const out = [...new Set(Object.values(constituents))]
      .filter((c) => c.speed > 0 && ![c.name, ...c.aliases].some((name) => held.has(name)))
      .map((c) => c.name)
      .sort();
    // Left out as other forms of a line the list has: M1's two parts, and two names on 2MK2's line.
    const forms = ["M1A", "M1B", "NLK2", "O2"];
    // The catalog's other names for a line that is a standard candidate or one of NOAA's compounds.
    const twins = [
      ["Mnum", "MSm"],
      ["MSo", "MSf"],
      ["SM", "MSf"],
      ["nuJ1", "sigma1"],
      ["RP1", "psi1"],
      ["KQ1", "ups1"],
      ["MA2*", "MB2"],
      ["2KM2S2", "M2(KS)2"],
      ["MQ3", "NO3"],
      ["2N4", "N4"],
      ["M2N6", "2NM6"],
      ["SKM6", "MSK6"],
      ["3MQ7", "2MNO7"],
      ["2(MN)K9", "2M2NK9"],
    ];
    assert.deepEqual(out, [...forms, ...twins.map(([name]) => name!)].sort());
    const speed = (name: string) => LINES.find((c) => c.name === name)!.speed;
    for (const [name, line] of twins)
      // The catalog rounds a compound's speed in its seventh decimal.
      assert.ok(Math.abs(constituents[name!]!.speed - speed(line!)) < 1e-5, `${name} on ${line}`);
  });
});

describe("named", () => {
  const names = (hours: number) => named(hours).candidates.map((c) => c.name);

  it("gives a record of five years 2MN2 and NKM2 for L2, 2MK2 beside 2N2, and M1 for NO1", () => {
    const long = names(5 * YEAR_HOURS);
    assert.equal(new Set(long).size, long.length);
    assert.ok(!long.includes("L2") && !long.includes("NO1"));
    assert.deepEqual(long.slice(long.indexOf("lambda2") + 1, long.indexOf("lambda2") + 3), [
      "2MN2",
      "NKM2",
    ]);
    assert.equal(long.filter((name) => name === "NKM2" || name === "2MK2").length, 2);
    assert.deepEqual(long.slice(long.indexOf("2N2"), long.indexOf("2N2") + 2), ["2N2", "2MK2"]);
    // M1 stands where NO1 did, ahead of the candidates compared with NO1.
    assert.equal(long[long.indexOf("BET1") + 1], "M1");
    assert.deepEqual(named(5 * YEAR_HOURS).inferred, []);
    assert.equal(named(5 * YEAR_HOURS).renamed.get("L2"), "2MN2");
  });

  it("gives a record of four years 2MN2 and 2MK2 alone, with L2 and 2N2 inferred", () => {
    const short = names(4 * YEAR_HOURS);
    assert.ok(!short.includes("L2") && !short.includes("2N2"));
    assert.equal(short[short.indexOf("lambda2") + 1], "2MN2");
    assert.equal(short[short.indexOf("eps2") + 1], "2MK2");
    // NKM2 stays where the catalog has it, behind 2MN2, which a short record can't separate it from.
    assert.ok(short.indexOf("NKM2") > short.indexOf("2MN2") + 1);
    assert.deepEqual(named(4 * YEAR_HOURS).inferred, ["L2", "2N2"]);
    assert.equal(named(4 * YEAR_HOURS).renamed.has("L2"), false);
  });

  it("fits a compound with L2 as a parent under the catalog's name without it", () => {
    for (const hours of [YEAR_HOURS, 19 * YEAR_HOURS]) {
      const list = names(hours);
      for (const [compound, other] of Object.entries(L2_PARENTS)) {
        assert.ok(!list.includes(compound), compound);
        assert.equal(list.filter((name) => name === other).length, 1, other);
        const speed = (name: string) => LINES.find((c) => c.name === name)!.speed;
        assert.ok(Math.abs(speed(compound) - speed(other)) < 1e-6, `${compound} and ${other}`);
      }
    }
  });

  it("names every compound with an L that shares its frequency with a line without one", () => {
    const twins = LINES.filter(
      (c) =>
        c.name !== "L2" &&
        c.name.includes("L") &&
        LINES.some((o) => !o.name.includes("L") && Math.abs(o.speed - c.speed) < 1e-6),
    ).map((c) => c.name);
    assert.deepEqual(twins.sort(), Object.keys(L2_PARENTS).sort());
  });
});

describe("inferred", () => {
  it("gives the equilibrium's own ratio where M2 and N2 respond alike", () => {
    const l2 = inferred("L2", { amplitude: 0.4543, phase: 30 }, { amplitude: 0.088, phase: 30 });
    assert.ok(Math.abs(l2.amplitude - 0.0126) < 1e-9 && Math.abs(l2.phase - 30) < 1e-9);
  });

  it("carries the response on in a straight line past M2 for L2 and past N2 for 2N2", () => {
    // A response of 1 at N2 and 2 at M2 is 3 at L2 and 0 at 2N2.
    const [m2, n2] = [
      { amplitude: 2 * 0.4543, phase: 0 },
      { amplitude: 0.088, phase: 0 },
    ];
    assert.ok(Math.abs(inferred("L2", m2, n2).amplitude - 3 * 0.0126) < 1e-9);
    assert.ok(inferred("2N2", m2, n2).amplitude < 1e-9);
  });
});

/** Hourly levels from `start` for `hours`, of the constants given, with a little seeded noise. */
function levels(
  constants: { name: string; amplitude: number; phase: number }[],
  hours: number,
  sigma = 0.005,
) {
  const start = Date.UTC(2015, 0, 1);
  const points = createTidePredictor(constants, {
    offset: false,
    nodeCorrections: "schureman",
  }).getTimelinePrediction({
    start: new Date(start),
    end: new Date(start + hours * HOUR),
    timeFidelity: 3600,
  });
  let s = 7;
  const uniform = () => ((s = (s * 1664525 + 1013904223) >>> 0), (s + 0.5) / 2 ** 32);
  return points.slice(0, hours).map((p, i) => ({
    time: start + i * HOUR,
    level:
      1 + p.level + sigma * Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform()),
  }));
}

describe("fitSamples under the naming rules", () => {
  const TIDE = [
    { name: "M2", amplitude: 1, phase: 30 },
    { name: "N2", amplitude: 0.2, phase: 10 },
    { name: "S2", amplitude: 0.3, phase: 60 },
    { name: "K1", amplitude: 0.2, phase: 100 },
    { name: "O1", amplitude: 0.15, phase: 80 },
    { name: "M4", amplitude: 0.05, phase: 200 },
  ];

  it("holds a short record's L2 and 2N2 at what its M2 and N2 imply", () => {
    const fit = fitSamples(levels(TIDE, 400 * 24));
    assert.deepEqual(fit.inferred, ["L2", "2N2"]);
    const constant = (name: string) => fit.constituents.find((c) => c.name === name)!;
    for (const name of ["L2", "2N2"] as const) {
      const want = inferred(name, constant("M2"), constant("N2"));
      assert.ok(Math.abs(constant(name).amplitude - want.amplitude) < 2e-4, name);
      assert.equal(constant(name).snr, undefined);
      assert.deepEqual(
        fit.verdicts.find((v) => v.name === name),
        { name, kept: true, reason: null, conflict: null, snr: null },
      );
    }
    for (const want of TIDE) {
      assert.ok(Math.abs(constant(want.name).amplitude - want.amplitude) < 0.005, want.name);
    }
    assert.deepEqual(
      fit.verdicts.find((v) => v.name === "NO1"),
      { name: "NO1", kept: false, reason: "named", conflict: "M1", snr: null },
    );
    // A line the record can't tell from Sa doesn't enter selection, where it would stand in for Sa.
    assert.deepEqual(
      fit.verdicts.find((v) => v.name === "SA_KV"),
      { name: "SA_KV", kept: false, reason: "rayleigh", conflict: "Sa", snr: null },
    );
    assert.deepEqual(
      fit.verdicts.map((v) => v.name),
      LINES.map((c) => c.name),
    );
    // Noise alone leaves no line of the catalog over the cut.
    assert.ok(fit.constituents.length < 20, `${fit.constituents.length} kept`);
  });

  it("infers nothing for a short record without N2, whose 2N2 can't be told from 2MK2", () => {
    const fit = fitSamples(
      levels(
        TIDE.filter((c) => c.name !== "N2"),
        400 * 24,
      ),
    );
    assert.deepEqual(fit.inferred, []);
    // L2 and 2MN2 are one line; 2N2 and 2MK2 are two this record can't separate.
    assert.deepEqual(
      fit.verdicts.find((v) => v.name === "L2"),
      { name: "L2", kept: false, reason: "named", conflict: "2MN2", snr: null },
    );
    assert.deepEqual(
      fit.verdicts.find((v) => v.name === "2N2"),
      { name: "2N2", kept: false, reason: "rayleigh", conflict: "2MK2", snr: null },
    );
  });

  it("drops under the cut a line the standard ratio of 2 keeps", () => {
    const weak = [...TIDE, { name: "MK3", amplitude: 0.0006, phase: 0 }];
    const samples = levels(weak, 400 * 24, 0.02);
    const list = CANDIDATES.filter((c) => [...TIDE.map((t) => t.name), "MK3"].includes(c.name));
    const loose = fitSamples(samples, { list, minSnr: 2 });
    const snr = loose.constituents.find((c) => c.name === "MK3")?.snr;
    assert.ok(snr !== undefined && snr >= 2 && snr < MIN_SNR, `MK3's ratio is ${snr}`);
    const strict = fitSamples(samples, { list });
    assert.equal(strict.verdicts.find((v) => v.name === "MK3")!.reason, "snr");
    // A list a caller gives is fitted as it is: nothing is inferred or renamed.
    assert.deepEqual(strict.inferred, []);
  });
});
