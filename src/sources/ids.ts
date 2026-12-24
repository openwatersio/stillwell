/**
 * What a source ID may be. A source's files are all under `<source>/` at the
 * store's root (src/store/paths.ts), on the same domain as the site, so an ID
 * can't be a path the site's Worker takes before R2 sees it, nor a name that
 * reads as a store-wide file.
 */

/** A source ID's shape: a lowercase letter, then lowercase letters, digits and `-`. */
export const SOURCE_ID = /^[a-z][a-z0-9-]*$/;

/** IDs the site's Worker routes as `/<name>/*` (site/cloudflare.config.ts). */
export const ROUTED = ["sources", "data", "reports", "_astro", "pagefind", "ns"];

/** Prefixes the site's Worker routes as `/<prefix>*`, which take any ID that starts with one (site/cloudflare.config.ts). */
export const ROUTED_PREFIXES = ["docs", "query", "sitemap"];

/** Names of the store's root files, which a source folder beside them would be confused with. */
export const STORE_NAMES = [
  "stations",
  "offsets",
  "links",
  "matches",
  "sources",
  "errata",
  "datapackage",
];

/** Why `id` can't be a source ID, or null when it can. */
export function sourceIdProblem(id: string): string | null {
  if (!SOURCE_ID.test(id)) return `"${id}" isn't lowercase letters, digits and "-", from a letter`;
  if (ROUTED.includes(id)) return `"${id}" is a path the site's Worker takes`;
  const prefix = ROUTED_PREFIXES.find((p) => id.startsWith(p));
  if (prefix) return `"${id}" starts with "${prefix}", which the site's Worker takes`;
  if (STORE_NAMES.includes(id)) return `"${id}" is the name of a file at the store's root`;
  return null;
}
