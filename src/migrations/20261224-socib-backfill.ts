import type { Migration } from "../jobs/migrations.ts";
import { Flag } from "../schema.ts";
import { errata } from "../sources/index.ts";
import { metadata } from "../sources/socib/index.ts";
import { checkPublishedErrata } from "../store/errata-reader.ts";
import { readObservationFile, readPublishedStations } from "../store/parquet.ts";
import { seriesPath, stationsPath } from "../store/paths.ts";
import { readYears, type YearRow } from "../store/years.ts";

/** Each gauge's datum epochs in order: the first year of its files, and the levels a local run found in each year's. */
export const COUNTS: Record<string, [from: number, levels: number[]][]> = {
  Station_Andratx: [[2023, [184_570, 525_243, 498_956, 507_519]]],
  Station_ColoniaSantPere: [[2024, [148_963, 340_513, 15_264]]],
  Station_Pollensa: [
    [2012, [418_317, 272_823]],
    [2013, [156_010]],
    [2013, [50_879, 512_391, 407_162, 365_294]],
    [2016, [14_180, 367_762, 514_996, 460_941, 11_912]],
    [2022, [283_842, 523_118, 525_388, 500_854, 126_420]],
  ],
  Station_PortoCristo: [
    [2024, [174_116, 396_008, 300_995]],
    [2026, [79_326]],
  ],
  Station_SantAntoni: [
    [
      2015,
      [
        356_291, 482_165, 468_773, 253_587, 405_511, 523_241, 517_965, 512_101, 513_867, 501_481,
        509_410, 73_238,
      ],
    ],
    [2026, [307_841]],
  ],
  Station_SaRapita: [
    [2011, [49_610, 490_637, 410_238, 253_429, 245_015]],
    [
      2015,
      [
        67_939, 509_234, 501_082, 440_147, 509_282, 524_121, 494_710, 481_057, 517_374, 525_823,
        504_195, 112_659,
      ],
    ],
  ],
};

/** When the counts were taken. The newest files still grow after it, and a run in a later year also finds that year's. */
export const COUNTED = Date.parse("2026-12-24T00:00Z");

/** Levels as SOCIB's files give them, in meters and with SOCIB's flag: at the turn of a year, around each handover from the release, and at levels it flags bad. */
const SAMPLES: [station: string, epoch: number, time: string, level: number, flag: Flag][] = [
  ["Station_Andratx", 1, "2024-01-01T00:00Z", 0.036, Flag.good],
  ["Station_ColoniaSantPere", 1, "2024-09-01T00:00Z", -0.0541, Flag.good],
  ["Station_Pollensa", 1, "2012-03-19T05:02Z", 286.0278, Flag.bad],
  ["Station_Pollensa", 4, "2018-01-01T00:00Z", -0.201, Flag.good],
  ["Station_Pollensa", 5, "2023-01-01T00:00Z", -0.096, Flag.good],
  ["Station_PortoCristo", 1, "2026-08-04T00:42Z", 2.4825, Flag.bad],
  ["Station_PortoCristo", 2, "2026-10-08T10:46Z", -0.0117, Flag.good],
  ["Station_SantAntoni", 1, "2015-03-06T00:02Z", -0.439, Flag.good],
  ["Station_SantAntoni", 1, "2020-01-01T00:00Z", -0.123, Flag.good],
  ["Station_SantAntoni", 1, "2026-02-28T23:59Z", -0.137, Flag.good],
  ["Station_SantAntoni", 2, "2026-03-02T00:02Z", -0.128, Flag.good],
  ["Station_SaRapita", 1, "2015-07-10T05:11Z", -1.5702, Flag.bad],
  ["Station_SaRapita", 2, "2019-12-31T23:59Z", -0.2219, Flag.good],
  ["Station_SaRapita", 2, "2020-01-01T00:00Z", -0.2231, Flag.good],
  ["Station_SaRapita", 2, "2025-12-11T11:39Z", 0.054, Flag.good],
  ["Station_SaRapita", 2, "2025-12-11T11:40Z", 0.0476, Flag.good],
];

const MINUTE_MS = 60_000;
/** Into a year by this, some gauge has sent a level, though any one can be out for months. */
const ALL_SILENT_MS = 5 * 86_400_000;

