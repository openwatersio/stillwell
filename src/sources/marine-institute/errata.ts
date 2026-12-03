import { dayAfter, flaggedSpan, type ErrataFile, type StoreReader } from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { median } from "../../stats.ts";

const iso = (time: number) => new Date(time).toISOString();

/** A station's levels from `since` to before `until`, a day by default; throws when the store holds none. */
async function levels(store: StoreReader, id: string, since: string, until = dayAfter(since, 1)) {
  const rows = await store.levels(id, since, until);
  if (!rows.length) throw new Error(`the store holds no ${id} levels from ${since} to ${until}`);
  return rows;
}

const dayMedian = async (store: StoreReader, id: string, day: string) =>
  median((await levels(store, id, day)).map((o) => o.level));

/** Throws unless `id`'s median on `bad` less its median on `good` is past `limit`, on the side of its sign. */
async function offset(store: StoreReader, id: string, bad: string, good: string, limit: number) {
  const d = (await dayMedian(store, id, bad)) - (await dayMedian(store, id, good));
  if (limit < 0 ? d >= limit : d <= limit)
    throw new Error(
      `${id}'s median on ${bad} is ${d.toFixed(2)} m from ${good}'s, not past ${limit} m`,
    );
}

export default {
  errata: [
    {
      id: "marine-institute-coverage-start",
      stations: "every station",
      handling: "avoided",
      error:
        "The dataset's `time_coverage_start` says 2000, but no gauge has values before October 2006.",
      response: "Backfills start from each gauge's first value, not the dataset's coverage.",
      evidence:
        "The ERDDAP dataset's global `time_coverage_start` attribute; the earliest value at any gauge, found while backfilling, is October 2006 at Skerries Harbour.",
      reported: "2026-11-08",
      report:
        "Sent to the Marine Institute on 2026-11-08. On 2026-11-13 they sent each gauge's record start, the earliest being Howth's old middle-pier gauge on 2006-10-24 and Skerries on 2006-10-26; none is before October 2006. Text in [#59](https://github.com/openwatersio/stillwell/issues/59).",
      check: async (store) => {
        const first = (await store.rows("stations.parquet"))
          .filter((r) => r.source === "marine-institute")
          .map((r) => Number((r.first as { micros?: unknown } | null)?.micros) / 1000)
          .filter(Number.isFinite);
        if (!first.length)
          throw new Error("stations.parquet has no Marine Institute station with a first value");
        const earliest = Math.min(...first);
        if (earliest < Date.UTC(2006, 9, 1))
          throw new Error(
            `a Marine Institute station's first value is ${iso(earliest)}, before October 2006`,
          );
        await levels(store, "marine-institute/skerries-harbour", "2006-10-26");
      },
    },
    {
      id: "marine-institute-lat-2026",
      stations: [
        "marine-institute/aranmore-island-leabgarrow",
        "marine-institute/ballycotton-harbour",
        "marine-institute/ballyglass-harbour",
        "marine-institute/buncranna",
        "marine-institute/castletownbere-port",
        "marine-institute/dingle-harbour",
        "marine-institute/dublin-port",
        "marine-institute/dunmore-east-harbour",
        "marine-institute/galway-port",
        "marine-institute/howth-water-level-1",
        "marine-institute/inishmore",
        "marine-institute/killybegs-port",
        "marine-institute/kilrush-lough",
        "marine-institute/malin-head-portmore-pier",
        "marine-institute/rosslare",
        "marine-institute/skerries-harbour",
        "marine-institute/sligo",
        "marine-institute/union-hall-harbor",
        "marine-institute/wexford-harbour",
      ],
      since: "2026-03-24",
      handling: "kept",
      error:
        "On 24 March 2026 the network moved LAT by 1 to 5 cm at its gauges without noting it in the dataset; OD Malin is unbroken.",
      response:
        "Levels are in OD Malin, unaffected. The Institute gives only the current LAT, so a level from before 24 March 2026 converted with it is on the new LAT, not the one in use then.",
      evidence:
        "LAT less OD Malin is constant at each gauge from 2008 until 24 March 2026, then moves by 1 to 5 cm: Ballycotton's from 2.489 m to 2.460 m, Dublin's from 2.505 m to 2.458 m. OD Malin runs through that day unbroken.",
      reported: "2026-11-08",
      report:
        "Sent to the Marine Institute on 2026-11-08 with [#59](https://github.com/openwatersio/stillwell/issues/59). On 2026-11-13 they replied that the harmonics and levels were re-evaluated and applied to the database at 11:15 UTC on 24 March 2026, and passed it to the team that does the work. They didn't say whether earlier values will be restated. On 2026-11-15 we asked whether LAT before 24 March 2026 will be restated, and for a write-up of the re-evaluation ([#247](https://github.com/openwatersio/stillwell/issues/247#issuecomment-6894846291)). On 2026-11-16 they replied that a station's harmonics are first worked up after about a year and re-evaluated periodically through the 18.6-year cycle until the observations capture all the variability, and that predictions use the latest analysis. They still haven't said whether earlier LAT values will be restated, and gave no write-up.",
      // One epoch on OD Malin, with the current LAT, and no step in the levels when LAT moved at 11:15 UTC on 24 March 2026.
      check: async (store, e) => {
        for (const id of e.stations!) {
          const s = await store.station(id);
          if (!s) throw new Error(`the store doesn't list ${id}`);
          if (s.datum !== "ODM" || !Number.isFinite(s.datums.LAT) || s.epochs.length !== 1)
            throw new Error(
              `${id} isn't one epoch in ODM with a LAT: ${s.datum}, ${JSON.stringify(s.datums)}, ${s.epochs.length} epochs`,
            );
        }
        const rows = (await levels(store, "marine-institute/dublin-port", e.since!)).filter(
          (o) => o.time >= Date.UTC(2026, 2, 24, 11) && o.time <= Date.UTC(2026, 2, 24, 11, 30),
        );
        if (rows.length < 5)
          throw new Error(
            `the store holds ${rows.length} Dublin Port levels from 11:00 to 11:30 on 24 March 2026`,
          );
        const step = Math.max(...rows.slice(1).map((o, i) => Math.abs(o.level - rows[i]!.level)));
        if (step > 0.15)
          throw new Error(
            `Dublin Port's levels step ${step.toFixed(3)} m around 11:15 on 24 March 2026`,
          );
      },
    },
    {
      id: "marine-institute-castletownbere-2026-offsets",
      stations: ["marine-institute/castletownbere-port", "gesla/castletownbere_port-cas-irl-mi_c"],
      since: "2026-01-26",
      until: "2026-04-27",
      to: "2026-04-26T08:35Z",
      handling: "flagged",
      error:
        "The Marine Institute's Castletownbere levels read far too low, on and off, from 26 January to 26 April 2026: daily means from −4.22 to 0.07 m and levels down to −4.57 m, against daily means of −0.43 to 0.44 m on the other days of 2026.",
      response:
        "From 26 January to before 08:35 UTC on 26 April 2026 is flagged `suspect`, keeping the source's own flag as `source_flag`, since the low readings come and go within it. The fault starts at about 13:00 UTC on 26 January, and the day's earlier readings are flagged with it. The level is still 1.7 m low at 08:30 on 26 April and back on the tide at 08:35.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal. In the store, CMEMS's copy of the gauge (`cmems/Castletownbere`) flags 1,295 values bad, from 13:00 UTC on 26 January to 08:00 UTC on 26 April 2026, while all 22,451 of the Marine Institute's values in the span carry its preliminary flag. The daily mean is −2.78 m on 10 February and −0.25 m on 28 April. The store holds nothing from 24 January 15:00 UTC to 26 January 08:00 UTC. GESLA's Marine Institute copy (`gesla/castletownbere_port-cas-irl-mi_c`) holds the same values at all 22,451 times the two share, on 81 of the span's 91 days; its CMEMS copy (`gesla/castletownbere-cas-irl-cmems`) holds the same low values. Read from the store in December 2026: on 26 April the level is −3.85 m at 08:25 UTC, −2.59 m at 08:30 and −0.85 m at 08:35, following the tide from there.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, "2026-02-10", "2026-04-28", -1);
        await offset(store, id, "2026-04-04", "2026-04-28", -1);
      },
    },
    {
      id: "marine-institute-kilrush-2024-offset",
      stations: ["marine-institute/kilrush-lough", "gesla/kilrush_lough-kil-irl-mi_c"],
      since: "2024-01-16",
      until: "2024-02-07",
      to: "2024-02-06T11:20Z",
      handling: "flagged",
      error:
        "The Marine Institute's Kilrush Lough levels sit about 5.6 m low from 15:00 on 16 January to about 11:15 on 6 February 2024, flat at −5.63 m for the first hours.",
      response:
        "From 16 January to before 11:20 UTC on 6 February 2024 is flagged `suspect`, keeping the source's own flag as `source_flag`. The level is still 5.6 m low at 11:10 and back on the tide at 11:20. The records hold no values on 16 January before 15:00.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed, November 2026, by daily-mean differences against GESLA's CMEMS copy of Fenit (`gesla/fenit-fen-irl-cmems`), 47 km away: the difference is about −0.2 m before and after and −5.66 m over the span. The span's first and last days, checked hour by hour in November 2026: values hold at −5.62 to −5.63 m from 15:00 on 16 January, and on 6 February sit near −5.5 m until about 11:10 before a normal tide resumes. GESLA's Marine Institute copy (`gesla/kilrush_lough-kil-irl-mi_c`) holds the same values at all 6,127 times the two share, on all 22 days of the span. Read from the store in December 2026: the level is −5.65 m at 11:10 UTC on 6 February, −0.86 m at 11:15 and 0.02 m at 11:20, rising with the tide from there.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, "2024-01-20", "2024-02-08", -4);
      },
    },
    {
      id: "marine-institute-kilrush-2025-offsets",
      stations: ["marine-institute/kilrush-lough", "gesla/kilrush_lough-kil-irl-mi_c"],
      since: "2025-09-09",
      until: "2025-12-01",
      handling: "flagged",
      error:
        "The Marine Institute's Kilrush Lough levels step by 0.5 to 4.7 m on and off from 9 September to 30 November 2025.",
      response:
        "9 September to 30 November 2025 is flagged `suspect` whole, keeping the source's own flag as `source_flag`, since the offsets come and go within it. The level runs smoothly through 22:55 on 9 September, so no time marks where the offset starts and the day's earlier values are flagged too.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed, November 2026, by daily-mean differences against Fenit (`gesla/fenit-fen-irl-cmems`): −0.06 to −0.08 m outside the spans and −1.8 to −4.7 m inside them. On 9 September the first 13 low values come from 22:55 to 23:55, down to −4.31 m. GESLA's Marine Institute copy (`gesla/kilrush_lough-kil-irl-mi_c`) holds the same values at all 23,807 times the two share, on all 83 days of the spans.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, "2025-09-12", "2025-09-08", -3);
      },
    },
    {
      id: "marine-institute-malin-head-2026-offset",
      stations: ["marine-institute/malin-head-portmore-pier", "cmems/MalinHead"],
      since: "2026-08-10",
      until: "2026-09-24",
      from: "2026-08-10T12:30Z",
      handling: "flagged",
      error:
        "The Marine Institute's Malin Head (Portmore Pier) levels hold still for two hours on 10 August 2026 and stall again from about 11:30 UTC on 11 August. They then sit 1.9 to 4.1 m low from 12 August to 9 September, 1.0 to 1.7 m high from 10 to 19 September, and 0.6 to 1.0 m high from 20 to 23 September.",
      response:
        "From 12:30 UTC on 10 August to the end of 23 September 2026 is flagged `suspect`, keeping the source's own flag as `source_flag`. The level stops rising at about 13:00 on 10 August, and the half hour before is flagged as margin. The readings between that stall and the next are flagged too.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed, November 2026, by daily-mean differences against Buncrana (`marine-institute/buncranna`), 29 km away. On the 272 days of 2026 outside this span and erratum `marine-institute-malin-head-2026-may-offset`, the difference is −0.28 to +0.22 m. In the span it is −0.13 and −0.87 m on 10 and 11 August, −4.12 to −1.90 m from 12 August to 9 September, +0.97 to +1.66 m from 10 to 19 September, and +0.61 to +0.99 m from 20 to 23 September. On 24 and 25 September it is +0.11 and +0.13 m, inside the range of the other days, so those two are outside the span. On 10 August Malin Head reads −0.13 to −0.15 m from 13:30 to 15:30 UTC while Buncrana rises from 0.24 to 1.38 m, then jumps to 1.06 m. On 11 August it reads −1.30 m at 11:15 UTC and −1.08 m at 15:00 UTC, while Buncrana, after its low water of −1.48 m at 10:45 UTC, rises to 0.89 m. CMEMS's copy (`cmems/MalinHead`) follows the same offsets, within 0.9 cm RMS of the series at the 518 times the two share, on 22 of the span's 45 days. Read from the store in December 2026: Malin Head minus Buncrana is −0.12 and −0.13 m at 12:30 and 13:00 UTC on 10 August, and −0.41 m at 13:30.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, "2026-08-20", "2026-08-09", -3);
        await offset(store, id, "2026-09-12", "2026-09-28", 0.8);
      },
    },
    {
      id: "marine-institute-malin-head-2026-may-offset",
      stations: [
        "marine-institute/malin-head-portmore-pier",
        "gesla/malin_head_portmore_pier-mal-irl-mi_c",
      ],
      since: "2026-05-19",
      until: "2026-05-25",
      from: "2026-05-19T13:00Z",
      handling: "flagged",
      error:
        "The Marine Institute's Malin Head (Portmore Pier) levels stall from about 14:00 UTC on 19 May 2026 and sit 1.7 to 3.0 m low from 20 to 23 May, recovering in the afternoon of 24 May. QC flags 2 of the 1,725 values from 19 to 24 May.",
      response:
        "From 13:00 UTC on 19 May to the end of 24 May 2026 is flagged `suspect`, keeping the source's own flag as `source_flag`. The level has stopped falling with the tide by 13:30 on 19 May, and the half hour before is flagged as margin. The readings after the recovery on 24 May are flagged too.",
      evidence:
        "Found in November 2026 while checking erratum `marine-institute-malin-head-2026-offset` against Buncrana (`marine-institute/buncranna`), 29 km away. Malin Head's daily mean is 0.13 and 0.15 m above Buncrana's on 17 and 18 May, then −0.52, −1.71, −2.31, −2.70, −3.01 and −2.40 m on 19 to 24 May, and 0.18 m above on 25 May. On 19 May Malin Head reads −1.03 to −1.00 m from 14:00 to 15:30 UTC, while Buncrana rises from −1.48 m at 13:00 to 2.07 m at 19:00. GESLA's Marine Institute copy (`gesla/malin_head_portmore_pier-mal-irl-mi_c`) holds the same values at all 1,725 times the two share, on all 6 days from 19 to 24 May. Read from the store in December 2026: Malin Head minus Buncrana is 0.54 m at 12:30 UTC on 19 May, as at the same stage of the tide on 18 May, and the margin starts at 13:00.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, "2026-05-22", "2026-05-17", -1.5);
      },
    },
    {
      id: "marine-institute-sligo-2026-offset",
      stations: ["marine-institute/sligo", "cmems/Sligo"],
      since: "2026-07-22",
      until: "2026-07-29",
      handling: "flagged",
      error: "The Marine Institute's Sligo levels sit about 4 m low from 22 to 28 July 2026.",
      response:
        "22 to 28 July 2026 is flagged `suspect`, keeping the source's own flag as `source_flag`. The store's QC already flags 3 to 21 July.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed, November 2026, by daily-mean differences against Killybegs (`marine-institute/killybegs-port`), 38 km away: the difference is −0.02 to −0.06 m before and after and −4.04 m over the span. CMEMS's copy (`cmems/Sligo`) follows the same offset, within 0.7 cm RMS of the series at the 34 times the two share, on 5 of the span's 7 days.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        // QC flags 3 to 21 July itself, so only the day after the span is read outside it.
        await flaggedSpan(store, e, e.stations!, { sinceDay: false });
        // The first day has to be there, flagged by the span.
        await levels(store, id, e.since!);
        await offset(store, id, "2026-07-25", "2026-07-31", -3);
      },
    },
    {
      id: "marine-institute-dublin-port-2020-offset",
      stations: ["marine-institute/dublin-port", "gesla/dublin_port-dub-irl-mi_c"],
      since: "2020-04-22",
      until: "2020-05-07",
      handling: "flagged",
      error:
        "The Marine Institute's Dublin Port levels sit about 5.8 m low from 22 April to 6 May 2020.",
      response:
        "22 April to 6 May 2020 is flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed, November 2026, by daily-mean differences against Howth (`marine-institute/howth-water-level-1`), 11 km away: the difference is +0.19 m before, −0.03 m after and −5.67 m over the span. GESLA's Marine Institute copy (`gesla/dublin_port-dub-irl-mi_c`) holds the same values at all 4,281 times the two share, on all 15 days of the span; its CMEMS copy differs from the series by −2.49 m on the one day it has in the span.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, "2020-04-29", "2020-05-10", -4);
      },
    },
    {
      id: "marine-institute-kilrush-2025-01-09-offset",
      stations: ["marine-institute/kilrush-lough", "gesla/kilrush_lough-kil-irl-mi_c"],
      since: "2025-01-09",
      until: "2025-01-10",
      from: "2025-01-09T01:20Z",
      to: "2025-01-09T05:41Z",
      handling: "flagged",
      error:
        "The Marine Institute's Kilrush Lough levels drop about 7 m, to between −5.2 and −6.2 m, from 01:20 to 05:40 UTC on 9 January 2025, and come back.",
      response:
        "9 January 2025 is flagged `suspect` from 01:20 to before 05:41 UTC, keeping the source's own flag as `source_flag`.",
      evidence:
        "In the Marine Institute's ERDDAP dataset `IrishNationalTideGaugeNetwork`, as the store holds it, checked in November 2026: 53 values below −4 m from 01:20 to 05:40 UTC on 9 January 2025, one 5-minute step down and one back up, against daily medians of 0.14 m on 8 January and 0.08 m on 10 January. GESLA's Marine Institute copy (`gesla/kilrush_lough-kil-irl-mi_c`) holds the same values at all 287 times the two share that day. CMEMS's hourly record holds 4 values of the drop (erratum `cmems-kilrush-2025-01-09-offset`). Read from the store in December 2026: the values before 01:20 UTC read 1.47 to 1.56 m at high water, the last low value is −6.22 m at 05:40, and the values from 05:45, −0.84 m, follow the tide.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        const low = (await levels(store, id, e.since!)).filter((o) => o.level < -4).length;
        if (low < 40)
          throw new Error(
            `the store holds ${low} Kilrush Lough levels below −4 m on 9 January 2025, not 53`,
          );
      },
    },
    {
      id: "marine-institute-kilrush-2025-08-offsets",
      stations: ["marine-institute/kilrush-lough", "gesla/kilrush_lough-kil-irl-mi_c"],
      since: "2025-08-04",
      until: "2025-08-08",
      handling: "flagged",
      error:
        "The Marine Institute's Kilrush Lough levels drift down from 4 August 2025 and sit 4 to 5.5 m low on 5 to 7 August.",
      response:
        "4 to 7 August 2025 is flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence:
        "Daily median against GESLA's CMEMS copy of Fenit (`gesla/fenit-fen-irl-cmems`), 47 km away, checked in November 2026: −0.05 to −0.09 m from 28 July to 3 August, then −1.41 m on 4 August, −3.96, −5.14 and −5.45 m on 5 to 7 August, and +0.07 m on 8 August. GESLA's Marine Institute copy (`gesla/kilrush_lough-kil-irl-mi_c`) holds the same values at all 1,147 times the two share, on all 4 days of the span.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, "2025-08-06", "2025-08-02", -3);
      },
    },
    {
      id: "marine-institute-kilrush-2025-08-09-offset",
      stations: ["marine-institute/kilrush-lough", "gesla/kilrush_lough-kil-irl-mi_c"],
      since: "2025-08-09",
      until: "2025-08-11",
      to: "2025-08-10T12:25Z",
      handling: "flagged",
      error:
        "The Marine Institute's Kilrush Lough levels sit 1.5 to 4.6 m low from 9 August 2025 to about 12:20 on 10 August.",
      response:
        "From 9 August to before 12:25 UTC on 10 August 2025 is flagged `suspect`, keeping the source's own flag as `source_flag`. The level is still 4.6 m low at 12:10 and part of the way back at 12:20.",
      evidence:
        "Daily median against Fenit (`gesla/fenit-fen-irl-cmems`), checked in November 2026: −1.63 m on 9 August and −2.79 m on 10 August, against +0.07 m on 8 August and +0.05 m on 11 August. On 10 August the values move from −3.6 to −4.6 m until about 12:15, then climb back onto the tide, which reaches +2.1 m. GESLA's Marine Institute copy (`gesla/kilrush_lough-kil-irl-mi_c`) holds the same values at all 574 times the two share, on both days, 9 and 10 August. Read from the store in December 2026: on 10 August the level is −4.24 m at 12:15 UTC, −2.03 m at 12:25 and −1.97 m at 12:30, following the tide from there.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await offset(store, id, e.since!, "2025-08-12", -1);
      },
    },
    {
      id: "marine-institute-skerries-2017-327m",
      stations: ["marine-institute/skerries-harbour"],
      since: "2017-01-06",
      until: "2017-01-07",
      handling: "flagged",
      error:
        "The Marine Institute's Skerries Harbour series has two values in 2017, both 327.73 m at 11:24 and 11:30 on 6 January, with QC flag 0, between missing values. The gauge's levels lie within a few meters of OD Malin.",
      response:
        "6 January 2017 is flagged `suspect` whole, keeping the source's own flag as `source_flag`. They are the only values in the store's 2017 file.",
      evidence:
        "The ERDDAP dataset `IrishNationalTideGaugeNetwork`, `Water_Level_OD_Malin` at Skerries Harbour for 6 January 2017, read November 2026: NaN on either side of the two values. The store has no 2016, 2018 or 2019 files for the station, and QC can't judge two values alone against neighbors or a window.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        const y = Number(e.since!.slice(0, 4));
        const year = await levels(store, id, `${y}-01-01`, `${y + 1}-01-01`);
        if (year.length !== 2 || year.some((o) => Math.abs(o.level - 327.73) > 0.01))
          throw new Error(
            `the store's ${y} Skerries Harbour levels aren't the two 327.73 m values: ${year.map((o) => `${iso(o.time)} ${o.level}`).join(", ")}`,
          );
        await flaggedSpan(store, e);
      },
    },
  ],
  retired: [],
} satisfies ErrataFile;
