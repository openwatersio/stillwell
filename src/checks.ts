/**
 * `checks.parquet`: what publish found wrong with links and datums, from the
 * reports of `linkGauges` (`src/same-as.ts`) and `withDatums`
 * (`src/datums.ts`), one row per finding, so readers and later rules can
 * query them. `FILES.checks` in `src/store/files.ts` defines the columns.
 */
import type { DatumReport } from "./datums.ts";
import { confirmedShift, MIN_MONTHS, type DataMatch } from "./matches.ts";
import { ID_KM, type How, type LinkReport } from "./same-as.ts";

export const FINDINGS = [
  "link_dropped",
  "link_skipped",
  "group_wide",
  "levels_differ",
  "levels_shifted",
  "datum_join_far",
  "datums_differ",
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
  reading_months: number | null;
  reading_confirmed: number | null;
  reading_lag_min: number | null;
  reading_share: number | null;
  reading_share_zero: number | null;
  km: number | null;
  record: string | null;
  datum: string | null;
  offset_m: number | null;
  record_offset_m: number | null;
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
  reading_months: null,
  reading_confirmed: null,
  reading_lag_min: null,
  reading_share: null,
  reading_share_zero: null,
  km: null,
  record: null,
  datum: null,
  offset_m: null,
  record_offset_m: null,
} as const;

/** A distance, or null for NaN, which a station or record without a position gives. */
const distance = (km: number | undefined): number | null =>
  km !== undefined && Number.isFinite(km) ? km : null;

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;

const sourceOf = (id: string) => id.slice(0, id.indexOf("/"));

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
      ...readings(m),
      detail: `${m.a} and ${m.b} agree within ${cm(m.lag_rms_m)} RMS over ${m.months} months only with ${m.b}'s times moved ${m.lag_h} h. ${readingsSay(m)}`,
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

/** A `levels_shifted` pair's `reading_*` columns, null where it has none. */
function readings(m: DataMatch) {
  return {
    reading_months: m.reading_months ?? null,
    reading_confirmed: m.reading_confirmed ?? null,
    reading_lag_min: m.reading_lag_min ?? null,
    reading_share: m.reading_share ?? null,
    reading_share_zero: m.reading_share_zero ?? null,
  };
}

const pct = (share: number) => `${Math.round(share * 100)}%`;

/** What a shifted pair's readings say: they confirm a clock offset, they don't, or they weren't compared. */
function readingsSay(m: DataMatch): string {
  if (m.reading_months == null) return "Their readings haven't been compared.";
  const of = `${m.reading_confirmed ?? 0} of ${m.reading_months} months`;
  if (confirmedShift(m))
    return `Their readings confirm a clock offset: in ${of}, most are equal at a lag, by median ${m.reading_lag_min} min with ${pct(m.reading_share!)} equal against ${pct(m.reading_share_zero!)} at the same times.`;
  return `Their readings don't confirm a clock offset: ${of} do, under the ${MIN_MONTHS} needed.`;
}
