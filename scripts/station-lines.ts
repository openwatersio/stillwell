/**
 * Find the constituents one station is missing, peak by peak from the
 * residual of its fitted years (`src/fit/station-lines.ts`), and write the
 * tables and two figures of its residual's spectrum.
 *
 * Reads the selection lab's directory (`scripts/selection-lab.ts`), and for a
 * NOAA station the constants NOAA publishes for it.
 *
 * Usage: node scripts/station-lines.ts --lab dir --gauge coops/9455920 --name Anchorage
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { astro } from "@slackwater/engine";
import { spansOf } from "../src/fit/comparison.ts";
import { blockStamp, halfHour, Lab, stampOf } from "../src/fit/lab.ts";
import { barFor } from "../src/fit/residual-spectrum.ts";
import { decadesOf, figure, renderStation } from "../src/fit/station-lines-report.ts";
import { findLines, type Published } from "../src/fit/station-lines.ts";

interface LabGauge {
  id: string;
  name: string;
  final_year: number;
  years: [number, number];
  key: string;
}

const { values } = parseArgs({
  options: {
    lab: { type: "string" },
    gauge: { type: "string" },
    name: { type: "string" },
    // Cycles over the record a free line must be from every catalog line in the fit.
    clear: { type: "string", default: "1" },
  },
});
if (!values.lab || !values.gauge) throw new Error("--lab and --gauge are needed");
const lab = new Lab(values.lab);
const gauges = JSON.parse(await readFile(`${values.lab}/gauges.json`, "utf8")) as LabGauge[];
const gauge = gauges.find((g) => g.id === values.gauge);
if (!gauge) throw new Error(`${values.lab}/gauges.json has no ${values.gauge}`);
if (
  blockStamp(`${values.lab}/blocks-${lab.basis.digest.slice(0, 12)}`, gauge.id) !==
  stampOf(gauge.key, lab.basis)
)
  throw new Error(`${gauge.id}'s equations aren't of its series as the lab has it`);
const span = spansOf(gauge.years[0], gauge.final_year).find((s) => s.to - s.from === 38);
if (!span) throw new Error(`${gauge.id} has no 19 years with five after`);

/** NOAA's published constants for a CO-OPS station, in meters and degrees of Greenwich phase lag. */
async function noaa(station: string): Promise<Published[]> {
  const url = `https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/${station}/harcon.json?units=metric`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const body = (await response.json()) as {
    HarmonicConstituents: { name: string; amplitude: number; phase_GMT: number; speed: number }[];
  };
  return body.HarmonicConstituents.map((c) => ({
    name: c.name,
    speed: c.speed,
    amplitude: c.amplitude,
    phase: c.phase_GMT,
  }));
}

const [source, station] = gauge.id.split("/") as [string, string];
const agency = source === "coops" ? await noaa(station) : null;
// The bar is the same for every window of one length, and takes minutes to measure: it is kept.
const n = halfHour(span.to) - halfHour(span.from);
const barPath = `${values.lab}/bar-${n}.json`;
let bar: { family: number; seconds: number };
if (existsSync(barPath)) bar = JSON.parse(await readFile(barPath, "utf8"));
else {
  const began = performance.now();
  bar = { family: barFor(n).family, seconds: (performance.now() - began) / 1000 };
  await writeFile(barPath, JSON.stringify(bar));
}
// Degrees per hour of τ, s, h, p and N′, as the engine has them.
const a = astro(new Date("2026-01-01T00:00:00Z"));
const rates = [a["T+h-s"].speed, a.s.speed, a.h.speed, a.p.speed, -a.N.speed];
const started = performance.now();
const { result, drawings } = findLines(
  lab,
  gauge.id,
  span,
  agency,
  bar.family,
  rates,
  Number(values.clear),
);
result.seconds.bar = bar.seconds;
const total = (performance.now() - started) / 1000;
const title = values.name ?? gauge.name;
const slug =
  title.toLowerCase().replace(/[^a-z0-9]+/g, "-") +
  (Number(values.clear) === 1 ? "" : `-clear-${values.clear}`);
const dir = "docs/results/station-lines";
await mkdir(dir, { recursive: true });
const decades = decadesOf([drawings.standard, drawings.catalog, drawings.final]);
const years = `${result.fitted[0]} to ${result.fitted[1]}`;
await writeFile(
  `${dir}/${slug}-standard.svg`,
  figure(drawings.standard, `${title}: residual of the standard fit, ${years}`, decades),
);
await writeFile(
  `${dir}/${slug}-catalog.svg`,
  figure(
    drawings.catalog,
    `${title}: residual with every catalog line the peaks name, ${years}`,
    decades,
  ),
);
await writeFile(
  `${dir}/${slug}-final.svg`,
  figure(drawings.final, `${title}: residual of the final fit, ${years}`, decades),
);
const rounded = (_: string, value: unknown) =>
  typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value;
await writeFile(
  `docs/results/station-lines-${slug}.json`,
  JSON.stringify(
    { engine: lab.basis.engine, name: title, seconds_in_all: total, published: agency, ...result },
    rounded,
    1,
  ) + "\n",
);
await writeFile(
  `docs/results/station-lines-${slug}.md`,
  renderStation(result, title, [
    `station-lines/${slug}-standard.svg`,
    `station-lines/${slug}-catalog.svg`,
    `station-lines/${slug}-final.svg`,
  ]),
);
console.error(
  `${gauge.id}: ${result.passes.length} passes, ${result.set.length} lines, ${total.toFixed(0)} s; wrote docs/results/station-lines-${slug}.md`,
);
