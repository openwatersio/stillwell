/**
 * Drafts to agencies from `checks.parquet` (`npm run checks:drafts`): for each
 * source with findings about its own records, as `recipient` in
 * `src/checks.ts` decides, a message grouped by kind of finding, addressed to
 * the channel in its `metadata.contact`, in the errata drafts' format
 * (`addressed` and `block` in `src/errata.ts`). The same findings give the
 * same bytes, so two months' drafts differ only where the findings do, and in
 * the month each names.
 */
import { FINDINGS, pct, recipient, type CheckRow, type Finding, type Stations } from "./checks.ts";
import { SAME_GAUGE } from "./cross-check.ts";
import { addressed, block } from "./errata.ts";
import {
  AGAINST_HOURS,
  againstHours,
  CONFIRM_MARGIN,
  CONFIRM_SHARE,
  DIFFER_M,
  MIN_MONTHS,
} from "./matches.ts";
import { moved } from "./positions.ts";
import { ID_KM } from "./same-as.ts";

/** The part of a source's metadata a draft needs. */
export interface Agency {
  name: string;
  contact: { email?: string; url?: string };
}

export interface ChecksDrafts {
  /** The month the findings were published in, as the drafts name it. */
  month: string;
  /** One per source with findings to report and a contact, by source ID, with the bullets it holds of each finding. */
  drafts: { source: string; text: string; counts: Map<Finding, number> }[];
  /** Findings no agency hears of, by finding and why, in `FINDINGS` order. */
  left: { finding: Finding; reason: string; count: number }[];
  /** Sources with findings to report but no contact to send them to, so no draft. */
  noContact: { source: string; count: number }[];
}

