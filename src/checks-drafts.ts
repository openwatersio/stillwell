/**
 * Drafts to agencies from `checks.parquet` (`npm run checks:drafts`): for each
 * source with findings about its own records, as `recipient` in
 * `src/checks.ts` decides, a message grouped by kind of finding, addressed to
 * the channel in its `metadata.contact`, in the errata drafts' format
 * (`addressed` and `block` in `src/errata.ts`). The same findings give the
 * same bytes, so two months' drafts differ only where the findings do, and in
 * the month each names.
 */
import { FINDINGS, recipient, type CheckRow, type Finding } from "./checks.ts";
import { SAME_GAUGE } from "./cross-check.ts";
import { DISAGREE_M } from "./datums.ts";
import { addressed, block } from "./errata.ts";
import { DIFFER_M } from "./matches.ts";
import { ID_KM } from "./same-as.ts";
import type { Station } from "./schema.ts";

/** The part of a source's metadata a draft needs. */
export interface Agency {
  name: string;
  contact: { email?: string; url?: string };
}

export interface ChecksDrafts {
  /** The month the findings were published in, as the drafts name it. */
  month: string;
  /** One per source with findings to report and a contact, by source ID. */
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

const SLACKWATER = "https://github.com/openwatersio/slackwater-database";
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
const shift = (row: CheckRow, about: string) => {
  const h = (about === row.other ? 1 : -1) * row.lag_h!;
  return `${Math.abs(h)} h ${h > 0 ? "later" : "earlier"}`;
};

const compared = (row: CheckRow) =>
  `over the ${row.months} months both hold, ${count(row.hours!)} shared hours`;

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
    means: `Each of these records is linked by ID to the gauge it copies, but in the median month their hourly levels differ by ${cm(DIFFER_M)} RMS or more once the month's mean difference is taken out, where two records of one gauge agree within ${cm(SAME_GAUGE)}. The copy may hold another gauge's values, or values changed in copying.`,
    meanwhile:
      "What we do meanwhile: the store keeps the two records linked, as the ID says, and publishes the difference among its checks.",
    item: (row, about, says) =>
      `${says(about)} and ${says(otherOf(row, about))} differ by ${cm(row.rms_m!)} RMS in the median month, ${compared(row)}.`,
  },
  levels_shifted: {
    heading: "Copies whose clock differs from the original",
    means:
      "Each of these records agrees with the gauge it copies only once its times are moved by whole hours, which points to a clock or time zone error in the copy.",
    meanwhile:
      "What we do meanwhile: the store publishes the shift among its checks. Where an erratum already covers a record, it is named.",
    item: (row, about, says) =>
      `${says(about)} differs from ${says(otherOf(row, about))} by ${cm(row.rms_m!)} RMS in the median month at the same hours, and by ${cm(row.lag_rms_m!)} once its times are moved ${shift(row, about)}, ${compared(row)}.`,
  },
  datum_join_far: {
    heading: "Positions far from another record of the station",
    means: `Each of these stations is more than ${ID_KM} km from where the record of the same station in slackwater-database (${SLACKWATER}) places it, so one of the two positions is wrong.`,
    meanwhile: "What we do meanwhile: the store doesn't use the record's datums for the station.",
    item: (row, about, says) =>
      `${says(about)} is ${row.km!.toFixed(1)} km from the position of the record \`${row.record}\`.`,
  },
  datums_differ: {
    heading: "Datum offsets that differ from another record",
    means: `Each of these stations' offsets to a datum differs by more than ${cm(DISAGREE_M)} from the offset in the record of the same station in slackwater-database (${SLACKWATER}). An offset is in meters, to add to a level in the station's datum.`,
    meanwhile:
      "What we do meanwhile: the store publishes the record's offset, and says so in the station's `datums_source`.",
    item: (row, about, says) =>
      `${says(about)}: ${row.offset_m!.toFixed(3)} m to ${row.datum} in your data, ${row.record_offset_m!.toFixed(3)} m in the record \`${row.record}\`.`,
  },
};

/**
 * The drafts for `rows`, the findings of `checks.parquet` published in
 * `month`. `station` gives a station as `stations.parquet` has it, with its
 * source list's own fields, and `agency` a source's name and contact, or
 * undefined for a source the code doesn't know.
 */
export function checksDrafts(
  rows: CheckRow[],
  station: (id: string) => Station | undefined,
  agency: (source: string) => Agency | undefined,
  month: string,
): ChecksDrafts {
  const bySource = new Map<string, { row: CheckRow; about: string }[]>();
  const left = new Map<string, { finding: Finding; reason: string; count: number }>();
  for (const row of rows) {
    const to = recipient(row, station);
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
    const s = station(id);
    if (!s) return `\`${id}\``;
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
    const sections = FINDINGS.flatMap((finding) => {
      const these = found.filter(({ row }) => row.finding === finding);
      if (!these.length) return [];
      counts.set(finding, these.length);
      const section = SECTIONS[finding];
      if (!section)
        throw new Error(`recipient reports ${finding}, which drafts have no section for`);
      const items = [
        ...new Set(
          these.map(({ row, about }) => {
            const errata = station(about)?.errata ?? [];
            const known = errata.length
              ? ` The store already records ${errata.length === 1 ? "erratum" : "errata"} ${errata.map((e) => `\`${e}\``).join(", ")} for this record.`
              : "";
            return `- ${section.item(row, about, says)}${known}`;
          }),
        ),
      ].sort();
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

/** What a run drafted and left out, as Markdown for the job summary. */
export function draftsSummary(result: ChecksDrafts, total: number): string {
  const reported = result.drafts.reduce(
    (n, d) => n + [...d.counts.values()].reduce((a, b) => a + b, 0),
    0,
  );
  const lines = [
    "# Drafts to agencies",
    "",
    `From \`checks.parquet\` as published in ${result.month}: ${total} findings, ${reported} of them in ${result.drafts.length} drafts.`,
  ];
  if (result.drafts.length) {
    lines.push("", "## Drafts", "");
    for (const d of result.drafts)
      lines.push(`- \`${d.source}\`: ${[...d.counts].map(([f, n]) => `${n} ${f}`).join(", ")}`);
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
