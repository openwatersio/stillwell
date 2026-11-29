/**
 * Short records, test H of docs/station-lines.md: at each gauge with a
 * 19-year window, the last 1, 2 and 5 years of it are fitted alone, choosing
 * lines from the short window itself and from the set the 19 years keep, cut
 * down to what the short window separates. Every fit is scored on the five
 * years after.
 *
 * Usage:
 *   node scripts/station-short.ts --lab dir --gauge id     run one gauge, kept in the lab directory
 *   node scripts/station-short.ts --lab dir --report       write docs/results/station-short.{json,md}
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { catalogList, named, type Span } from "../src/fit/comparison.ts";
import {
  constantIn,
  fitList,
  halfHour,
  halfOf,
  Lab,
  spanOf,
  type ListOptions,
  type Model,
} from "../src/fit/lab.ts";
import { f, signed, table } from "../src/fit/rules-report.ts";
import { baseLines, comparisons, scoreYears, scorer, type YearScore } from "../src/fit/rules.ts";

const FITTED = 19;
const AFTER = 5;
const SHARE = 2 / 3;
const LENGTHS = [1, 2, 5];
/** The store's cut of the ratio. */
const CUT = Number(process.env.STATION_CUT ?? 2);
const ARMS = ["79", "79, 0.9", "catalog", "catalog, 0.9", "long set", "long set, 0.9"] as const;
type Arm = (typeof ARMS)[number];

interface Short {
  years: number;
  arms: Record<Arm, { lines: number; outside: number }>;
}
interface GaugeShort {
  id: string;
  name: string;
  /** Lines the 19 years keep, and their error on the years after. */
  long: { lines: number; outside: number };
  windows: Short[];
}

const { values } = parseArgs({
  options: {
    lab: { type: "string" },
    gauge: { type: "string" },
    report: { type: "boolean", default: false },
  },
});
if (!values.lab) throw new Error("--lab is needed");
const dir = `${values.lab}/short${CUT === 2 ? "" : `-${CUT}`}`;
const lab = new Lab(values.lab);
const gauges = JSON.parse(await readFile(`${values.lab}/gauges.json`, "utf8")) as {
  id: string;
  name: string;
  final_year: number;
  years: [number, number];
}[];

async function put(path: string, body: string): Promise<void> {
  await writeFile(`${path}.${process.pid}.tmp`, body);
  await rename(`${path}.${process.pid}.tmp`, path);
}

if (values.gauge) {
  const gauge = gauges.find((g) => g.id === values.gauge);
  if (!gauge) throw new Error(`no ${values.gauge}`);
  const id = gauge.id;
  const series = lab.series(id);
  const scored = Math.min(gauge.years[1], gauge.final_year) - AFTER + 1;
  const years = scorer(series);
  const always = new Set([lab.line("Sa"), lab.line("Ssa")]);
  const comparison = comparisons(lab);
  const outside = (model: Model) => {
    const held = scoreYears(lab, id, years, model, scored).filter(
      (s): s is YearScore => s !== null,
    );
    return (1000 * held.reduce((sum, s) => sum + s.rms, 0)) / held.length;
  };
  const fitOver = (span: Span, candidates: number[], options: ListOptions) => {
    const [start, end] = [halfHour(span.from), halfHour(span.to)];
    const { hours, count } = spanOf(series, start, end);
    if (count < SHARE * (end - start)) return null;
    return fitList(
      lab.basis,
      lab.window(id, span.from, span.to),
      hours,
      candidates,
      (model) => lab.residual(id, model, start, end),
      { always, comparison, minRatio: CUT, ...options },
    );
  };
  const context = (span: Span) => {
    const standard = fitOver(span, baseLines(lab, "79"), {});
    if (!standard) return null;
    return {
      standard,
      built: named(
        {
          lab,
          id,
          span,
          m2: constantIn(standard.model, lab.line("M2")),
          n2: constantIn(standard.model, lab.line("N2")),
        },
        catalogList(lab),
      ),
    };
  };
  const longSpan = { from: halfOf(scored - FITTED), to: halfOf(scored), scored };
  const longContext =
    scored - FITTED >= Math.max(gauge.years[0], lab.basis.first) ? context(longSpan) : null;
  const long =
    longContext && fitOver(longSpan, longContext.built.candidates, longContext.built.options ?? {});
  if (!long) {
    console.error(`${id}: no 19-year window`);
    process.exit(0);
  }
  const windows: Short[] = [];
  for (const length of LENGTHS) {
    const span = { from: halfOf(scored - length), to: halfOf(scored), scored };
    const own = context(span);
    if (!own) continue;
    const fits: Record<Arm, ReturnType<typeof fitOver>> = {
      "79": own.standard,
      "79, 0.9": fitOver(span, baseLines(lab, "79"), { rayleigh: 0.9 }),
      catalog: fitOver(span, own.built.candidates, own.built.options ?? {}),
      "catalog, 0.9": fitOver(span, own.built.candidates, {
        ...(own.built.options ?? {}),
        rayleigh: 0.9,
      }),
      // The lines the long record keeps, in its order, tested for separation over the short window and not cut.
      "long set": fitOver(span, long.lines, { minRatio: 0 }),
      "long set, 0.9": fitOver(span, long.lines, { minRatio: 0, rayleigh: 0.9 }),
    };
    windows.push({
      years: length,
      arms: Object.fromEntries(
        ARMS.map((arm) => [
          arm,
          { lines: fits[arm]!.lines.length, outside: outside(fits[arm]!.model) },
        ]),
      ) as Short["arms"],
    });
  }
  await mkdir(dir, { recursive: true });
  const result: GaugeShort = {
    id,
    name: gauge.name,
    long: { lines: long.lines.length, outside: outside(long.model) },
    windows,
  };
  await put(`${dir}/${Lab.file(id)}.json`, JSON.stringify(result));
  console.error(
    `${id}: ${windows.map((w) => `${w.years} y ${w.arms["79"].outside.toFixed(1)}/${w.arms.catalog.outside.toFixed(1)}/${w.arms["long set"].outside.toFixed(1)}`).join("; ")}`,
  );
  process.exit(0);
}

