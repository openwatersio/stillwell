import { FILES } from "../store/files.ts";
import { checkFile, readColumns, readTogether } from "../store/parquet.ts";
import { readSteps } from "../store/days.ts";
import { readYears } from "../store/years.ts";
import { sources as registry } from "../sources/index.ts";
import { withheldReason } from "../withhold.ts";
import { checksPath, daysPath, stationsPath, stepsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/**
 * The public store's sources on 2026-12-07, each scanned by a step of its own; a source added
 * later is scanned by Monthly.
 */
const SOURCES = [
  "bodc",
  "bom",
  "bsh",
  "cco",
  "cdec",
  "cmems",
  "coops",
  "crms",
  "dmi",
  "dwr",
  "ea",
  "eccc",
  "eccc-wateroffice",
  "gesla",
  "imas-tasmania",
  "ispra",
  "jma",
  "jodc",
  "kartverket",
  "linz",
  "marine-institute",
  "pegelonline",
  "refmar",
  "rws",
  "sfwmd",
  "smhi",
  "uhslc",
  "unam",
  "usace",
  "usgs",
];

/**
 * The sources with the most year files, whose first scan reads more than one step's budget can: each later
 * step reads on from where the one before stopped. A step reads for 240 minutes of its 360, leaving the
 * rest for the merge, the upload and the rules, which save nothing until they're done.
 */
const LARGE = ["gesla", "usgs"];

/** A list column as DuckDB returns it. */
const list = (value: unknown): string[] =>
  (value as { items?: string[] } | null)?.items ?? (value as string[] | null) ?? [];

/**
 * Controls the check requires, two zero steps with no erratum or epoch for them (read 2026-12-07): usgs/11336685
 * reads about 1.3 m lower from December 2023 than to September 2014, with no value between, and usgs/08017118
 * about 1 m higher after a gap from August to October 2020. Each has a `level_across_gap` and a `datum_jump`
 * row.
 */
const CONTROLS = ["usgs/08017118", "usgs/11336685"];

// The first scan reads the days of every year file in the store into each source's days.parquet, runs both
// zero-step rules over every station epoch into its steps.parquet, and publish lists the steps nothing settles in
// checks.parquet. Monthly keeps both files after that, reading only the year files that changed. A step fails
// on a year file it can't read, naming it; a station its source's last scan left unscanned, by such a file, a
// mark a stopped run left or an inventory row without a version, fails the check, which names it. Once the
// file reads, or the inventory is rebuilt (`inventory <source> --rebuild-inventory`), run
// `steps <source> --budget 300` and `publish` from the Ingest workflow, then retry. Whether the scan reached a
// station is the scan's own `unscanned` rows, not `steps_unscanned`, which also names stations waiting for a
// split's files; the live inventory, which compaction, backfills and Monthly write while the migration runs,
// fails the check only where a source has no days for any earlier year.
export default {
  description: "Scan every station for zero steps and list them in checks.parquet",
  touches: SOURCES,
  steps: [
    ...SOURCES.flatMap((source) =>
      Array.from({ length: LARGE.includes(source) ? 4 : 1 }, () => ({
        ingest: `steps ${source} --budget 240`,
        timeout: 360,
      })),
    ),
    { ingest: "publish" },
    {
      check:
        "every source has days.parquet and steps.parquet as defined, days for its earlier years where its inventory lists any, and no unscanned row; checks.parquet has no steps_unread row for these sources, each zero-step row names a listed station with a step beyond its threshold, and both controls have a level_across_gap and a datum_jump row",
      async verify(store) {
        const problems: string[] = [];
        for (const source of SOURCES)
          for (const [path, file] of [
            [daysPath(store, source), FILES.days],
            [stepsPath(store, source), FILES.steps],
          ] as const)
            problems.push(...(await checkFile(path, file)).map((p) => `${path}: ${p}`));
        // A source whose inventory lists earlier years has days for them: a scan that read nothing
        // fails. A file written since its source's scan, such as a newly listed station's
        // backfilled history, is counted and read at the next scan.
        const thisYear = new Date().getUTCFullYear();
        const since: string[] = [];
        for (const source of SOURCES) {
          const held = (id: string) => withheldReason(registry[source]!, id) !== null;
          const days = new Set(
            (await readColumns(daysPath(store, source), ["id", "epoch", "year"], "id")).map(
              (r) => `${String(r.id)} ${Number(r.epoch)} ${Number(r.year)}`,
            ),
          );
          const earlier = [...((await readYears(store, source))?.values() ?? [])].filter(
            (r) => r.year !== null && r.year < thisYear && !held(r.id),
          );
          const missing = earlier.filter((r) => !days.has(`${r.id} ${r.epoch} ${r.year}`));
          if (earlier.length && missing.length === earlier.length)
            problems.push(`${source}: none of its ${earlier.length} earlier year files has days`);
          else if (missing.length) since.push(`${source} ${missing.length}`);
          const unscanned = ((await readSteps(store, source)) ?? [])
            .filter((s) => s.rule === "unscanned")
            .map((s) => s.station);
          if (unscanned.length)
            problems.push(`${source}'s scan didn't reach ${unscanned.join(", ")}`);
        }
        if (problems.length)
          throw new Error(
            `${problems.length} problems, such as: ${problems.slice(0, 5).join("; ")}`,
          );
        const [checks, stations] = await readTogether([checksPath(store), stationsPath(store)]);
        const listed = new Set(stations!.map((s) => String(s.id)));
        const wrong: string[] = [];
        const counts = new Map<string, number>();
        for (const row of checks!) {
          const finding = String(row.finding);
          // Only this migration's sources: one registered since is scanned by Monthly.
          if (finding === "steps_unread" && SOURCES.includes(String(row.station).split("/")[0]!))
            wrong.push(`${finding}: ${list(row.stations).join(", ") || String(row.station)}`);
          if (finding !== "level_across_gap" && finding !== "datum_jump") continue;
          const id = String(row.station);
          counts.set(finding, (counts.get(finding) ?? 0) + 1);
          if (!listed.has(id)) wrong.push(`${finding} names ${id}, which stations.parquet lacks`);
          const [step, threshold] = [Number(row.step_m), Number(row.threshold_m)];
          if (!(Math.abs(step) > threshold))
            wrong.push(`${id}: a ${finding} of ${step} m isn't beyond its ${threshold} m`);
        }
        for (const id of CONTROLS)
          for (const rule of ["level_across_gap", "datum_jump"])
            if (!checks!.some((r) => r.finding === rule && r.station === id))
              wrong.push(`no ${rule} row for ${id}, whose level moves across a gap`);
        if (since.length)
          console.log(`year files written since their source's scan: ${since.join(", ")}`);
        console.log(
          `checks.parquet: ${counts.get("level_across_gap") ?? 0} level_across_gap and ${counts.get("datum_jump") ?? 0} datum_jump rows`,
        );
        if (wrong.length)
          throw new Error(`${wrong.length} problems, such as: ${wrong.slice(0, 5).join("; ")}`);
      },
    },
  ],
} satisfies Migration;
