import { getJson } from "../../http.ts";

/** The Queensland open-data catalogue's search for MSQ's per-gauge archives. */
export const CATALOGUE_URL =
  "https://www.data.qld.gov.au/api/3/action/package_search?q=%22archived+interval+recordings%22&rows=1000";

/** The agency that publishes MSQ's archives in the catalogue. */
const PUBLISHER = "Transport and Main Roads";
const SUFFIX = "-tide-gauge-archived-interval-recordings";

/**
 * One gauge's files in an archive dataset, a file per year or per range of
 * years. A dataset can hold files of earlier gauges at the place under other
 * station codes, and hourly files from before the ten-minute record; those
 * are left out, so a station's files hold one gauge. An hourly file of the
 * gauge is read only for a year `HOURLY_YEARS` lists, which no ten-minute file holds.
 */
export interface Dataset {
  /** The catalogue's dataset name. */
  name: string;
  /** `name` without its suffix, such as `lizard-island`. */
  slug: string;
  title: string;
  /** MSQ's station code on the dataset's newest file, such as `101023` or `051011A`. */
  code: string;
  /**
   * Each year's file: on the catalogue's own host where it has one, or else a
   * year's file on `www.tmr.qld.gov.au`, which holds bare `DDMMYYYYHHMM level`
   * lines.
   */
  years: Map<number, string>;
  /**
   * The years only a file of several years on `www.tmr.qld.gov.au`, `.ashx`,
   * holds, by that file: it refuses scripted requests, so they can't be read
   * (question `qld-archive-route`).
   */
  unread: Map<number, string>;
}

interface Package {
  name: string;
  title: string;
  organization: { title: string } | null;
  resources: { name: string; url: string }[];
}

/**
 * A resource's name opens with its year, `2025 — …`, or its years, `1996-2000—…`,
 * before a dash of any kind. A digit right after the dash, as in `2001-10—…`,
 * is a range it can't read, and doesn't match.
 */
const YEARS = /^\s*(\d{4})(?:\s*[-–]\s*(\d{4}))?\s*[—–-](?!\d)/;
/** A name that opens with a year, which `YEARS` must read. */
const OPENS_WITH_YEAR = /^\s*\d{4}/;
/** A file's name opens with its station code, `r101023_…` or `H051011A_…`, and may give its interval, `_10min`. */
const CODE = /^[rh]?(\d{6}[a-z]?)[-_.]/i;
const INTERVAL = /_(\d+)min/;
/**
 * The years, by station code, whose only file is hourly, `_60min`, and sits
 * between the gauge's ten-minute years: No 2 Beacon Weipa's
 * `r070019g_no-2-beacon-weipa_2000_60min.csv`, read on 2026-12-10, holds 437
 * readings on the hour from 20 April to 8 May 2000 AEST, with a header that
 * gives a 60-minute interval on LAT in AEST, between its 1998 and 2002
 * ten-minute files, and no blank reading. Against GESLA's Weipa Humbug Point
 * (BOM 63620), interpolated to ten-minute lags, they fit best 30 minutes late,
 * with 5.1 cm RMS, as the gauge's own ten-minute readings on the hour do in
 * 2002 (30 minutes, 4.9 cm) and 2004 (40 minutes, 5.6 cm). That rules out means
 * labelled at either end of their hour, which would fit about 30 minutes
 * earlier or later, but not means centred on it, which no fit can tell from a
 * level at its time; GESLA's Queensland records come through BOM and may be
 * MSQ's own, so the fit checks the clock but isn't independent of MSQ.
 */
export const HOURLY_YEARS: Record<string, number[]> = { "070019G": [2000] };
/** `_60min` in a file's name. */
export const isHourly = (url: string) =>
  INTERVAL.exec(decodeURIComponent(url.split("/").pop()!))?.[1] === "60";
/** A file of several years on `www.tmr.qld.gov.au`, such as `H051011A_2011to2014.ashx`. */
const SEVERAL_YEARS = /\.ashx$/i;

/** The station code a file's name opens with, such as `051011A`; undefined for none. */
export const codeOf = (url: string) =>
  CODE.exec(decodeURIComponent(url.split("/").pop()!))?.[1]?.toUpperCase();

interface File {
  first: number;
  last: number;
  url: string;
  code: string;
  tmr: boolean;
  /** An `.ashx` file of several years, which refuses scripted requests. */
  unreadable: boolean;
}

