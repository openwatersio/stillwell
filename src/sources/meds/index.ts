import { parseInstant } from "../../api/levels.ts";
import { csvFields } from "../../csv.ts";
import { Blocked, getText } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type Kind,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
} from "../../schema.ts";
import { DAY_MS } from "../canary.ts";
import { unsettledFrom } from "../schedule.ts";
import catalog from "./catalog.json" with { type: "json" };
import errata from "./errata.ts";

const ARCHIVE = "https://www.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/twl-mne/";
const INVENTORY = new URL("inventory-inventaire/", ARCHIVE);
const DATUM = "CD";
const ARCHIVE_TERMS = [
  "Information on this site is for personal and public non-commercial use only.",
  "Reproduction for commercial redistribution is prohibited without prior written permission.",
  "The use of data from this site for the creation of any products that may be used for navigation requires a licence.",
  "Please contact CHSInfo@dfo-mpo.gc.ca for information on licensing.",
].join(" ");

export const metadata: SourceMetadata = {
  id: "meds",
  name: "Canadian Hydrographic Service historical water levels (MEDS)",
  url: new URL("index-eng.htm", ARCHIVE).href,
  license: {
    id: "LicenseRef-DFO-non-commercial",
    name: "Fisheries and Oceans Canada non-commercial reproduction terms",
    url: "https://www.dfo-mpo.gc.ca/terms-avis/terms-conditions-avis-eng.htm",
    commercial_use: false,
    redistribution: true,
  },
  attribution:
    "Canadian Hydrographic Service, Fisheries and Oceans Canada, Canadian Tides and Water Levels Data Archive. Crown copyright.",
  contact: { email: "chsinfo@dfo-mpo.gc.ca" },
  terms: ARCHIVE_TERMS,
  archive: "current",
  chart_datum: DATUM,
  empty_means_none: true,
  hourly: false,
  finalizes: false,
  settles_after_months: 24,
  settles_basis: "decided",
};

interface Gauge {
  name: string;
  lat: number;
  lon: number;
  kind: Kind;
  region: string;
  active: boolean;
  links: string[];
  coverage: string[][];
}

const verified = new Map(Object.entries(catalog) as [string, Gauge][]);

let nextRequest = 0;

async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextRequest);
  nextRequest = slot + 1500;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

function stationUrl(page: string, id: string, gauge: Gauge): URL {
  return new URL(`${page}?user=isdm-gdsi&region=${gauge.region}&tst=1&no=${id}`, INVENTORY);
}

function listed(id: string, gauge: Gauge): ListedStation {
  const source_url = stationUrl("sd-ds-eng.asp", id, gauge).href;
  return {
    ...stationDefaults(metadata),
    attribution: `${metadata.attribution} Reproduced from ${source_url}`,
    id: `meds/${id}`,
    source_id: id,
    name: gauge.name,
    lat: gauge.lat,
    lon: gauge.lon,
    country_code: "CA",
    kind: gauge.kind,
    interval_s: 3600,
    datum: DATUM,
    datums: { CD: 0 },
    products: ["levels"],
    first: null,
    last: null,
    tide_station: null,
    same_as: gauge.links,
    status: gauge.active ? "active" : "inactive",
    live: false,
    min_interval_s: null,
    source_url,
  };
}

const formDay = (time: number) => new Date(time).toISOString().slice(0, 10).replaceAll("-", "/");

const repeats = errata.errata.find((e) => e.id === "meds-repeated-hours");

/** Whether erratum `meds-repeated-hours` lists the station on the day of the stamp `YYYY/MM/DD hh:mm`. */
function repeatsAt(id: string, stamp: string): boolean {
  const day = stamp.slice(0, 10).replaceAll("/", "-");
  return (
    !!repeats &&
    (repeats.stations as string[]).includes(`meds/${id}`) &&
    (repeats.days ?? []).some(([since, until]) => since <= day && day < until)
  );
}

function parseLevels(csv: string, id: string, from: number, until: number): Observation[] {
  const lines = csv.trim().split(/\r?\n/);
  const header = lines.indexOf("Obs_date,SLEV(metres)");
  const keys = lines.slice(0, Math.max(header, 0)).map((line) => csvFields(line));
  const fields = new Map(keys.map(([key, value]) => [key, value] as const));
  if (
    header < 0 ||
    fields.size !== keys.length ||
    fields.get("Station_Number") !== id ||
    fields.get("Time_zone") !== "UTC" ||
    fields.get("Datum") !== DATUM
  )
    throw new Error(`Unexpected MEDS archive station, units, time zone or datum for ${id}`);

  const rows: Observation[] = [];
  let previous = -Infinity;
  let previousLine: string | null = null;
  for (const line of lines.slice(header + 1)) {
    // Erratum `meds-repeated-hours`: on its days, a row can repeat the one before it exactly.
    if (line === previousLine && repeatsAt(id, line)) continue;
    previousLine = line;
    const [stamp, value, ...rest] = csvFields(line);
    const time =
      stamp && /^\d{4}\/\d\d\/\d\d \d\d:\d\d$/.test(stamp)
        ? parseInstant(stamp.replaceAll("/", "-").replace(" ", "T") + ":00Z")
        : null;
    if (time === null || time <= previous || rest.some(Boolean))
      throw new Error(`Invalid MEDS archive row: ${line}`);
    previous = time;
    if (value === "") continue;
    if (!value || !/^-?\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Math.fround(Number(value))))
      throw new Error(`Invalid MEDS archive level: ${line}`);
    if (time >= from && time < until) rows.push({ time, level: Number(value), flag: Flag.good });
  }
  return rows;
}

