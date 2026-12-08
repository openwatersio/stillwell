/**
 * `checks.parquet`: what publish found wrong with links and datums, from the
 * reports of `linkGauges` (`src/same-as.ts`) and `withDatums`
 * (`src/datums.ts`), the gaps `fitDatumGaps` finds between a station's
 * datums and its own fit's (`src/fit/datum-checks.ts`), the stations whose
 * sources sent levels outside the span, from the inventories (`outOfSpan` in
 * `src/store/years.ts`), the zero steps the Monthly scan found that no
 * erratum or epoch settles (`src/zero-steps.ts`), and the sources whose fits,
 * inventory or steps couldn't be read for those comparisons, for testing fixed
 * chart datums against a fit's LAT, or for counting, one row per finding, so readers and later rules can
 * query them. `FILES.checks` in
 * `src/store/files.ts` defines the columns.
 */
import { CHART_ABOVE_M, type DatumReport } from "./datums.ts";
import type { FitDatumGap } from "./fit/datum-checks.ts";
import { DIFFERS_FROM_FIT_M, FIT_DATUMS, toTenthMm } from "./fit/datum-rule.ts";
import {
  AGAINST_HOURS,
  againstHours,
  confirmedShift,
  lagsText,
  MIN_MONTHS,
  readingsOf,
  UNMEASURED,
  type DataMatch,
  type Unmeasured,
} from "./matches.ts";
import type { SlotLag } from "./reading-lag.ts";
import { moved } from "./positions.ts";
import { ID_KM, isCopyOf, relays, type How, type LinkReport } from "./same-as.ts";
import type { Station } from "./schema.ts";
import { SPAN_TEXT } from "./span.ts";
import type { StepRow } from "./store/days.ts";
import type { OutOfSpan } from "./store/years.ts";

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
  "out_of_span",
  "inventory_unread",
  "level_across_gap",
  "datum_jump",
  "steps_unread",
  "steps_unscanned",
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
  reading_unmeasured: Unmeasured | null;
  reading_confirmed: number | null;
  reading_on_time: number | null;
  reading_lags: SlotLag[] | null;
  reading_slots_of: string | null;
  reading_share: number | null;
  reading_share_zero: number | null;
  km: number | null;
  record: string | null;
  datum: string | null;
  offset_m: number | null;
  record_offset_m: number | null;
  above_m: number | null;
  fit_offset_m: number | null;
  offset_source: string | null;
  count: number | null;
  below: number | null;
  above: number | null;
  years: number[] | null;
  epoch: number | null;
  since: string | null;
  before: string | null;
  step_m: number | null;
  threshold_m: number | null;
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
  reading_unmeasured: null,
  reading_confirmed: null,
  reading_on_time: null,
  reading_lags: null,
  reading_slots_of: null,
  reading_share: null,
  reading_share_zero: null,
  km: null,
  record: null,
  datum: null,
  offset_m: null,
  record_offset_m: null,
  above_m: null,
  fit_offset_m: null,
  offset_source: null,
  count: null,
  below: null,
  above: null,
  years: null,
  epoch: null,
  since: null,
  before: null,
  step_m: null,
  threshold_m: null,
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

const counted = (n: number) => n.toLocaleString("en-US");