if (!values.report) throw new Error("--gauge or --report is needed");
const results: GaugeShort[] = [];
for (const gauge of gauges) {
  const path = `${dir}/${Lab.file(gauge.id)}.json`;
  if (existsSync(path)) results.push(JSON.parse(await readFile(path, "utf8")) as GaugeShort);
}
const stat = (xs: readonly number[]) => {
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return {
    n: xs.length,
    mean: m,
    se: Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length),
  };
};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const out: string[] = [
  "# Short records: results",
  "",
  `Written by \`scripts/station-short.ts\`. ${results.length} gauges with a ${FITTED}-year window. The last 1, 2 and 5 years of the window are fitted alone and scored on the ${AFTER} years after it: RMS of the tidal-band residual, in millimeters. "Catalog" chooses from every catalog line under the naming rules, with a ratio of ${CUT}. "Long set" takes the lines the ${FITTED} years keep under the same rule and fits those the short window separates, with no cut. "0.9" asks for 0.9 of a cycle of separation and not a whole one. The ${FITTED}-year fit itself scores a mean ${f(stat(results.map((r) => r.long.outside)).mean, 1)} mm with a median ${median(results.map((r) => r.long.lines))} lines. The code has had no review.`,
  "",
];
const pairs: [Arm, Arm][] = [
  ["79, 0.9", "79"],
  ["catalog", "79"],
  ["catalog, 0.9", "79"],
  ["long set", "79"],
  ["long set, 0.9", "79"],
  ["long set", "catalog"],
  ["long set, 0.9", "catalog, 0.9"],
  ["catalog, 0.9", "79, 0.9"],
];
for (const length of LENGTHS) {
  const rows = results.flatMap((r) => {
    const w = r.windows.find((x) => x.years === length);
    return w ? [{ r, w }] : [];
  });
  out.push(
    `## ${length} ${length === 1 ? "year" : "years"}`,
    "",
    table(
      ["Arm", "Lines (median)", "Years after (mean)", "Less the 19-year fit"],
      ARMS.map((arm) => [
        arm,
        `${median(rows.map(({ w }) => w.arms[arm].lines))}`,
        f(stat(rows.map(({ w }) => w.arms[arm].outside)).mean, 1),
        signed(stat(rows.map(({ r, w }) => w.arms[arm].outside - r.long.outside)).mean, 1),
      ]),
    ),
    "",
    table(
      ["Difference", "Gauges", "Mean", "SE", "Better by 0.5", "Worse by 0.5"],
      pairs.map(([a, b]) => {
        const d = rows.map(({ w }) => w.arms[a].outside - w.arms[b].outside);
        const s = stat(d);
        return [
          `${a} less ${b}`,
          `${s.n}`,
          signed(s.mean),
          f(s.se),
          `${d.filter((x) => x <= -0.5).length}`,
          `${d.filter((x) => x >= 0.5).length}`,
        ];
      }),
    ),
    "",
  );
  for (const [arm, base] of [
    ["catalog", "79"],
    ["catalog, 0.9", "79"],
  ] as [Arm, Arm][]) {
    const worse = rows
      .map(({ r, w }) => ({ r, d: w.arms[arm].outside - w.arms[base].outside }))
      .filter((x) => x.d >= 0.5)
      .sort((a, b) => b.d - a.d);
    out.push(
      `Worse than the ${base} by half a millimeter or more under "${arm}": ${worse.length ? worse.map((x) => `${x.r.name} (\`${x.r.id}\`, ${signed(x.d, 1)})`).join(", ") : "none"}.`,
      "",
    );
  }
}
await mkdir("docs/results", { recursive: true });
const suffix = CUT === 2 ? "" : `-cut-${CUT}`;
await put(`docs/results/station-short${suffix}.md`, out.join("\n"));
await put(`docs/results/station-short${suffix}.json`, JSON.stringify(results, null, 1) + "\n");
console.error(`wrote docs/results/station-short${suffix}.md`);
