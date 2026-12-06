/**
 * `checks.parquet`: what publish found wrong with links and datums, from the
 * reports of `linkGauges` (`src/same-as.ts`) and `withDatums`
 * (`src/datums.ts`), and the stations whose sources sent levels outside the
 * span, from the inventories (`outOfSpan` in `src/store/years.ts`), or whose
 * inventory couldn't be read to tell, one row per finding, so readers and later rules can query them. `FILES.checks` in
 * `src/store/files.ts` defines the columns.
 */
import type { DatumReport } from "./datums.ts";
import { ID_KM, type How, type LinkReport } from "./same-as.ts";
import { SPAN_TEXT } from "./span.ts";
import type { OutOfSpan } from "./store/years.ts";

export const FINDINGS = [
  "link_dropped",
  "link_skipped",
  "group_wide",
  "levels_differ",
  "levels_shifted",
  "datum_join_far",
  "datums_differ",
  "out_of_span",
  "inventory_unread",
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
  count: number | null;
  below: number | null;
  above: number | null;
  years: number[] | null;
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
  count: null,
  below: null,
  above: null,
  years: null,
} as const;

/** A distance, or null for NaN, which a station or record without a position gives. */
const distance = (km: number | undefined): number | null =>
  km !== undefined && Number.isFinite(km) ? km : null;

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;

const sourceOf = (id: string) => id.slice(0, id.indexOf("/"));

const counted = (n: number) => n.toLocaleString("en-US");

const yearsText = (years: number[]) =>
  years.length === 1
    ? `in ${years[0]}`
    : `in ${years.length} years from ${years[0]} to ${years.at(-1)}`;

/**
 * The rows of `checks.parquet` for a store holding the sources in `held`, with
 * the stations whose sources sent levels outside the span, `spans`, and the
 * listed stations of each source whose inventory couldn't be read, `unread`. A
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
  spans: Map<string, OutOfSpan> = new Map(),
  unread: Map<string, string[]> = new Map(),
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
    ...[...spans].map(([station, s]) => ({
      ...EMPTY,
      finding: "out_of_span" as const,
      station,
      count: s.below + s.above,
      below: s.below,
      above: s.above,
      years: s.years,
      detail: `${station}'s source sent ${counted(s.below + s.above)} ${s.below + s.above === 1 ? "level" : "levels"} outside ${SPAN_TEXT} ${yearsText(s.years)}, ${counted(s.below)} below and ${counted(s.above)} above.`,
    })),
    ...[...unread].map(([source, stations]) => ({
      ...EMPTY,
      finding: "inventory_unread" as const,
      station: stations[0]!,
      stations,
      detail: `${source}'s inventory is missing or couldn't be read, so its levels outside ${SPAN_TEXT} aren't counted at its ${counted(stations.length)} ${stations.length === 1 ? "station" : "stations"}.`,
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
