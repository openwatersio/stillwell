import {
  flaggedSpan,
  idsOf,
  impossibleDropped,
  type Erratum,
  type ErrataFile,
  type StationRule,
  StoreReadError,
  type StoreReader,
  OUT_OF_SPAN,
  listedOutsideSpan,
} from "../../errata.ts";
import type { StoredStation } from "../../schema.ts";
import { median } from "../../stats.ts";
import { overrides } from "./overrides.ts";

const HOUR_MS = 3_600_000;
/** The week the altitude errata were measured over. */
const WEEK = ["2026-11-08", "2026-11-15"] as const;

/** A station as the store lists it, with a USGS site's altitude kept as `ground_m`; throws where it isn't listed. */
async function listed(
  store: StoreReader,
  id: string,
): Promise<StoredStation & { ground_m?: number }> {
  const station = await store.station(id);
  if (!station) throw new Error(`the store doesn't list ${id}`);
  return station;
}

/** Throws where the store gives a station a NAVD88 or NGVD29 offset, on its own or any epoch. */
async function noOffsets(store: StoreReader, ...ids: string[]): Promise<void> {
  for (const id of ids) {
    const station = await listed(store, id);
    for (const datums of [station.datums, ...station.epochs.map((e) => e.datums)])
      if (datums.NAVD88 !== undefined || datums.NGVD29 !== undefined)
        throw new Error(`the store gives ${id} offsets ${JSON.stringify(datums)}`);
  }
}

/**
 * The gage-height stations the list marks as having an altitude that gives no
 * offsets for `why` (`altitude_unused` in `index.ts`); undecided on a list
 * written before the adapter kept it.
 */
function altitudeUnused(why: "unsurveyed" | "imprecise"): StationRule {
  return {
    where:
      why === "unsurveyed"
        ? "every gage-height station, but for the few whose gage datum the store takes from other evidence, whose site's altitude in `monitoring-locations` shows no survey (levels, GPS or GNSS): an altitude with another `altitude_method_code`, such as a map (M), a digital elevation model (N), lidar (J), an altimeter (A), reported (R) or unknown (U), or with none; or no altitude, with such a method"
        : "every gage-height station, but for the few whose gage datum the store takes from other evidence, whose site's altitude in `monitoring-locations` was surveyed (levels, GPS or GNSS) with an `altitude_accuracy` of a foot or more, or with no accuracy by a method other than differentially corrected or survey-grade GPS",
    test: (s) => (s.altitude_unused === undefined ? null : s.altitude_unused === why),
  };
}

/** The keys of a map in a row as DuckDB gives it, with `entries`. */
const keysOf = (map: unknown): string[] =>
  ((map as { entries?: { key: string }[] } | null)?.entries ?? []).map((d) => d.key);

/** A `stations.parquet` row's offsets, its own and each epoch's, as DuckDB gives a list (`items`) of structs (`entries`). */
function offsetsOf(row: Record<string, unknown>): string[][] {
  const epochs = (row.epochs as { items?: { entries: { datums: unknown } }[] } | null)?.items ?? [];
  return [keysOf(row.datums), ...epochs.map((e) => keysOf(e.entries.datums))];
}

/**
 * Throws unless `stations.parquet` lists a rule's erratum at `example` and at
 * no fewer than `least` stations, none of them with a NAVD88 or NGVD29 offset
 * on its own or any epoch, and at each station the source's list decides the
 * rule for exactly where the list marks it. The members and their rows come
 * from one read of `stations.parquet`, so a publish meanwhile can't mix two.
 * A list written after `stations.parquet` may mark stations the next publish
 * lists, and a file written while it is read isn't one publish's, so then the
 * check can't judge the erratum this run (`StoreReadError`), once the rest
 * has passed.
 */
