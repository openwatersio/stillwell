// The chart of values per year by flag, drawn at build time on source pages and in the browser on station pages.
import * as Plot from "@observablehq/plot";

export const FLAGS = ["good", "interpolated", "preliminary", "suspect", "bad"];
const FLAG_COLORS = ["#4e79a7", "#76b7b2", "#bab0ac", "#f28e2b", "#e15759"];

/** Values per year stacked by flag, from years-list rows. */
export function flagChartOptions(years: Record<string, any>[], width = 720): Plot.PlotOptions {
  const data = years.flatMap((y) =>
    FLAGS.map((flag) => ({ year: y.year, flag, n: Number(y[flag] ?? 0) })),
  );
  return {
    width,
    height: 240,
    marginLeft: 60,
    x: { label: null, tickFormat: "d" },
    y: { label: "Values", grid: true },
    color: { legend: true, domain: FLAGS, range: FLAG_COLORS },
    marks: [
      Plot.rectY(data, { x1: "year", x2: (d) => d.year + 1, y: "n", fill: "flag", order: FLAGS }),
      Plot.ruleY([0]),
    ],
  };
}