export async function datasets(): Promise<Dataset[]> {
  const { success, result } = await getJson<{
    success: boolean;
    result: { count: number; results: Package[] } | null;
  }>(CATALOGUE_URL, { fresh: true });
  if (success !== true || !result)
    throw new Error("The Queensland catalogue answered its search with a failure");
  if (!result.results.length) throw new Error("The Queensland catalogue's search found no archive");
  if (result.count > result.results.length)
    throw new Error(
      `The Queensland catalogue found ${result.count} archives but returned ${result.results.length}`,
    );
  const out: (Dataset & { named: boolean })[] = [];
  for (const p of result.results) {
    if (p.organization?.title !== PUBLISHER || !/archived interval recordings/i.test(p.title))
      continue;
    const files: File[] = [];
    /** The `_60min` files of a year `HOURLY_YEARS` lists. */
    const hourly: File[] = [];
    for (const r of p.resources) {
      const m = YEARS.exec(r.name);
      if (!m && OPENS_WITH_YEAR.test(r.name))
        throw new Error(`Unreadable years in MSQ archive ${p.name}: ${r.name.trim()}`);
      if (!m) continue;
      const host = new URL(r.url).hostname;
      if (host !== "www.data.qld.gov.au" && host !== "www.tmr.qld.gov.au")
        throw new Error(`MSQ archive ${r.name.trim()} is on an unknown host: ${r.url}`);
      const file = decodeURIComponent(r.url.split("/").pop()!);
      const code = codeOf(r.url);
      const interval = INTERVAL.exec(file)?.[1];
      if (!code) continue;
      const [first, last] = [Number(m[1]), Number(m[2] ?? m[1])];
      if (last < first)
        throw new Error(
          `MSQ archive ${p.name} names a range that runs backwards: ${r.name.trim()}`,
        );
      const entry = {
        first,
        last,
        url: r.url,
        code,
        tmr: host === "www.tmr.qld.gov.au",
        unreadable: SEVERAL_YEARS.test(file),
      };
      if (!interval || interval === "10") files.push(entry);
      else if (interval === "60" && HOURLY_YEARS[code]?.includes(first) && first === last)
        hourly.push(entry);
    }
    const readable = files.filter((f) => !f.tmr).sort((a, b) => b.last - a.last);
    const newest = readable[0];
    if (!newest) continue;
    // Two gauges' files for the newest year leave the dataset's gauge to the catalogue's order.
    const rival = readable.find((f) => f.last === newest.last && f.code !== newest.code);
    if (rival)
      throw new Error(
        `MSQ archive ${p.name} holds ${newest.code} and ${rival.code} in ${newest.last}`,
      );
    const years = new Map<number, string>();
    const hourlyAt = new Map<number, string>();
    const own = new Set<number>();
    // The catalogue's own copies first, so a year also listed on www.tmr.qld.gov.au is read from them.
    for (const f of files.toSorted((a, b) => Number(a.tmr) - Number(b.tmr))) {
      if (f.code !== newest.code || f.unreadable) continue;
      for (let year = f.first; year <= f.last; year++) {
        if (f.tmr && own.has(year)) continue;
        if (years.has(year))
          throw new Error(`MSQ archive ${p.name} lists ${newest.code} in ${year} twice`);
        years.set(year, f.url);
        if (!f.tmr) own.add(year);
      }
    }
    const unread = new Map<number, string>();
    for (const f of files)
      if (f.code === newest.code && f.unreadable)
        for (let year = f.first; year <= f.last; year++)
          if (!years.has(year)) unread.set(year, f.url);
    // A listed hourly year is read from the catalogue's own copy, and only where no ten-minute file holds it.
    for (const f of hourly) {
      if (f.code !== newest.code || f.tmr || f.unreadable) continue;
      if (years.has(f.first) || unread.has(f.first)) continue;
      if (hourlyAt.has(f.first))
        throw new Error(`MSQ archive ${p.name} lists ${newest.code}'s hourly ${f.first} twice`);
      hourlyAt.set(f.first, f.url);
    }
    for (const [year, url] of hourlyAt) years.set(year, url);
    const named = files.some((f) => f.code === newest.code && f.url.includes(slugOf(p.name)));
    out.push({
      named,
      name: p.name,
      slug: slugOf(p.name),
      title: p.title,
      code: newest.code,
      years,
      unread,
    });
  }
  return keepOnePerGauge(out);
}

const slugOf = (name: string) => (name.endsWith(SUFFIX) ? name.slice(0, -SUFFIX.length) : name);

/**
 * Where datasets share a station code, the one whose files are named for it
 * holds the gauge, and the others serve its files under another place's name,
 * as St Pauls (Moa Is) serves Kubin's (erratum `qld-st-pauls-holds-kubin`).
 */
function keepOnePerGauge(found: (Dataset & { named: boolean })[]): Dataset[] {
  const byCode = Map.groupBy(found, (d) => d.code);
  const out: Dataset[] = [];
  for (const [code, group] of byCode) {
    const kept = group.length === 1 ? group : group.filter((d) => d.named);
    if (kept.length !== 1)
      throw new Error(
        `MSQ archives ${group.map((d) => d.name).join(", ")} share ${code}, and not one is named for it`,
      );
    const { named: _, ...dataset } = kept[0]!;
    out.push(dataset);
  }
  return out;
}
