/**
 * The results page of the test of which values a fit reads
 * (docs/fit-sampling-test.md), from the results `scripts/fit-sampling.ts`
 * leaves in its cache: docs/results/fit-sampling.md, with the rule's verdict
 * worked out from the numbers on the page.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { LINES } from "../src/fit/names.ts";
import { METHOD } from "../src/fit/series.ts";

interface Constant {
  name: string;
  amplitude: number;
  phase: number;
  interval: number | null;
}
interface Score {
  constants: Constant[];
  dropped: string[];
  hourly_rms: number;
  full_rms: number;
  blocks: [number, number][];
  curve: { rms: number; max: number } | null;
  turns: {
    matched: number;
    unmatched: number;
    time_mean: number;
    time_rms: number;
    height_mean: number;
    height_rms: number;
  };
}
interface Entry {
  values: number;
  hours: number;
  kept: number;
  seconds: number;
  peak_mb: number;
  score: Score;
  corrected?: Score;
}
interface Result {
  id: string;
  years: number;
  engine: string;
  method: number;
  requested: string[];
  unfit: string[];
  held_out: number;
  step: number;
  phase: number;
  held_values: number;
  fast_rms: number | null;
  noaa: Constant[] | null;
  ways: Record<string, Entry>;
}

/** The ways as the page compares them: a filtered or averaged way by its corrected constants. */
const COLUMNS = [
  "hour",
  "nearest",
  "pugh",
  "pugh+c",
  "butter+c",
  "godin+c",
  "mean60+c",
  "pick30",
  "mean30+c",
  "native",
];
/** Ways that fit one value an hour, and those that filter before it. */
const HOURLY = ["hour", "nearest", "pugh", "pugh+c", "butter+c", "godin+c", "mean60+c"];
/** The rule's margins (docs/fit-sampling-test.md). */
const RULE = {
  mean_mm: 0.5,
  class_mm: 2,
  worse_mm: 1,
  class_share: 0.1,
  turn_min: 1,
  turn_mean_min: 0.5,
  turn_worse_min: 0.5,
  hours: 0.98,
  noaa_mm: 1,
  noaa_share: 0.25,
};

const SPEED = new Map(LINES.map((c) => [c.name, c.speed]));
const mm = (m: number, digits = 2) => (m * 1000).toFixed(digits);
const signed = (x: number, digits = 2) => `${x < 0 ? "−" : "+"}${Math.abs(x).toFixed(digits)}`;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const se = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length);
};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

function scoreOf(result: Result, column: string): { entry: Entry; score: Score } | null {
  const [way, corrected] = column.split("+");
  const entry = result.ways[way!];
  if (!entry) return null;
  // A way that filters nothing has no corrected set, and stands as it is under either name.
  const score = corrected
    ? (entry.corrected ?? (way === "native" ? entry.score : undefined))
    : entry.score;
  return score ? { entry, score } : null;
}

const vector = (a: Constant | undefined, b: Constant | undefined) => {
  const part = (c: Constant | undefined, f: (x: number) => number) =>
    c ? c.amplitude * f((c.phase * Math.PI) / 180) : 0;
  return Math.hypot(part(a, Math.cos) - part(b, Math.cos), part(a, Math.sin) - part(b, Math.sin));
};

/** Whether `x`'s residual variance differs from `y`'s by twice its standard error over 30-day blocks: −1 lower, 1 higher, 0 neither. */
function blockTest(x: Score, y: Score): number {
  const d: number[] = [];
  for (let b = 0; b < Math.min(x.blocks.length, y.blocks.length); b++) {
    const [xs, xn] = x.blocks[b]!;
    const [ys, yn] = y.blocks[b]!;
    // A block with under a week of values says little.
    if (xn && yn && xn === yn && xn >= (7 / 30) * Math.max(...x.blocks.map((v) => v[1])))
      d.push(xs / xn - ys / yn);
  }
  if (d.length < 2) return 0;
  const m = mean(d);
  return Math.abs(m) > 2 * se(d) ? Math.sign(m) : 0;
}

interface Comparison {
  n: number;
  /** Differences of full-rate RMS, in mm, and of turn-time RMS, in minutes, by gauge. */
  rms: number[];
  turns: number[];
}

