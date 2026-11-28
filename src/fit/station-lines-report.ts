/** The tables and figures of one station's search for its missing constituents. */
import { f, signed, table } from "./rules-report.ts";
import type { Drawing, Found, Scored, StationLines } from "./station-lines.ts";

const SURFACE = "#fcfcfb";
const INK = "#1a1a19";
const MUTED = "#6b6a63";
const GRID = "#e4e3dd";
const BLUE = "#2a78d6";

const SPECIES = [
  "long-period",
  "diurnal",
  "semidiurnal",
  "third-diurnal",
  "quarter-diurnal",
  "fifth-diurnal",
  "sixth-diurnal",
  "seventh-diurnal",
  "eighth-diurnal",
  "ninth-diurnal",
  "tenth-diurnal",
  "eleventh-diurnal",
  "twelfth-diurnal",
];

/** The decades of millimeters two drawings share, from the larger one's highest bin. */
export function decadesOf(drawings: readonly Drawing[]): [number, number] {
  let max = 0;
  for (const d of drawings)
    for (let k = Math.ceil((0.5 * d.n) / 24); k < d.amplitude.length - 1; k++)
      max = Math.max(max, d.amplitude[k]!);
  const hi = max > 0 ? Math.ceil(Math.log10(max * 1000)) : 0;
  return [hi - 4, hi];
}

/** A residual's spectrum as an SVG: every species, then three groups at full resolution, lines over the bar labeled. */
export function figure(drawing: Drawing, title: string, [lo, hi]: [number, number]): string {
  const width = 960;
  const left = 64;
  const right = 16;
  const panelHeight = 170;
  const gap = 46;
  const top = 44;
  const per = drawing.n / 24;
  const panels = [
    { title: "All species", from: 0.5, to: 12, full: false },
    { title: "Semidiurnal", from: 1.76, to: 2.1, full: true },
    { title: "Quarter-diurnal", from: 3.62, to: 4.1, full: true },
    { title: "Sixth-diurnal", from: 5.5, to: 6.1, full: true },
  ];
  const height = top + panels.length * (panelHeight + gap);
  const safe = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="12">`,
    `<title>${safe}</title>`,
    `<rect width="${width}" height="${height}" fill="${SURFACE}"/>`,
    `<text x="${left}" y="20" fill="${INK}" font-size="14" font-weight="600">${safe}</text>`,
    `<g transform="translate(${left + 560},16)"><rect width="14" height="3" y="-4" fill="${BLUE}"/><text x="20" fill="${INK}">Residual, amplitude per bin</text><rect x="190" width="14" height="2" y="-3.5" fill="${INK}"/><text x="210" fill="${INK}">Bar for a line</text></g>`,
  ];
  const barAmplitude = (k: number) => drawing.scale * Math.sqrt(drawing.bar * drawing.floor[k]!);
  const end = drawing.amplitude.length - 2;
  panels.forEach((panel, i) => {
    const y0 = top + i * (panelHeight + gap);
    const plot = width - left - right;
    const x = (cpd: number) => left + ((cpd - panel.from) / (panel.to - panel.from)) * plot;
    const y = (meters: number) => {
      const level = Math.log10(Math.max(meters * 1000, 10 ** lo));
      return y0 + panelHeight - ((Math.min(level, hi) - lo) / (hi - lo)) * panelHeight;
    };
    out.push(`<text x="${left}" y="${y0 - 6}" fill="${MUTED}">${panel.title}</text>`);
    for (let decade = lo; decade <= hi; decade++) {
      const yy = y(10 ** decade / 1000);
      out.push(
        `<line x1="${left}" x2="${width - right}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${GRID}"/>`,
        `<text x="${left - 6}" y="${(yy + 4).toFixed(1)}" fill="${MUTED}" text-anchor="end">${10 ** decade >= 1 ? 10 ** decade : (10 ** decade).toFixed(-decade)} mm</text>`,
      );
    }
    const step = panel.full ? 0.05 : 1;
    for (let tick = Math.ceil(panel.from / step) * step; tick <= panel.to + 1e-9; tick += step)
      out.push(
        `<text x="${x(tick).toFixed(1)}" y="${y0 + panelHeight + 15}" fill="${MUTED}" text-anchor="middle">${tick.toFixed(panel.full ? 2 : 0)}</text>`,
      );
    const from = Math.max(1, Math.round(panel.from * per));
    const to = Math.min(end, Math.round(panel.to * per));
    // The largest value in each pixel column: a 19-year spectrum has many bins to a pixel.
    const path = (values: (k: number) => number) => {
      const points: string[] = [];
      let column = -1;
      let best = 0;
      const flush = () => column >= 0 && points.push(`${column},${y(best).toFixed(1)}`);
      for (let k = from; k < to; k++) {
        const px = Math.round(x(k / per));
        if (px !== column) {
          flush();
          column = px;
          best = 0;
        }
        best = Math.max(best, values(k));
      }
      flush();
      return points.join(" ");
    };
    out.push(
      `<polyline fill="none" stroke="${BLUE}" stroke-width="1" stroke-linejoin="round" points="${path((k) => drawing.amplitude[k]!)}"/>`,
      `<polyline fill="none" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round" points="${path(barAmplitude)}"/>`,
    );
    // The largest lines over the bar, named; labels that would overlap give way to the larger line.
    const inside = drawing.peaks
      .filter((p) => p.cpd >= panel.from && p.cpd <= panel.to)
      .sort((a, b) => b.amplitude - a.amplitude);
    const placed: number[] = [];
    for (const p of inside) {
      if (placed.length >= (panel.full ? 8 : 10)) break;
      const px = x(p.cpd);
      if (placed.some((q) => Math.abs(q - px) < 46)) continue;
      placed.push(px);
      const anchor = px > width - right - 60 ? "end" : "start";
      out.push(
        `<circle cx="${px.toFixed(1)}" cy="${y(p.amplitude).toFixed(1)}" r="3.5" fill="none" stroke="${INK}" stroke-width="1.5"/>`,
        `<text x="${(px + (anchor === "end" ? -6 : 6)).toFixed(1)}" y="${(y(p.amplitude) - 5).toFixed(1)}" fill="${INK}" font-size="11" text-anchor="${anchor}">${p.label}</text>`,
      );
    }
    out.push(
      `<line x1="${left}" x2="${width - right}" y1="${y0 + panelHeight}" y2="${y0 + panelHeight}" stroke="${MUTED}"/>`,
    );
  });
  out.push(
    `<text x="${width - right}" y="${height - 8}" fill="${MUTED}" text-anchor="end">cycles per day</text>`,
    "</svg>",
  );
  return out.join("\n") + "\n";
}

