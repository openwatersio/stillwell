import type { Overrides } from "../../schema.ts";

/**
 * Decisions keyed `2026-11-24` and `2026-12-01` settle the refreshes of those days; each note gives its evidence.
 *
 * USGS dated none of ten gages' changes keyed `2026-11-16`, so the refresh of 2026-11-16 14:19:07 UTC opened epoch 2 and epoch 1
 * ended at its last `seen`, 2026-11-05 14:12, which left the readings between outside both spans (#525). Each
 * decision rests on the current series' readings in the Water Data API's `continuous` against the readings stored
 * for each epoch, and on the step in gage height from one reading to the next, since a moved zero shows as a step
 * the water doesn't make.
 */
export const overrides: Overrides = {
  withdrawn: {
    // The Water Data API holds no gage height from 13 November to 3 December 2023, asked on
    // 4 December 2026 (erratum `usgs-unmarked-zero-moves`).
    "usgs/11455315": [["2023-11-13", "2023-12-04"]],
  },
  splits: {
    "usgs/01029500": [
      {
        since: "2022-09-29T18:45:00Z",
        new_offsets: true,
        note: "Gage height rises 0.07 ft in the 15 minutes to 18:45 UTC on 29 September 2022, as discharge goes from 990 to 992 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/03115400": [
      {
        since: "2022-05-26T19:30:00Z",
        new_offsets: true,
        note: "Gage height drops 0.83 ft from 18:45 to 19:30 UTC on 26 May 2022, at 36.6 cfs both times (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/03259000": [
      {
        since: "2022-01-01T21:30:00Z",
        new_offsets: true,
        note: "Gage height rises 0.94 ft in the 15 minutes to 21:30 UTC on 1 January 2022, as discharge goes from 2,740 to 2,800 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/03262700": [
      {
        since: "2024-02-05T05:00:00Z",
        new_offsets: true,
        note: "Gage height rises 0.32 ft in the 15 minutes to 05:00 UTC on 5 February 2024, as discharge goes from 638 to 632 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/03269500": [
      {
        since: "2025-09-16T05:00:00Z",
        new_offsets: true,
        note: "Gage height rises 2.26 ft in the 15 minutes to 05:00 UTC on 16 September 2025, as discharge goes from 206 to 202 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/03351350": [
      {
        since: "2020-12-29T16:45:00Z",
        new_offsets: true,
        note: "Gage height rises 7.03 ft in the 15 minutes to 16:45 UTC on 29 December 2020, as discharge goes from about 406 to 433 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/05078500": [
      {
        since: "2018-07-13T16:45:00Z",
        new_offsets: true,
        note: "Gage height rises 3.23 ft from 14:45 to 16:45 UTC on 13 July 2018, at 277 and 278 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/06803520": [
      {
        since: "2023-12-01T06:00:00Z",
        new_offsets: true,
        note: "Gage height rises 10.00 ft in the 5 minutes to 06:00 UTC on 1 December 2023, at 2.23 cfs both times (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/08150700": [
      {
        since: "2021-07-07T16:55:00Z",
        new_offsets: true,
        note: "Gage height rises 4.98 ft in the 5 minutes to 16:55 UTC on 7 July 2021, as discharge goes from 154 to 149 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/08412500": [
      {
        since: "2024-10-22T22:15:00Z",
        new_offsets: true,
        note: "Gage height rises 5.00 ft in the 15 minutes to 22:15 UTC on 22 October 2024, at no discharge (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/14354200": [
      {
        since: "2021-09-09T15:15:00Z",
        new_offsets: true,
        note: "Gage height rises 0.94 ft in the 15 minutes to 15:15 UTC on 9 September 2021, as discharge goes from 3.4 to 4.8 cfs (erratum `usgs-marked-zero-moves`).",
      },
    ],
    "usgs/08075500": [
      {
        since: "2016-10-01T05:00:00Z",
        new_offsets: true,
        note: "Gage height drops 4.60 ft in the 15 minutes to 05:00 UTC on 1 October 2016, from 6.33 to 1.73 ft (erratum `usgs-unmarked-zero-moves`).",
      },
    ],
    "usgs/11455315": [
      {
        since: "2018-09-20T08:00:00Z",
        new_offsets: true,
        note: "Gage height drops 16.93 ft in the 15 minutes to 08:00 UTC on 20 September 2018, from 23.09 to 6.16 ft (erratum `usgs-unmarked-zero-moves`).",
      },
    ],
    "usgs/02176603": [
      {
        since: "2023-04-12T16:15:00Z",
        new_offsets: true,
        note: "Gage height resumes on 12 April 2023, after nothing since 15 March 2013, about 2.9 m lower in yearly medians (3.03 m in 2012, 0.23 m in 2024) against NOAA's Charleston gauge (`coops/8665530`), which rose 0.12 m (erratum `usgs-unmarked-zero-moves`).",
      },
    ],
  },
  epochs: {
    "usgs/11455315 start": {
      to_current: -5.188,
      note: "CDEC relays this gage's stage as `cdec/LIB`, which equals it to the millimeter from February 2015 to June 2017, on the zero before 20 September 2018. From February to September 2019, when USGS was on its new zero and CDEC still on the old, CDEC is 5.188 m higher (median; 10th and 90th percentiles 5.187 and 5.191 m), so the earlier epoch converts by −5.188 m. CDEC holds nothing from 14 June 2017 to 22 February 2019; over those months USGS's own nearby `usgs/11455350` shows the zero holding, with this gage 5.31 to 5.32 m above it by half-year from September 2017 to September 2018, as from 2015 (errata `usgs-unmarked-zero-moves` and `cdec-lib-2019-zero`).",
    },
    "usgs/02430161 2026-12-01T00:54:56Z": {
      reject: true,
      note: "The refresh moved from the HEADWATER series, 313a8d2b, to the TAILWATER series, 447ee9d0, which reads 9 m lower: another water level, not a moved zero. The headwater equals the stored readings at all 2,758 times from 1 to 30 November 2026. `OTHER_WATER` keeps the station off the tailwater.",
    },
    "usgs/02431011 2026-11-24T00:36:18Z": {
      reject: true,
      note: "The refresh moved from the Headwater series, 0001c2bd, to the Lock Chamber series, e415baaa, whose only November readings are two on 20 November, at the lower pool and then at the headwater's level: another water level, not a moved zero. The headwater equals the stored readings at all 2,029 times from 1 to 24 November 2026.",
    },
    "usgs/02431011 2026-12-01T00:54:56Z": {
      reject: true,
      note: "The refresh moved back from the Lock Chamber series to the Headwater series, 0001c2bd, which the station held before, so no zero moved.",
    },
    "usgs/09504420 2026-12-01T00:54:56Z": {
      reject: true,
      note: "USGS replaced the bubbler series, 180e5c9a, with the primary series, 903a22c7, which reads a radar sensor from 4 November 2026. The radar's own series, 59d6f80b, which begins at 20:30 on 3 November, agrees with the bubbler's to 0.00 ft where they first overlap, then differ by -0.9 to +1.8 ft, varying, until the bubbler ends on 19 November: a failing sensor replaced, not a moved zero. A refetch of 2026 takes the primary series' readings.",
    },
    "usgs/03364000 2026-12-01T00:54:56Z": {
      since: "2026-11-24T20:15:00Z",
      note: "East Fork White River at Columbus: gage height steps from -1.052 m to 1.996 m, 10.00 ft, between 20:00 and 20:15 UTC on 24 November 2026, and USGS lowered the listed gage datum by the same 10 ft, from 183.676 to 180.628 m above NAVD88, so the zero moved then.",
    },
    "usgs/08098295 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS replaced series beb9a600 with cf10b3ee. The current series returns the stored epoch 1 readings at all 2,557 times, and the stored epoch 2 readings at all 403, to 0.1 mm, so the series ID changed and the zero didn't. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19 (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/08111056 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS replaced series b4ba80eb with cda30b54. The current series returns the stored epoch 1 readings at all 1,897 times, and the stored epoch 2 readings at all 404, to 0.1 mm, so the series ID changed and the zero didn't. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19 (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/08111070 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS replaced series 3473a115 with 2c08b63f. The current series returns the stored epoch 2 readings at all 404 times to 0.1 mm, and the stored epoch 1 readings at all 3,298 times from 2026-11-01 less 0.0061 m (0.02 ft), which also holds in the three-day windows read from 1 and 20 July, 10 and 25 August and the week from 1 September, and not in those from 1 May and 1 June (October wasn't read): USGS revised the provisional readings by that much, which a refetch of this year takes in. Neither boundary has a step, so the zero didn't move. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19 (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/08117857 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS replaced series 0da938db with 0421fe45. The current series returns the stored epoch 1 readings at all 2,871 times, and the stored epoch 2 readings at all 404, to 0.1 mm, so the series ID changed and the zero didn't. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19 (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/08117858 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS replaced series ba4c3dbf with 8239ab9a. The current series returns the stored epoch 1 readings at all 3,097 times, and the stored epoch 2 readings at all 404, to 0.1 mm, so the series ID changed and the zero didn't. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19 (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/09510200 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS lists two primary series for the site from 2007, 8b0c32f9 and 36860ca7, with the same readings, and the refresh moved from one to the other. The current 36860ca7 returns the stored epoch 1 readings at all 1,617 times, and the stored epoch 2 readings at all 134, to 0.1 mm, so the series ID changed and the zero didn't. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19 (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/06207500 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS now lists the gage datum at 3,984.66 ft NAVD88 (surveyed, ±0.13 ft), not 1,215.006 m NGVD29, which VERTCON 3.0 puts at 1,216.026 m NAVD88, 1.502 m higher. The gage height has no step larger than 0.0061 m from one reading to the next across 2026-11-05 to 11-17, and the current series returns the stored epoch 1 readings at all 1,489 times, and the stored epoch 2 readings at all 134, to 0.1 mm, so the zero didn't move: USGS restated its altitude. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19, and every reading reads against the new altitude, as a restated altitude requires (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/09505400 2026-11-16T14:19:07Z": {
      reject: true,
      note: "USGS now lists the gage datum at 972.416 m NAVD88 (3,190.34 ft, GNSS level 2, ±0.08 ft), not 972.312 m. The gage height has no step larger than 0.0092 m from one reading to the next across 2026-11-05 to 11-17, and the current series returns the stored epoch 1 readings at all 1,497 times, and the stored epoch 2 readings at all 134, to 0.1 mm, so the zero didn't move: USGS restated its altitude. Rejected, so epoch 1 holds the readings from 2026-11-05 14:12 to 11-16 14:19, and every reading reads against the new altitude, as a restated altitude requires (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/09505800 2026-11-16T14:19:07Z": {
      since: "2026-11-10T22:45:00Z",
      note: "USGS lists a new series, f53bfd4e, whose gage height and discharge both start at 22:45 UTC on 2026-11-10, and now lists the gage datum at 3,627.35 ft NAVD88 (GNSS level 2, ±0.25 ft), not 1,106.424 m NGVD29, which VERTCON 3.0 puts at 1,107.189 m NAVD88, 1.573 m higher. The gage height steps from −0.165 m at 22:30 to −0.631 m at 22:45, at 35.8 cfs, and the stored readings after the step equal the new series' at all 314 times it covers, so the reference began at 22:45. The altitudes alone don't say the zero moved: the old one, converted, sits 1.573 m above the new one, a restatement of the size USGS made at 06207500, and the step is 0.466 m, so epoch 1 stays unconverted. Epoch 1 holds until then, and the readings from there to 2026-11-16 14:19 belong to epoch 2, once a backfill of the station from 2026-11-10 22:45 has written them into its files (#525, erratum `usgs-undated-gage-changes`).",
    },
    "usgs/07263883 2026-11-16T14:19:07Z": {
      since: "2026-11-08T20:16:00Z",
      note: "USGS lists the site's HEADWATER series, 5f0ae99f, which ends at 20:15 UTC on 2026-11-08, and its TAILWATER series, 54c778a6, which ends on 2026-10-02. The refresh moved to the tailwater only because neither reports, so the choice was a tie. The stored epoch 1 readings from 2026-11-03 23:00 to 11-08 20:15 equal the headwater series at all 376 times. Not rejected, since the tailwater is another water level, so epoch 2 was opened apart from epoch 1. Epoch 1 holds until the headwater's last reading, and epoch 2 has no readings. `OTHER_WATER` keeps the station off the tailwater, so a refresh moves it back to the headwater, whose later readings go to epoch 2, apart from epoch 1's (#525, erratum `usgs-undated-gage-changes`).",
    },
  },
};
