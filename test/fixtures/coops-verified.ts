// Preloaded into scripts/ingest.ts by test/backfill.test.ts: the CO-OPS data
// API answers each request with one verified value at its begin date, and
// each data URL is logged as it goes out. Station details answer with no dates,
// and the data inventory with no station, so the details give the window.
// With EXIT_AFTER set, the process dies at that many data requests, as when a
// job hits its time limit. Years in EMPTY_YEARS (comma-separated) have no data,
// years in FAIL_YEARS answer with an error, and years in FILL_YEARS add a fill
// value of −99,999 six minutes after the value. OVERSIZED_LEVELS supplies
// only a value too large for a year file's FLOAT.
import { pacing } from "../../src/sources/coops/index.ts";

pacing.metadataMs = 0;
pacing.dataMs = 0;
let requests = 0;
globalThis.fetch = (async (url: string | URL | Request) => {
  if (String(url).includes("/mdapi/")) return new Response("{}");
  if (String(url).includes("/datainventory/")) return new Response(
      "<soapenv:Fault><faultstring>No meta data available</faultstring></soapenv:Fault>",
    );
  console.error(`fetch ${String(url)}`);
  if (++requests === Number(process.env.EXIT_AFTER)) process.exit(9);
  const begin = new URL(String(url)).searchParams.get("begin_date")!;
  if ((process.env.EMPTY_YEARS ?? "").split(",").includes(begin.slice(0, 4)))
    return new Response(JSON.stringify({ error: { message: "No data was found." } }));
  if ((process.env.FAIL_YEARS ?? "").split(",").includes(begin.slice(0, 4)))
    return new Response(JSON.stringify({ error: { message: "Server busy" } }));
  const t = `${begin.slice(0, 4)}-${begin.slice(4, 6)}-${begin.slice(6, 8)} ${begin.slice(9)}`;
  const data = [{ t, v: process.env.NONNUMERIC_LEVELS ? "x" : process.env.OVERSIZED_LEVELS ? "1e40" : "1.000", f: "0,0,0,0", q: "v" }];
  if ((process.env.FILL_YEARS ?? "").split(",").includes(begin.slice(0, 4)))
    data.push({ t: `${t.slice(0, 11)}00:06`, v: "-99999.000", f: "0,0,0,0", q: "v" });
  return new Response(JSON.stringify({ data }));
}) as typeof fetch;
