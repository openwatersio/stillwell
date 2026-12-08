/**
 * Prints the `backfill` runs a source's monthly job makes today, one a line,
 * each the arguments after `backfill <source>` separated by tabs, from its
 * adapter's `schedule` (src/schema.ts). scripts/monthly.sh runs each.
 *
 *   node scripts/schedule.ts <lists|refetch> <source>
 */
import { assertBatchCanAdvance, batchPath } from "../src/jobs/batch-status.ts";
import { readJson } from "../src/store/parquet.ts";
import { storeOfSource } from "../src/store/stores.ts";
import { sourceOf } from "../src/sources/index.ts";
import { planFor } from "../src/sources/schedule.ts";

const [job, id] = process.argv.slice(2);
if ((job !== "lists" && job !== "refetch") || !id) {
  console.error("usage: node scripts/schedule.ts <lists|refetch> <source>");
  process.exit(2);
}
const source = sourceOf(id);
const plan = await planFor(job, source, new Date());
if (job === "refetch" && plan.some((args) => args.includes("--existing-only"))) {
  const state = (await readJson(batchPath(storeOfSource(source.metadata), id))) as {
    batch: unknown;
  } | null;
  assertBatchCanAdvance(state === null ? null : state.batch);
}
for (const args of plan) console.log(args.join("\t"));
