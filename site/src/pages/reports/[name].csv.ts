// Each report's CSV, one row per record, where it's been published.
import type { APIRoute } from "astro";
import { REPORTS, reportCsv } from "../../lib/reports";

export async function getStaticPaths() {
  const names = Object.keys(REPORTS);
  const csvs = await Promise.all(names.map(reportCsv));
  return names.filter((_, i) => csvs[i] !== undefined).map((name) => ({ params: { name } }));
}

export const GET: APIRoute = async ({ params }) =>
  new Response(await reportCsv(params.name!), {
    headers: { "Content-Type": "text/csv; charset=utf-8" },
  });
