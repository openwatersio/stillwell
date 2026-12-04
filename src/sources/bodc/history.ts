/**
 * BODC's site history of each gauge, a web page linked from its dataset, which
 * names the channels of the processed series by year. The canary compares each
 * gauge's latest year with the channels the adapter reads in it, since nothing
 * in a dataset says when the processed series moves. It doesn't read the months,
 * so a move back to a channel already read that year, or another month for a
 * move, passes until a later year's row shows it.
 */
import { getJson, getText } from "../../http.ts";
import { channelsIn, datasets, pace } from "./index.ts";

const INFO = "https://erddap.bodc.ac.uk/erddap/info";

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The latest year of a site history's first table of periods and parameters,
 * with the channels its rows name for that year. Null where the page has no such
 * table. A row whose period isn't a year, or whose parameters name no channel,
 * throws, since passing it over could leave an earlier year as the latest. Some
 * early years' rows read "N/A", which only the latest may not.
 */
export function historyChannels(html: string): { year: number; channels: string[] } | null {
  for (const [, table] of html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)) {
    const rows = [...table!.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, row]) =>
      [...row!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => textOf(cell!)),
    );
    if (rows[0]?.[0] !== "Period" || rows[0]?.[1] !== "Parameters") continue;
    const years = rows.slice(1).map(([period, parameters]) => {
      const channels = parameters?.match(/ASLV\w+/g) ?? [];
      if (!/^\d{4}$/.test(period ?? "") || (!channels.length && !/^n\/a$/i.test(parameters ?? "")))
        throw new Error(`a site history row reads "${period}" and "${parameters}"`);
      return { year: Number(period), channels: [...channels] };
    });
    if (!years.length) return null;
    const year = Math.max(...years.map((y) => y.year));
    const channels = years.filter((y) => y.year === year).flatMap((y) => y.channels);
    if (!channels.length)
      throw new Error(`a site history names no channel for ${year}, its latest`);
    return { year, channels: [...new Set(channels)].sort() };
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
 * The gauges whose site histories were read. Throws where a gauge's history
 * has no table of channels, or names other channels for its latest year than the
 * adapter reads in it.
 */
export async function checkChannels(): Promise<string[]> {
  const read: string[] = [];
  const wrong: string[] = [];
  for (const r of await datasets()) {
    const dataset = String(r.datasetID);
    const code = dataset.split("_")[0]!;
    // One gauge's failure doesn't stop the rest from being checked.
    try {
      const named = historyChannels(await getText(await historyOf(dataset), { fresh: true, pace }));
      if (!named) throw new Error("its site history has no table of channels");
      read.push(code);
      const ours = channelsIn(code, named.year);
      if (named.channels.join() !== ours.join())
        throw new Error(
          `${named.channels.join(" and ")} in ${named.year}, where the adapter reads ${ours.join(" and ")}`,
        );
    } catch (error) {
      wrong.push(`${code}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (wrong.length)
    throw new Error(`BODC's site histories don't match the channels read: ${wrong.join("; ")}`);
  return read;
}