function compare(results: Result[], x: string, y: string): Comparison {
  const out: Comparison = { n: 0, rms: [], turns: [] };
  for (const r of results) {
    const [a, b] = [scoreOf(r, x), scoreOf(r, y)];
    if (!a || !b) continue;
    out.n++;
    out.rms.push((a.score.full_rms - b.score.full_rms) * 1000);
    if (Number.isFinite(a.score.turns.time_rms) && Number.isFinite(b.score.turns.time_rms))
      out.turns.push(a.score.turns.time_rms - b.score.turns.time_rms);
  }
  return out;
}

/** Rule 2: whether `x` is better than `y`, and by which clause. */
function better(results: Result[], x: string, y: string): string | null {
  const c = compare(results, x, y);
  if (c.n < 2) return null;
  const test = (
    d: number[],
    meanMargin: number,
    classMargin: number,
    worse: number,
    unit: string,
  ) => {
    if (d.length < 2) return null;
    const m = mean(d);
    if (m <= -meanMargin && m <= -2 * se(d))
      return `lower by ${Math.abs(m).toFixed(2)} ${unit} as a mean (standard error ${se(d).toFixed(2)})`;
    const [gain, loss] = [
      d.filter((v) => v <= -classMargin).length,
      d.filter((v) => v >= worse).length,
    ];
    if (gain >= RULE.class_share * d.length && !loss)
      return `lower by ${classMargin} ${unit} or more at ${gain} of ${d.length} gauges and higher by ${worse} at none`;
    return null;
  };
  return (
    test(c.rms, RULE.mean_mm, RULE.class_mm, RULE.worse_mm, "mm of full-rate RMS") ??
    test(
      c.turns,
      RULE.turn_mean_min,
      RULE.turn_min,
      RULE.turn_worse_min,
      "minutes of turn-time RMS",
    )
  );
}