/** Throws unless the inventory's year files are those of `COUNTS`, each with about its levels, and any since. */
export function checkYears(
  rows: Iterable<Pick<YearRow, "id" | "epoch" | "year" | "flags">>,
  now: number,
): void {
  const found = new Map([...rows].map((r) => [`${r.id} ${r.epoch} ${r.year}`, r]));
  const counted = new Date(COUNTED).getUTCFullYear();
  const wrong: string[] = [];
  const since = new Set<number>();
  for (const [station, epochs] of Object.entries(COUNTS)) {
    const id = `${metadata.id}/${station}`;
    for (const [i, [from, counts]] of epochs.entries())
      for (const [j, count] of counts.entries()) {
        const key = `${id} ${i + 1} ${from + j}`;
        const levels = found.get(key)?.flags?.reduce((sum, n) => sum + n, 0) ?? 0;
        found.delete(key);
        // SOCIB can still change a few minutes of a month, and add those since the count.
        const grown =
          i === epochs.length - 1 && from + j === counted
            ? (Math.min(now, Date.UTC(counted + 1, 0, 1)) - COUNTED) / MINUTE_MS
            : 0;
        if (!(levels >= count * 0.99 && levels <= count * 1.01 + grown))
          wrong.push(`${key} holds ${levels} levels, not about ${count}`);
      }
    for (let year = counted + 1; year <= new Date(now).getUTCFullYear(); year++)
      if (found.delete(`${id} ${epochs.length} ${year}`)) since.add(year);
  }
  for (let year = counted + 1; Date.UTC(year, 0, 1) + ALL_SILENT_MS < now; year++)
    if (!since.has(year)) wrong.push(`no gauge holds ${year}`);
  for (const key of found.keys()) wrong.push(`${key} isn't expected`);
  if (wrong.length) throw new Error(`the inventory is wrong: ${wrong.join("; ")}`);
}

export default {
  description: "Backfill SOCIB's Balearic tide gauges",
  touches: [metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    // The end is past the next year, so a run after New Year fetches that year too. The monthly files are asked for a second apart.
    { ingest: `backfill ${metadata.id} all 2011 2028 --with-inactive`, timeout: 360 },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check:
        "SOCIB's gauges, and no others, are published on geoid under its license, with each year, sampled level and erratum as reviewed",
      async verify(store) {
        const published = (await readPublishedStations(stationsPath(store))).filter(
          (s) => s.source === metadata.id,
        );
        const names = published.map((s) => s.source_id).sort();
        if (names.join() !== Object.keys(COUNTS).sort().join())
          throw new Error(`the store publishes SOCIB's ${names.join(", ")}`);
        const inventory = await readYears(store, metadata.id);
        if (!inventory) throw new Error("the store has no inventory of SOCIB's years");
        checkYears(inventory.values(), Date.now());
        for (const row of published) {
          const epochs = COUNTS[row.source_id]!;
          if (
            row.datum !== "geoid" ||
            row.license !== metadata.license.id ||
            row.attribution !== metadata.attribution ||
            row.epochs.length !== epochs.length ||
            !Array.isArray(row.missing_years) ||
            row.missing_years.length
          )
            throw new Error(
              `${row.id} isn't published on geoid in ${epochs.length} epochs, under its license and credit, with no missing years`,
            );
          for (const [i, [from, counts]] of epochs.entries())
            for (const [j, count] of counts.entries()) {
              const [epoch, year] = [i + 1, from + j];
              const { rows, datums } = await readObservationFile(
                seriesPath(store, "levels", metadata.id, row.source_id, year, epoch),
              );
              if (datums.join() !== "geoid" || rows.length < count * 0.99)
                throw new Error(
                  `${row.id} holds ${rows.length} levels in ${year}, epoch ${epoch}, on ${datums.join(", ")}, not about ${count} on geoid`,
                );
              const held = new Map(rows.map((r) => [r.time, r]));
              for (const [name, e, time, level, flag] of SAMPLES) {
                if (name !== row.source_id || e !== epoch || Number(time.slice(0, 4)) !== year)
                  continue;
                const found = held.get(Date.parse(time));
                if (
                  !found ||
                  !(Math.abs(found.level - level) < 0.00005) ||
                  (found.source_flag ?? found.flag) !== flag
                )
                  throw new Error(
                    `${row.id} at ${time} is ${JSON.stringify(found)}, not ${level} m, flag ${flag}`,
                  );
              }
            }
        }
        await checkPublishedErrata(
          store,
          errata.filter((e) => e.source === metadata.id),
        );
      },
    },
  ],
} satisfies Migration;
