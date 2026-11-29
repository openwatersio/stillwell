import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { residualCheck } from "../src/fit/residual-check.ts";

/** Seeded standard normal values, so every run reads the same noise. */
function noise(seed: number): () => number {
  let s = seed;
  const uniform = () => ((s = (s * 1664525 + 1013904223) >>> 0), (s + 0.5) / 2 ** 32);
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

/** Hourly residuals of `sigma` meters of noise and some lines, by UTC hour; `skip` leaves hours out. */
function residuals(
  hours: number,
  sigma: number,
  lines: { speed: number; amplitude: number }[],
  seed: number,
  skip: (hour: number) => boolean = () => false,
): Map<number, number> {
  const random = noise(seed);
  const out = new Map<number, number>();
  for (let t = 0; t < hours; t++) {
    const value =
      sigma * random() +
      lines.reduce((s, l) => s + l.amplitude * Math.cos((l.speed * t * Math.PI) / 180 + 1), 0);
    if (!skip(t)) out.set(480_000 + t, value);
  }
  return out;
}

describe("residualCheck", () => {
  const hours = 5 * 8766;

  it("finds no line in noise alone, and gives its RMS", () => {
    // Any bin of noise is over the bar in 5% of spectra: none of these ten seeds may show more than one.
    let found = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const check = residualCheck(residuals(hours, 0.05, [], seed));
      assert.ok(Math.abs(check.rms - 0.05) < 0.001);
      assert.ok(check.lines <= 1);
      found += check.lines;
    }
    assert.ok(found <= 2, `${found} lines in ten spectra of noise`);
  });

  it("finds a line that isn't on a bin, at its amplitude", () => {
    const check = residualCheck(residuals(hours, 0.05, [{ speed: 28.4321, amplitude: 0.02 }], 3));
    assert.equal(check.lines, 1);
    assert.ok(Math.abs(check.linesRms - 0.02 / Math.SQRT2) < 0.001, `${check.linesRms}`);
  });

  it("counts two lines apart, through a gap of a tenth of the record", () => {
    const lines = [
      { speed: 28.4321, amplitude: 0.02 },
      { speed: 57.9682, amplitude: 0.01 },
    ];
    const check = residualCheck(
      residuals(hours, 0.03, lines, 4, (t) => t > 0.4 * hours && t < 0.5 * hours),
    );
    assert.equal(check.lines, 2);
    const together = Math.sqrt((0.02 ** 2 + 0.01 ** 2) / 2);
    assert.ok(Math.abs(check.linesRms - together) < 0.002, `${check.linesRms}`);
  });

  it("doesn't count a line's leakage through regular gaps as lines of their own", () => {
    const check = residualCheck(
      residuals(hours, 0.01, [{ speed: 28.9841, amplitude: 0.05 }], 5, (t) => t % 700 < 60),
    );
    assert.equal(check.lines, 1);
  });

  it("gives no count for a residual of no hours or of too few to have a continuum", () => {
    assert.deepEqual(residualCheck(new Map()), { rms: NaN, lines: NaN, linesRms: NaN });
    // Not zero, which would read as a spectrum with nothing standing in it.
    const few = residualCheck(residuals(100, 0.05, [{ speed: 28.98, amplitude: 1 }], 1));
    assert.ok(few.rms > 0);
    assert.deepEqual([few.lines, few.linesRms], [NaN, NaN]);
  });

  it("reads no spectrum of a window that holds under half its hours", () => {
    // Two runs of 80 days, four years apart.
    const check = residualCheck(
      residuals(
        hours,
        0.05,
        [{ speed: 28.9841042, amplitude: 0.05 }],
        3,
        (t) => t >= 1920 && t < hours - 1920,
      ),
    );
    assert.ok(Math.abs(check.rms - 0.061) < 0.005);
    assert.ok(Number.isNaN(check.lines));
    assert.ok(Number.isNaN(check.linesRms));
  });
});
