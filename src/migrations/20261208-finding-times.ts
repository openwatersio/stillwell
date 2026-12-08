import { named } from "../checks.ts";
import { findingId, HISTORY_KEPT, type PastRow, type Read } from "../checks-history.ts";
import { sources as registry } from "../sources/index.ts";
import { FILES } from "../store/files.ts";
import {
  checkFile,
  lastWritten,
  readChecks,
  readChecksHistory,
  readMetadata,
  readTogether,
} from "../store/parquet.ts";
import { checksHistoryPath, checksPath } from "../store/paths.ts";
import { withheldReason } from "../withhold.ts";
import type { Migration } from "../jobs/migrations.ts";

const withheld = (id: string) => {
  const source = registry[id.slice(0, id.indexOf("/"))];
  return source !== undefined && withheldReason(source, id) !== null;
};

type Row = Record<string, unknown>;
type Found = Awaited<ReturnType<typeof readChecks>>[number];

/**
 * The fewest findings without a `first_seen` the two files hold between them
 * once publish keeps the times. The public store's `checks.parquet` held
 * 1,267 findings on 2026-12-08, all found before then, and each stays
 * without a time in one file or the other unless a station it names is
 * withheld. Far fewer means the first publish read the file as holding none.
 */
export const FOUND_BEFORE = 400;

// Publish gives each finding of checks.parquet the time it first found it, and writes the ones it no longer finds
// to checks-history.parquet. The Publish workflow runs on the same merge, since files.ts changes; this publishes
// too, so the check reads files this build wrote. The check reads only the two files one publish writes together,
// the history before checks.parquet and again after it, again while either changes under it. A publish that stops
// between its writes leaves a finding in both, which the next publish puts right and a retry then passes.
export default {
  description: "Keep when publish first found each finding, and the findings it no longer finds",
  touches: [],
  steps: [
    { ingest: "publish" },
    {
      check:
        "checks.parquet and checks-history.parquet have their definitions, checks.parquet says its publish kept the history, every row has the finding_id its columns give and every finding is in one of the files only, with times no later than the history's, the history names only the store's own stations, none withheld, and the findings found before the times were kept are still there without one",
      async verify(store) {
        const paths = [checksPath(store), checksHistoryPath(store)];
        for (const [i, file] of [FILES.checks, FILES["checks-history"]].entries()) {
          const problems = await checkFile(paths[i]!, file);
          if (problems.length) throw new Error(`${file.path}: ${problems.join("; ")}`);
        }
        const read = async (path: string) =>
          (path === paths[0]
            ? await readChecks(path)
            : await readChecksHistory(path)) as unknown as Row[];
        const [found, past] = (await readTogether(paths, { read })) as unknown as [
          Found[],
          Read<PastRow>[],
        ];
        const written = await lastWritten(paths[1]!);
        const wrong: string[] = [];
        if (!(HISTORY_KEPT in (await readMetadata(paths[0]!))))
          wrong.push("checks.parquet doesn't say its publish kept the history");
        const untimed = found.filter((r) => r.first_seen === undefined);
        if (untimed.length) wrong.push(`${untimed.length} rows of checks.parquet lack first_seen`);
        const unseen = found.filter((r) => typeof r.last_seen !== "string");
        if (unseen.length) wrong.push(`${unseen.length} rows of checks.parquet lack last_seen`);
        // Each row's ID is the one its own columns give, in both files.
        for (const row of [...found, ...past])
          if (row.finding_id !== findingId(row))
            wrong.push(
              `a ${row.finding} at ${row.station} has the finding_id ${String(row.finding_id)}, not ${findingId(row)}`,
            );
        const here = new Set(found.map(findingId));
        const seen = new Set<string>();
        for (const row of past) {
          const id = findingId(row);
          if (here.has(id))
            wrong.push(
              `${id} is in both files, as a publish that stopped between its writes leaves it until the next one`,
            );
          if (seen.has(id)) wrong.push(`${id} is in the history twice`);
          seen.add(id);
          for (const station of named(row)) {
            if (!registry[station.slice(0, station.indexOf("/"))]?.metadata.license.redistribution)
              wrong.push(`the history names ${station}, of a source this store doesn't hold`);
            else if (withheld(station))
              wrong.push(`the history names ${station}, which is withheld`);
          }
        }
        for (const row of [...found, ...past]) {
          const times = (["first_seen", "returned", "last_seen", "cleared"] as const).flatMap(
            (name) => {
              const value = (row as Partial<PastRow>)[name];
              return typeof value === "string" ? [[name, Date.parse(value)] as const] : [];
            },
          );
          for (const [name, time] of times)
            if (!(time <= written))
              wrong.push(`${findingId(row)} has a ${name} after the history was written`);
          const at = Object.fromEntries(times) as Partial<Record<string, number>>;
          if (
            at.returned !== undefined &&
            at.first_seen !== undefined &&
            at.first_seen > at.returned
          )
            wrong.push(`${findingId(row)} returned before it was first seen`);
        }
        const before = [...found, ...past].filter((r) => r.first_seen == null).length;
        if (before < FOUND_BEFORE)
          wrong.push(
            `${before} findings have no first_seen, under the ${FOUND_BEFORE} the store held before the times were kept, so those weren't carried`,
          );
        if (wrong.length)
          throw new Error(
            `${wrong.length} problems in the findings' times, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
        console.log(
          `checks.parquet: ${found.length} findings, ${found.filter((r) => r.first_seen != null).length} first found since the times were kept; checks-history.parquet: ${past.length}, ${past.filter((r) => r.cleared === null).length} of them not looked for since`,
        );
      },
    },
  ],
} satisfies Migration;