async function listedWithoutOffsets(
  store: StoreReader,
  e: Erratum,
  example: string,
  least: number,
): Promise<void> {
  const rule = e.rule;
  if (!rule) throw new Error(`${e.id} isn't given by a rule`);
  const before = await store.written("stations.parquet");
  const rows = await store.rows("stations.parquet");
  const written = await store.written("stations.parquet");
  const members = new Set(
    rows.filter((r) => idsOf(r.errata).includes(e.id)).map((r) => String(r.id)),
  );
  if (!members.size)
    throw new Error(
      `stations.parquet lists ${e.id} at no station: one given by a rule is checked at the stations its \`errata\` column lists it at`,
    );
  if (members.size < least)
    throw new Error(
      `stations.parquet lists ${e.id} at ${members.size} stations, fewer than ${least}`,
    );
  if (!members.has(example)) throw new Error(`stations.parquet doesn't list ${e.id} at ${example}`);
  for (const row of rows) {
    if (!members.has(String(row.id))) continue;
    for (const keys of offsetsOf(row))
      if (keys.includes("NAVD88") || keys.includes("NGVD29"))
        throw new Error(
          `stations.parquet gives ${String(row.id)}, listed at ${e.id}, offsets in ${keys.join(", ")}`,
        );
  }
  const list = await store.list(e.source);
  if (!list) throw new Error(`the store has no ${e.source} list`);
  if (before !== written || (written !== null && list.written > written))
    throw new StoreReadError(
      `the ${e.source} list was written after stations.parquet, or stations.parquet while it was read, so the stations the list marks weren't compared with those stations.parquet lists ${e.id} at; check again after the next publish`,
    );
  // Only stations both files hold, and whose list holds what the rule reads: a list written before the adapter kept it has the erratum carry what was published.
  const published = new Set(rows.map((r) => String(r.id)));
  const [unlisted, extra]: string[][] = [[], []];
  for (const station of list.stations) {
    if (!published.has(station.id)) continue;
    const taken = rule.test(station as unknown as Record<string, unknown>, e);
    if (taken === true && !members.has(station.id)) unlisted.push(station.id);
    if (taken === false && members.has(station.id)) extra.push(station.id);
  }
  if (unlisted.length || extra.length)
    throw new Error(
      `stations.parquet lists ${e.id} at stations other than the ${e.source} list marks: missing at ${unlisted.length} (${unlisted.slice(0, 5).join(", ")}), at ${extra.length} it doesn't mark (${extra.slice(0, 5).join(", ")})`,
    );
}

/** A station's median level over `WEEK`; throws where the store holds none. */
async function weekMedian(store: StoreReader, id: string): Promise<number> {
  const rows = await store.levels(id, ...WEEK);
  if (!rows.length)
    throw new Error(`the store holds no ${id} levels from ${WEEK[0]} to ${WEEK[1]}`);
  return median(rows.map((o) => o.level));
}

/** The median of a's hourly median level, plus `addA`, less b's, plus `addB`, over the hours of `span`, `WEEK` by default, both have. */
async function hourlyDifference(
  store: StoreReader,
  [a, addA]: [string, number],
  [b, addB]: [string, number],
  span: readonly [string, string] = WEEK,
): Promise<number> {
  const hourly = async (id: string, add: number) =>
    new Map(
      [...Map.groupBy(await store.levels(id, ...span), (o) => Math.floor(o.time / HOUR_MS))].map(
        ([hour, rows]) => [hour, median(rows.map((o) => o.level)) + add],
      ),
    );
  const [x, y] = [await hourly(a, addA), await hourly(b, addB)];
  const differences = [...x].filter(([h]) => y.has(h)).map(([h, v]) => v - y.get(h)!);
  if (!differences.length)
    throw new Error(`${a} and ${b} share no hours from ${span[0]} to ${span[1]}`);
  return median(differences);
}

/** Throws unless a station's datum offset is defined, and returns it. */
async function datum(store: StoreReader, id: string, name: string): Promise<number> {
  const m = (await listed(store, id)).datums[name];
  if (m === undefined) throw new Error(`the store gives ${id} no ${name} offset`);
  return m;
}

/** Where the station's split in `overrides` falls; throws unless an epoch it counts starts there. */
async function splitAt(store: StoreReader, id: string) {
  const at = overrides.splits![id]![0]!.since;
  const station = await store.station(id);
  if (!station?.epochs.some((e) => e.since === at && (e.state === "open" || e.state === "closed")))
    throw new Error(`${id} has no epoch from ${at}`);
  return Date.parse(at);
}

/** The readings either side of a station's split are on two zeros, `step` meters apart. */
async function steppedAt(store: StoreReader, id: string, step: number) {
  const at = await splitAt(store, id);
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const rows = await store.levels(id, day(at - 86_400_000), day(at + 2 * 86_400_000));
  const before = rows.filter((o) => o.time < at).at(-1);
  const after = rows.find((o) => o.time >= at);
  if (!before || !after) throw new Error(`${id} has no readings on both sides of its split`);
  const moved = after.level - before.level;
  if (Math.abs(moved - step) > 0.005 || before.epoch === after.epoch)
    throw new Error(`${id} steps ${moved.toFixed(3)} m into epoch ${after.epoch}, not ${step}`);
}

