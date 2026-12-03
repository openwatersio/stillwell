/**
 * BODC's site history of each gauge, a web page linked from its dataset, which
 * names the channels of the processed series by year. The canary compares the
 * latest with the channel the adapter reads, since nothing in a dataset says
 * when the processed series moves.
 */
import { getJson, getText } from "../../http.ts";
import { datasets, latestChannel, pace } from "./index.ts";

const INFO = "https://erddap.bodc.ac.uk/erddap/info";

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The channel a site history names last: the last one in the latest year's row
 * of its first table of periods and parameters. Null where it has no such row.
 */
export function historyChannel(html: string): { year: number; channel: string } | null {
  for (const [, table] of html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)) {
    const rows = [...table!.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, row]) =>
      [...row!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => textOf(cell!)),
    );
    if (rows[0]?.[0] !== "Period" || rows[0]?.[1] !== "Parameters") continue;
    let last: { year: number; channel: string } | null = null;
    for (const [period, parameters] of rows.slice(1)) {
      const channel = parameters?.match(/ASLV\w+/g)?.at(-1);
      if (/^\d{4}$/.test(period ?? "") && channel && Number(period) >= (last?.year ?? 0))
        last = { year: Number(period), channel };
    }
    return last;
  }
  return null;
}

/** The site history's address, from a dataset's `tide_gauge_station_benchmark` attribute. */
async function historyOf(dataset: string): Promise<string> {
  const body = await getJson<{ table: { rows: string[][] } }>(`${INFO}/${dataset}/index.json`, {
    fresh: true,
    pace,
  });
  const note = body.table.rows.find((r) => r[2] === "tide_gauge_station_benchmark")?.[4];
  const document = note?.match(/documents\/nodb\/(\d+)/)?.[1];
  if (!document) throw new Error(`${dataset} names no site history`);
  return `https://www.bodc.ac.uk/data/documents/nodb/${document}/`;
}

/**
 * Each gauge's latest channel in its site history. Throws where one differs from
 * the channel the adapter reads, or too few histories name one.
 */
export async function checkChannels(): Promise<string[]> {
  const read: string[] = [];
  const wrong: string[] = [];
  const rows = await datasets();
  for (const r of rows) {
    const dataset = String(r.datasetID);
    const code = dataset.split("_")[0]!;
    const named = historyChannel(await getText(await historyOf(dataset), { fresh: true, pace }));
    if (!named) continue;
    read.push(code);
    if (named.channel !== latestChannel(code))
      wrong.push(
        `${code}: ${named.channel} in ${named.year}, where the adapter reads ${latestChannel(code)}`,
      );
  }
  if (wrong.length)
    throw new Error(`BODC's site histories name another processed channel: ${wrong.join("; ")}`);
  if (read.length < rows.length - 2)
    throw new Error(`only ${read.length} of ${rows.length} site histories name a channel`);
  return read;
}
