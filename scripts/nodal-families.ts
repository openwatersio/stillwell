/**
 * The comparison of nodal corrections in docs/fits.md (What was measured):
 * five gauges, each fitted on the 19 years before a held-out year under each
 * family the engine has, and scored on that year. The constituents are the
 * standard candidates (`CANDIDATES`) without Sa, Ssa and S1, and without any
 * other line t_tide defines its own way, so every family fits one list, with
 * robust weights and no selection. A line listed under two names is fitted
 * once. It prints each table as Markdown, and names the engine it ran with.
 *
 * Reads the store (`STILLWELL_STORE`) and writes nothing. It holds out the
 * year the station's stored fit does, or `--held-out`.
 *
 *   STILLWELL_STORE=https://stillwell.openwaters.io node scripts/nodal-families.ts
 */
import { parseArgs } from "node:util";
import {
  createTidePredictor,
  fit,
  foremanLines,
  type HarmonicConstituent,
} from "@slackwater/engine";

import { CANDIDATES } from "../src/fit/candidates.ts";
import { engineVersion } from "../src/fit/fit.ts";
import { rmsOf, tidalResiduals, varianceDifferenceSE } from "../src/fit/scores.ts";
import { emptyInputs, readSeries } from "../src/fit/series.ts";
import { readFits } from "../src/fit/store.ts";
import { listOf } from "../src/refresh.ts";
import { errata, sourceOf } from "../src/sources/index.ts";
import { STORE } from "../src/store/stores.ts";
import { readYears } from "../src/store/years.ts";
import type { Sample } from "../src/types.ts";

const GAUGES = {
  Kwajalein: "coops/1820000",
  Honolulu: "coops/1612340",
  Pensacola: "coops/8729840",
  Cuxhaven: "pegelonline/5990020",
  Kungsvik: "smhi/2130",
};
const FAMILIES = ["schureman", "iho", "foreman"] as const;
type Family = (typeof FAMILIES)[number];
const LABEL: Record<Family, string> = { schureman: "Schureman", iho: "IHO", foreman: "Foreman" };
const YEARS = 19;
const LEFT_OUT = new Set(["Sa", "Ssa", "S1", ...Object.keys(foremanLines)]);
/** The lines whose amplitudes are compared. */
const COMPARED = ["M2", "O1", "Q1", "J1", "M1", "2N2", "Mm", "Mf"];

const { values } = parseArgs({ options: { "held-out": { type: "string" } } });

interface Gauge {
  name: string;
  heldOut: number;
  constants: Record<Family, HarmonicConstituent[]>;
  scores: Record<Family, Map<number, number>>;
  /** RMS between the curves one family's constants give under it and under another, in meters. */
  under: (fitted: Family, predicted: Family) => number;
}

const lines = CANDIDATES.filter((c) => !LEFT_OUT.has(c.name));
// Two names for one line, as M1 and t_tide's NO1 are, would share its amplitude between them. The later name is kept.
const names = lines
  .filter((c, i) => !lines.slice(i + 1).some((other) => other.speed === c.speed))
  .map((c) => c.name);
