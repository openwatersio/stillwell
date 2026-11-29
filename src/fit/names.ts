/**
 * The lines a fit starts from, and the names it gives the ones a record can't
 * tell apart.
 *
 * Several lines of the catalog share a frequency and differ in their nodal
 * correction, and a fit that gives such a line the wrong name predicts it
 * wrongly in other years. docs/fits.md says what each choice here rests on.
 */
import { CANDIDATES, SHALLOW, type Candidate } from "./candidates.ts";
import { REST } from "./catalog.ts";

/**
 * Every line a fit can hold, in the order selection takes them: the standard
 * candidates, NOAA's shallow-water compounds for Anchorage, then the rest of
 * the engine's catalog. A fit publishes a row for each.
 */
export const LINES: Candidate[] = [...CANDIDATES, ...SHALLOW, ...REST];

const BY_NAME = new Map(LINES.map((c) => [c.name, c]));
const line = (name: string): Candidate => {
  const found = BY_NAME.get(name);
  if (!found) throw new Error(`the fit's lines have no ${name}`);
  return found;
};

/**
 * Compounds the catalog builds with L2 as a parent, and the catalog's name for
 * the same frequency without it. L2's nodal correction carries a term in the
 * lunar perigee that these compounds don't show, so each is fitted under the
 * other name.
 */
export const L2_PARENTS: Record<string, string> = {
  MLN2S2: "3M2S2",
  "2ML2S2": "MnuS2",
  "2MLS4": "Mnu4",
  ML4: "3MN4",
  SL4: "2MSN4",
  "2NMLS6": "3MNS6",
  "2MLNS6": "4MS6",
  "3MLS6": "2Mnu6",
  "2ML6": "4MN6",
  MSL6: "3MSN6",
  "4MLS8": "3Mnu8",
  MNLK4: "3MK4",
  MKL6: "3MKN6",
  "4ML10": "6MN10",
  LP1: "chi1",
};

/** The lines a short record takes from M2 and N2, not from its own levels. */
export const INFERRED = ["L2", "2N2"] as const;
export type Inferred = (typeof INFERRED)[number];

/** The candidates of one fit, and what became of the lines that aren't among them. */
export interface Named {
  /** The candidates, in selection's order. */
  candidates: Candidate[];
  /** Lines fitted under another name: the line, and the name that took its place. */
  renamed: Map<string, string>;
  /** Lines held at what M2 and N2 imply. */
  inferred: readonly Inferred[];
}

/**
 * The candidates for a record that spans `hours`.
 *
 * - NO1's line is fitted as M1, whose correction is the line's own.
 * - L2's line is fitted as the compound 2MN2. A record that separates lines
 *   two turns of the lunar perigee apart (4.4 years) also takes NKM2, the line
 *   above it, and 2MK2 beside 2N2.
 * - A shorter record can't tell 2N2 from 2MK2, or the astronomical part of
 *   L2's line from the compound part. It holds L2 and 2N2 at what M2 and N2
 *   imply (`inferred`) and fits 2MN2 and 2MK2 to the rest.
 * - A compound with L2 as a parent is fitted under the catalog's name without
 *   it (`L2_PARENTS`).
 */
export function named(hours: number): Named {
  const long = (Math.abs(line("2N2").speed - line("2MK2").speed) * hours) / 360 >= 1;
  const renamed = new Map<string, string>([["NO1", "M1"], ...Object.entries(L2_PARENTS)]);
  if (long) renamed.set("L2", "2MN2");
  const names: string[] = [];
  for (const { name } of LINES) {
    if (name === "L2") names.push("2MN2", ...(long ? ["NKM2"] : []));
    else if (name === "2N2") names.push(...(long ? ["2N2", "2MK2"] : ["2MK2"]));
    else names.push(renamed.get(name) ?? name);
  }
  return {
    candidates: [...new Set(names)].map(line),
    renamed,
    inferred: long ? [] : INFERRED,
  };
}

interface Constant {
  amplitude: number;
  phase: number;
}

/**
 * The mean coefficients of the equilibrium tide for M2, N2, L2 and 2N2
 * (Schureman 1958, Manual of Harmonic Analysis and Prediction of Tides, SP 98,
 * Table 2), by which he infers L2 and 2N2 from M2 and N2 (¶232).
 */
const MEAN = { M2: 0.4543, N2: 0.088, L2: 0.0126, "2N2": 0.0117 } as const;

/**
 * The astronomical L2 or 2N2 a gauge's M2 and N2 imply: the response, each
 * line's size and lag over its equilibrium coefficient, taken as linear in
 * frequency across the lines, which are evenly spaced. It is Schureman's
 * inference with both neighbors used for the size as well as the lag.
 */
export function inferred(target: Inferred, m2: Constant, n2: Constant): Constant {
  const response = (c: Constant, mean: number): [number, number] => {
    const lag = (c.phase * Math.PI) / 180;
    return [(c.amplitude / mean) * Math.cos(lag), (c.amplitude / mean) * Math.sin(lag)];
  };
  const [a, b] = [response(m2, MEAN.M2), response(n2, MEAN.N2)];
  const [near, far] = target === "L2" ? [a, b] : [b, a];
  const [x, y] = [2 * near[0] - far[0], 2 * near[1] - far[1]];
  return {
    amplitude: Math.hypot(x, y) * MEAN[target],
    phase: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
  };
}
