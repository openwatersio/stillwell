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
 * are left out, so a station's files hold one gauge at one interval.
 */
export interface Dataset {
  /** The catalogue's dataset name. */
  name: string;
  /** `name` without its suffix, such as `lizard-island`. */
  slug: string;
  title: string;
  /** MSQ's station code on the dataset's newest file, such as `101023` or `051011A`. */
  code: string;
  /** Each year's file on the catalogue's own host, which answers a script. */
  years: Map<number, string>;
  /** Each year's file on `www.tmr.qld.gov.au`, which refuses scripted requests. */
  blocked: Map<number, string>;
}

interface Package {
  name: string;
  title: string;
  organization: { title: string } | null;
  resources: { name: string; url: string }[];
}

/** A resource's name opens with its year, `2025 — …`, or its years, `1996-2000—…`. */
const YEARS = /^\s*(\d{4})(?:\s*-\s*(\d{4}))?\s*—/;
/** A file's name opens with its station code, `r101023_…` or `H051011A_…`, and may give its interval, `_10min`. */
const CODE = /^[rh]?(\d{6}[a-z]?)[-_.]/i;
const INTERVAL = /_(\d+)min/;

interface File {
  first: number;
  last: number;
  url: string;
  code: string;
  blocked: boolean;
}

export async function datasets(): Promise<Dataset[]> {
  const { result } = await getJson<{ result: { count: number; results: Package[] } }>(
    CATALOGUE_URL,
    { fresh: true },
  );
  if (result.count > result.results.length)
    throw new Error(
      `The Queensland catalogue found ${result.count} archives but returned ${result.results.length}`,
    );
  const out: Dataset[] = [];
  for (const p of result.results) {
    if (p.organization?.title !== PUBLISHER || !p.name.endsWith(SUFFIX)) continue;
    const files: File[] = [];
    for (const r of p.resources) {
      const m = YEARS.exec(r.name);
      if (!m) continue;
      const host = new URL(r.url).hostname;
      if (host !== "www.data.qld.gov.au" && host !== "www.tmr.qld.gov.au")
        throw new Error(`MSQ archive ${r.name.trim()} is on an unknown host: ${r.url}`);
      const file = decodeURIComponent(r.url.split("/").pop()!);
      const code = CODE.exec(file)?.[1]?.toUpperCase();
      const interval = INTERVAL.exec(file)?.[1];
      if (!code || (interval && interval !== "10")) continue;
      files.push({
        first: Number(m[1]),
        last: Number(m[2] ?? m[1]),
        url: r.url,
        code,
        blocked: host === "www.tmr.qld.gov.au",
      });
    }
    const newest = files.filter((f) => !f.blocked).sort((a, b) => b.last - a.last)[0];
    if (!newest) continue;
    const years = new Map<number, string>();
    const blocked = new Map<number, string>();
    for (const f of files) {
      if (f.code !== newest.code) continue;
      for (let year = f.first; year <= f.last; year++) {
        if (years.has(year) || blocked.has(year))
          throw new Error(`MSQ archive ${p.name} lists ${newest.code} in ${year} twice`);
        (f.blocked ? blocked : years).set(year, f.url);
      }
    }
    out.push({
      name: p.name,
      slug: p.name.slice(0, -SUFFIX.length),
      title: p.title,
      code: newest.code,
      years,
      blocked,
    });
  }
  return out;
}