const yearsText = (years: number[]) =>
  years.length === 1
    ? `in ${years[0]}`
    : `in ${years.length} years from ${years[0]} to ${years.at(-1)}`;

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
 * The rows of `checks.parquet` for a store holding the sources in `held`, with
 * what comparing datums with fits found (`fits`), and from the inventories
 * the stations whose sources sent levels outside the span (`spans`) and the
 * listed stations of each source whose inventory couldn't be read (`unread`), and
 * the zero steps no erratum or epoch settles (`steps.found`, src/zero-steps.ts)
 * with the listed stations of each source whose steps couldn't be read
 * (`steps.unread`) or that its last scan left unscanned (`steps.unscanned`). A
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
  inventories: { spans: Map<string, OutOfSpan>; unread: Map<string, string[]> } = {
    spans: new Map(),
    unread: new Map(),
  },
  steps: {
    found: StepRow[];
    unread: Map<string, string[]>;
    unscanned: Map<string, string[]>;
  } = {
    found: [],
    unread: new Map(),
    unscanned: new Map(),
  },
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
      how: m.how,
      ...measured(m),
      ...readingsOf(m),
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
    ...[...inventories.spans].map(([station, s]) => ({
      ...EMPTY,
      finding: "out_of_span" as const,
      station,
      count: s.below + s.above,
      below: s.below,
      above: s.above,
      years: s.years,
      detail: `${station}'s source sent ${counted(s.below + s.above)} ${s.below + s.above === 1 ? "level" : "levels"} outside ${SPAN_TEXT} ${yearsText(s.years)}, ${counted(s.below)} below and ${counted(s.above)} above.`,
    })),
    ...[...inventories.unread].map(([source, stations]) => ({
      ...EMPTY,
      finding: "inventory_unread" as const,
      station: stations[0]!,
      stations,
      detail: `${source}'s inventory is missing or couldn't be read, so its ${counted(stations.length)} ${stations.length === 1 ? "station's" : "stations'"} levels outside ${SPAN_TEXT} weren't counted.`,
    })),
    ...steps.found.map((s) => ({
      ...EMPTY,
      finding: s.rule,
      station: s.station,
      epoch: s.epoch,
      since: s.since,
      before: s.before,
      step_m: s.step_m,
      threshold_m: s.threshold_m,
      detail: stepSays(s),
    })),
    ...[...steps.unread].map(([source, stations]) => ({
      ...EMPTY,
      finding: "steps_unread" as const,
      station: stations[0]!,
      stations,
      detail: `${source}'s zero steps are missing or couldn't be read, so none of its ${counted(stations.length)} ${stations.length === 1 ? "station" : "stations"} has a \`level_across_gap\` or \`datum_jump\` row.`,
    })),
    ...[...steps.unscanned].map(([source, stations]) => ({
      ...EMPTY,
      finding: "steps_unscanned" as const,
      station: stations[0]!,
      stations,
      detail: `${source}'s last zero-step scan didn't reach ${counted(stations.length)} of its stations, they have an epoch listed or written since it, or they wait for their new epochs' files: the rows of the first, if any, are from the scan before, a waiting station has none until its files are written, and a new epoch none until the next scan.`,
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

const day = (iso: string) => iso.slice(0, 10);
const meters = (m: number) => `${m > 0 ? "+" : "−"}${Math.abs(m).toFixed(2)} m`;

/** A zero step in one sentence. */
function stepSays(s: StepRow): string {
  if (s.rule === "level_across_gap") {
    const gap = Math.round((Date.parse(s.since) - Date.parse(s.before)) / 86_400_000) - 1;
    return `${s.station}'s level moves ${meters(s.step_m)} in epoch ${s.epoch} across ${counted(gap)} days with no run of 5 days of values QC passes, from ${day(s.before)} to ${day(s.since)}: the median of up to 30 days after against up to 30 before, more than ${s.threshold_m} m.`;
  }
  return `${s.station}'s level moves ${meters(s.step_m)} in epoch ${s.epoch} from ${day(s.since)}: the median of 30 daily means after against the 30 before, more than ${s.threshold_m} m, onto or off a segment that far from the epoch's longest.`;
}

/** Who hears of a finding: the source to report it to, with its station it's about, or why no agency does. */
export type Recipient = { source: string; about: string } | { none: string };

/** What `recipient` reads about the stations a finding names. */
export interface Stations {
  /** A station as `stations.parquet` has it, with its source list's own fields; throws for one it lacks. */
  station(id: string): Station;
  /** Whether the source's own record of `id`'s station, as its list holds it, names `other` (`Source.linkInRecord`). */
  inRecord(id: string, other: string): boolean;
}

/**
 * Whom a finding is reported to. A finding goes to the agency whose own
 * published data it contradicts, and only where the store quotes that data
 * as the agency publishes it:
 *
 * - an ID the agency's own record holds (`inRecord`) that names a listed
 *   gauge more than `ID_KM` away;
 * - for its copy of another agency's gauge (`isCopyOf`), levels that differ
 *   from the original's where the two are linked directly by an ID the copy's
 *   record holds, or a clock shifted by whole hours where they're linked
 *   directly, by such an ID or as a relay of the original's source (`relays`).
 *
 * The rest is the store's to settle, never an agency's: its rules at work, the
 * groups its links form, the links it infers, decides or derives from its own
 * tables, an ID naming a station no list has, a station without a position or
 * one that stands where `POSITIONS` moved it (`moved`), whose coordinates are
 * then the store's, a pair of two copies or two originators, a position or
 * offset set beside a derived database's record of the station, and the
 * store's own fits.
 */
export function recipient(row: CheckRow, stations: Stations): Recipient {
  return RECIPIENTS[row.finding](row, stations);
}

const own = (id: string): Recipient => ({ source: sourceOf(id), about: id });

const MOVED: Recipient = {
  none: "A station's position is one POSITIONS moves, so its coordinates are the store's, not the agency's.",
};

/** The copy of a directly linked pair, whose source hears of it where `stated` says the link is the copy's word. */
function theCopy(
  row: CheckRow,
  stations: Stations,
  stated: (copy: Station, original: Station) => boolean,
): Recipient {
  const [a, b] = [stations.station(row.station), stations.station(row.other!)];
  const [aCopies, bCopies] = [isCopyOf(a, b), isCopyOf(b, a)];
  if (aCopies === bCopies)
    return {
      none: "Both stations are copies, or neither is, so the levels can't say whose series is wrong.",
    };
  const [copy, original] = aCopies ? [a, b] : [b, a];
  if (!stated(copy, original))
    return {
      none: "The link isn't one the copy's own record states, so it may itself be what's wrong.",
    };
  return own(copy.id);
}

const DERIVED: Recipient = {
  none: "The other record is a derived database's, which may itself be what's wrong.",
};

const RECIPIENTS: Record<Finding, (row: CheckRow, stations: Stations) => Recipient> = {
  // Only an ID that names a listed station too far away has a distance: a decision in
  // `LINKS`, `UNLINKS` or `PREFER`, an ID naming a station no list has, and a station
  // without a position have none.
  link_dropped: (row, stations) => {
    if (row.km === null)
      return {
        none: "The link names a station no list has or one without a position, or is the store's own decision.",
      };
    if (moved(stations.station(row.station)) || moved(stations.station(row.other!))) return MOVED;
    // Such as a GESLA file name matched to a CMEMS platform or a LINZ gauge code (`geslaCmems`,
    // `geslaLinz`), or a table in an adapter.
    if (!stations.inRecord(row.station, row.other!))
      return { none: "The ID is the store's, not one the source's own record holds." };
    return own(row.station);
  },
  link_skipped: () => ({ none: "The store's own rules kept the pair apart." }),
  group_wide: () => ({
    none: "The group is the store's links taken together; a wrong ID or copy in it is a finding of its own.",
  }),
  levels_differ: (row, stations) =>
    row.how !== "id"
      ? { none: "The store inferred or decided the link, which may itself be what's wrong." }
      : theCopy(row, stations, (copy, original) => stations.inRecord(copy.id, original.id)),
  // Levels that agree within `SAME_GAUGE` once shifted are one series, so a relay's direct link by
  // nearness or levels is enough; two gauges linked only through others can show the tide's lag.
  levels_shifted: (row, stations) =>
    row.how === null || row.how === "group"
      ? {
          none: "The store doesn't link the pair directly, so a shift may be the water's own lag between two gauges.",
        }
      : theCopy(
          row,
          stations,
          (copy, original) =>
            relays(copy, original) || (row.how === "id" && stations.inRecord(copy.id, original.id)),
        ),
  // The other position or offset is a record in slackwater-database, which is derived from TICON
  // and GESLA, so a difference from it isn't evidence about the agency's data.
  datum_join_far: () => DERIVED,
  datums_differ: () => DERIVED,
  // The fit is the store's harmonic analysis of the agency's levels, not a record the agency
  // publishes, and the offset it's set beside may not be the agency's either.
  datum_differs_from_fit: () => ({
    none: "The other offset is the store's own fit, which may itself be what's wrong.",
  }),
  // The surface may be the agency's, but it is refused against the LAT of the store's own fit of the
  // agency's levels, which the agency doesn't publish.
  chart_datum_above_lat: () => ({
    none: "The LAT it stands above is the store's own fit, which may itself be what's wrong.",
  }),
  fits_unread: () => ({
    none: "The store couldn't read its own fits; it says nothing of the agency's data.",
  }),
  // A level outside the span is the agency's own value, such as a fill value it sends for a
  // missing reading, which the store leaves out; it contradicts nothing else the agency publishes.
  // The source's fill-value erratum records it, and its `report` says what the agency was told.
  out_of_span: () => ({
    none: "The levels are the agency's own placeholders, which the store leaves out; they contradict nothing it publishes.",
  }),
  inventory_unread: () => ({
    none: "The store couldn't read its own inventory; it says nothing of the agency's data.",
  }),
  // A step is the store's own rule over the agency's levels, measured for review: a flood or a
  // surge can move a level as far, so until someone reviews it, it isn't evidence of an error.
  level_across_gap: () => ({
    none: "The step is the store's own rule at work, for review; it may be real water.",
  }),
  datum_jump: () => ({
    none: "The step is the store's own rule at work, for review; it may be real water.",
  }),
  steps_unread: () => ({
    none: "The store couldn't read its own zero steps; it says nothing of the agency's data.",
  }),
  steps_unscanned: () => ({
    none: "The store's own scan hasn't reached these stations yet; it says nothing of the agency's data.",
  }),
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

/** A share as a whole percentage, as checks and the drafts to agencies give it. */
export const pct = (share: number) => `${Math.round(share * 100)}%`;

/**
 * What a shifted pair's readings say: they confirm a clock offset, they
 * don't, they were compared and couldn't be measured, or they haven't been
 * compared yet.
 */
function readingsSay(m: DataMatch): string {
  if (m.reading_months == null) return "Their readings haven't been compared yet.";
  if (m.reading_unmeasured)
    return `Their readings were compared and couldn't be measured: ${UNMEASURED[m.reading_unmeasured]}.`;
  const of = `${m.reading_confirmed ?? 0} of the ${m.reading_months} months measured`;
  if (confirmedShift(m))
    return `Their readings confirm a clock offset: in ${of}, most of those compared are equal with ${m.b}'s times moved ${lagsText(m.reading_lags!, m.reading_slots_of!)}, ${pct(m.reading_share!)} equal against ${pct(m.reading_share_zero!)} at the same times.${againstHours(m) ? ` ${AGAINST_HOURS}` : ""}`;
  return `Their readings don't confirm a clock offset: ${of} do, under the ${MIN_MONTHS} needed.`;
}
