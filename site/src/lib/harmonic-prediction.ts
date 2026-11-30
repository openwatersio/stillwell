import { constituents as catalog, createTidePredictor } from "@slackwater/engine";
import type { HarmonicModel } from "./harmonic-fit.ts";

/** Keep catalog names: equal frequencies do not establish equal nodal corrections. */
export function harmonicPredictor(model: HarmonicModel) {
  for (const c of model.constituents) {
    const known = Object.hasOwn(catalog, c.name) ? catalog[c.name] : undefined;
    if (!known || Math.abs(known.speed - c.speed) > 1e-6)
      throw new Error(`Unsupported harmonic constituent: ${c.name}.`);
  }
  const predictor = createTidePredictor(model.constituents, {
    offset: model.offset,
    nodeCorrections: model.nodeCorrections,
  });
  return (time: Date) => {
    const level = predictor.getWaterLevelAtTime({ time }).level;
    if (!Number.isFinite(level)) throw new Error("The harmonic prediction is not finite.");
    return level;
  };
}

/** Ten-minute curve, capped at a year so a long archive view doesn't alias the tide or block the browser. */
export async function harmonicCurve(
  predict: (time: Date) => number,
  start: Date,
  until: Date,
  current: () => boolean,
): Promise<{ time: Date; level: number }[]> {
  if (+until - +start > 366 * 86400e3)
    throw new Error("Choose at most one year to display the harmonic curve.");
  const points = [];
  for (let t = +start; t < +until; t += 600e3) {
    if (points.length % 200 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!current()) return [];
    }
    const time = new Date(t);
    points.push({ time, level: predict(time) });
  }
  return points;
}
