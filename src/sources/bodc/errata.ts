import { dayAfter, flaggedSpan, type ErrataFile, type StoreReader } from "../../errata.ts";
import { POSITIONS } from "../../positions.ts";
import { Flag } from "../../schema.ts";
import { distanceKm, median } from "../../stats.ts";

/** A station's stored levels, throwing when there are none. */
async function levels(store: StoreReader, id: string, since: string, until = dayAfter(since, 1)) {
  const rows = await store.levels(id, since, until);
  if (!rows.length) throw new Error(`the store holds no ${id} levels from ${since} to ${until}`);
  return rows;
}

/** Each switched gauge, GESLA's BODC copy of it, and a month of each channel the copy holds. */
const COPIES: [string, string, string[]][] = [
  ["bodc/bar", "gesla/barmouth-bar-gbr-bodc", ["2025-10"]],
  ["bodc/bou", "gesla/bournemouth-bou-gbr-bodc", ["2025-10"]],
  ["bodc/cro", "gesla/cromer-cro-gbr-bodc", ["2025-08", "2025-10"]],
  ["bodc/fis", "gesla/fishguard-fis-gbr-bodc", ["2025-10"]],
  ["bodc/har", "gesla/harwich-har-gbr-bodc", ["2025-08", "2025-10"]],
  ["bodc/hin", "gesla/hinkley_point-hin-gbr-bodc", ["2025-01", "2025-10"]],
  ["bodc/hol", "gesla/holyhead-hol-gbr-bodc", ["2025-08", "2025-10"]],
  ["bodc/imm", "gesla/immingham-imm-gbr-bodc", ["2025-10"]],
  ["bodc/kin", "gesla/kinlochbervie-kin-gbr-bodc", ["2025-03", "2025-10"]],
  ["bodc/lei", "gesla/leith-lei-gbr-bodc", ["2025-03", "2025-10"]],
];

/** Each switched gauge and the EA's series of it. */
const EA_TWINS: [string, string][] = [
  ["bodc/bar", "ea/E73239"],
  ["bodc/bou", "ea/E71939"],
  ["bodc/cro", "ea/E71239"],
  ["bodc/fis", "ea/E73139"],
  ["bodc/har", "ea/E71439"],
  ["bodc/hin", "ea/E72539"],
  ["bodc/hol", "ea/E70539"],
  ["bodc/imm", "ea/E71139"],
  ["bodc/kin", "ea/E70339"],
  ["bodc/lei", "ea/E70839"],
];

/** The first day of the month after `month` (`YYYY-MM`). */
const monthAfter = (month: string) => `${dayAfter(`${month}-01`, 31).slice(0, 7)}-01`;

/**
 * Throws unless, in the latest month of the last 18 in which both hold 500
 * values, nine in ten of `id`'s levels are the same constant from the EA's,
 * within 1.5 mm, as they are while both read one sensor.
 */
async function followsEa(store: StoreReader, id: string, ea: string) {
  let month = new Date().toISOString().slice(0, 7);
  for (let back = 0; back < 18; back++) {
    const since = `${month}-01`;
    const theirs = new Map(
      (await store.levels(ea, since, monthAfter(month))).map((o) => [o.time, o.level]),
    );
    const gaps = (await store.levels(id, since, monthAfter(month)))
      .filter((o) => o.flag !== Flag.bad && theirs.has(o.time))
      .map((o) => o.level - theirs.get(o.time)!);
    if (gaps.length >= 500) {
      const offset = median(gaps);
      const same = gaps.filter((g) => Math.abs(g - offset) <= 0.0015).length;
      if (same < 0.9 * gaps.length)
        throw new Error(
          `${id} less ${ea} is ${offset.toFixed(3)} m at only ${same} of ${gaps.length} shared times in ${month}: the processed series may have moved to another channel`,
        );
      return;
    }
    month = dayAfter(since, -1).slice(0, 7);
  }
  throw new Error(`${id} and ${ea} share 500 levels in no month of the last 18`);
}

