import { FROM_LAST_YEAR_M } from "../fit/datums.ts";
import type { StoredStation } from "../schema.ts";
import { readAnalysis, standingLevel, type Analysis } from "../store/analysis.ts";
import { lastWritten, readStationList, writtenIfAny } from "../store/parquet.ts";
import { analysisPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** Rounded as the rule rounds it. */
const round = (m: number) => Math.round(m * 1e4) / 1e4;

/**
 * The published stations whose mean sea level, their fit's or one carried from
 * a linked series, stands over `FROM_LAST_YEAR_M` from the last year of levels
 * their analysis measured on their current zero, and how many were tested and
 * hold a carried one within it. A station's own source's set isn't tested, nor
 * a station without such a level.
 */
export function offLevels(
  stations: StoredStation[],
  analysis: ReadonlyMap<string, Pick<Analysis, "level_m" | "level_epoch">>,
): { wrong: string[]; tested: number; carried: number } {
  const wrong: string[] = [];
  let [tested, carried] = [0, 0];
  for (const s of stations) {
    const [offset, from] = [s.datums.MSL, s.datums_source?.MSL];
    const level = standingLevel(analysis.get(s.id), s);
    if (offset === undefined || level === null || (from !== "fit" && from !== "computed")) continue;
    tested++;
    const gap = round(Math.abs(-offset - level));
    if (gap > FROM_LAST_YEAR_M)
      wrong.push(`${s.id}: its ${from} mean sea level stands ${gap} m from its levels`);
    else if (from === "computed") carried++;
  }
  return { wrong, tested, carried };
}

/** The sources with stations of more than one epoch whose level names none, which the rule can't use until it is measured again. */
const SPLIT = [
  "cdec",
  "cmems",
  "coops",
  "crms",
  "dmi",
  "dwr",
  "jodc",
  "linz",
  "pegelonline",
  "refmar",
  "rws",
  "uhslc",
  "usgs",
];

// Sets and chart datums are worked out at publish, so the rule reaches `stations.parquet` at the next one. A
// level stands only on the zero of the epoch it names, and a row written before the epoch was kept names none,
// so the stations of more than one epoch are judged again first: `analyze` takes each one due, as those are.
// This then publishes and reads the rule back from `stations.parquet` and each source's `analysis.parquet`.
// Analysis runs in its source's group beside the store's publishes, so a source whose analysis is newer than
// `stations.parquet`, or is written while it is read, is left out rather than tested against levels publish
// didn't see.
export default {
  description:
    "Carry no tidal datums to a station whose levels stand apart from their mean sea level",
  touches: SPLIT,
  steps: [
    ...SPLIT.map((source) => ({ ingest: `analyze ${source}` })),
    { ingest: "publish" },
    {
      check: `no station's mean sea level from its fit or a linked series stands over ${FROM_LAST_YEAR_M} m from its last year of levels, some stations hold a carried one within that, and every level in the sources judged again stands on its station's current zero`,
      async verify(store) {
        const path = stationsPath(store);
        const before = await lastWritten(path);
        const stations = (await readStationList(path)) ?? [];
        if ((await lastWritten(path)) !== before)
          throw new Error("stations.parquet was written while it was read");
        const analysis = new Map<string, Analysis>();
        const newer: string[] = [];
        for (const source of new Set(stations.map((s) => s.source))) {
          const file = analysisPath(store, source);
          // Only a source with no analysis has nothing to read: a read that fails stops the check.
          const written = await writtenIfAny(file);
          if (written === null) continue;
          const rows = await readAnalysis(store, source);
          if (written > before || (await writtenIfAny(file)) !== written) {
            newer.push(source);
            continue;
          }
          for (const [id, row] of rows) analysis.set(id, row);
        }
        const { wrong, tested, carried } = offLevels(stations, analysis);
        if (wrong.length)
          throw new Error(
            `${wrong.length} stations hold a mean sea level apart from their levels, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
        // A level the rule can't use, which the analyze steps measure again.
        const unnamed = stations.filter((s) => {
          const row = analysis.get(s.id);
          return (
            SPLIT.includes(s.source) &&
            row &&
            row.level_m !== null &&
            standingLevel(row, s) === null
          );
        });
        if (unnamed.length)
          throw new Error(
            `${unnamed.length} stations have a level that doesn't stand on their current zero, such as: ${unnamed
              .slice(0, 5)
              .map((s) => s.id)
              .join(", ")}`,
          );
        const said = `${tested} stations hold a mean sea level from a fit or a linked series within ${FROM_LAST_YEAR_M} m of their last year of levels, ${carried} of them a carried one${newer.length ? `; left out ${newer.join(", ")}, analyzed since` : ""}`;
        // A read that came back short would pass with nothing tested.
        if (!carried) throw new Error(said);
        console.log(said);
      },
    },
  ],
} satisfies Migration;
