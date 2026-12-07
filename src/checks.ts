/**
 * `checks.parquet`: what publish found wrong with links and datums, from the
 * reports of `linkGauges` (`src/same-as.ts`) and `withDatums`
 * (`src/datums.ts`), the gaps `fitDatumGaps` finds between a station's
 * datums and its own fit's (`src/fit/datum-checks.ts`) and the sources whose
 * fits couldn't be read for that comparison and for testing fixed chart
 * datums against a fit's LAT, one row per finding,
 * so readers and later rules can query them. `FILES.checks` in
 * `src/store/files.ts` defines the columns.
 */
import { CHART_ABOVE_M, type DatumReport } from "./datums.ts";
import type { FitDatumGap } from "./fit/datum-checks.ts";
import { DIFFERS_FROM_FIT_M, FIT_DATUMS, toTenthMm } from "./fit/datum-rule.ts";
import { ID_KM, type How, type LinkReport } from "./same-as.ts";

/**
 * What publish found comparing stations' datums with their fits: the gaps,
 * and each source whose fit files couldn't be read, with its tidal stations,
 * sorted, which weren't compared.
 */
export interface FitReport {
  gaps: readonly FitDatumGap[];
  unread: readonly { source: string; stations: string[] }[];
}

export const FINDINGS = [
  "link_dropped",
  "link_skipped",
  "group_wide",
  "levels_differ",
  "levels_shifted",
  "datum_join_far",
  "datums_differ",
  "chart_datum_above_lat",
  "datum_differs_from_fit",
  "fits_unread",
] as const;

export type Finding = (typeof FINDINGS)[number];

/** One row of `checks.parquet`. */
export interface CheckRow {
  finding: Finding;
  station: string;
  other: string | null;
  stations: string[] | null;
  how: How | "group" | null;
  months: number | null;
  hours: number | null;
  rms_m: number | null;
  lag_h: number | null;
  lag_rms_m: number | null;
  km: number | null;
  record: string | null;
  datum: string | null;
  offset_m: number | null;
  record_offset_m: number | null;
  above_m: number | null;
  fit_offset_m: number | null;
  offset_source: string | null;
  detail: string;
}

const EMPTY = {
  other: null,
  stations: null,
  how: null,
  months: null,
  hours: null,
  rms_m: null,
  lag_h: null,
  lag_rms_m: null,
  km: null,
  record: null,
  datum: null,
  offset_m: null,
  record_offset_m: null,
  above_m: null,
  fit_offset_m: null,
  offset_source: null,
} as const;

/** A distance, or null for NaN, which a station or record without a position gives. */
const distance = (km: number | undefined): number | null =>
  km !== undefined && Number.isFinite(km) ? km : null;

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;

/** Where a station's offset came from, as `datums_source` in `stations.parquet` names it, in a sentence. */
const ORIGIN: Record<string, string> = {
  source: "its source",
  "slackwater-database": "slackwater-database",
  computed: "a linked series",
};

const sourceOf = (id: string) => id.slice(0, id.indexOf("/"));

/**
 * What publish prints, and puts in the step summary, of the fixed chart
 * surfaces it didn't name (`chart_datum_above_lat`), since a station that
 * loses a name it had shows nowhere else: a count, then each row's detail.
 */
export function describeRefusals(rows: readonly CheckRow[]): string[] {
  const refused = rows.filter((r) => r.finding === "chart_datum_above_lat");
  return [
    `${refused.length} fixed chart datums stand more than ${CHART_ABOVE_M} m above the LAT of their station's own fit, and aren't named its chart datum (\`chart_datum_above_lat\` in checks.parquet)${refused.length ? ":" : "."}`,
    ...refused.map((r) => `  ${r.detail}`),
  ];
}

/** `describeRefusals` as Markdown for the step summary, which publish writes whatever else it has. */
export function refusalSummary(rows: readonly CheckRow[]): string {
  const [count, ...lines] = describeRefusals(rows);
  return [count!, ...(lines.length ? ["```", ...lines, "```"] : []), "", ""].join("\n");
}

/**
 * The rows of `checks.parquet` for a store holding the sources in `held`. A
 * finding that names a station of any other source, such as a link from a
 * public station to a restricted one, is left out, so no store's file names
 * another store's stations; so is one that names a station `withheld` finds,
 * whose ID the store keeps out of every file it publishes. Returns how many
 * rows each rule left out.
 */
