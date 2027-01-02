import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

// Compact daily keeps its exports of 14 to 30 November 2026, and fails, for station-days whose year file holds neither
// what the export has nor what the source serves now. `verify` found the source serving another reading at these
// gauges, so a refetch of November settles them. It covers November alone: over the whole year it would also replace
// readings no export disputes. pegelonline/3101012 is left out, since its download returned 2 of its 2,435 November
// readings on 2027-01-01, and so are refmar/23 and refmar/803, where the source serves nothing that settles the
// disputed days.
//
// For each gauge: its readings in November after the refetch was run on a copy of the store on 2027-01-01, and one
// the store held that day that the source has replaced or, where it's null, lacked, as its time, its level and the
// source's flag.
const GAUGES: Record<
  string,
  [readings: number, time: string, stale: [level: number, flag: number] | null]
> = {
  "coops/2695540": [7200, "2026-11-15T18:30:00Z", [1.676, 2]],
  "coops/8410140": [7200, "2026-11-16T18:00:00Z", null],
  "coops/8467150": [7200, "2026-11-14T22:06:00Z", [2.078, 2]],
  "coops/8534720": [7200, "2026-11-27T06:00:00Z", [2.323, 2]],
  "coops/8773037": [7200, "2026-11-27T03:54:00Z", null],
  "coops/9063020": [7197, "2026-11-16T18:00:00Z", null],
  "coops/9063090": [7200, "2026-11-14T13:48:00Z", null],
  "coops/9075002": [6273, "2026-11-16T02:06:00Z", null],
  "coops/9075065": [7197, "2026-11-16T10:36:00Z", null],
  "coops/9087088": [7196, "2026-11-14T02:36:00Z", null],
  "coops/9452634": [7200, "2026-11-14T20:42:00Z", [4.996, 2]],
  "pegelonline/23500600": [2880, "2026-11-15T09:00:00Z", [1.23, 2]],
  "pegelonline/3990010": [43200, "2026-11-17T09:16:00Z", [3.59, 2]],
  "pegelonline/45300109": [2880, "2026-11-20T10:30:00Z", [1.78, 2]],
  "pegelonline/4970030": [43199, "2026-11-18T10:08:00Z", [0.7, 2]],
  "pegelonline/4970040": [43200, "2026-11-16T16:10:00Z", [7.01, 2]],
  "pegelonline/5930070": [43200, "2026-11-28T15:35:00Z", [4.46, 2]],
  "pegelonline/5930090": [43200, "2026-11-26T00:15:00Z", [3.85, 2]],
  "pegelonline/5970010": [43200, "2026-11-23T06:40:00Z", [3.4, 2]],
  "pegelonline/5970050": [43200, "2026-11-28T23:54:00Z", [2.87, 2]],
  "pegelonline/5990011": [39667, "2026-11-18T10:41:00Z", [5.54, 2]],
  "pegelonline/5990020": [43200, "2026-11-24T18:55:00Z", [3.58, 2]],
  "pegelonline/603000": [2880, "2026-11-20T09:45:00Z", null],
  "pegelonline/603050": [2880, "2026-11-25T00:30:00Z", [2.26, 2]],
  "pegelonline/603100": [2880, "2026-11-20T14:45:00Z", null],
  "pegelonline/603140": [2880, "2026-11-17T07:00:00Z", null],
  "pegelonline/9460010": [43200, "2026-11-17T21:58:00Z", [4.62, 2]],
  "pegelonline/9510060": [43200, "2026-11-26T07:59:00Z", [3.48, 2]],
  "pegelonline/9570010": [43200, "2026-11-26T08:25:00Z", [3.41, 2]],
  "pegelonline/9570040": [43200, "2026-11-19T13:47:00Z", [655.4, 2]],
  "pegelonline/9670050": [43200, "2026-11-20T18:59:00Z", [5.21, 2]],
  "refmar/3": [4320, "2026-11-14T00:00:00Z", [2.609, 2]],
  "refmar/410": [4320, "2026-11-14T00:00:00Z", [6.004, 2]],
  "refmar/659": [4320, "2026-11-14T00:00:00Z", [1.535, 2]],
  "refmar/710": [4320, "2026-11-14T00:00:00Z", [0.817, 2]],
};

const of = (source: string) =>
  Object.keys(GAUGES)
    .filter((id) => id.startsWith(`${source}/`))
    .map((id) => id.slice(source.length + 1))
    .join(",");

export default {
  description: "Refetch the gauges whose November 2026 readings the source has revised",
  touches: ["coops", "pegelonline", "refmar"],
  steps: [
    { ingest: `backfill coops ${of("coops")} 2026-11-01 2026-12-01 --refetch` },
    { ingest: `backfill refmar ${of("refmar")} 2026-11-01 2026-12-01 --refetch` },
    { ingest: `backfill pegelonline ${of("pegelonline")} 2026-11-01 2026-12-01 --refetch` },
    {
      check:
        "each gauge holds its November readings without the stale one, and the errata on them still hold",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const [id, [readings, time, stale]] of Object.entries(GAUGES)) {
          const rows = await reader.levels(id, "2026-11-01", "2026-12-01");
          if (rows.length < readings * 0.99)
            throw new Error(`${id} holds ${rows.length} readings in November, of ${readings}`);
          const now = rows.find((r) => r.time === Date.parse(time));
          if (!now) throw new Error(`${id} holds no reading at ${time}`);
          if (stale && now.level === stale[0] && (now.source_flag ?? now.flag) === stale[1])
            throw new Error(`${id} still holds ${stale[0]} m at ${time}, which its source revised`);
        }
        // The refetch reads the days these two errata's checks read from the download again.
        for (const id of [
          "pegelonline-rechtenfleth-2026-11-11",
          "pegelonline-download-api-differ",
        ]) {
          const erratum = errata.find((e) => e.id === id);
          if (!erratum?.check) throw new Error(`no erratum ${id} with a check`);
          await erratum.check(reader, erratum);
        }
      },
    },
    { ingest: "publish" },
  ],
} satisfies Migration;
