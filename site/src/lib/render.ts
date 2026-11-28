// Build-time charts as static SVG.
import * as Plot from "@observablehq/plot";
import { JSDOM } from "jsdom";
import { flagChartOptions } from "./flags";

const { document } = new JSDOM("").window;

/** An Observable Plot chart rendered to markup at build time, as Plot's docs describe for Node. */
export function plot(options: Plot.PlotOptions): string {
  return Plot.plot({ ...options, document }).outerHTML;
}

/** Values per year stacked by flag, from years-list rows. */
export const flagChart = (years: Record<string, any>[], width = 720) =>
  plot(flagChartOptions(years, width));
