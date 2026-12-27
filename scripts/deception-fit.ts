// Experimental PUG1701 bin 33 comparison. Never a navigation product.
import { createCurrentPredictor, fit } from "./deception/engine.ts";
import { checkedMinute, inWindow } from "./deception-pass.ts";

const rad = Math.PI / 180,
  cmPerKnot = 185200 / 3600,
  minute = 60000;
export const split = checkedMinute("2017-05-25 17:59");
// NOAA NOS CO-OPS 0021 §2.1, 30-day list. This experiment fits all
// amplitudes and phases locally. L2 and S2 fall just short of one beat.
const monthTerms =
  "2Q1 O1 K1 OO1 2N2 M2 S2 2SM2 2MK3 MK3 M4 MS4 S4 M6 S6 M8 Q1 M1 J1 N2 L2 M3 MN4".split(" ");
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
type Vector = { t: number; e: number; n: number };
const difference = (a: Vector, b: Vector) => Math.hypot(a.e - b.e, a.n - b.n);
export function vector(t: number, cm: number, degrees: number): Vector {
  if (![t, cm, degrees].every(Number.isFinite) || cm < 0 || degrees < 0 || degrees > 360)
    throw Error("Invalid current");
  return {
    t,
    e: (cm / cmPerKnot) * Math.sin(degrees * rad),
    n: (cm / cmPerKnot) * Math.cos(degrees * rad),
  };
}

// Report 093 §§3.6 and 6.8. Use the published product's screening. Echo
// and correlation counts are diagnostics, not per-sample acceptance flags.
export function screen(rows: Record<string, unknown>[]) {
  const window = rows.filter((r) => inWindow(String(r.utc)));
  const samples = window.map((r) => {
    if (typeof r.speed_cm_s !== "number" || typeof r.direction_deg !== "number" || r.bin !== 33)
      throw Error("Incomplete bin 33 vector");
    return vector(checkedMinute(String(r.utc)), r.speed_cm_s, r.direction_deg);
  });
  const excluded: { utc: unknown; reason: string }[] = [];
  const selected = samples.filter((x, i) => {
    const a = samples[i - 1],
      b = samples[i + 1],
      row = window[i];
    let reason;
    if (!a || !b) reason = "averaging window at stability boundary";
    else if (x.t - a.t < 6 * minute || b.t - x.t < 6 * minute)
      reason = "adjacent to short interval";
    else if (
      ["echo", "corr"].some((k) =>
        [1, 2, 3, 4].some((j) => !(Number(row[k + j]) > 0 && Number(row[k + j]) <= 255)),
      )
    )
      reason = "missing or invalid beam count";
    // Conservative local spike screen, not a NOAA flag. Do not compare
    // across a gap or use the held-out block to select training rows.
    else if (
      x.t - a.t === 6 * minute &&
      b.t - x.t === 6 * minute &&
      a.t < split === b.t < split &&
      difference(a, x) > 100 / cmPerKnot &&
      difference(b, x) > 100 / cmPerKnot &&
      difference(a, b) < 50 / cmPerKnot
    )
      reason = "isolated vector jump";
    if (reason) excluded.push({ utc: row.utc, reason });
    return !reason;
  });
  return { excluded, selected };
}

export function solve(training: Vector[], strategy: "month" | "sidebands") {
  if (training.length < 28 * 24 * 9 || training.at(-1)!.t - training[0].t < 28 * 86400000)
    throw Error("Insufficient coverage");
  // First principal component, choosing the eastward (flood) half of the axis.
  const east = mean(training.map((v) => v.e)),
    north = mean(training.map((v) => v.n));
  let xy = 0,
    xxMinusYY = 0;
  for (const v of training) {
    const x = v.e - east,
      y = v.n - north;
    xy += x * y;
    xxMinusYY += x * x - y * y;
  }
  const axis = Math.PI / 2 - Math.atan2(2 * xy, xxMinusYY) / 2;
  const names = strategy === "sidebands" ? [...monthTerms, "2MN6", "2MS6"] : monthTerms;
  function component(angle: number) {
    const samples = training.map((v) => ({
      time: new Date(v.t),
      value: v.e * Math.sin(angle) + v.n * Math.cos(angle),
    }));
    const f = fit(samples, names, { nodeCorrections: "iho", nodal: "exact" });
    const unexpected = f.unseparable.some(
      ({ constituents }) =>
        constituents.length !== 2 || !constituents.includes("L2") || !constituents.includes("S2"),
    );
    if (unexpected || f.dropped.length) throw Error("Unresolved constituents");
    return f;
  }
  const major = component(axis),
    minor = component(axis + Math.PI / 2);
  const options = {
    azimuth: axis / rad,
    floodDirection: axis / rad,
    ebbDirection: axis / rad + 180,
    meanFlow: major.offset,
    minorMeanFlow: minor.offset,
    minorConstituents: minor.constituents,
  };
  const predictor = createCurrentPredictor(major.constituents, options);
  function predict(from: number, to: number) {
    return predictor
      .getTimelinePrediction({
        start: new Date(from),
        end: new Date(to),
        timeFidelity: from % (6 * minute) ? 60 : 360,
      })
      .filter((p) => +p.time < to)
      .map((p) =>
        vector(+p.time, p.magnitude! * cmPerKnot, p.direction ?? (p.magnitude === 0 ? 0 : NaN)),
      );
  }
  return {
    predict,
    constants: { ...options, constituents: major.constituents },
    rms: [major.rms, minor.rms],
    resolutionWarnings: [major.unseparable, minor.unseparable],
  };
}