// Minimum rows by UTC year in the 35 files inventoried on 12 December 2026.
// Late exports can add rows. Losing a file or its original flags needs review.
export const uncodedHistory: Record<string, Record<number, number>> = {
  "usgs/01411175": {
    2008: 1,
    2009: 2,
    2011: 2,
    2012: 1,
    2014: 2,
    2016: 1,
    2017: 1,
    2018: 2,
    2019: 1,
    2021: 2,
    2023: 1,
    2024: 1,
    2025: 1,
    2026: 1,
  },
  "usgs/03291585": {
    2018: 4355,
    2019: 35040,
    2020: 35129,
    2021: 35024,
    2022: 34878,
    2023: 35040,
    2024: 34733,
    2025: 34959,
    2026: 33117,
  },
  "usgs/07380125": { 2009: 1, 2011: 1, 2012: 1, 2013: 1, 2014: 1, 2015: 1, 2016: 1 },
  "usgs/09429070": { 2022: 21214, 2023: 35152, 2024: 35448, 2025: 39002, 2026: 37179 },
  "usgs/02492200": {},
};

export default {
  errata: [
    {
      id: "usgs-uncoded-point-series",
      stations: Object.keys(uncodedHistory),
      since: "1951-01-01",
      handling: "flagged",
      error:
        "The USGS Points collection includes gage heights with no statistic code. USGS describes the computation as Max At Event Time at 01411175, 02492200 and 07380125 and Unknown at 03291585 and 09429070.",
      response:
        "Stillwell flags archived readings from 1951 onward suspect until the first verified instantaneous time is known at each gauge. A poll corrects the eight UTC days served from live storage, but older daily files can show their original flags until rewritten or removed after compaction.",
      evidence:
        "On 12 December 2026 the USGS time-series-metadata fields computation_identifier and statistic_id for parameter 00065 gave these computations and a null statistic for the series in the station list. The event series 10fd46bb988849c2a6e96366dfd88d4d and b40fa7b782db4935a64fc081b2e50357 had 19 and 7 stored readings. The other series f929232e08d340f1bb68ccfa59092067 and 412061c5ea3447cf882d70a38f122d00 had frequent readings but no confirmed instantaneous statistic. Each station had one epoch and no linked copies. The inventory began in 2008 across these stations. A fifth uncoded series c38a570dae5a488395a9014a6ab3a3dd at 02492200 ended in 1965 and had no stored year. USGS also served approved event maxima outside the inventory at 02492200 on 21 April 1951, 07380125 on 19 May 1980 and 01411175 on 11 December 1992.",
      reported: null,
      async check(store, e) {
        for (const id of e.stations!) {
          // The inventory counts whole years, even when the span ends partway through a day.
          for (const [year, expected] of Object.entries(uncodedHistory[id] ?? {})) {
            const rows = await store.levels(
              id,
              year + "-01-01",
              String(Number(year) + 1) + "-01-01",
            );
            if (rows.length < expected)
              throw new Error(
                `${id} from ${year} has ${rows.length} readings, expected at least ${expected}`,
              );
            if (rows.some((r) => r.source_flag === undefined))
              throw new Error(`${id} from ${year} lost a source flag`);
          }
          await flaggedSpan(store, e, [id], {
            allowEmpty: id === "usgs/02492200",
            requireSourceFlag: true,
          });
        }
      },
    },
    {
      id: "usgs-fill-values",
      stations: OUT_OF_SPAN,
      since: "2026-01-01",
      handling: "dropped",
      error:
        "USGS series send levels no gauge can read, outside the store's span of −500 to 9,000 m. In November 2026 the store held 10 of them in 3 series, all in 2026: −99,999 ft (−30,479.695 m) and values from −3,032 to −34,253 m.",
      response:
        "The store leaves out a level outside its span (`SPAN_M` in src/span.ts) wherever it fetches levels, and requalify drops any it holds. Backfill writes a year of nothing else as its rows flagged `bad`, and requalify and compaction keep such a file, with a warning.",
      evidence:
        "November 2026. A scan of the range of levels in every year file of every source in the store (335,320 files) found 383 holding a level outside the span, which were then read in full; each of them also has a `bad` value, as QC flags every level outside the span.",
      check: (store, e) =>
        listedOutsideSpan(store, e, [
          ["usgs/08042515", 2026],
          ["usgs/09519800", 2026],
          ["usgs/16620500", 2026],
        ]),
    },
    {
      id: "usgs-discontinued-series-end",
      stations: [
        "usgs/07047932",
        "usgs/07077700",
        "usgs/07349500",
        "usgs/08329700",
        "usgs/08329720",
        "usgs/08329835",
        "usgs/08329840",
        "usgs/08329870",
        "usgs/083299377",
        "usgs/08330200",
      ],
      handling: "corrected",
      error:
        "The series metadata of these gauges gives an end date after their last value, as late as the day it's read at 07047932, though the series are over: their newest rows are empty and qualified DISCONTINUED. At 07047932 every row since 1 October 2025 is one.",
      response:
        "The store reads each series' newest row, and a station whose series ends in an empty DISCONTINUED row isn't live.",
      evidence:
        "The series metadata, `latest-continuous` and `continuous` for the ten gauges, read on 28 and 29 November 2026.",
      check: async (store, e) => {
        for (const id of e.stations!) {
          const station = await store.station(id);
          if (!station) throw new Error(`the store doesn't list ${id}`);
          if (station.live) throw new Error(`${id} is listed live`);
        }
      },
    },
    {
      id: "usgs-undated-gage-changes",
      stations: [
        "usgs/06207500",
        "usgs/07263883",
        "usgs/08098295",
        "usgs/08111056",
        "usgs/08111070",
        "usgs/08117857",
        "usgs/08117858",
        "usgs/09505400",
        "usgs/09505800",
        "usgs/09510200",
      ],
      since: "2026-11-05",
      until: "2026-11-17",
      handling: "corrected",
      error:
        "USGS dates none of a gage's changes of series or of listed altitude, so a refresh can say only that the change came after the last refresh that saw the old series and before the one that saw the new. At these ten gages that left the readings between 14:12 UTC on 5 November 2026 and 14:19 on the 16th outside every epoch's span. Eight changed only the series ID, or restated the altitude of a zero that didn't move (06207500 and 09505400). 09505800's new series starts at 22:45 on 10 November, with a step in gage height and a new altitude. 07263883 moved from its headwater series, which stopped on 8 November, to its tailwater series, which stopped on 2 October.",
      response:
        "The eight that kept their zero have the new epoch rejected, so the old one holds the readings. 09505800's new epoch starts at 22:45 on 10 November, and 07263883's old epoch holds until its headwater's last reading, 20:15 on 8 November. At 07263883 and 09505800 the old epoch's readings stay in its own files and outside the combined series: 07263883's later epoch was opened for the tailwater, another water level, and how far 09505800's zero moved isn't known, so neither is joined or converted. 07263883 is listed on its headwater, whose later readings go to the later epoch. Each decision's note in `overrides` gives its evidence.",
      evidence:
        "USGS's current series for each gage against the readings stored for each epoch, to 0.1 mm, the step in gage height across the gap, and NGS's VERTCON 3.0 for the two altitudes in NGVD29, read on 21 November 2026.",
      check: async (store, e) => {
        const these = Object.entries(overrides.epochs ?? {}).filter(([key]) =>
          key.endsWith(" 2026-11-16T14:19:07Z"),
        );
        const decided = these.map(([key]) => key.split(" ")[0]!);
        if (decided.sort().join() !== [...e.stations!].sort().join())
          throw new Error(
            `the decisions in overrides name ${decided.join(", ")}, not the entry's stations`,
          );
        for (const [key, decision] of these) {
          const id = key.split(" ")[0]!;
          const { epochs } = await listed(store, id);
          const start = key.slice(id.length + 1);
          if (decision.reject && !epochs.some((x) => x.state === "rejected" && x.since === start))
            throw new Error(`${id} has no rejected epoch starting at ${start}`);
          if (decision.since) {
            const at = epochs.findIndex((x) => x.since === decision.since);
            if (at < 1 || epochs[at - 1]!.until !== decision.since)
              throw new Error(
                `${id} has no epoch starting at ${decision.since} after one ending then`,
              );
          }
        }
      },
    },
    {
      id: "usgs-unsurveyed-altitudes",
      stations: altitudeUnused("unsurveyed"),
      handling: "avoided",
      error:
        "`monitoring-locations` gives one `altitude` per site, which the store reads as the gage datum's, but at sites where `altitude_method_code` says it was interpolated from a map (M) or a digital elevation model (N), taken from lidar (J) or an altimeter (A), it's the ground at the site's coordinates. At First Mallard Branch in Suisun Marsh (381142122015801) the altitude is 6 ft from a DEM while the gage height averages 27 ft, putting tidal water 10 m above NAVD88's zero. At tidal sites, 17 of 38 offsets from such altitudes put the water more than 2 m from NAVD88's zero, against 10 of 223 from surveyed ones. In November 2026, 2,690 of the 12,703 USGS gage-height stations the store held a USGS offset for had an altitude whose method isn't a survey (levels, GPS or GNSS), 2,328 of them M or N.",
      response:
        "A station whose altitude wasn't surveyed has no offsets, and a refresh clears the ones the store held for a station it lists. Its altitude is kept as the site's ground for the tidal judgment's sea-level guard only. Each refresh marks such a station in the USGS list, and the erratum is at every station it marks.",
      evidence:
        "Each USGS station's `altitude_method_code` and the mean of its stored levels over the 7 days to 15 November 2026 (the last year file for one not live), November 2026.",
      // First Mallard Branch keeps its 6 ft DEM altitude as ground, under water that reads about 27 ft; checked before
      // the comparison with the list, which may not be judged this run, so a failure here isn't hidden by that.
      check: async (store, e) => {
        const { ground_m } = await listed(store, "usgs/381142122015801");
        if (ground_m === undefined || Math.abs(ground_m - 6 * 0.3048) > 0.01)
          throw new Error(`the store keeps First Mallard Branch's ground as ${ground_m}, not 6 ft`);
        const level = await weekMedian(store, "usgs/381142122015801");
        if (level < 7)
          throw new Error(`First Mallard Branch's median level is ${level} m, not about 27 ft`);
        await listedWithoutOffsets(store, e, "usgs/381142122015801", 1000);
      },
    },
    {
      id: "usgs-imprecise-altitudes",
      stations: altitudeUnused("imprecise"),
      handling: "avoided",
      error:
        "`monitoring-locations` gives some altitudes found by a survey method with an `altitude_accuracy` of a foot or more, up to 141 ft, against 0.1 to 0.2 ft at most surveyed sites: 35 of 170 sites with plain GPS (G), 28 of 513 with differentially corrected GPS (D) and 4 of 52 with survey-grade GPS (F), and among sites with levels or survey-grade GNSS (L, W, X, Y, Z) that the store held offsets for, 119. An altitude that far out isn't a usable gage datum.",
      response:
        "A surveyed altitude counts as the gage datum only with an accuracy under a foot, or, where none is given, from differentially corrected or survey-grade GPS. A station whose altitude doesn't has no offsets, and a refresh clears the ones it held: in November 2026 that was 183 stations (35 G, 25 D, 4 F, 67 L, 31 X, 11 Z, 7 Y and 3 W). Each refresh marks such a station in the USGS list, and the erratum is at every station it marks.",
      evidence:
        "Each USGS site's `altitude_method_code` and `altitude_accuracy` from `monitoring-locations`, November 2026.",
      check: (store, e) => listedWithoutOffsets(store, e, "usgs/01173000", 50),
    },
    {
      id: "usgs-boston-dam-datums",
      stations: ["usgs/422206071033901", "usgs/422340071043201"],
      handling: "corrected",
      error:
        "USGS lists the Charles River below the New Charles River Dam (422206071033901) and the Mystic River below the Amelia Earhart Dam (422340071043201) at -5 ft NAVD88 from a digital elevation model, but their gage heights average 107.3 ft: the gages read the Metropolitan District Commission datum, as the Charles River Dam gage (01104715) does, which USGS lists at a surveyed -106.68 ft NAVD88.",
      response:
        "Both are given NAVD88 -32.516 m (-106.68 ft) in `GAGE_DATUMS`. With it they read 4 and 5 cm below NOAA's Boston gauge (8443970) in its NAVD88, with 1 cm spread.",
      evidence:
        "1,678 and 335 readings shared with NOAA's Boston gauge, 8 to 15 November 2026; USGS's altitude for 01104715.",
      check: async (store, e) => {
        const boston = await datum(store, "coops/8443970", "NAVD88");
        for (const id of e.stations!) {
          const navd88 = await datum(store, id, "NAVD88");
          if (Math.abs(navd88 + 32.516) > 0.001)
            throw new Error(`the store gives ${id} NAVD88 ${navd88}, not −32.516 m`);
          const below = await hourlyDifference(store, [id, navd88], ["coops/8443970", boston]);
          if (below < -0.08 || below > -0.01)
            throw new Error(
              `${id} reads ${below.toFixed(3)} m from Boston in NAVD88, not 4 or 5 cm below`,
            );
        }
      },
    },
    {
      id: "usgs-gage-reads-elevation",
      stations: [
        "usgs/01389802",
        "usgs/02266291",
        "usgs/02266292",
        "usgs/02266295",
        "usgs/02266296",
        "usgs/02272701",
        "usgs/02321975",
        "usgs/02400175",
        "usgs/02492100",
        "usgs/05548185",
        "usgs/07250550",
        "usgs/07263450",
        "usgs/07263708",
        "usgs/07288800",
        "usgs/07359000",
        "usgs/08065500",
        "usgs/08180990",
        "usgs/09328990",
        "usgs/09429495",
        "usgs/09469000",
        "usgs/11507200",
        "usgs/15278000",
        "usgs/182827067040500",
        "usgs/423000088164401",
      ],
      handling: "avoided",
      error:
        "At these sites the gage height is the water's elevation itself, close to the ground's altitude in USGS's 3DEP elevation model, while `monitoring-locations` gives a surveyed altitude near the same value, so adding the altitude counts the elevation twice: San Carlos Reservoir (09469000) reads 2,448.5 ft with an altitude of 2,502 ft, and the Colorado above the Dirty Devil (09328990) reads Lake Powell's 3,568 ft with an altitude of 3,785 ft.",
      response:
        "No offsets, by `GAGE_DATUMS`, since nothing says which vertical datum the gage reads.",
      evidence:
        "Each site's mean stored level over the 7 days to 15 November 2026 (the last year file for one not live) against its altitude and the 3DEP ground at its coordinates, November 2026.",
      // The gage height itself is near the altitude, as an elevation would be.
      check: async (store) => {
        for (const id of ["usgs/09469000", "usgs/09328990"]) {
          await noOffsets(store, id);
          const { ground_m } = await listed(store, id);
          const level = await weekMedian(store, id);
          if (ground_m === undefined || Math.abs(level - ground_m) > 100)
            throw new Error(`${id} reads ${level} m against an altitude of ${ground_m} m`);
        }
      },
    },
    {
      id: "usgs-altitude-contradicts-levels",
      stations: [
        "usgs/08015910",
        "usgs/08470500",
        "usgs/08474395",
        "usgs/11312676",
        "usgs/11313405",
        "usgs/11313433",
      ],
      handling: "avoided",
      error:
        "These sites' surveyed altitudes put their water where other gauges show it isn't. Brazos Santiago Pass (08474395) reads 0.68 m below NOAA's co-located gauge (8779749) in its NAVD88. Middle River (11312676), Old River at Bacon Island (11313405) and Dutch Slough (11313433), listed at 0.0 ft NAVD88, read 2.9 to 5.2 ft above Old River near Byron (11313315) on the same tidal channels. The Calcasieu at Moss Bluff, Louisiana (08015910), and Arroyo Colorado at FM 106, Texas (08470500), read 51 and 28 ft above water the 3DEP model shows near 0 ft.",
      response: "No offsets, by `GAGE_DATUMS`.",
      evidence:
        "Hourly means shared with the neighbors named over the 7 days to 15 November 2026, and 3DEP ground at the Calcasieu and Arroyo Colorado sites, November 2026.",
      check: async (store, e) => {
        await noOffsets(store, ...e.stations!);
        const brazos = await listed(store, "usgs/08474395");
        if (brazos.ground_m === undefined)
          throw new Error("the store keeps no altitude for Brazos Santiago Pass");
        const below = await hourlyDifference(
          store,
          ["usgs/08474395", brazos.ground_m],
          ["coops/8779749", await datum(store, "coops/8779749", "NAVD88")],
        );
        if (Math.abs(below + 0.68) > 0.1)
          throw new Error(
            `Brazos Santiago Pass reads ${below.toFixed(3)} m from NOAA's gauge in NAVD88, not 0.68 m below`,
          );
        // At 0.0 ft NAVD88, as USGS lists them, their levels are NAVD88 heights.
        const byron = await datum(store, "usgs/11313315", "NAVD88");
        for (const id of ["usgs/11312676", "usgs/11313405", "usgs/11313433"]) {
          const above = await hourlyDifference(store, [id, 0], ["usgs/11313315", byron]);
          if (above < 0.8 || above > 1.7)
            throw new Error(
              `${id} reads ${above.toFixed(3)} m above Old River near Byron, not 2.9 to 5.2 ft`,
            );
        }
      },
    },
    {
      id: "usgs-altitude-contradicts-crms",
      stations: ["usgs/292859090004000"],
      handling: "avoided",
      error:
        "Barataria Waterway south of Lafitte, Louisiana (292859090004000) is listed at 0.0 ft NAVD88, which puts its water 1.38 to 1.40 m above three CRMS gauges (CRMS0232-H01, CRMS0237-H01 and CRMS4690-H01) in the same marsh, each in its own NAVD88.",
      response: "No offsets, by `GAGE_DATUMS`.",
      evidence:
        "Hourly levels of the site and each gauge over the latest year the store holds for both (2020 for CRMS0232 and CRMS4690, 2014 for CRMS0237, after CRMS's 2013 change of geoid), where the differences have 1.7 to 3.1 cm spread and means of 1.40, 1.39 and 1.38 m.",
      check: async (store, e) => {
        // Each gauge's latest year with the site's, from the pairs the evidence compares.
        for (const [crms, year] of [
          ["CRMS0232-H01", 2020],
          ["CRMS0237-H01", 2014],
          ["CRMS4690-H01", 2020],
        ] as const) {
          const above = await hourlyDifference(
            store,
            [e.stations![0]!, 0],
            [`crms/${crms}`, 0],
            [`${year}-01-01`, `${year + 1}-01-01`],
          );
          if (above < 1.3 || above > 1.5)
            throw new Error(
              `usgs/292859090004000 reads ${above.toFixed(3)} m above ${crms} in ${year}, not 1.38 to 1.40 m`,
            );
        }
        await noOffsets(store, ...e.stations!);
      },
    },
    {
      id: "usgs-wild-rice-high-readings",
      stations: ["usgs/05051530"],
      since: "2026-11-12",
      until: "2026-11-13",
      handling: "corrected",
      error:
        "Red River of the North near Wild Rice, North Dakota, published ten gage heights of 1,310.72 ft (399.5075 m), every 15 minutes from 16:00 to 18:15 UTC on 12 November 2026, as Provisional. The readings either side are 24.07 ft at 15:45 and 24.16 ft at 18:30. USGS has since withdrawn the ten and serves nothing at those times.",
      response:
        "A refetch of 2026 leaves what USGS serves, so the station has no readings from 16:00 to 18:15 that day.",
      evidence:
        "The ten were stored as `bad` with the source flag `preliminary`. USGS's series for the station (gage height, `continuous`, series 33796c97), read on 30 November 2026, serves every other stored time of 2026 and none of the ten.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        const times = (await store.levels(id, e.since!, e.until!)).map((o) => o.time);
        const [from, to] = [Date.parse("2026-11-12T16:00:00Z"), Date.parse("2026-11-12T18:30:00Z")];
        const inside = times.filter((t) => t >= from && t < to).length;
        if (inside)
          throw new Error(`${id} holds ${inside} levels from 16:00 to 18:15 on ${e.since}`);
        // The readings either side, so a day the store lost doesn't pass.
        for (const t of [from - 15 * 60_000, to])
          if (!times.includes(t))
            throw new Error(`${id} has no level at ${new Date(t).toISOString()}`);
      },
    },
    {
      id: "usgs-marked-zero-moves",
      stations: [
        "usgs/01029500",
        "usgs/03115400",
        "usgs/03259000",
        "usgs/03262700",
        "usgs/03269500",
        "usgs/03351350",
        "usgs/05078500",
        "usgs/06803520",
        "usgs/08150700",
        "usgs/08412500",
        "usgs/14354200",
      ],
      since: null,
      until: null,
      handling: "kept",
      error:
        "At these eleven gages the gage height moves to another zero partway through one series, with the series ID unchanged. USGS marks a few of the readings `DATUMCHANGE` or `DIFFDATUM`, on either side of the move or both, so the mark doesn't say which zero a reading is on.",
      response:
        "Each record splits into a datum epoch at the first reading on the new zero. Neither side is converted, so the earlier epoch stays out of the combined series, readable on its own zero. The later epoch keeps the altitude USGS lists today, which nothing independent confirms against the new zero, and the earlier one keeps none. The marked readings that have been read are taken into the epoch their time falls in; a mark anywhere else still fails the fetch. The values stay as served. USGS no longer serves part of 25 to 27 September 2026 at 08412500, so the store's readings for those times stay in the earlier epoch's files, outside the series.",
      evidence:
        "USGS's gage height and discharge (`continuous`, parameters 00065 and 00060), read on 30 November and 3 December 2026: at each gage the gage height steps between two readings while discharge holds. Each step is in the station's note in `overrides`.",
      reported: null,
      report:
        "Not sent. To ask USGS: how far each gage's zero moved, and what the `DATUMCHANGE` and `DIFFDATUM` marks on single readings say about the readings around them.",
      check: async (store) => {
        for (const [id, step] of [
          ["01029500", 0.0213],
          ["03115400", -0.253],
          ["03259000", 0.2865],
          ["03262700", 0.0975],
          ["03269500", 0.6888],
          ["03351350", 2.1427],
          ["05078500", 0.9845],
          ["06803520", 3.048],
          ["08150700", 1.5179],
          ["08412500", 1.524],
          ["14354200", 0.2865],
        ] as const)
          await steppedAt(store, `usgs/${id}`, step);
      },
    },
    {
      id: "usgs-unmarked-zero-moves",
      stations: ["usgs/02176603", "usgs/08075500", "usgs/11455315"],
      since: null,
      until: null,
      handling: "kept",
      error:
        "At these three gages the gage height moves to another zero with no mark and no change of series: 1.40 m down at 08075500 on 1 October 2016, 5.16 to 5.19 m down at 11455315 on 20 September 2018, and about 2.9 m down at 02176603 across a gap from 2013 to 2023.",
      response:
        "Each record splits into a datum epoch at the first reading on the new zero, which at 02176603 is the first after the gap. 11455315's earlier epoch converts by −5.188 m. USGS no longer serves 13 November to 3 December 2023 at 11455315, so the store's readings for those days stay in the earlier epoch's files, outside the series. The other two aren't converted, so their earlier epochs stay out of the combined series, readable on their own zeros. The later epoch keeps the altitude USGS lists today, which nothing independent confirms against the new zero, and the earlier one keeps none. The values stay as served.",
      evidence:
        "USGS's gage height (`continuous`, parameter 00065), read on 3 December 2026. At 08075500 a recession of 0.04 to 0.08 ft every 15 minutes (6.43, 6.37, 6.33 ft) breaks by 4.60 ft to 1.73 ft at 05:00 UTC, local midnight at the start of the 2017 water year, and goes on (1.66, 1.58 ft); the site serves no discharge then. At 11455315 gage height goes from 23.09 ft at 07:45 to 6.16 ft at 08:00 while the tidal discharge goes from −8,000 to −7,690 cfs. CDEC relays that gage and stayed on the old zero until October 2019 (`cdec-lib-2019-zero`): it equals USGS from February 2015 to June 2017 and is 5.188 m above it from February to September 2019. CDEC holds nothing in between, when the gage stays 5.31 to 5.32 m above `usgs/11455350` by half-year from September 2017 to September 2018, as from 2015, so its zero held until the move, to within the 5 cm between years that the check allows against that neighbor. At 02176603, a tide gauge, the yearly median is 3.03 m in 2012 and 0.23 m in 2024, while NOAA's Charleston gauge (`coops/8665530`) reads 1.83 and 1.95 m. No neighbor on 08075500's water was compared, and the one for 02176603 dates the move no closer than the gap.",
      reported: null,
      report:
        "Not sent. To ask USGS: whether these are changes of gage datum, and how large the ones at 08075500 and 02176603 are.",
      check: async (store) => {
        for (const [id, step] of [
          ["08075500", -1.4021],
          ["11455315", -5.1603],
        ] as const)
          await steppedAt(store, `usgs/${id}`, step);
        // The record resumes after ten years, so it's compared by year against Charleston, which didn't move.
        await splitAt(store, "usgs/02176603");
        const year = async (id: string, y: number) =>
          median((await store.levels(id, `${y}-01-01`, `${y + 1}-01-01`)).map((o) => o.level));
        const moved =
          (await year("usgs/02176603", 2012)) -
          (await year("usgs/02176603", 2024)) -
          ((await year("coops/8665530", 2012)) - (await year("coops/8665530", 2024)));
        if (!(moved > 2.7 && moved < 3.1))
          throw new Error(
            `usgs/02176603 moved ${moved.toFixed(2)} m against Charleston, not about 2.9`,
          );
        // The conversion rests on CDEC's equality to 2017 and on the zero holding from there to the move.
        const gage = ["usgs/11455315", 0] as [string, number];
        const cdec = await hourlyDifference(
          store,
          gage,
          ["cdec/LIB", 0],
          ["2015-03-01", "2017-03-01"],
        );
        const neighbor = (span: [string, string]) =>
          hourlyDifference(store, gage, ["usgs/11455350", 0], span);
        const drift =
          (await neighbor(["2017-09-01", "2018-09-01"])) -
          (await neighbor(["2015-03-01", "2016-03-01"]));
        if (!(Math.abs(cdec) < 0.005 && Math.abs(drift) < 0.05))
          throw new Error(
            `usgs/11455315 is ${cdec.toFixed(3)} m from CDEC's copy to 2017 and drifts ${drift.toFixed(3)} m against usgs/11455350`,
          );
        const liberty = await store.station("usgs/11455315");
        if (liberty?.epochs[0]?.to_current !== -5.188)
          throw new Error("usgs/11455315's earlier epoch doesn't convert by −5.188 m");
      },
    },
  ],
  questions: [
    {
      id: "usgs-point-computation",
      stations: Object.keys(uncodedHistory),
      question:
        "Which computation and time convention apply to each of the five series listed in usgs-uncoded-point-series? If any report instantaneous gage height, when did those readings begin in UTC?",
      why: "We can then distinguish instantaneous readings from event maxima and narrow the suspect interval at each gauge.",
      meanwhile:
        "We keep the archived readings flagged suspect and require statistic 00011 for new readings.",
    },
  ],
  retired: ["usgs-gila-painted-rock-high-readings"],
} satisfies ErrataFile;