function section(
  results: Result[],
  years: number,
  gauges: Record<string, string>,
  names: Map<string, string>,
): string[] {
  const out: string[] = [];
  const p = (...lines: string[]) => out.push(...lines, "");
  const columns = COLUMNS.filter((c) => results.some((r) => scoreOf(r, c)));
  const base = "hour";

  p(
    `### Against \`${base}\``,
    `Each way's scores less \`${base}\`'s on the held-out year, over the gauges both were fitted at. "Lower" and "higher" count the gauges whose full-rate residual variance differs from \`${base}\`'s by twice its standard error over 30-day blocks.`,
  );
  out.push(
    "| Way | Gauges | Full-rate RMS, mm | Lower | Higher | Best and worst gauge, mm | Hourly RMS, mm | Turn time RMS, min | Turn height RMS, mm | Curve from `hour`, mm RMS |",
    "|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const column of columns.filter((c) => c !== base)) {
    const pairs = results.flatMap((r) => {
      const [a, b] = [scoreOf(r, column), scoreOf(r, base)];
      return a && b ? [{ a: a.score, b: b.score }] : [];
    });
    if (!pairs.length) continue;
    const d = pairs.map(({ a, b }) => (a.full_rms - b.full_rms) * 1000);
    const hourly = pairs.map(({ a, b }) => (a.hourly_rms - b.hourly_rms) * 1000);
    const timed = pairs.filter(
      ({ a, b }) => Number.isFinite(a.turns.time_rms) && Number.isFinite(b.turns.time_rms),
    );
    const time = timed.map(({ a, b }) => a.turns.time_rms - b.turns.time_rms);
    const height = timed.map(({ a, b }) => (a.turns.height_rms - b.turns.height_rms) * 1000);
    const tests = pairs.map(({ a, b }) => blockTest(a, b));
    const curve = pairs.flatMap(({ a }) => (a.curve ? [a.curve.rms * 1000] : []));
    const pm = (xs: number[]) =>
      xs.length > 1 ? `${signed(mean(xs))} ± ${se(xs).toFixed(2)}` : "";
    out.push(
      `| \`${column}\` | ${pairs.length} | ${pm(d)} | ${tests.filter((t) => t < 0).length} | ${tests.filter((t) => t > 0).length} | ${signed(Math.min(...d))}, ${signed(Math.max(...d))} | ${pm(hourly)} | ${pm(time)} | ${pm(height)} | ${curve.length ? median(curve).toFixed(2) : ""} |`,
    );
  }
  out.push("");

  p(
    "### What each way fits",
    "Medians over the gauges. Hours are the UTC hours of the window with a value fitted, as a share of `nearest`'s. A corrected way's dropped lines are those whose filter response is under 0.2.",
  );
  out.push(
    "| Way | Values fitted | Hours | Lines kept | Lines a correction drops | Seconds a fit | Peak memory, MB |",
    "|---|---|---|---|---|---|---|",
  );
  for (const way of [...new Set(columns.map((c) => c.split("+")[0]!))]) {
    const rows = results.flatMap((r) =>
      r.ways[way] && r.ways.nearest ? [{ e: r.ways[way]!, near: r.ways.nearest }] : [],
    );
    if (!rows.length) continue;
    const dropped = rows.flatMap(({ e }) => (e.corrected ? [e.corrected.dropped.length] : []));
    out.push(
      `| \`${way}\` | ${median(rows.map(({ e }) => e.values)).toLocaleString("en-US")} | ${(100 * median(rows.map(({ e, near }) => e.hours / near.hours))).toFixed(1)}% (least ${(100 * Math.min(...rows.map(({ e, near }) => e.hours / near.hours))).toFixed(1)}%) | ${median(rows.map(({ e }) => e.kept))} | ${dropped.length ? `${median(dropped)} (most ${Math.max(...dropped)})` : ""} | ${median(rows.map(({ e }) => e.seconds)).toFixed(0)} | ${median(rows.map(({ e }) => e.peak_mb))} |`,
    );
  }
  out.push("");
  p(
    "Memory is the process's peak when each fit ended, and the ways run in this order, so a way's figure is at least the largest before it.",
  );

  p(
    "### Each gauge",
    `Full-rate RMS of \`${base}\` on the held-out year, in mm, and each way's less it. "Fast" is the RMS of the held-out record above twelve cycles a day, once the tide is out.`,
  );
  out.push(
    `| Gauge | In the set for | Interval, min | Held out | Fast, mm | \`${base}\`, mm | ${columns
      .filter((c) => c !== base)
      .map((c) => `\`${c}\``)
      .join(" | ")} |`,
    `|---|---|---|---|---|---|${columns
      .slice(1)
      .map(() => "---")
      .join("|")}|`,
  );
  for (const r of results) {
    const b = scoreOf(r, base);
    out.push(
      `| \`${r.id}\` ${names.get(r.id) ?? ""} | ${gauges[r.id] ?? ""} | ${(r.step / 60000).toFixed(0)} | ${r.held_out} | ${r.fast_rms === null ? "" : mm(r.fast_rms, 1)} | ${b ? mm(b.score.full_rms, 1) : ""} | ${columns
        .filter((c) => c !== base)
        .map((c) => {
          const a = scoreOf(r, c);
          return a && b
            ? signed((a.score.full_rms - b.score.full_rms) * 1000)
            : a
              ? mm(a.score.full_rms, 1)
              : "";
        })
        .join(" | ")} |`,
    );
  }
  out.push("");

  // The fold.
  const fastLines = (r: Result, column: string) =>
    (scoreOf(r, column)?.score.constants ?? []).filter((c) => (SPEED.get(c.name) ?? 0) > 180);
  if (results.some((r) => scoreOf(r, "native"))) {
    const withFast = results.filter((r) => fastLines(r, "native").length);
    p(
      "### The fold",
      `\`native\` keeps a line above twelve cycles a day at ${withFast.length} of the ${results.filter((r) => scoreOf(r, "native")).length} gauges it was fitted at${withFast.length ? ":" : "."}`,
      ...withFast.map(
        (r) =>
          `- \`${r.id}\` ${names.get(r.id) ?? ""}: ${fastLines(r, "native")
            .map((c) => `${c.name} ${mm(c.amplitude, 1)} mm`)
            .join(", ")}`,
      ),
    );
    p(
      "How far each way's constants are from `native`'s, as the RMS over gauges of the vector difference summed in quadrature over the lines either keeps in each species, in mm:",
    );
    const species = [1, 2, 4, 6, 8, 10, 12];
    out.push(
      `| Way | ${species.map((s) => `Species ${s}`).join(" | ")} | All |`,
      `|---|${species.map(() => "---").join("|")}|---|`,
    );
    for (const column of columns.filter((c) => c !== "native")) {
      const cells = [...species, 0].map((s) => {
        const perGauge = results.flatMap((r) => {
          const [a, b] = [scoreOf(r, column), scoreOf(r, "native")];
          if (!a || !b) return [];
          const [x, y] = [a.score.constants, b.score.constants].map(
            (list) => new Map(list.map((c) => [c.name, c])),
          );
          let sum = 0;
          for (const name of new Set([...x!.keys(), ...y!.keys()])) {
            const speed = SPEED.get(name) ?? 0;
            // Long-period lines are outside every score here.
            if (speed < 12 || (s && Math.round(speed / 14.5) !== s)) continue;
            sum += vector(x!.get(name), y!.get(name)) ** 2;
          }
          return [sum];
        });
        return perGauge.length ? mm(Math.sqrt(mean(perGauge)), 2) : "";
      });
      out.push(`| \`${column}\` | ${cells.join(" | ")} |`);
    }
    out.push("");
  }

  // NOAA's constants.
  const coops = results.filter((r) => r.noaa);
  const distance = (r: Result, column: string) => {
    const s = scoreOf(r, column);
    if (!s) return null;
    const ours = new Map(s.score.constants.map((c) => [c.name, c]));
    const theirs = r.noaa!.filter((c) => (SPEED.get(c.name) ?? 0) > 2);
    return Math.sqrt(mean(theirs.map((c) => vector(ours.get(c.name), c) ** 2))) * 1000;
  };
  if (coops.length) {
    p(
      "### NOAA's constants",
      `At the ${coops.length} CO-OPS gauges, the RMS over NOAA's constituents faster than Mf of the vector difference between a way's constant and NOAA's, a line the way doesn't keep counting as zero. NOAA analyzed other years, so the differences hold the tide's change and the method's as well; what matters here is how they move between ways.`,
    );
    out.push(
      "| Way | Mean, mm | Less `hour`'s, mm | Gauges further from NOAA by 1 mm or more | Nearer by 1 mm or more |",
      "|---|---|---|---|---|",
    );
    for (const column of columns) {
      const d = coops.flatMap((r) => {
        const [a, b] = [distance(r, column), distance(r, base)];
        return a !== null && b !== null ? [{ a, b }] : [];
      });
      if (!d.length) continue;
      const diff = d.map(({ a, b }) => a - b);
      out.push(
        `| \`${column}\` | ${mean(d.map((x) => x.a)).toFixed(2)} | ${column === base ? "" : signed(mean(diff))} | ${diff.filter((x) => x >= RULE.noaa_mm).length} | ${diff.filter((x) => x <= -RULE.noaa_mm).length} |`,
      );
    }
    out.push("");
  }

  // The rule.
  p(`### The rule over ${years} years`);
  const tick = (list: string[]) => list.map((x) => `\`${x}\``).join(", ");
  const standing = new Set(columns.filter((c) => c !== "hour"));
  const verdicts: string[] = [
    "1. `hour` reads nothing from a record stamped off the hour, so it isn't chosen. Every other way reads such a record.",
  ];
  // Rule 3: a way that drops lines or reads under the share of `nearest`'s hours has to be better than `nearest`.
  const lines3: string[] = [];
  for (const column of columns.filter((c) => c !== "hour" && c !== "nearest")) {
    const rows = results.flatMap((r) =>
      scoreOf(r, column) && r.ways.nearest
        ? [{ e: scoreOf(r, column)!, near: r.ways.nearest }]
        : [],
    );
    if (!rows.length) continue;
    const least = Math.min(...rows.map(({ e, near }) => e.entry.hours / near.hours));
    const drops = Math.max(...rows.map(({ e }) => e.score.dropped.length));
    if (least >= RULE.hours && !drops) continue;
    const why = [
      least < RULE.hours
        ? `reads ${(100 * least).toFixed(1)}% of \`nearest\`'s hours at one gauge`
        : "",
      drops ? `drops up to ${drops} lines` : "",
    ]
      .filter(Boolean)
      .join(" and ");
    const won = better(results, column, "nearest");
    lines3.push(
      `\`${column}\` ${why}, and is ${won ? `better than \`nearest\`: ${won}` : "not better than `nearest` by rule 2"}.`,
    );
    if (!won) standing.delete(column);
  }
  const unbeaten = (list: string[]) =>
    list.filter((x) => !list.some((y) => y !== x && better(results, y, x)));
  const hourly = HOURLY.filter((c) => standing.has(c));
  const wins = hourly.flatMap((x) => {
    const over = hourly.filter((y) => y !== x && better(results, x, y));
    return over.length ? [`\`${x}\` is better than ${tick(over)}`] : [];
  });
  verdicts.push(
    `2. Among the hourly ways left by rule 3, ${wins.join("; ") || "none is better than another"}. The rule gives turn times one margin, 1 minute of RMS at a tenth of the gauges; the mean and the "higher at none" margins are taken here as half a minute.`,
    `3. ${lines3.join(" ") || "No way drops a line or reads under 98% of `nearest`'s hours."}`,
  );
  // Rule 6: a way further from NOAA's constants at a quarter of the CO-OPS gauges isn't chosen.
  const lines6: string[] = [];
  for (const column of [...standing]) {
    const diff = coops.flatMap((r) => {
      const [a, b] = [distance(r, column), distance(r, base)];
      return a !== null && b !== null ? [a - b] : [];
    });
    const further = diff.filter((x) => x >= RULE.noaa_mm).length;
    if (diff.length && further >= RULE.noaa_share * diff.length) {
      lines6.push(
        `\`${column}\` is further from NOAA's constants by 1 mm or more at ${further} of ${diff.length} gauges, so it isn't chosen.`,
      );
      standing.delete(column);
    }
  }
  // Rule 4: a way of more than one value an hour has to be better than the best hourly ways.
  const bestHourly = unbeaten(hourly.filter((c) => standing.has(c)));
  const lines4: string[] = [];
  for (const column of columns.filter((c) => standing.has(c) && !HOURLY.includes(c))) {
    const over = bestHourly.map((h) => better(results, column, h));
    const won = over.every(Boolean);
    lines4.push(
      `\`${column}\` is ${won ? `better than ${tick(bestHourly)}: ${over[0]}` : `not better than ${bestHourly.length > 1 ? "each of " : ""}${tick(bestHourly)}`}.`,
    );
    if (!won) standing.delete(column);
  }
  verdicts.push(`4. ${lines4.join(" ") || "No way of more than one value an hour is left."}`);
  const compared = coops.filter((r) => distance(r, base) !== null).length;
  const left = unbeaten([...standing]);
  // Rule 5: of those left, the one that changes the fewest stored fits, then the cheapest.
  const cost = (column: string) =>
    median(results.flatMap((r) => (scoreOf(r, column) ? [scoreOf(r, column)!.entry.seconds] : [])));
  const chosen = left.includes("nearest")
    ? "nearest"
    : [...left].sort((a, b) => cost(a) - cost(b))[0];
  verdicts.push(
    `5. Left, with none better than another: ${tick(left)}. ${chosen === "nearest" ? "`nearest` changes the fewest stored fits, since it reads the value on the hour wherever a record has one, so it is the way chosen." : chosen ? `\`nearest\` isn't among them, and \`${chosen}\` costs the least.` : "No way is left."}`,
    `6. ${lines6.join(" ") || `No way left is further from NOAA's constants than \`hour\` by 1 mm or more at a quarter of the ${compared} CO-OPS gauges compared.`}${
      coops.length < results.filter((r) => r.id.startsWith("coops/")).length
        ? ` NOAA publishes no constants for ${results
            .filter((r) => r.id.startsWith("coops/") && !r.noaa)
            .map((r) => `\`${r.id}\``)
            .join(", ")}.`
        : ""
    }`,
  );
  p(...verdicts);
  return out;
}

