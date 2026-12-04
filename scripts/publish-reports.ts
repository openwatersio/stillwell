/**
 * Publishes each report in STILLWELL_REPORTS (default reports/), a <name>.md
 * summary with its <name>.csv, to the store as .state/reports/<name>.json,
 * holding both and when it was published, for the site's report pages
 * (site/src/lib/reports.ts). A report missing either file isn't published, so
 * the store keeps its last good one. Fails when it publishes none.
 *
 *   STILLWELL_STORE=s3://water-levels node scripts/publish-reports.ts
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeJson } from "../src/store/parquet.ts";
import { siteReportPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

const ROOT = resolve(fileURLToPath(import.meta.url), "../..");
const DIR = resolve(ROOT, process.env.STILLWELL_REPORTS ?? "reports");
const names = existsSync(DIR)
  ? [
      ...new Set(
        (await readdir(DIR)).flatMap((f) => f.match(/^([a-z0-9-]+)\.(md|csv)$/)?.[1] ?? []),
      ),
    ]
  : [];

let published = 0;
for (const name of names.toSorted()) {
  const md = resolve(DIR, `${name}.md`);
  const csv = resolve(DIR, `${name}.csv`);
  if (!existsSync(md) || !existsSync(csv)) {
    console.warn(`${name}: not written, so the store keeps its last one`);
    continue;
  }
  const path = siteReportPath(STORE, name);
  await writeJson(path, {
    written: new Date().toISOString(),
    md: await readFile(md, "utf8"),
    csv: await readFile(csv, "utf8"),
  });
  console.log(`${name}: ${path}`);
  published++;
}
if (!published) throw new Error(`no report in ${DIR} to publish`);
