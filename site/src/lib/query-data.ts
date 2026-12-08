import { url } from "./paths.ts";

const SOURCE = /^[a-z0-9][a-z0-9-]*$/;
const OBSERVATIONS =
  /^([a-z0-9][a-z0-9-]*)\/([A-Za-z0-9._~-]+)\/levels\/[1-9][0-9]*\/[0-9]{4}\.parquet$/;

export function querySourceIds(catalogue: unknown): string[] {
  if (!Array.isArray(catalogue)) throw new Error("Could not read the source catalogue.");
  const ids = new Set<string>();
  const allowed: string[] = [];
  for (const source of catalogue) {
    if (
      !source ||
      typeof source.id !== "string" ||
      !SOURCE.test(source.id) ||
      ids.has(source.id) ||
      (source.freeform_query !== undefined && typeof source.freeform_query !== "boolean")
    )
      throw new Error("Invalid source catalogue.");
    ids.add(source.id);
    if (source.freeform_query === true) allowed.push(source.id);
  }
  return allowed;
}

export function queryDataPath(file: string, allowed: string[]): string {
  const match = OBSERVATIONS.exec(file);
  if (!match || match[2] === "." || match[2] === "..")
    throw new Error(
      "Enter a Stillwell observation file path, such as rws/hoekvanholland/levels/1/2024.parquet.",
    );
  if (!allowed.includes(match[1]!))
    throw new Error(`The free-form query tool cannot load data from ${match[1]}.`);
  return file;
}

async function get(path: string, method = "GET") {
  const response = await fetch(url(path), {
    method,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status}).`);
  return response;
}

export async function querySources(): Promise<string[]> {
  return querySourceIds(await (await get("sources.json")).json());
}

export async function queryVersion(path: string): Promise<string | null> {
  return (await get(path, "HEAD")).headers.get("etag");
}

export async function queryFile(path: string) {
  const response = await get(path);
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    version: response.headers.get("etag"),
  };
}