export function report(cache: string, gauges: Record<string, string>): void {
  const dir = `${cache}/results`;
  const all = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as Result)
    .filter((r) => r.id in gauges);
  const order = Object.keys(gauges);
  all.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const metas = JSON.parse(readFileSync(`${cache}/gauges.json`, "utf8")) as {
    id: string;
    name: string;
    held_out: number;
    first: number;
  }[];
  const names = new Map(metas.map((m) => [m.id, m.name]));
  const engines = new Set(all.map((r) => `${r.engine}, method ${r.method}`));
  const stale = all.filter((r) => r.method !== METHOD || !r.requested);
  if (stale.length)
    throw new Error(`${stale.length} results are of another method than ${METHOD}; fit them again`);
  for (const years of new Set(all.map((r) => r.years))) {
    const asked = new Set(all.filter((r) => r.years === years).map((r) => r.requested.join(",")));
    if (asked.size !== 1)
      throw new Error(
        `the ${years}-year results are of different ways: ${[...asked].join(" and ")}`,
      );
    // Every gauge the cache holds that many years of, so no verdict is of some of them.
    const fitted = new Set(all.filter((r) => r.years === years).map((r) => r.id));
    const lacking = metas.filter(
      (m) => m.id in gauges && m.held_out - m.first >= years && !fitted.has(m.id),
    );
    if (lacking.length)
      throw new Error(
        `no ${years}-year result for ${lacking.map((m) => m.id).join(", ")}; fit them first`,
      );
  }
  if (engines.size !== 1)
    throw new Error(`the cache holds results of ${[...engines].join(" and ")}`);
  const skipped: string[] = existsSync(`${cache}/skipped.json`)
    ? JSON.parse(readFileSync(`${cache}/skipped.json`, "utf8"))
    : [];
  const lags = existsSync(`${cache}/stamp-lag.md`)
    ? readFileSync(`${cache}/stamp-lag.md`, "utf8").trim()
    : null;

  const lines: string[] = [
    "# Which values a fit reads",
    "",
    `The results of [the test of which values a fit reads](../fit-sampling-test.md), which names the ways, the scores and the rule. [\`scripts/fit-sampling.ts\`](../../scripts/fit-sampling.ts) writes this page from fits by the store's own fit code (${[...engines][0]}) of final values read from the store. A filtered or averaged way is shown by its corrected constants (\`+c\`), and \`pugh\` also as agencies run it, uncorrected.`,
    "",
  ];
  for (const years of [...new Set(all.map((r) => r.years))].sort((a, b) => a - b)) {
    const results = all.filter((r) => r.years === years);
    lines.push(
      `## ${years} years before the held-out year`,
      "",
      `${results.length} gauges.${
        results.some((r) => r.unfit.length)
          ? ` Too short a window for a way: ${results
              .filter((r) => r.unfit.length)
              .map((r) => `\`${r.id}\` (${r.unfit.join(", ")})`)
              .join("; ")}.`
          : ""
      }`,
      "",
      ...section(results, years, gauges, names),
    );
  }
  if (skipped.length)
    lines.push(
      "## Gauges left out",
      "",
      "Chosen for the set and without the record the test needs:",
      "",
      ...skipped.map((s) => `- \`${s.replace(": ", "`: ")}`),
      "",
    );
  if (lags)
    lines.push(
      "## Where a stamp sits",
      "",
      "A fit reads a value as the level at its stamp. [`scripts/stamp-lag.ts`](../../scripts/stamp-lag.ts) measures, month by month, the lag at which one record best matches another of the same water. A positive lag means the first record's stamps run late. Each source's README says what its rows show.",
      "",
      lags,
      "",
    );
  lines.push(
    "## What values on the hour leave out",
    "",
    "[Where values sit against the hour](stamp-count.md) counts, for every year file in the store, the hours with a value, those with one on the hour, and the stations with none on the hour in any year.",
    "",
  );
  writeFileSync("docs/results/fit-sampling.md", `${lines.join("\n")}\n`);
  console.log("wrote docs/results/fit-sampling.md");
}
