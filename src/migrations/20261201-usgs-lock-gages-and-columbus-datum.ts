import { errataReader } from "../store/errata-reader.ts";
import { seriesPath } from "../store/paths.ts";
import { readObservations } from "../store/parquet.ts";
import type { Migration } from "../jobs/migrations.ts";

// The refresh of 2026-12-01 00:54:56 UTC and the decisions in USGS's overrides about it: two lock gages go back to
// their headwater, Oak Creek's replaced sensor opens no epoch, and Columbus's new zero starts at 20:15 on 24 November.
const SPLIT = Date.parse("2026-11-24T20:15:00Z");

export default {
  description: "Settle four USGS gauges' datum epochs and refetch their 2026 readings",
  steps: [
    { ingest: "stations usgs --no-publish" },
    { ingest: "backfill usgs 02430161,02431011,09504420,03364000 2026 2027 --refetch" },
    { ingest: "misplaced usgs" },
    { ingest: "compact usgs --rebuild-bounds" },
    { ingest: "publish" },
    {
      check:
        "the lock gages read their headwater, Oak Creek its radar, and Columbus's zeros are apart",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const listed = async (id: string) => {
          const station = await reader.station(`usgs/${id}`);
          if (!station) throw new Error(`the store doesn't list usgs/${id}`);
          return station as typeof station & { time_series_id?: string };
        };
        // Each station is on its series, in one epoch: the others are rejected.
        for (const [id, series] of [
          ["02430161", "313a8d2b"],
          ["02431011", "0001c2bd"],
          ["09504420", "903a22c7"],
        ] as const) {
          const { time_series_id, epochs } = await listed(id);
          if (!time_series_id?.startsWith(series))
            throw new Error(`usgs/${id} is on series ${time_series_id}, not ${series}`);
          const kept = epochs.filter((e) => e.state !== "rejected");
          if (kept.length !== 1 || kept[0]!.state !== "open")
            throw new Error(`usgs/${id} doesn't have one open epoch and the rest rejected`);
        }
        // 07263883 is back on its headwater, which has stopped, in the epoch that has no readings.
        const { time_series_id } = await listed("07263883");
        if (!time_series_id?.startsWith("5f0ae99f"))
          throw new Error(`usgs/07263883 is on series ${time_series_id}, not its headwater`);
        const columbus = (await listed("03364000")).epochs;
        if (columbus.at(-1)?.since !== "2026-11-24T20:15:00Z")
          throw new Error("usgs/03364000's current epoch doesn't start at 20:15 on 24 November");
        const levels = async (id: string, since: string, until: string) => {
          const rows = await reader.levels(`usgs/${id}`, since, until);
          if (!rows.length) throw new Error(`usgs/${id} holds no levels from ${since} to ${until}`);
          return rows;
        };
        // The headwaters are about 100.6 and 82.4 m; the tailwaters and lower pool are 8 m or more below.
        for (const [id, floor] of [
          ["02430161", 97],
          ["02431011", 80],
        ] as const) {
          const low = (await levels(id, "2026-11-01", "2026-12-01")).filter((o) => o.level < floor);
          if (low.length)
            throw new Error(`usgs/${id} holds ${low.length} levels under ${floor} m in November`);
          await levels(id, "2026-11-27", "2026-11-28");
        }
        // Nor any tailwater read since the refresh that moved 02430161 to it, in either epoch's file. A failure here
        // means readings older than the poller's last 12 hours reached the files, which this migration can't remove.
        const since = await levels("02430161", "2026-12-01", "2027-01-01");
        const second = await readObservations(
          seriesPath(store, "levels", "usgs", "02430161", 2026, 2),
        ).catch(() => []);
        const low = [...since, ...second].filter((o) => o.level < 97).length;
        if (low) throw new Error(`usgs/02430161 holds ${low} levels under 97 m since December`);
        // The radar reads about 0.65 m on 8 November, and the failing bubbler read about 0.9 m.
        const oak = (await levels("09504420", "2026-11-08", "2026-11-09"))
          .map((o) => o.level)
          .sort((a, b) => a - b);
        const median = oak[Math.floor(oak.length / 2)]!;
        if (Math.abs(median - 0.65) > 0.05)
          throw new Error(`usgs/09504420's median on 8 November is ${median} m, not about 0.65`);
        const rows = (epoch: number) =>
          readObservations(seriesPath(store, "levels", "usgs", "03364000", 2026, epoch));
        const late = (await rows(1)).filter((r) => r.time >= SPLIT).length;
        if (late)
          throw new Error(`usgs/03364000's epoch 1 still holds ${late} rows after the split`);
        const after = await rows(2);
        if (!after.some((r) => r.time === SPLIT) || after.some((r) => r.time < SPLIT))
          throw new Error("usgs/03364000's epoch 2 doesn't start at 20:15 UTC on 24 November");
      },
    },
  ],
} satisfies Migration;
