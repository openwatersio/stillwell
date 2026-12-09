/**
 * Compares each station's `datums`, `chart_datum` and `frame` as the store
 * publishes them with what a publish builds now, into
 * docs/results/datums-from-fits.md, and each offset a station loses and each
 * chart datum that changes into docs/results/datums-from-fits.csv.
 *
 * It builds the stations as `publishStations` does (`builtStations`), from the
 * store's source lists, bounds, analysis, matches, measured links and fit
 * files, so a list's own fields, such as CO-OPS's `datums_period`, are read as
 * a publish reads them. It reads the store and writes nothing to it.
 *
 *   STILLWELL_STORE=https://stillwell.openwaters.io npm run datums-check
 */
import { writeFileSync } from "node:fs";
import { CHART_APART, TIDAL_DATUMS } from "../src/datums.ts";
import { APART, FROM_LAST_YEAR } from "../src/fit/datums.ts";
import { builtStations } from "../src/refresh.ts";
import type { StoredStation } from "../src/schema.ts";
import { sources } from "../src/sources/index.ts";
import { readPublishedEpochs, readStationList } from "../src/store/parquet.ts";
import { stationsPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

const published = await readStationList(stationsPath(STORE));
if (!published?.length) throw new Error(`${STORE} has no stations.parquet`);
const built = await builtStations(
  STORE,
  Object.values(sources).filter((s) => s.metadata.license.redistribution),
  // Every source the published file holds, as a publish expects them: one whose list can't be
  // read stops the comparison rather than leave its stations out of it.
  [...new Set(published.map((s) => s.source))],
  // A station whose new epochs aren't written yet keeps its published ones, as at a publish.
  (await readPublishedEpochs(stationsPath(STORE)))?.epochs,
);
if ("missing" in built)
  throw new Error(`${STORE} has no list for ${built.missing.join(", ") || "any source"}`);
const before = new Map(published.map((s) => [s.id, s]));
// A station listed since the last publish, or gone from its list, has nothing to compare.
const pairs = built.linked.flatMap((a) => (before.has(a.id) ? [[before.get(a.id)!, a]] : []));
const builtIds = new Set(built.linked.map((s) => s.id));
/** Stations in one and not the other, which the comparison leaves out. */
const only = {
  published: published.filter((s) => !builtIds.has(s.id)).map((s) => s.id),
  built: built.linked.filter((s) => !before.has(s.id)).map((s) => s.id),
};
const named = (ids: string[]) =>
  ids.length ? ` (${ids.slice(0, 10).join(", ")}${ids.length > 10 ? " and others" : ""})` : "";

const cm = (m: number) => (Number.isFinite(m) ? (m * 100).toFixed(1) : "");
const quantile = (sorted: number[], q: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]! : NaN;
const most = (values: number[]) => (values.length ? Math.max(...values) : NaN);
const count = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);
const table = (head: string[], rows: (string | number)[][]) => [
  `| ${head.join(" | ")} |`,
  `| ${head.map(() => "---").join(" | ")} |`,
  ...rows.map((r) => `| ${r.join(" | ")} |`),
];
const byCount = (map: Map<string, number>) =>
  [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

/** Where a station's set of tidal datums comes from: the source of its first tidal datum, as every one in a set shares it. */
const setOf = (s: StoredStation) => {
  const key = TIDAL_DATUMS.find((k) => k in s.datums);
  return key ? (s.datums_source?.[key] ?? "source") : "none";
};
/** A chart datum's offset: zero where it is the zero of the station's levels, which the published file leaves out of `datums`. */
const chartOffset = (s: StoredStation) =>
  !s.chart_datum ? undefined : s.chart_datum === s.datum ? 0 : s.datums[s.chart_datum];

/** By datum name: stations with an offset before, after, both, and how far it moved, in m. */
const names = new Map<string, { before: number; after: number; moved: number[] }>();
const sets = new Map<string, number>();
const charts = new Map<string, number>();
const frames = new Map<string, number>();
const lost = new Map<string, number>();
const csv = ["station,change,datum,before_m,after_m,chart_datum_before,chart_datum_after"];
const stations = { lost: new Set<string>(), chart: new Set<string>() };
for (const [b, a] of pairs) {
  for (const name of new Set([...Object.keys(b.datums), ...Object.keys(a.datums)])) {
    const tally = names.get(name) ?? { before: 0, after: 0, moved: [] };
    names.set(name, tally);
    const [had, has] = [b.datums[name], a.datums[name]];
    if (had !== undefined) tally.before++;
    if (has !== undefined) tally.after++;
    if (had !== undefined && has !== undefined) tally.moved.push(Math.abs(has - had));
    if (had !== undefined && has === undefined) {
      count(lost, `${b.source} | ${name} | ${b.datums_source?.[name] ?? ""}`);
      stations.lost.add(b.id);
      csv.push(`${b.id},lost,${name},${had},,${b.chart_datum ?? ""},${a.chart_datum ?? ""}`);
    }
  }
  count(sets, `${b.source} | ${setOf(b)} | ${setOf(a)}`);
  count(frames, `${b.source} | ${b.frame} | ${a.frame}`);
  if ((b.chart_datum ?? null) !== (a.chart_datum ?? null)) {
    count(charts, `${b.source} | ${b.chart_datum ?? "none"} | ${a.chart_datum ?? "none"}`);
    stations.chart.add(b.id);
    csv.push(
      `${b.id},chart datum,,${chartOffset(b) ?? ""},${chartOffset(a) ?? ""},${b.chart_datum ?? ""},${a.chart_datum ?? ""}`,
    );
  }
}
/** Reasons a fit gives no set that are listed by station: each is a record to look at. */
const LISTED = [
  "its mean level moved between the years its fit read and its observed datums",
  "its datums are out of order",
  APART,
];
for (const [id, fit] of built.fits)
  if (fit.unused && LISTED.includes(fit.unused)) csv.push(`${id},no set: ${fit.unused},,,,,`);
// A set, the station's fit's or a linked series', that stands apart from its agency's chart datum.
for (const id of built.datums.apart) csv.push(`${id},refused: ${CHART_APART},,,,,`);
// A linked series' set or tidal chart datum a station's own last year of levels stands apart from.
for (const id of built.datums.offLevels)
  csv.push(`${id},refused: a linked series' set or tidal chart datum as ${FROM_LAST_YEAR},,,,,`);
/** Further than this, in meters, a chart datum that keeps its name is listed by station. */
const FAR_M = 0.5;
/** Each station listed for it, with its mean sea level beside its chart datum, before and after. */
const far: (string | number)[][] = [];
for (const [b, a] of pairs) {
  if (!b.chart_datum || b.chart_datum !== a.chart_datum) continue;
  const [had, has] = [chartOffset(b)!, chartOffset(a)!];
  if (Math.abs(has - had) <= FAR_M) continue;
  csv.push(`${b.id},moved,${b.chart_datum},${had},${has},${b.chart_datum},${a.chart_datum}`);
  const [mean, now] = [b.datums.MSL, a.datums.MSL];
  far.push([
    b.id,
    b.chart_datum,
    `${b.datums_source?.[b.chart_datum] ?? ""} to ${a.datums_source?.[a.chart_datum] ?? ""}`,
    cm(has - had),
    mean !== undefined && now !== undefined ? cm(now - mean) : "",
    mean !== undefined ? cm(had - mean) : "",
    now !== undefined ? cm(has - now) : "",
  ]);
}
/** Stations that keep their chart datum's name, by how far its offset moved. */
const kept = pairs.flatMap(([b, a]) =>
  b.chart_datum && b.chart_datum === a.chart_datum
    ? [Math.abs(chartOffset(a)! - chartOffset(b)!)]
    : [],
);
kept.sort((x, y) => x - y);

/** Built stations whose set has a datum out of order: LAT above MLLW or MLW, or HAT below MHHW or MHW. */
const inverted = built.linked.filter((s) => {
  const d = s.datums;
  // An offset is the negative of a height, so the lower datum has the greater offset.
  const below = (low: string, high: string) =>
    d[low] !== undefined && d[high] !== undefined && d[low]! < d[high]!;
  return below("LAT", "MLLW") || below("LAT", "MLW") || below("MHHW", "HAT") || below("MHW", "HAT");
});
/** Built stations whose chart datum has no offset in `datums`, which no station should be. */
const unreachable = built.linked.filter(
  (s) => s.chart_datum && s.datums[s.chart_datum] === undefined,
);
/** Built stations with a chart datum as their agency publishes it, by source, and how far the store's own stands from it, in m. */
const official = new Map<string, { stations: number; apart: number[] }>();
for (const s of built.linked) {
  const offset = s.official_chart_datum_offset_m ?? null;
  if (offset === null) continue;
  const tally = official.get(s.source) ?? { stations: 0, apart: [] };
  official.set(s.source, tally);
  tally.stations++;
  const own = s.datums[s.chart_datum!]!;
  if (own !== offset) tally.apart.push(Math.abs(own - offset));
}
const officialStations = [...official.values()].reduce((n, t) => n + t.stations, 0);
const invertedList = inverted.length
  ? ": " +
    inverted
      .slice(0, 20)
      .map((s) => s.id)
      .join(", ") +
    (inverted.length > 20 ? " and others" : "")
  : "";
const constants = [...built.fits.values()].filter((f) => f.constants).length;
const split = (rows: [string, number][]) => rows.map(([key, n]) => [...key.split(" | "), n]);
const withSet = built.datums.fromFit;
const lines = [
  "# Station datums from the store's own fits",
  "",
  "Each station's `datums`, `chart_datum` and `frame` as `stations.parquet` holds them, beside what a publish builds from the store's source lists, fit files and measured links ([`withDatums`](../../src/datums.ts)). [`scripts/datums-check.ts`](../../scripts/datums-check.ts) writes this page from the store, and [datums-from-fits.csv](datums-from-fits.csv) beside it: a row for each offset a station has in the published file and not in the build (`lost`), a row for each station whose chart datum has another name or none (`chart datum`), with its offset under each name, a row for each chart datum that keeps its name and moves by more than 50 cm (`moved`), and a row for each station refused a linked series' set or tidal chart datum by its own last year of levels (`refused`), a row for each station whose fit gives no set because its mean level moved, its datums are out of order or they stand over half a meter from its source's own (`no set`), and a row for each station refused a set that stands over half a meter from its agency's chart datum (`refused`).",
  "",
  `Of ${pairs.length} stations in both the published file and the build (${published.length} published, ${built.linked.length} built; ${only.published.length} only published${named(only.published)}, ${only.built.length} only built${named(only.built)}), ${constants} have a fit with constants that read their epochs as they are now, and ${withSet} take their set of tidal datums from it; ${built.datums.computed} have an offset carried from a linked series. ${csv.filter((l) => l.includes(",lost,")).length} offsets at ${stations.lost.size} stations are in the published file and not in the build, and the chart datum of ${stations.chart.size} stations has another name or none. ${kept.length} stations keep their chart datum's name, and its offset moves by a median of ${cm(quantile(kept, 0.5))} cm, a 90th percentile of ${cm(quantile(kept, 0.9))} cm and at most ${cm(most(kept))} cm. In ${inverted.length} built sets a datum is out of order (LAT above MLLW or MLW, or HAT below MHHW or MHW)${invertedList}. ${unreachable.length} stations have a chart datum with no offset in \`datums\`. ${officialStations} stations have a chart datum as their agency publishes it (\`official_chart_datum_offset_m\`).`,
  "",
  "## Fits that give no set",
  "",
  "Stations whose fit has constants and gives them no set, by the reason.",
  "",
  ...table(["Reason", "Stations"], Object.entries(built.datums.unused)),
  "",
  `A linked series' set or its agency's tidal chart datum is not carried to ${built.datums.offLevels.length} stations, since ${FROM_LAST_YEAR}. The CSV lists them.`,
  "",
  "## Sets",
  "",
  "Where each station's set of tidal datums comes from, before and after, by source. `none` is a station with no tidal datum.",
  "",
  ...table(["Source", "Before", "After", "Stations"], split(byCount(sets))),
  "",
  "## Datums",
  "",
  "For each name: stations with an offset before, stations with one after, and for those with both the median, the 90th percentile and the most it moved, in cm.",
  "",
  ...table(
    ["Datum", "Before", "After", "Moved, median", "90th percentile", "Most"],
    [...names]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, t]) => {
        const moved = [...t.moved].sort((x, y) => x - y);
        return [
          `\`${name}\``,
          t.before,
          t.after,
          moved.length ? cm(quantile(moved, 0.5)) : "",
          moved.length ? cm(quantile(moved, 0.9)) : "",
          moved.length ? cm(most(moved)) : "",
        ];
      }),
  ),
  "",
  "## Offsets lost",
  "",
  "Offsets in the published file and not in the build, by source, datum and where the published one came from.",
  "",
  ...table(["Source", "Datum", "Published from", "Stations"], split(byCount(lost))),
  "",
  "## Chart datums",
  "",
  "Stations whose chart datum has another name or none, by source.",
  "",
  ...table(["Source", "Before", "After", "Stations"], split(byCount(charts))),
  "",
  "## Chart datums that moved",
  "",
  "Stations whose chart datum keeps its name and moves by more than 50 cm: where its offset came from before and after, how far it and the station's mean sea level moved, and how far the chart datum stands below mean sea level before and after, in cm. A chart datum that moves with the mean level stands on another zero, and one that moves against it was reduced to another range.",
  "",
  ...table(
    ["Station", "Chart datum", "From", "Moved", "MSL moved", "Below MSL before", "After"],
    far,
  ),
  "",
  "## Official chart datums",
  "",
  "Stations with a chart datum as their agency publishes it, by source: how many, at how many the store's own offset to the chart datum is another value, as where the station's set is its fit's, and for those the median, the 90th percentile and the most the two stand apart, in cm.",
  "",
  ...table(
    ["Source", "Stations", "Own differs", "Apart, median", "90th percentile", "Most"],
    [...official]
      .sort((a, b) => b[1].stations - a[1].stations || a[0].localeCompare(b[0]))
      .map(([source, t]) => {
        const apart = [...t.apart].sort((x, y) => x - y);
        return [
          source,
          t.stations,
          apart.length,
          apart.length ? cm(quantile(apart, 0.5)) : "",
          apart.length ? cm(quantile(apart, 0.9)) : "",
          apart.length ? cm(most(apart)) : "",
        ];
      }),
  ),
  "",
  "## Frames",
  "",
  ...table(["Source", "Before", "After", "Stations"], split(byCount(frames))),
  "",
];
writeFileSync("docs/results/datums-from-fits.md", lines.join("\n"));
writeFileSync("docs/results/datums-from-fits.csv", `${csv.join("\n")}\n`);
console.log(`wrote docs/results/datums-from-fits.md and .csv: ${csv.length - 1} rows`);
// A chart datum with no offset is a fault in the build, not a difference to read.
if (unreachable.length) {
  console.error(`${unreachable.length} stations have a chart datum with no offset in datums`);
  process.exitCode = 1;
}