export default {
  errata: [
    {
      id: "bodc-erddap-positions",
      stations: ["bodc/wor", "bodc/imm", "bodc/nha"],
      handling: "corrected",
      error:
        "BODC's ERDDAP places three UK National Tide Gauge Network gauges away from where they are. Workington's dataset gives 50.2112, -5.4803, at St Ives in Cornwall, about 500 km from Workington in Cumbria. Immingham's and Newhaven's give -999 for latitude and longitude.",
      response:
        "The station refresh moves each station to the Environment Agency's position for the same gauge, listed in `POSITIONS` in `src/positions.ts`. An entry applies only while BODC still serves the position it was written against. If BODC moves the station, it keeps BODC's position, and the refresh reports the entry and fails the run until a person checks it.",
      evidence:
        "| Station | Dataset | ERDDAP position | EA's position of the gauge |\n| --- | --- | --- | --- |\n| `bodc/wor`, Workington | `WOR_ukcff_9310_001` | 50.211182, -5.4803309 | `ea/E73639-anglian`, 54.650691, -3.56717 |\n| `bodc/imm`, Immingham | `IMM_ukcff_3751_001` | -999, -999 | `ea/E71124`, 53.63039, -0.18755 |\n| `bodc/nha`, Newhaven | `NHA_ukcff_4006_001` | -999, -999 | `ea/E71739`, 50.781775, 0.057004 |\n\nWorkington's levels are the Workington gauge's: in November 2025, all 2,786 shared quarter hours of BODC's `ASLVBG02` and the EA's Workington readings are exactly 4.20 m apart (r = 1.0000), which is chart datum's depth below ordnance datum at Workington in NTSLF's table. Immingham's and Newhaven's datasets also give `minTime` as 1970-01-01, a fill value, in `allDatasets`. Checked on 2026-11-09.",
      reported: "2026-11-09",
      report:
        "Sent to BODC on 2026-11-09 in ticket BODCREQ-11479, with [#107](https://github.com/openwatersio/stillwell/issues/107), [#109](https://github.com/openwatersio/stillwell/issues/109) and [#110](https://github.com/openwatersio/stillwell/issues/110) together. No answer yet.",
      check: async (store, e) => {
        for (const id of e.stations!) {
          const station = await store.station(id);
          if (!station) throw new Error(`the store doesn't list ${id}`);
          const km = distanceKm(station, POSITIONS[id]!.at);
          if (km > 0.05)
            throw new Error(`the store places ${id} ${km.toFixed(1)} km from the EA's position`);
        }
      },
    },
    {
      id: "bodc-erddap-times",
      stations: "every station",
      handling: "corrected",
      error:
        "Times in BODC's UK National Tide Gauge Network datasets on ERDDAP are a few milliseconds off the quarter hour, such as `2024-12-07T07:59:59.998Z` and `2025-01-19T02:44:59.971Z`, up to about 30 ms. The pattern repeats through each day, which suggests the times are stored as fractional days and converted with rounding error.",
      response:
        "The adapter rounds each time to the nearest minute. It asks for each year with half a minute either side, so a value stamped just before New Year comes with the year it rounds into.",
      evidence:
        "Lowestoft (`LOW_ukcff_3942_001`) on 1 June 2024 runs `06:00:00.000`, `06:14:59.999`, `06:30:00.001`, `06:45:00.000`, `06:59:59.999`, and so on, with the error growing to 2 ms by the afternoon. Aberdeen's `time_coverage_end` is `2026-09-30T16:59:59.973Z`. The same values in GESLA's copy of BODC's processed files are on whole quarter hours. Checked on 2026-11-09.",
      reported: "2026-11-09",
      report:
        "Sent to BODC on 2026-11-09 in ticket BODCREQ-11479, with [#107](https://github.com/openwatersio/stillwell/issues/107), [#109](https://github.com/openwatersio/stillwell/issues/109) and [#110](https://github.com/openwatersio/stillwell/issues/110) together. No answer yet.",
      check: async (store) => {
        const rows = await levels(store, "bodc/low", "2024-06-01");
        const off = rows.filter((o) => o.time % 60_000);
        if (off.length)
          throw new Error(`${off.length} Lowestoft times on 2024-06-01 aren't on the minute`);
      },
    },
    {
      id: "bodc-erddap-gaps",
      stations: "every station",
      since: "2022-04-01",
      handling: "kept",
      error:
        "BODC's ERDDAP datasets for the UK National Tide Gauge Network hold less than its processed files. About one value in 32 is missing, so a 31-day month has 2,880 values, not 2,976. Whole months are missing. Most gauges' records end in December 2024, February 2026 or September 2026, though BODC's processed data page offers the network to August 2026.",
      response:
        "The store keeps what ERDDAP serves and leaves the gaps. Monthly's refetch reads every station's last three calendar years again, so months BODC adds later reach the store. GESLA's `-bodc` records hold BODC's processed files to 2024 or 2025 without these gaps.",
      evidence:
        "At Lowestoft (`LOW_ukcff_3942_001`) on 1 June 2024, ERDDAP has 93 of the day's 96 quarter hours. 07:30, 15:15 and 23:00 are missing; GESLA's copy has them (07:30 is 1.956 m). Over May 2024, ERDDAP has no Lowestoft values at all, while GESLA's copy has 2,976.\n\nAt Lerwick (`LER_ukcff_4109_001`), the months present have 2,880 values in 31-day months, 2,788 in 30-day ones and 2,602 in February. These months are missing: May to December 2022, October 2023 to February 2024, May 2024, July 2024, and April to September 2025. Holyhead has no values in March 2026.\n\nRecords end on 2024-12-31 at 16 gauges, 2026-02-28 at 9, 2026-09-30 at 15, 2024-12-07 at Mumbles and 2025-11-30 at Workington. Checked on 2026-11-09.",
      reported: "2026-11-09",
      report:
        "Sent to BODC on 2026-11-09 in ticket BODCREQ-11479, with [#107](https://github.com/openwatersio/stillwell/issues/107), [#109](https://github.com/openwatersio/stillwell/issues/109) and [#110](https://github.com/openwatersio/stillwell/issues/110) together. No answer yet.",
      check: async (store) => {
        const times = new Set((await levels(store, "bodc/low", "2024-06-01")).map((o) => o.time));
        const missing = ["07:30", "15:15", "23:00"].filter((t) =>
          times.has(Date.parse(`2024-06-01T${t}Z`)),
        );
        if (times.size !== 93 || missing.length)
          throw new Error(
            `Lowestoft holds ${times.size} values on 2024-06-01, not ERDDAP's 93 without 07:30, 15:15 and 23:00`,
          );
        const may = await store.levels("bodc/low", "2024-05-01", "2024-06-01");
        if (may.length)
          throw new Error(
            `the store holds ${may.length} Lowestoft levels in May 2024, which ERDDAP lacks`,
          );
        const march = await store.levels("bodc/hol", "2026-03-01", "2026-04-01");
        if (march.length)
          throw new Error(
            `the store holds ${march.length} Holyhead levels in March 2026, which ERDDAP lacks`,
          );
        await levels(store, "bodc/hol", "2026-02-28");
        await levels(store, "bodc/hol", "2026-04-01");
      },
    },
    {
      id: "bodc-st-helier-2025-zero",
      stations: ["bodc/jer"],
      since: "2025-10-14",
      until: "2025-10-15",
      handling: "kept",
      error:
        "BODC's ERDDAP gives St. Helier 0.000 m at 19:15 UTC on 14 October 2025, between 5.559 m at 19:00 and 6.772 m after a one-hour gap.",
      response:
        "The value is kept as served, with BODC's good flag as `source_flag`. QC flags it `suspect` with the two values before it. Its residual-jump rule flags the 0.000 m, and its spike rule flags the 5.383 m at 18:45 and 5.559 m at 19:00, which it judges against the 0.000 m. No erratum span flags it, since spans are whole days and would mark the rest of the day suspect too.",
      evidence:
        "In BODC's ERDDAP record of St. Helier, as the store holds it, checked in November 2026: 5.383 m at 18:45, 5.559 m at 19:00, 0.000 m at 19:15 with BODC's good flag, nothing until 20:15, then 6.772 m. The store flags those three values `suspect`, and no others that day. Run on the year's 14,830 values with the QC rules the store uses, the residual-jump rule flags the 0.000 m, and with that rule off, the spike rule flags only the two before it.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const day = e.since!;
        const rows = (await levels(store, e.stations![0]!, day)).filter(
          (o) => o.time >= Date.parse(`${day}T18:45Z`),
        );
        const [first, before, zero, after] = rows;
        if (
          first?.time !== Date.parse(`${day}T18:45Z`) ||
          Math.abs(first.level - 5.383) > 0.0005 ||
          before?.time !== Date.parse(`${day}T19:00Z`) ||
          Math.abs(before.level - 5.559) > 0.0005 ||
          zero?.time !== Date.parse(`${day}T19:15Z`) ||
          zero.level !== 0 ||
          !after ||
          after.time - zero.time < 3_600_000 ||
          Math.abs(after.level - 6.772) > 0.0005
        )
          throw new Error(
            `St. Helier doesn't hold 5.383 m at 18:45, 5.559 m at 19:00, 0.000 m at 19:15 and 6.772 m after an hour's gap on ${day}`,
          );
        for (const o of [first, before, zero])
          if (o.source_flag !== Flag.good)
            throw new Error(
              `St. Helier's ${o.level} m at ${new Date(o.time).toISOString()} has source flag ${o.source_flag}, not BODC's good`,
            );
        // QC flags these three and no other value that day.
        const suspect = rows.filter((o) => o.flag >= Flag.suspect).map((o) => o.time);
        const all = (await levels(store, e.stations![0]!, day)).filter(
          (o) => o.flag >= Flag.suspect,
        );
        const expected = [first.time, before.time, zero.time];
        if (all.map((o) => o.time).join() !== expected.join() || suspect.length !== 3)
          throw new Error(
            `St. Helier's suspect levels on ${day} are at ${all.map((o) => new Date(o.time).toISOString()).join(", ") || "no time"}, not 18:45, 19:00 and 19:15`,
          );
        if (after.time !== Date.parse(`${day}T20:15Z`))
          throw new Error(`St. Helier's first level after the gap isn't at 20:15 UTC on ${day}`);
      },
    },
    {
      id: "bodc-erddap-channels",
      stations: [
        "bodc/bar",
        "bodc/bou",
        "bodc/cro",
        "bodc/fis",
        "bodc/har",
        "bodc/hin",
        "bodc/hol",
        "bodc/imm",
        "bodc/kin",
        "bodc/lei",
      ],
      handling: "corrected",
      error:
        "BODC's ERDDAP datasets for the UK National Tide Gauge Network hold a channel per sensor and mark none as the processed one, and BODC's processed series isn't one channel. `ASLVBG02` holds it at most gauges, but Leith's is in `ASLVBG01` to March 2025 and in `ASLVBG02` from October 2025, and nine gauges' moves to or between other channels: Barmouth's, Bournemouth's, Cromer's, Fishguard's, Harwich's and Immingham's to the radar channel, `ASLVRADR`, from September 2025, Kinlochbervie's to it by October 2025, Holyhead's to `ASLVBG01` from September 2025, and Hinkley Point's between `ASLVTD01` (April 2022 and January to June 2025) and `ASLVRADR` (2023, 2024 and from July 2025), which never both hold values in a month. `ASLVBG02` goes on holding values at most of them, flagged good in many months, centimeters or meters off the processed series.",
      response:
        "The adapter reads each gauge's processed channel by period (`CHANNELS` in `src/sources/bodc/index.ts`), all in chart datum with no datum epoch (README.md).",
      evidence:
        "Each channel of all 40 datasets, 2022 to 2026, was compared in December 2026 with the store's copy of GESLA's BODC record of the gauge, month by month, leaving out GESLA's bad values and its 0 and -1 mm placeholders. Within 1.5 mm, the channels the adapter reads match at every shared time but for:\n\n- 88 times at Aberdeen in June 2024 that its channel lacks;\n- one time each at Harwich, Holyhead and Ilfracombe.\n\n| Gauge | Channel, months, and shared times it matches |\n| --- | --- |\n| Barmouth | `ASLVBG02` to April 2024, 27,288; `ASLVRADR` from September 2025, 18,792 |\n| Bournemouth | `ASLVRADR` from September 2025, 19,501 of 19,506 |\n| Cromer | `ASLVBG02` to August 2025, 73,011; `ASLVRADR` from September 2025, 19,601 |\n| Fishguard | `ASLVBG02` in April 2022, 2,788; `ASLVRADR` from September 2025, 18,907 |\n| Harwich | `ASLVBG02` to August 2025, 71,563; `ASLVRADR` from September 2025, 18,921 of 18,922 |\n| Hinkley Point | `ASLVTD01` in April 2022 and January, February and May 2025, 11,150; `ASLVRADR` from October 2025, 16,697 |\n| Holyhead | `ASLVBG02` to August 2025, 72,480; `ASLVBG01` from September 2025, 18,909 of 18,910 |\n| Immingham | `ASLVBG02` to August 2023, 22,513; `ASLVRADR` from September 2025, 18,975 |\n| Kinlochbervie | `ASLVBG02` to March 2025, 59,155; `ASLVRADR` from October 2025, 14,029 |\n| Leith | `ASLVBG01` to March 2025, 58,996; `ASLVBG02` from October 2025, 14,028 |\n\nGESLA's copy ends on 30 April 2026. From May to September 2026 the channel read equals the EA's readings of the gauge a constant apart, within 1.5 mm: at all 13,872 shared times at Harwich (`ea/E71439`, 2.01 m) and 13,871 at Cromer (`ea/E71239`, 2.80 m), 13,880 of 13,881 at Holyhead (`ea/E70539`, 3.05 m), all 13,546 at Fishguard (`ea/E73139`, 2.44 m) and 13,507 at Immingham (`ea/E71139`, 3.90 m), 13,533 of 13,539 at Barmouth (`ea/E73239`, 2.44 m), 13,635 of 13,645 at Bournemouth (`ea/E71939`, 1.40 m) and 13,607 of 13,728 at Hinkley Point (`ea/E72539`, 5.90 m). Hinkley Point's `ASLVRADR` of 2023 and 2024, when GESLA's copy has no values, sits on the zero of GESLA's CMEMS record (`gesla/hinkley-hin-gbr-cmems`), with median differences under 1 cm in each month read.",
      reported: null,
      check: async (store) => {
        // A month of each channel GESLA's copy holds, either side of a gauge's switch where it holds both.
        for (const [id, copy, months] of COPIES)
          for (const month of months) {
            const since = `${month}-01`;
            const until = monthAfter(month);
            const gesla = new Map(
              (await store.levels(copy, since, until))
                .filter((o) => o.flag !== Flag.bad && Math.abs(o.level) > 0.0015)
                .map((o) => [o.time, o.level]),
            );
            const shared = (await levels(store, id, since, until)).filter((o) => gesla.has(o.time));
            const off = shared.filter((o) => Math.abs(o.level - gesla.get(o.time)!) > 0.0015);
            if (shared.length < 500 || off.length > shared.length / 200)
              throw new Error(
                `${off.length} of ${shared.length} ${id} values in ${month} differ from GESLA's BODC copy by more than 1.5 mm`,
              );
          }
        // A later move to another channel would leave GESLA behind, so the latest month is read against the EA.
        for (const [id, ea] of EA_TWINS) await followsEa(store, id, ea);
      },
    },
    {
      id: "bodc-holyhead-2026-january-18",
      stations: ["bodc/hol", "gesla/holyhead-hol-gbr-bodc"],
      since: "2026-01-18",
      until: "2026-01-19",
      handling: "flagged",
      error:
        "BODC's processed series for Holyhead has 12 readings flagged good from 03:30 to 17:15 UTC on 18 January 2026 that sit about 0.7 m above the tide.",
      response:
        "18 January 2026 is flagged `suspect`, keeping BODC's own flag as `source_flag`. BODC flags the day's other readings improbable.",
      evidence:
        "Found in December 2026 while comparing the channels of BODC's ERDDAP at Holyhead. The 12 values of `ASLVBG01` flagged good, which GESLA's copy (`gesla/holyhead-hol-gbr-bodc`) also holds and flags good, sit 0.66 to 0.71 m above `ASLVBG02` at the same times. Less constituents fitted to 2023 to August 2025, their residuals are a median 0.71 m above those of BODC's Port Erin (`bodc/iom`), while `ASLVBG02`'s are within 0.09 m of Port Erin's.",
      reported: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const [ours, ea] = [
          await levels(store, e.stations![0]!, e.since!),
          await levels(store, "ea/E70539", e.since!),
        ];
        const at = new Map(ea.map((o) => [o.time, o.level]));
        const high = ours.filter(
          (o) => o.source_flag === Flag.good && at.has(o.time) && o.level - at.get(o.time)! > 3.65,
        );
        if (high.length !== 12)
          throw new Error(
            `${high.length} of ${e.stations![0]}'s good values on ${e.since} sit more than 0.6 m above the EA's, not 12`,
          );
      },
    },
  ],
  questions: [
    {
      id: "bodc-processed-channel",
      stations: "every station",
      question:
        "Which channel of each UK National Tide Gauge Network dataset on ERDDAP holds the processed series, month by month, and can the datasets say so? Your processed files appear to move to another channel at Barmouth, Bournemouth, Cromer, Fishguard, Harwich, Holyhead, Immingham, Kinlochbervie, Leith and Hinkley Point, mostly in September 2025.",
      why: "The store reads the channel that matches GESLA's copy of the processed files, and after April 2026 the EA's readings, so a later change of channel would go unnoticed until compared.",
      meanwhile:
        "The adapter reads the channels listed in `CHANNELS` in `src/sources/bodc/index.ts`.",
    },
    {
      id: "bodc-radar-outside-processed",
      stations: ["bodc/bar", "bodc/bou", "bodc/fis", "bodc/imm"],
      question:
        "GESLA's copy of your processed files holds only placeholder zeros, or nothing, at Bournemouth and Fishguard from 2023 to August 2025, and nothing at Barmouth and Immingham in months of 2023 to 2025, while ERDDAP's `ASLVRADR` has readings, many flagged good. Are those radar readings fit to use, and will they join the processed series?",
      why: "The store would hold up to two and a half more years of levels at Bournemouth and Fishguard, and parts of 2024 and 2025 at Barmouth and Immingham.",
      meanwhile:
        "The adapter reads the radar at those gauges only from September 2025, when the processed files do. Some radar readings flagged good at Immingham in April and June 2024 are meters off CMEMS's record of the gauge.",
    },
    {
      id: "bodc-april-2026-offsets",
      stations: ["bodc/cro", "bodc/har"],
      question:
        "Your processed levels less the Environment Agency's readings of the same sensor change from 2.75 to 2.80 m at Cromer and from 2.02 to 2.01 m at Harwich between the end of March and April 2026. Did chart datum, your processing or the Agency's zero change?",
      why: "It decides whether either series needs a datum epoch from April 2026.",
      meanwhile:
        "The store keeps both series as served, each in one datum, and measures the offsets between them from their levels.",
    },
  ],
  retired: ["bodc-ilfracombe-2023-offsets", "bodc-hinkley-channel"],
} satisfies ErrataFile;
