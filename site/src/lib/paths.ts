// Store URLs, shared by the build and the browser.

export const STORE = "https://stillwell.openwaters.io";

/** Sent on the build's reads of the store, as the Open Waters User-Agent policy asks; the browser sends its own. */
export const USER_AGENT = "stillwell-website/1 (+https://stillwell.openwaters.io)";

export const url = (path: string) => `${STORE}/${path}`;

/**
 * A series file's URL, `folder` being the product's, such as `levels`. The file's key holds the source_id
 * URL-encoded, so its URL encodes it again; ordinary IDs come out unchanged.
 */
export function seriesUrl(folder: string, id: string, year: number, epoch = 1) {
  const [source, ...rest] = id.split("/");
  const dir = encodeURIComponent(encodeURIComponent(rest.join("/")));
  return url(`${source}/${dir}/${folder}/${epoch}/${year}.parquet`);
}

/**
 * A source's daily files of observed levels for the last `days` UTC days, oldest first. Today's is rewritten
 * every hour, and a day with no values has no file.
 */
export function recentUrls(source: string, days = 8, now = Date.now()) {
  const today = Math.floor(now / 86400e3);
  return Array.from({ length: days }, (_, i) => {
    const day = new Date((today - days + 1 + i) * 86400e3).toISOString().slice(0, 10);
    return url(`${source}/recent/${day}.parquet`);
  });
}

/** A station page's path, such as /sources/rws/hoekvanholland/, under its source's page. */
export function stationPath(id: string) {
  const [source, ...rest] = id.split("/");
  return `/sources/${source}/${encodeURIComponent(rest.join("/"))}/`;
}

/** The query page with this SQL and, optionally, its observation file. */
export function queryPath(sql: string, file?: string): string {
  const hash = new URLSearchParams({ q: sql.trim() });
  if (file) hash.set("file", file);
  return `/query/#${hash}`;
}