const list = (names: readonly string[]) => (names.length ? names.join(", ") : "none");
const scoreCells = (s: Scored) => [
  `${s.lines}`,
  f(s.inside, 1),
  f(s.outside, 1),
  f(s.height, 1),
  f(s.time, 1),
];
const SCORE_HEAD = [
  "Lines",
  "Fitted years, RMS (mm)",
  "Years after, RMS (mm)",
  "High and low water height (mm)",
  "time (min)",
];

/** Peaks under this amplitude, mm, that the catalog doesn't name are counted and not listed: the JSON has each. */
const LISTED_MM = 5;

function peakTable(peaks: readonly Found[]): string {
  const shown = peaks.filter(
    (p) =>
      p.match === "added" ||
      p.match === "fitted" ||
      p.match === "tried" ||
      p.amplitude >= LISTED_MM,
  );
  const rest = peaks.length - shown.length;
  return (
    table(
      [
        "°/h",
        "Band",
        "mm",
        "Over the continuum",
        "Catalog",
        "Others at the frequency",
        "Nearest fitted line",
        "Offset (°/h)",
        "in nodal cycles",
      ],
      shown.map((p) => [
        p.speed.toFixed(4),
        SPECIES[p.species] ?? `${p.species}`,
        f(p.amplitude, 1),
        f(p.ratio, 0),
        p.match === "added"
          ? `**${p.name}**, added`
          : p.match === "fitted"
            ? `${p.name}, in the fit`
            : p.match === "tried"
              ? `${p.name}, dropped earlier`
              : p.match === "free"
                ? `none; fitted free at ${p.name}${p.built ? ` (${p.built} by its speed)` : ""}`
                : p.built
                  ? `none; ${p.built} by its speed`
                  : "none",
        p.others.join(", "),
        p.beside?.name ?? "",
        p.beside ? signed(p.beside.offset, 4) : "",
        p.beside ? signed(p.beside.nodes, 1) : "",
      ]),
    ) + (rest ? `\n\nAnd ${rest} lines under ${LISTED_MM} mm that the catalog doesn't name.` : "")
  );
}

