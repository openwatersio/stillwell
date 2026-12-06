/**
 * `checks.parquet`: what publish found wrong with links and datums, from the
 * reports of `linkGauges` (`src/same-as.ts`) and `withDatums`
 * (`src/datums.ts`), one row per finding, so readers and later rules can
 * query them. `FILES.checks` in `src/store/files.ts` defines the columns.
 */
import type { DatumReport } from "./datums.ts";
import { ID_KM, isCopyOf, type How, type LinkReport } from "./same-as.ts";
import type { Station } from "./schema.ts";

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

/** Who hears of a finding: the source to report it to, with its station it's about, or why no agency does. */
export type Recipient = { source: string; about: string } | { none: string };

/**
 * Whom a finding is reported to. A finding goes to the agency whose own
 * published data it contradicts: an ID its record carries that names a gauge
 * more than `ID_KM` away, a position more than `ID_KM` from slackwater-database's
 * record of the same station, a datum offset it publishes, or, for its copy of
 * another agency's gauge that the store holds as one gauge, levels or a clock
 * that differ from the original's. The rest is the store's to settle, never
 * an agency's: its rules at work, the groups its links form, the links it
 * infers or decides, an ID naming a station no list has, a station without a
 * position, and a pair it doesn't hold as one gauge. `station` gives a station
 * as `stations.parquet` has it, with its list's own fields, to tell a copy
 * from its original (`isCopyOf`) and read its `same_as`.
 */
export function recipient(row: CheckRow, station: (id: string) => Station | undefined): Recipient {
  return RECIPIENTS[row.finding](row, station);
}

const own = (id: string): Recipient => ({ source: sourceOf(id), about: id });

/**
 * The station of a pair that is a copy of the other's gauge, whose source
 * hears of it. Only a pair the store links is one gauge: two gauges a few
 * kilometers apart on one water can agree with the tide's lag between them.
 */
function theCopy(row: CheckRow, station: (id: string) => Station | undefined): Recipient {
  const [a, b] = [station(row.station), station(row.other ?? "")];
  if (!a || !b) return { none: "A station of the pair isn't in stations.parquet." };
  if (!a.same_as.includes(b.id))
    return {
      none: "The store doesn't link the two as one gauge, so a shift may be the water's own lag between two gauges.",
    };
  const [aCopies, bCopies] = [isCopyOf(a, b), isCopyOf(b, a)];
  if (aCopies === bCopies)
    return {
      none: "Neither station is a copy of the other's gauge, so the levels can't say whose series is wrong.",
    };
  return own(aCopies ? a.id : b.id);
}

const RECIPIENTS: Record<
  Finding,
  (row: CheckRow, station: (id: string) => Station | undefined) => Recipient
> = {
  // Only an ID that names a listed station too far away has a distance: a decision in
  // `LINKS`, `UNLINKS` or `PREFER`, an ID naming a station no list has, and a station
  // without a position have none.
  link_dropped: (row) =>
    row.km === null
      ? {
          none: "The link names a station no list has or one without a position, or is the store's own decision.",
        }
      : own(row.station),
  link_skipped: () => ({ none: "The store's own rules kept the pair apart." }),
  group_wide: () => ({
    none: "The group is the store's links taken together; a wrong ID or copy in it is a finding of its own.",
  }),
  // Only a link by ID is the agency's word that the two are one gauge; a link the store
  // infers or decides may itself be what's wrong.
  levels_differ: (row, station) =>
    row.how === "id"
      ? theCopy(row, station)
      : { none: "The store inferred or decided the link, which may itself be what's wrong." },
  levels_shifted: theCopy,
  // The station's position is one of the two that disagree, and its source the only agency in the
  // store that published either.
  datum_join_far: (row) =>
    row.km === null
      ? { none: "The station or the record has no position, so there's no distance to report." }
      : own(row.station),
  datums_differ: (row) => own(row.station),
};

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