/** A month as the drafts name it, such as "December 2026", from a time in milliseconds. */
export function monthOf(ms: number): string {
  return new Date(ms).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;
const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const coordinate = (value: number, pos: string, neg: string) =>
  `${Math.abs(value).toFixed(4)}°${value < 0 ? neg : pos}`;

/** A kind of finding as a draft gives it: a heading, what it means, and what the store does meanwhile. */
interface Section {
  heading: string;
  means: string;
  meanwhile: string;
  /** One finding as a sentence, about `about`, the agency's own station. */
  item: (row: CheckRow, about: string, says: (id: string) => string) => string;
}

/** The time `about`'s series needs moving by to agree with the other, from `lag_h`, which moves `other`'s. */
export function shift(row: CheckRow, about: string): string {
  const h = (about === row.other ? 1 : -1) * row.lag_h!;
  return `${Math.abs(h)} h ${h > 0 ? "later" : "earlier"}`;
}

/**
 * The minutes `about`'s readings need moving by to equal the other's, from
 * `reading_lags`, which move `other`'s: one lag where every slot shares it,
 * such as "60 min later", or each slot's, by the minute the coarser record
 * (`reading_slots_of`) stamps its readings at, such as "105 min later for its
 * readings at :00 and 120 min later for those at :30", or where that is the
 * other station, "105 min later for the readings `x/a` stamps at :00 and 120
 * min later for those it stamps at :30".
 */
export function readingShift(row: CheckRow, about: string): string {
  const lags = row.reading_lags!;
  const moved = (lag_min: number) => {
    const m = (about === row.other ? 1 : -1) * lag_min;
    return `${Math.abs(m)} min ${m > 0 ? "later" : "earlier"}`;
  };
  if (new Set(lags.map((l) => l.lag_min)).size === 1) return moved(lags[0]!.lag_min);
  const own = about === row.reading_slots_of;
  const each = lags.map(({ slot_min, lag_min }, i) => {
    const at = `:${String(slot_min).padStart(2, "0")}`;
    const whose = own
      ? `${i ? "those" : "its readings"} at ${at}`
      : i
        ? `those it stamps at ${at}`
        : `the readings \`${row.reading_slots_of}\` stamps at ${at}`;
    return `${moved(lag_min)} for ${whose}`;
  });
  return `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`;
}

/** Whether a `levels_shifted` row's readings confirm a clock offset (`confirmedShift` in src/matches.ts). */
const confirmed = (row: CheckRow) =>
  (row.reading_confirmed ?? 0) >= MIN_MONTHS && !!row.reading_lags && !!row.reading_slots_of;

const compared = (row: CheckRow) =>
  `over the ${row.months} months both hold, ${count(row.hours!)} shared hours`;

// `months` and `hours` are counted at the same hours, before any shift.
const atSameHours = (row: CheckRow) =>
  `over the ${row.months} months and ${count(row.hours!)} hours both records hold at the same time`;

/** The other station of a pair, for a sentence about `about`. */
const otherOf = (row: CheckRow, about: string) =>
  about === row.station ? row.other! : row.station;

const SECTIONS: Partial<Record<Finding, Section>> = {
  link_dropped: {
    heading: "IDs that name a gauge far away",
    means: `Each of these records carries the ID of another agency's gauge, but the two positions are more than ${ID_KM} km apart, so the ID or one of the positions is wrong.`,
    meanwhile: "What we do meanwhile: the store doesn't link the two records.",
    item: (row, about, says) =>
      `${says(about)} carries the ID of ${says(row.other!)}, ${row.km!.toFixed(1)} km away.`,
  },
  levels_differ: {
    heading: "Copies whose levels differ from the original",
    means: `Each of these records carries the ID of the gauge it copies, but in the median month their hourly levels differ by ${cm(DIFFER_M)} RMS or more once the month's mean difference is taken out, where two records of one gauge agree within ${cm(SAME_GAUGE)}. The copy may hold another gauge's values, or values changed in copying.`,
    meanwhile:
      "What we do meanwhile: the store keeps the two records linked, as the ID says, and publishes the difference among its checks.",
    item: (row, about, says) =>
      `${says(about)} and ${says(otherOf(row, about))} differ by ${cm(row.rms_m!)} RMS in the median month, ${compared(row)}.`,
  },
  levels_shifted: {
    heading: "Copies that agree with the original only at a shift of hours",
    means: `Each of these records agrees with the gauge it copies only once its times are moved by whole hours. A clock or time zone error in the copy would do that. Hourly levels alone can't tell one from a copy that lags its original for another reason, so we also compare the two records' own readings as they're stamped, month by month: each reading of the record read less often against the other's at the same time and at the lag that makes the most of them equal, for each part of the hour it stamps readings in, counting only readings the other holds both ways. A month counts where at least ${pct(CONFIRM_SHARE)} of them are equal once moved, at least ${Math.round(CONFIRM_MARGIN * 100)} percentage points more than at the same times. Each part of the hour must also hold up on its own: at least ${pct(CONFIRM_SHARE)} of its readings that the gauge holds at that part's lag are equal there. Where at least ${MIN_MONTHS} months count, the copy holds the gauge's readings at other times than the gauge gives them, and we give the minutes they're equal at. A copy can move the readings of each part of its hour by a different amount.`,
    meanwhile:
      "What we do meanwhile: the store publishes the shift among its checks. Where an erratum already covers a record, it is named.",
    item: (row, about, says) =>
      `${says(about)} differs from ${says(otherOf(row, about))} by ${cm(row.rms_m!)} RMS in the median month at the same hours, and by ${cm(row.lag_rms_m!)} once its times are moved ${shift(row, about)}, ${atSameHours(row)}.${confirmed(row) ? ` Its readings equal the other's once moved ${readingShift(row, about)}: ${pct(row.reading_share!)} of those compared in the median month of the ${row.reading_confirmed} that show it, of ${row.reading_months} months measured, against ${pct(row.reading_share_zero!)} at the same times.${againstHours(row) ? ` ${AGAINST_HOURS}` : ""}` : ""}`,
  },
};

/**
 * The drafts for `rows`, the findings of `checks.parquet` published in
 * `month`. `stations` gives the stations they name, and `agency` a source's
 * name and contact, or undefined for a source the code doesn't know. Each
 * draft closes with the credit of every station it quotes, as the store's
 * terms ask.
 */
export function checksDrafts(
  rows: CheckRow[],
  stations: Stations,
  agency: (source: string) => Agency | undefined,
  month: string,
): ChecksDrafts {
  const bySource = new Map<string, { row: CheckRow; about: string }[]>();
  const left = new Map<string, { finding: Finding; reason: string; count: number }>();
  for (const row of rows) {
    const to = recipient(row, stations);
    if ("none" in to) {
      const key = `${row.finding}\n${to.none}`;
      const had =
        left.get(key) ??
        left.set(key, { finding: row.finding, reason: to.none, count: 0 }).get(key)!;
      had.count++;
    } else {
      const list = bySource.get(to.source) ?? bySource.set(to.source, []).get(to.source)!;
      list.push({ row, about: to.about });
    }
  }
  const says = (id: string) => {
    const s = stations.station(id);
    // A position the store corrected isn't the agency's to be quoted.
    if (moved(s)) return `\`${id}\` (${s.name})`;
    const where =
      Number.isFinite(s.lat) && Number.isFinite(s.lon)
        ? `${coordinate(s.lat, "N", "S")} ${coordinate(s.lon, "E", "W")}`
        : "no position";
    return `\`${id}\` (${s.name}, ${where})`;
  };
  const drafts: ChecksDrafts["drafts"] = [];
  const noContact: ChecksDrafts["noContact"] = [];
  for (const source of [...bySource.keys()].sort()) {
    const found = bySource.get(source)!;
    const metadata = agency(source);
    if (!metadata?.contact.email && !metadata?.contact.url) {
      noContact.push({ source, count: found.length });
      continue;
    }
    const counts = new Map<Finding, number>();
    const credits = new Set<string>();
    const sections = FINDINGS.flatMap((finding) => {
      const these = found.filter(({ row }) => row.finding === finding);
      if (!these.length) return [];
      const section = SECTIONS[finding];
      if (!section)
        throw new Error(`recipient reports ${finding}, which drafts have no section for`);
      const items = [
        ...new Set(
          these.map(({ row, about }) => {
            const station = stations.station(about);
            for (const id of [about, ...(row.other ? [otherOf(row, about)] : [])])
              credits.add(stations.station(id).attribution);
            const errata = station.errata ?? [];
            const known = errata.length
              ? ` The store already records ${errata.length === 1 ? "erratum" : "errata"} ${errata.map((e) => `\`${e}\``).join(", ")} for this record.`
              : "";
            return `- ${section.item(row, about, says)}${known}`;
          }),
        ),
      ].sort();
      counts.set(finding, items.length);
      return [
        block([`### ${section.heading}`, section.means, items.join("\n"), section.meanwhile]),
      ];
    });
    drafts.push({
      source,
      counts,
      text: [
        addressed(metadata),
        `What follows is what Stillwell's checks (https://stillwell.openwaters.io), published in ${month}, found in your records, by kind.\n`,
        ...sections,
        block([
          "### Credits",
          "The station data quoted above is credited as follows.",
          [...credits]
            .filter(Boolean)
            .sort()
            .map((c) => `- ${c}`)
            .join("\n"),
        ]),
      ].join("\n"),
    });
  }
  return {
    month,
    drafts,
    left: [...left.values()].sort(
      (a, b) =>
        FINDINGS.indexOf(a.finding) - FINDINGS.indexOf(b.finding) ||
        a.reason.localeCompare(b.reason),
    ),
    noContact,
  };
}

/** What a run drafted and left out, as Markdown for the job summary: bullets written, and rows left out. */
export function draftsSummary(result: ChecksDrafts, total: number): string {
  const sum = (ns: Iterable<number>) => [...ns].reduce((a, b) => a + b, 0);
  const written = sum(result.drafts.map((d) => sum(d.counts.values())));
  const left = sum(result.left.map((l) => l.count));
  const lines = [
    "# Drafts to agencies",
    "",
    `From \`checks.parquet\` as published in ${result.month}: ${count(total)} findings, ${count(written)} written as bullets in ${result.drafts.length} drafts and ${count(left)} left out.`,
  ];
  if (result.drafts.length) {
    lines.push("", "## Drafts", "");
    for (const d of result.drafts)
      lines.push(`- \`${d.source}.md\`: ${[...d.counts].map(([f, n]) => `${n} ${f}`).join(", ")}`);
  }
  if (result.noContact.length) {
    lines.push("", "## No contact", "");
    for (const n of result.noContact)
      lines.push(
        `- \`${n.source}\`: ${n.count} findings, and no draft, since the source declares no contact.`,
      );
  }
  if (result.left.length) {
    lines.push("", "## Left out", "");
    for (const l of result.left) lines.push(`- ${l.count} ${l.finding}: ${l.reason}`);
  }
  return lines.join("\n") + "\n";
}