const gauges: Gauge[] = [];
for (const [name, id] of Object.entries(GAUGES)) {
  const source = sourceOf(id.split("/")[0]!);
  const station = (await listOf(STORE, source)).find((s) => s.id === id);
  const years = await readYears(STORE, source.metadata.id);
  if (!station || !years) throw new Error(`${STORE} has no ${id}`);
  const heldOut = values["held-out"]
    ? Number(values["held-out"])
    : (await readFits(STORE, source.metadata.id)).get(id)?.held_out;
  if (!heldOut)
    throw new Error(`${id} has no held-out year: no stored fit, or --held-out isn't a year`);
  const read = (from: number, to: number) =>
    readSeries(station, { start: Date.UTC(from, 0, 1), end: Date.UTC(to, 0, 1) }, "final", {
      store: STORE,
      metadata: source.metadata,
      years,
      errata,
      now: new Date(),
      inputs: emptyInputs(),
    });
  const window = await read(heldOut - YEARS, heldOut);
  const observed = await read(heldOut, heldOut + 1);
  const YEAR_HOURS = 8766;
  if (window.length < (YEARS * YEAR_HOURS * 2) / 3 || observed.length < (YEAR_HOURS * 2) / 3)
    throw new Error(
      `${id} has ${window.length} hourly values in the ${YEARS} years before ${heldOut} and ${observed.length} in it, under two thirds of either's hours`,
    );
  const corrections = (family: Family) =>
    ({
      nodeCorrections: family,
      ...(family === "foreman" ? { latitude: station.lat } : {}),
    }) as const;
  const curve = (constants: HarmonicConstituent[], family: Family) => {
    const predictor = createTidePredictor(constants, { offset: false, ...corrections(family) });
    return observed.map((s) => predictor.getWaterLevelAtTime({ time: new Date(s.time) }).level);
  };
  const samples = window.map((s) => ({ time: new Date(s.time), value: s.level }));
  const constants = {} as Gauge["constants"];
  const scores = {} as Gauge["scores"];
  for (const family of FAMILIES) {
    constants[family] = fit(samples, names, {
      ...corrections(family),
      robust: true,
    }).constituents;
    const predicted = curve(constants[family], family);
    // The residual itself is filtered, so the filter needs no prediction of its own.
    const residual: Sample[] = observed.map((s, i) => ({ ...s, level: s.level - predicted[i]! }));
    scores[family] = tidalResiduals([], residual);
  }
  gauges.push({
    name,
    heldOut,
    constants,
    scores,
    under: (fitted, predicted) => {
      const [a, b] = [curve(constants[fitted], fitted), curve(constants[fitted], predicted)];
      return Math.sqrt(a.reduce((sum, x, i) => sum + (x - b[i]!) ** 2, 0) / a.length);
    },
  });
  console.error(`${id}: ${window.length} values before ${heldOut}, ${observed.length} in it`);
}

const row = (cells: string[]) => console.log(`| ${cells.join(" | ")} |`);
const head = (cells: string[]) => {
  console.log("");
  row(cells);
  row(cells.map(() => "---"));
};
const mm = (m: number, digits: number) => `${(m * 1000).toFixed(digits)} mm`;

console.log(
  `${engineVersion()}, held out: ${gauges.map((g) => `${g.name} ${g.heldOut}`).join(", ")}`,
);
head(["Gauge", ...FAMILIES.map((f) => LABEL[f])]);
for (const g of gauges) row([g.name, ...FAMILIES.map((f) => mm(rmsOf(g.scores[f]).rms, 2))]);

/** Which of two families leaves the smaller residual, where it is by more than twice its standard error. */
const better = (g: Gauge, a: Family, b: Family) => {
  const se = varianceDifferenceSE(g.scores[a], g.scores[b]);
  const difference = rmsOf(g.scores[a]).rms ** 2 - rmsOf(g.scores[b]).rms ** 2;
  if (se === null) return "can't be measured";
  if (Math.abs(difference) <= 2 * se) return "within noise";
  return `${LABEL[difference > 0 ? b : a]} better`;
};
head(["Gauge", "Schureman against IHO", "Schureman against Foreman"]);
for (const g of gauges)
  row([g.name, better(g, "schureman", "iho"), better(g, "schureman", "foreman")]);

head(["Fitted under", "Predicted under", ...gauges.map((g) => g.name)]);
for (const [a, b] of [
  ["schureman", "iho"],
  ["schureman", "foreman"],
  ["iho", "foreman"],
] as const)
  row([LABEL[a], LABEL[b], ...gauges.map((g) => mm(g.under(a, b), 1))]);

head(["Amplitude over Schureman's", ...gauges.map((g) => g.name)]);
for (const family of ["iho", "foreman"] as const)
  for (const line of COMPARED)
    row([
      `${LABEL[family]} ${line}`,
      ...gauges.map((g) => {
        const [x, y] = [g.constants[family], g.constants.schureman].map(
          (set) => set.find((c) => c.name === line)?.amplitude,
        );
        return x === undefined || !y ? "" : (x / y).toFixed(4);
      }),
    ]);