export function renderStation(
  r: StationLines,
  name: string,
  figures: [string, string, string],
): string {
  const first = r.passes[0]!;
  const count = (peaks: readonly Found[], m: Found["match"]) =>
    `${peaks.filter((x) => x.match === m).length}`;
  const passRow = (
    label: string,
    stage: string,
    fit: Scored,
    peaks: readonly Found[],
    tail: string[],
  ) => [
    label,
    stage,
    ...scoreCells(fit),
    `${peaks.length}`,
    count(peaks, "added"),
    count(peaks, "free"),
    count(peaks, "fitted"),
    `${peaks.filter((x) => x.match === "none" || x.match === "tried").length}`,
    ...tail,
  ];
  const ended = r.passes.at(-1)!;
  const open = ended.added.length + ended.free > 0;
  const out: string[] = [
    `# Finding ${name}'s missing constituents: results`,
    "",
    `Written by \`scripts/station-lines.ts\` for \`${r.id}\`. Amplitudes and errors are in millimeters.`,
    "",
    "## The record and the standard fit",
    "",
    `- **Fitted years.** ${r.fitted[0]} to ${r.fitted[1]}: ${r.hours} hourly final values, ${f(100 * r.share, 1)}% of the hours.`,
    `- **Years after.** ${r.scored.join(", ")}, which no fit here reads.`,
    `- **Standard fit.** The store's 79 candidates and its selection: ${first.fit.lines} kept. Left out: ${r.standard.left.length ? r.standard.left.map((l) => `${l.name} (${l.reason})`).join(", ") : "none"}.`,
    `- **Errors.** RMS of the tidal-band residual, ${f(first.fit.inside, 1)} mm over the fitted years and ${f(first.fit.outside, 1)} mm over the years after.`,
    "",
    "## How a line is found",
    "",
    `- **Spectrum.** The fitted years' residual, less its slow part (a Godin filter), under a Hann taper, from 0.5 cycles a day up. One bin is ${r.bin.toFixed(5)}°/h.`,
    "- **Continuum.** The running median of the power over 0.04 cycles a day either side, over ln 2.",
    `- **Bar.** A line stands where its bin's power is ${f(r.bar, 1)} times the continuum or more and no less than its neighbors'. White noise put through the same taper and continuum has any bin that high in 5% of spectra. A bin within two of a stronger line, or one the stronger lines' leakage could fill, isn't counted.`,
    "- **Naming.** A line is given the catalog's name nearest its frequency within one bin, if the record separates that name from every line in the fit by a whole cycle. Of names at one frequency the order is the candidates, NOAA's 59 compounds, the catalog's other lines that aren't compounds, then compounds of the fewest waves; the name trials below test the others.",
    `- **Lines the catalog doesn't name.** Once no line can be named, each one left is fitted free: a line of constant amplitude, with no nodal correction, at the frequency the astronomical arguments τ, s, h, p and N′ give nearest it, if the record separates that frequency from every line in the fit${r.free_clear > 1 ? ` and it is ${r.free_clear} cycles over the record or more from every catalog line in it, which leaves a constituent's nodal sidelines to its correction` : ". Nineteen years separate lines one cycle of the node apart, so a constituent's nodal sidelines are lines of their own here"}.`,
    "- **The cut.** Every fit drops a line whose ratio is under 2, as the store's does.",
    "",
    `![The residual's spectrum after the standard fit](${figures[0]})`,
    "",
    "## Passes",
    "",
    "Each row is the fit before the pass's additions, and the lines of its residual by what the pass does with them.",
    "",
    table(
      [
        "Pass",
        "Stage",
        ...SCORE_HEAD,
        "Lines over the bar",
        "named and added",
        "fitted free",
        "on a fitted line",
        "left",
        "Dropped by the ratio",
      ],
      [
        ...r.passes.map((p, i) =>
          passRow(`${i + 1}`, p.stage, p.fit, p.peaks, [
            [...p.dropped, ...(p.free_dropped ? [`${p.free_dropped} free lines`] : [])].join(
              ", ",
            ) || "none",
          ]),
        ),
        ...(open ? [passRow("after", "", r.final, r.remaining, [""])] : []),
      ],
    ),
    "",
  ];
  r.passes.forEach((p, i) => {
    if (!p.peaks.length) return;
    out.push(`### Pass ${i + 1}: lines of the residual`, "", peakTable(p.peaks), "");
  });
  out.push(
    "## With every catalog line the peaks name",
    "",
    `![The residual's spectrum with every catalog line the peaks name](${figures[1]})`,
    "",
    table(
      ["Fit", ...SCORE_HEAD],
      [
        ["The standard fit", ...scoreCells(first.fit)],
        ["Catalog lines named from peaks", ...scoreCells(r.catalog_fit)],
        ["With the lines fitted free", ...scoreCells(r.final)],
      ],
    ),
    "",
    "## What still stands",
    "",
    `![The residual's spectrum after the final fit](${figures[2]})`,
    "",
    r.remaining.length
      ? `${r.remaining.length} lines stand over the bar in the final fit's residual${open ? ", after the last pass allowed" : ", none of which the record separates from a line in the fit"}.`
      : "No line stands over the bar in the final fit's residual.",
    "",
  );
  if (r.remaining.length) out.push(peakTable(r.remaining), "");
  out.push(
    "## Each added constituent",
    "",
    "Amplitude and ratio in the fit of catalog lines, and what the RMS on the years after gains by the line: that fit without it, less that fit. Negative means the fit predicts better without it.",
    "",
    table(
      ["Name", "°/h", "Pass", "Amplitude", "Phase (°)", "Ratio", "Gain on the years after"],
      r.added.map((a) => [
        a.name,
        a.speed.toFixed(4),
        `${a.pass}`,
        f(a.amplitude, 1),
        f(a.phase, 0),
        f(a.ratio, 0),
        signed(a.alone, 2),
      ]),
    ),
    "",
  );
  if (r.free.length) {
    out.push(
      "## Lines fitted free",
      "",
      `${r.free.length} lines in the final fit. Those of ${LISTED_MM} mm or more, with the multiples of τ, s, h, p and N′ at their frequency; the JSON has each.`,
      "",
      table(
        [
          "°/h",
          "τ s h p N′",
          "A sum at the frequency",
          "Pass",
          "Amplitude",
          "Ratio",
          "Nearest catalog line in the fit",
          "in nodal cycles",
        ],
        r.free
          .filter((x) => x.amplitude >= LISTED_MM)
          .map((x) => [
            x.speed.toFixed(4),
            x.doodson.join(" "),
            x.built ?? "",
            `${x.pass}`,
            f(x.amplitude, 1),
            f(x.ratio, 0),
            x.beside?.name ?? "",
            x.beside ? signed(x.beside.nodes, 1) : "",
          ]),
      ),
      "",
      "What the free lines do to the RMS on the years after: the final fit without those under an amplitude, less the final fit.",
      "",
      table(
        ["Without the free lines", "Lines", "Change on the years after"],
        r.free_effect.map((e) => [
          Number.isFinite(e.under) ? `under ${e.under} mm` : "all of them",
          `${e.lines}`,
          signed(e.outside, 2),
        ]),
      ),
      "",
    );
  }
  out.push(
    "## Names of one frequency",
    "",
    "Each line of the catalog fit that shares its frequency with another catalog name of another nodal correction, fitted under each name and under all of them. The residual sum of squares over the fitted years and the RMS on the years after are differences from that fit's.",
    "",
    table(
      ["°/h", "Name", "Amplitude", "Fitted years, RSS", "Years after, RMS", "Least residual"],
      r.names.flatMap((t) => [
        ...t.alone.map((a) => [
          t.speed.toFixed(4),
          a.name,
          f(a.amplitude, 1),
          `${signed(100 * a.rss, 3)}%`,
          signed(a.outside, 2),
          a.name === t.chosen ? "yes" : "",
        ]),
        ...(t.together
          ? [
              [
                t.speed.toFixed(4),
                `${t.names.join(" and ")} (condition ${f(t.together.condition, 0)})`,
                "",
                `${signed(100 * t.together.rss, 3)}%`,
                signed(t.together.outside, 2),
                "",
              ],
            ]
          : []),
      ]),
    ),
    "",
  );
  if (r.agency) {
    const a = r.agency;
    out.push(
      "## NOAA's constants",
      "",
      `NOAA publishes ${a.constants} constituents for the station, ${a.constants - a.unknown.length} of them under names the catalog has${a.unknown.length ? ` (not ${list(a.unknown)})` : ""}. A line of NOAA's and one of the fit's are counted as one where they share a frequency. The fit compared is that of catalog lines.`,
      "",
      `- **In both.** ${a.both.length}.`,
      `- **NOAA's that the fit lacks.** ${a.missed.length}.`,
      `- **The fit's that NOAA lacks.** ${a.extra.length}.`,
      "",
    );
    if (a.scored)
      out.push(
        table(
          ["Constants", ...SCORE_HEAD],
          [
            ["NOAA's, as published", ...scoreCells(a.scored)],
            ["The standard fit", ...scoreCells(first.fit)],
            ["Catalog lines named from peaks", ...scoreCells(r.catalog_fit)],
            ["With the lines fitted free", ...scoreCells(r.final)],
          ],
        ),
        "",
      );
    if (a.missed.length)
      out.push(
        table(
          ["NOAA's, not in the fit", "NOAA's amplitude", "Why"],
          a.missed.map((m) => [m.name, f(m.amplitude, 1), m.why]),
        ),
        "",
      );
    if (a.extra.length)
      out.push(
        table(
          ["In the fit, not NOAA's", "Fitted amplitude"],
          a.extra.map((m) => [m.name, f(m.amplitude, 1)]),
        ),
        "",
      );
  }
  out.push(
    "## Every catalog line in one pass",
    "",
    "The same years fitted once with every line of the catalog the record separates, under the naming rules of the [comparison](../fit-comparison.md), at two cuts of the ratio, beside the fit of catalog lines named from peaks.",
    "",
    table(
      ["Fit", ...SCORE_HEAD, "Lines the peak-by-peak fit lacks", "Lines it has that this lacks"],
      [
        ["Peak by peak, catalog lines", ...scoreCells(r.catalog_fit), "", ""],
        ...r.catalog.map((c) => [
          `Every catalog line, ratio ${f(c.cut, 1)}`,
          ...scoreCells(c.fit),
          `${c.only.length}`,
          `${c.lacks.length}`,
        ]),
      ],
    ),
    "",
    ...r.catalog.flatMap((c) => [
      `- **Ratio ${f(c.cut, 1)}.** Only in the one-pass fit: ${list(c.only)}. Only in the peak-by-peak fit: ${list(c.lacks)}.`,
    ]),
    "",
    "## Time",
    "",
    `On one core, with the station's normal equations for the catalog already accumulated: ${f(r.seconds.bar, 0)} s to set the bar on 300 series of white noise, which is the same for every station with a window of this length; ${f(r.seconds.catalog_passes, 0)} s for the catalog's passes; ${f(r.seconds.names, 0)} s for the name trials; ${f(r.seconds.alone, 0)} s for each added line's own effect; ${f(r.seconds.catalog, 0)} s for the two one-pass fits; ${f(r.seconds.free_passes, 0)} s for the passes that fit free lines, each of which accumulates the equations again with the new columns.`,
    "",
  );
  return out.join("\n");
}