export function checkRows(
  links: LinkReport,
  datums: DatumReport,
  held: Set<string>,
  withheld: (id: string) => boolean = () => false,
  fits: FitReport = { gaps: [], unread: [] },
): { rows: CheckRow[]; otherSource: number; withheld: number } {
  const rows: CheckRow[] = [
    ...links.dropped.map((d) => ({
      ...EMPTY,
      finding: "link_dropped" as const,
      station: d.from,
      other: d.to === d.from ? null : d.to,
      km: distance(d.km),
      detail:
        d.to === d.from
          ? `Dropped ${d.from}: ${d.reason}.`
          : `Dropped ${d.from} to ${d.to}: ${d.reason}.`,
    })),
    ...links.skipped.map((k) => ({
      ...EMPTY,
      finding: "link_skipped" as const,
      station: k.a,
      other: k.b,
      how: k.how,
      detail: `The link by ${k.how} from ${k.a} to ${k.b} was skipped: ${k.reason}.`,
    })),
    ...links.wide.map((group) => ({
      ...EMPTY,
      finding: "group_wide" as const,
      station: group[0]!,
      stations: group,
      detail: `A group of ${group.length} linked stations is more than ${ID_KM} km across, or has a station without a position: ${group.join(", ")}.`,
    })),
    ...links.disagree.map((m) => ({
      ...EMPTY,
      finding: "levels_differ" as const,
      station: m.a,
      other: m.b,
      how: m.how,
      ...measured(m),
      detail: `${m.a} and ${m.b} are linked ${m.how === "group" ? "through their group" : `by ${m.how}`}, but their levels differ by ${cm(m.rms_m)} RMS over ${m.months} months.`,
    })),
    ...links.shifted.map((m) => ({
      ...EMPTY,
      finding: "levels_shifted" as const,
      station: m.a,
      other: m.b,
      ...measured(m),
      detail: `${m.a} and ${m.b} agree within ${cm(m.lag_rms_m)} RMS over ${m.months} months only with ${m.b}'s times moved ${m.lag_h} h.`,
    })),
    ...datums.far.map((f) => ({
      ...EMPTY,
      finding: "datum_join_far" as const,
      station: f.station,
      record: f.record,
      km: distance(f.km),
      detail: Number.isFinite(f.km)
        ? `${f.station}'s slackwater-database record ${f.record} is ${f.km.toFixed(1)} km away, so its datums aren't used.`
        : `${f.station} or its slackwater-database record ${f.record} has no position, so the record's datums aren't used.`,
    })),
    ...datums.disagree.map((d) => ({
      ...EMPTY,
      finding: "datums_differ" as const,
      station: d.station,
      record: d.record,
      datum: d.datum,
      offset_m: d.source_m,
      record_offset_m: d.record_m,
      detail: `${d.station}'s offset to ${d.datum} is ${d.source_m} m from its source and ${d.record_m} m from ${d.record}.`,
    })),
    ...datums.above.map((a) => ({
      ...EMPTY,
      finding: "chart_datum_above_lat" as const,
      station: a.station,
      datum: a.datum,
      offset_m: a.offset_m,
      fit_offset_m: a.lat_m,
      rms_m: a.rms_m,
      above_m: a.above_m,
      offset_source: a.source,
      detail: `${a.station}'s ${a.datum} stands ${a.above_m} m above the LAT of its own fit, more than ${CHART_ABOVE_M} m, so it isn't named its chart datum.`,
    })),
    ...fits.gaps.map((g) => ({
      ...EMPTY,
      finding: "datum_differs_from_fit" as const,
      station: g.station,
      rms_m: g.held_out_rms_m,
      datum: g.datum,
      offset_m: g.offset_m,
      fit_offset_m: g.fit_offset_m,
      offset_source: g.offset_source,
      detail: `${g.station}'s offset to ${g.datum} is ${g.offset_m} m, from ${ORIGIN[g.offset_source] ?? g.offset_source}, and ${g.fit_offset_m} m from its own fit: ${cm(toTenthMm(Math.abs(g.offset_m - g.fit_offset_m)))} apart, more than ${cm(DIFFERS_FROM_FIT_M)}${FIT_DATUMS[g.datum] === "predicted" && g.held_out_rms_m !== null ? ` and the fit's held-out RMS of ${cm(g.held_out_rms_m)}` : ""}.`,
    })),
    ...fits.unread.map((u) => ({
      ...EMPTY,
      finding: "fits_unread" as const,
      station: u.stations[0]!,
      stations: u.stations,
      detail: `${u.source}'s fits couldn't be read, so its ${u.stations.length} tidal stations weren't compared with them, and none of their fixed chart datums was tested against a fit's LAT.`,
    })),
  ];
  const named = (r: CheckRow) => [r.station, ...(r.other ? [r.other] : []), ...(r.stations ?? [])];
  const ours = rows.filter((r) => named(r).every((id) => held.has(sourceOf(id))));
  const kept = ours.filter((r) => !named(r).some(withheld));
  return {
    rows: kept,
    otherSource: rows.length - ours.length,
    withheld: ours.length - kept.length,
  };
}

function measured(m: {
  months: number;
  hours: number;
  rms_m: number;
  lag_h: number;
  lag_rms_m: number;
}) {
  return {
    months: m.months,
    hours: m.hours,
    rms_m: m.rms_m,
    lag_h: m.lag_h,
    lag_rms_m: m.lag_rms_m,
  };
}