export const source: Source = {
  metadata,
  schedule: {
    // The archive adds a year at a time, mostly a year or two after it ends, so read the unsettled
    // years again, and from its last listed year an active gauge whose inventory ends before them.
    lists: (today) => {
      const from = unsettledFrom(metadata.settles_after_months!, today);
      const end = `${today.getUTCFullYear() + 1}`;
      const behind = Array.from(verified)
        .map(
          ([id, gauge]) =>
            [id, gauge.active, Number(gauge.coverage.at(-1)![1]!.slice(0, 4))] as const,
        )
        .filter(([id, active, last]) => active && last < from && !source.withheld?.(id))
        .map(([id, , last]) => [id, `${last}`, end, "--refetch"]);
      return [["all", `${from}`, end, "--refetch"], ...behind];
    },
  },
  async stations() {
    return Array.from(verified, ([id, gauge]) => listed(id, gauge));
  },
  recordSpan(station) {
    const gauge = verified.get(station.source_id);
    if (!gauge) return { first: null, last: null };
    const first = gauge.coverage[0]![0]!;
    const last = gauge.coverage.at(-1)![1]!;
    return {
      first: station.source_id === "7120" ? "1909-02-18T09:00:00Z" : `${first}T00:00:00Z`,
      last: gauge.active ? null : new Date(Date.parse(last) + DAY_MS).toISOString(),
    };
  },
  async observations(station, start, end) {
    const gauge = verified.get(station.source_id);
    if (!gauge || station.id !== `meds/${station.source_id}` || station.datum !== DATUM)
      throw new Error(`Unverified MEDS archive station or datum: ${station.id} ${station.datum}`);

    const from = start.getTime();
    const until = end.getTime();
    if (from >= until) return [];
    // Inventory dates are local. An active gauge can gain observations after the last listed day.
    const overlaps = gauge.coverage.some(
      ([begin, finish]) => Date.parse(begin!) < until && Date.parse(finish!) + 2 * DAY_MS > from,
    );
    if (!overlaps && (!gauge.active || until <= Date.parse(gauge.coverage.at(-1)![1]!))) return [];
    const page = stationUrl("data-donnees-eng.asp", station.source_id, gauge);
    const result = await getText(page.href, {
      method: "POST",
      fresh: true,
      pace,
      timeout: 30,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      // The form selects dates in local time even when the CSV is in UTC.
      body: new URLSearchParams({
        start_period: formDay(from - DAY_MS),
        end_period: formDay(until + DAY_MS),
        resolution: "h",
        time_zone: "u",
        pcode: "slev",
        datum: "c",
        btnSubmit: "Submit",
      }).toString(),
    });
    if (result.includes("<p>There is no data.</p>")) return [];
    const notice = /<p\b[^>]*>\s*(Information on this site[\s\S]*?)<\/p>/i.exec(result)?.[1];
    const terms = notice
      ?.replace(/<[^>]+>/g, "")
      .replace(/(?:&nbsp;|\s)+/g, " ")
      .trim();
    if (terms !== ARCHIVE_TERMS) throw new Blocked("MEDS archive download terms changed");
    const link = /href="(download-telecharger\.asp\?[^"]+)"/i.exec(result)?.[1];
    if (!link) throw new Error(`Missing MEDS archive download for ${station.id}`);

    // MEDS generates the file on demand and may reuse its name for another date range.
    const download = new URL(link.replaceAll("&amp;", "&"), INVENTORY);
    const csv = await getText(download.href, { fresh: true, pace, timeout: 30 });
    // The link gives the file's size in bytes, which a CSV cut short doesn't reach.
    const size = download.searchParams.get("Size");
    if (!size || Buffer.byteLength(csv) !== Number(size))
      throw new Error(
        `MEDS archive CSV for ${station.id} is ${Buffer.byteLength(csv)} bytes, not ${size}`,
      );
    return parseLevels(csv, station.source_id, from, until);
  },
};
