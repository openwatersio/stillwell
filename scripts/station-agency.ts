/**
 * NOAA's published names for a station fitted in the selection lab over
 * NOAA's own years and over the latest 19-year window, each constant beside
 * NOAA's, and all three scored on the years after: test I of
 * docs/station-lines.md.
 *
 * Usage: node scripts/station-agency.ts --lab dir --gauge coops/9455920 --years 2012-2016
 */
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { CANDIDATES } from "../src/fit/candidates.ts";
import { constantIn, halfOf, Lab, type Model } from "../src/fit/lab.ts";
import { coefficientsOf, columnsOf, solve } from "../src/fit/normal.ts";
import { f, signed, table } from "../src/fit/rules-report.ts";
import { scoreYears, scorer, type YearScore } from "../src/fit/rules.ts";

const { values } = parseArgs({
  options: {
    lab: { type: "string" },
    gauge: { type: "string" },
    years: { type: "string" },
    out: { type: "string" },
  },
});
if (!values.lab || !values.gauge || !values.years || !values.out)
  throw new Error("--lab, --gauge, --years and --out are needed");
const lab = new Lab(values.lab);
const id = values.gauge;
const gauges = JSON.parse(await readFile(`${values.lab}/gauges.json`, "utf8")) as {
  id: string;
  final_year: number;
}[];
const final = gauges.find((g) => g.id === id)!.final_year;
const scored = final - 4;
const [from, to] = values.years.split("-").map(Number) as [number, number];
const url = `https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/${id.split("/")[1]}/harcon.json?units=metric`;
const body = (await (await fetch(url)).json()) as {
  HarmonicConstituents: { name: string; amplitude: number; phase_GMT: number; speed: number }[];
};
const { lines } = lab.basis;
const spellings = new Map(
  CANDIDATES.flatMap((c) => (c.spellings ?? []).map((s) => [s, c.name] as const)),
);
const published = body.HarmonicConstituents.map((p) => {
  const name = [p.name, spellings.get(p.name)].find((n) => n && lab.has(n));
  const line =
    name !== undefined
      ? lab.line(name)
      : lines.findIndex(
          (l) =>
            l.kind === "catalog" &&
            (l.name.toUpperCase() === p.name.toUpperCase() || Math.abs(l.speed - p.speed) < 2e-5),
        );
  if (line < 0) throw new Error(`the catalog has no ${p.name}`);
  return { ...p, line };
});
const list = [...new Set(published.map((p) => p.line))];
const years = scorer(lab.series(id));
const outside = (model: Model) => {
  const held = scoreYears(lab, id, years, model, scored).filter((s): s is YearScore => s !== null);
  const mean = (pick: (s: YearScore) => number) =>
    (1000 * held.reduce((sum, s) => sum + pick(s), 0)) / held.length;
  return [mean((s) => s.rms), mean((s) => s.species[0]!), mean((s) => s.species[1]!)];
};
const fitOver = (a: number, b: number) => {
  const solution = solve(lab.window(id, halfOf(a), halfOf(b + 1)), [
    0,
    ...list.flatMap((l) => columnsOf(l)),
  ]);
  return {
    model: { columns: solution.columns, beta: solution.beta } as Model,
    dropped: solution.dependent.length / 2,
  };
};
const theirs: Model = {
  columns: published.flatMap((p) => columnsOf(p.line)),
  beta: Float64Array.from(published.flatMap((p) => coefficientsOf(p.amplitude, p.phase_GMT))),
};
const own = fitOver(from, to);
const long = fitOver(scored - 19, scored - 1);
const rows = published.map((p) => {
  const mine = constantIn(own.model, p.line);
  const lag = ((mine.phase - p.phase_GMT + 540) % 360) - 180;
  return {
    name: p.name,
    ours: lines[p.line]!.name,
    noaa: 1000 * p.amplitude,
    amplitude: 1000 * mine.amplitude,
    phase: lag,
    // The vector between the two constants, mm.
    apart:
      1000 *
      Math.hypot(
        mine.amplitude * Math.cos((mine.phase * Math.PI) / 180) -
          p.amplitude * Math.cos((p.phase_GMT * Math.PI) / 180),
        mine.amplitude * Math.sin((mine.phase * Math.PI) / 180) -
          p.amplitude * Math.sin((p.phase_GMT * Math.PI) / 180),
      ),
  };
});
const off = rows.filter(
  (r) => r.noaa >= 5 && (Math.abs(r.phase) > 5 || Math.abs(r.amplitude / r.noaa - 1) > 0.05),
);
const scores = [
  ["NOAA's constants as published", outside(theirs)],
  [`NOAA's names fitted here over ${from} to ${to}`, outside(own.model)],
  [`NOAA's names fitted here over ${scored - 19} to ${scored - 1}`, outside(long.model)],
] as const;
const out = [
  `# NOAA's names fitted in the lab: \`${id}\``,
  "",
  `Written by \`scripts/station-agency.ts\`. NOAA publishes ${published.length} constituents, on ${list.length} lines of the catalog. Fits are plain least squares of those lines with no selection; ${own.dropped} lines were dependent over ${from} to ${to} and ${long.dropped} over the longer window. Errors are the RMS of the tidal-band residual on ${scored} to ${final}, in millimeters.`,
  "",
  table(
    ["Constants", "Years after", "Diurnal", "Semidiurnal"],
    scores.map(([label, s]) => [label, ...s.map((x) => f(x, 1))]),
  ),
  "",
  `Of NOAA's constants of 5 mm or more, ${off.length} differ from the fit over NOAA's own years by more than 5° or 5%:`,
  "",
  table(
    [
      "NOAA's name",
      "Catalog line",
      "NOAA's amplitude",
      "Fitted",
      "Phase, fitted less NOAA's (°)",
      "Apart (mm)",
    ],
    off
      .sort((a, b) => b.apart - a.apart)
      .map((r) => [
        r.name,
        r.ours,
        f(r.noaa, 1),
        f(r.amplitude, 1),
        signed(r.phase, 1),
        f(r.apart, 1),
      ]),
  ),
  "",
];
await writeFile(values.out, out.join("\n"));
console.error(`wrote ${values.out}`);
