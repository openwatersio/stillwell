import {
  dayAfter,
  flaggedSpan,
  medianGap,
  splitInto,
  type ErrataFile,
  type StoreReader,
} from "../../errata.ts";
import { POSITIONS } from "../../positions.ts";
import { Flag } from "../../schema.ts";
import { distanceKm } from "../../stats.ts";

/** A station's stored levels, throwing when there are none. */
async function levels(store: StoreReader, id: string, since: string, until = dayAfter(since, 1)) {
  const rows = await store.levels(id, since, until);
  if (!rows.length) throw new Error(`the store holds no ${id} levels from ${since} to ${until}`);
  return rows;
}

/** Gauges whose switch the store holds, GESLA's BODC copy of each, and a month of each channel the copy holds. */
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

/** The first day of the month after `month` (`YYYY-MM`). */
const monthAfter = (month: string) => `${dayAfter(`${month}-01`, 31).slice(0, 7)}-01`;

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
        "The store keeps what ERDDAP serves and leaves the gaps. Monthly's refetch reads every station's last three calendar years again, so months BODC adds later reach the store. GESLA's `-bodc` records hold BODC's processed files. Coverage varies by gauge. At Holyhead that copy contains March 2026 readings and has no readings on 1–7 April.",
      evidence:
        "At Lowestoft (`LOW_ukcff_3942_001`) on 1 June 2024, ERDDAP has 93 of the day's 96 quarter hours. 07:30, 15:15 and 23:00 are missing; GESLA's copy has them (07:30 is 1.956 m). Over May 2024, ERDDAP has no Lowestoft values at all, while GESLA's copy has 2,976.\n\nAt Lerwick (`LER_ukcff_4109_001`), the months present have 2,880 values in 31-day months, 2,788 in 30-day ones and 2,602 in February. These months are missing: May to December 2022, October 2023 to February 2024, May 2024, July 2024, and April to September 2025. Checked at Holyhead on 5 December 2026: ERDDAP's selected channel `ASLVBG01` has no readings from 1 March 2026 until 8 April at 08:00 UTC. GESLA's copy of BODC's processed files had 2,913 March readings and none on 1–7 April. The Environment Agency's Holyhead record had readings on every day of that interval. ERDDAP's alternate channel `ASLVBG02` held readings during the April gap.\n\nRecords end on 2024-12-31 at 16 gauges, 2026-02-28 at 9, 2026-09-30 at 15, 2024-12-07 at Mumbles and 2025-11-30 at Workington. Checked on 2026-11-09.",
      reported: "2026-11-09",
      report:
        "Sent to BODC on 2026-11-09 in ticket BODCREQ-11479, with [#107](https://github.com/openwatersio/stillwell/issues/107), [#109](https://github.com/openwatersio/stillwell/issues/109) and [#110](https://github.com/openwatersio/stillwell/issues/110) together. The ticket predates the 5 December Holyhead comparison. No answer yet.",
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
        const gap = await store.levels("bodc/hol", "2026-03-01", "2026-04-08");
        if (gap.length)
          throw new Error(
            `the store holds ${gap.length} Holyhead levels from 1 March through 7 April 2026, which ERDDAP lacks`,
          );
        await levels(store, "bodc/hol", "2026-02-28");
        const april = await levels(store, "bodc/hol", "2026-04-08");
        if (Math.min(...april.map((o) => o.time)) !== Date.parse("2026-04-08T08:00:00Z"))
          throw new Error("the first Holyhead level on 8 April 2026 is not at 08:00 UTC");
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
        "bodc/npo",
        "bodc/ptb",
        "bodc/she",
        "bodc/tob",
        "bodc/ull",
        "bodc/wey",
      ],
      handling: "corrected",
      error:
        "BODC's ERDDAP datasets for the UK National Tide Gauge Network hold a channel per sensor and mark none as the processed one, and BODC's processed series isn't one channel. `ASLVBG02` holds it at most gauges. It moves to the radar channel, `ASLVRADR`, at Barmouth, Bournemouth, Cromer, Fishguard, Harwich, Immingham, Kinlochbervie, Newport and Portbury from September 2025 and at Ullapool from May 2026; and to `ASLVBG01` at Holyhead, Sheerness, Tobermory and Weymouth from September 2025. Leith's goes from `ASLVBG01` to `ASLVBG02` in September 2025, and Hinkley Point's is in `ASLVTD01` or `ASLVRADR`, which never both hold values in a month. The channel left behind often goes on holding values, flagged good in many months, centimeters or meters off the processed series.",
      response:
        "The adapter reads each gauge's processed channel by period (`CHANNELS` in `src/sources/bodc/index.ts`), all in chart datum with no datum epoch (README.md). The weekly canary fails when a gauge's site history names other channels for its latest year.",
      evidence:
        "Each channel of all 42 datasets, 2022 to 2026, was compared in December 2026 with the store's copy of GESLA's BODC record of the gauge, month by month, leaving out GESLA's bad values and its 0 and -1 mm placeholders. Within 1.5 mm, the channels the adapter reads match at every shared time but for 88 at Aberdeen in June 2024, which its channel lacks, six at Bournemouth (five from September 2025 and one in March 2025), and one each at Harwich, Holyhead and Ilfracombe.\n\n| Gauge | Channel, months, and shared times it matches |\n| --- | --- |\n| Barmouth | `ASLVBG02` to April 2024, 27,288; `ASLVRADR` from September 2025, 18,792 |\n| Bournemouth | `ASLVRADR` from September 2025, 19,501 of 19,506 |\n| Cromer | `ASLVBG02` to August 2025, 73,011; `ASLVRADR` from September 2025, 19,601 |\n| Fishguard | `ASLVBG02` in April 2022, 2,788; `ASLVRADR` from September 2025, 18,907 |\n| Harwich | `ASLVBG02` to August 2025, 71,563; `ASLVRADR` from September 2025, 18,921 of 18,922 |\n| Hinkley Point | `ASLVTD01` in April 2022 and January, February and May 2025, 11,150; `ASLVRADR` from October 2025, 16,697 |\n| Holyhead | `ASLVBG02` to August 2025, 72,480; `ASLVBG01` from September 2025, 18,909 of 18,910 |\n| Immingham | `ASLVBG02` to August 2023, 22,513; `ASLVRADR` from September 2025, 18,975 |\n| Kinlochbervie | `ASLVBG02` to March 2025, 59,155; `ASLVRADR` from October 2025, 14,029 |\n| Leith | `ASLVBG01` to March 2025, 58,996; `ASLVBG02` from October 2025, 14,028 |\n\nBODC's site history of each gauge, linked from its dataset, names the channels of its processed data by year. It names the same channels and months of change, from September 2025, and adds Newport, Portbury, Sheerness, Tobermory, Weymouth and Ullapool, whose datasets on ERDDAP end in December 2024. It differs from GESLA's copy at Leith, where it names `ASLVBG02` for 2022 to 2024, and at Hinkley Point, where it names `ASLVBG02` for 2022, which ERDDAP doesn't hold there, and no processed data from January to September 2025; the adapter follows the copy's values.\n\nGESLA's copy ends on 30 April 2026. From May to September 2026 the channel read equals the EA's readings of the gauge a constant apart, within 1.5 mm: at all 13,872 shared times at Harwich (`ea/E71439`, 2.01 m) and 13,871 at Cromer (`ea/E71239`, 2.80 m), 13,880 of 13,881 at Holyhead (`ea/E70539`, 3.05 m), all 13,546 at Fishguard (`ea/E73139`, 2.44 m) and 13,507 at Immingham (`ea/E71139`, 3.90 m), 13,533 of 13,539 at Barmouth (`ea/E73239`, 2.44 m), 13,635 of 13,645 at Bournemouth (`ea/E71939`, 1.40 m) and 13,607 of 13,728 at Hinkley Point (`ea/E72539`, 5.90 m). ERDDAP has nothing for Kinlochbervie and Leith after February 2026; through April 2026 GESLA's copy of them is 2.50 and 2.90 m above the EA's (`ea/E70339`, `ea/E70839`). Hinkley Point's `ASLVRADR` of 2023 and 2024, and its `ASLVTD01` from January to June 2025, sit on the zero of GESLA's CMEMS record (`gesla/hinkley-hin-gbr-cmems`), with median differences of 1 cm or less in each month read.",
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
    {
      id: "bodc-millport-2023-zero",
      stations: [
        "bodc/mil",
        "cmems/Millport",
        "gesla/millport-mil-gbr-bodc",
        "gesla/millport-mil-gbr-cmems",
      ],
      since: "2023-09-06",
      until: null,
      handling: "kept",
      error:
        "Millport's levels from 6 September 2023 read about 9.5 cm high against the record before, in one record with one datum. BODC and CMEMS flag them good.",
      response:
        "The values stay as served, on one datum epoch. A split would have to carry the surveyed offsets of chart and ordnance datum to the later zero, and they were measured on the earlier one, so it would put the whole record about 9.5 cm off them.",
      evidence:
        "Found in December 2026. Against a harmonic tide fitted to each gauge, Millport less Portpatrick, Tobermory, Heysham and Workington rises by 0.09 to 0.14 m from the two years before 6 September 2023 to the year after, low and high waters alike, and stays up through April 2026. A separate comparison with SEPA's gauges at Tarbert, Girvan, Renfrew, Rothesay and Corpach, which this entry's check doesn't read, finds each 9 to 10 cm lower against Millport from the same day. BODC flags July, August and 1 to 5 September 2023 improbable, so the move can't be dated closer than the end of that span. From 6 September 2023, `bodc/mil` is within 5 cm of `cmems/Millport` at 10,859 of the 10,896 hours the two share to February 2026, `gesla/millport-mil-gbr-bodc` at 22,399 of 22,439 to April 2026, and `gesla/millport-mil-gbr-cmems` at all 23,140 to May 2026, each with a median difference of zero.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const id of e.stations!.filter((s) => s !== "cmems/Millport")) {
          const off = await medianGap(store, "cmems/Millport", id, "2024-03-01", "2024-06-01");
          if (Math.abs(off) > 0.01)
            throw new Error(`${id} sits ${off.toFixed(3)} m from CMEMS's record in spring 2024`);
        }
        const gap = (since: string, until: string) =>
          medianGap(store, "cmems/Portpatrick", "cmems/Millport", since, until);
        const step =
          (await gap("2023-09-06", "2024-09-06")) - (await gap("2022-09-06", "2023-09-06"));
        if (step < 0.06 || step > 0.13)
          throw new Error(
            `Millport against Portpatrick steps ${step.toFixed(3)} m, not about 0.095`,
          );
      },
    },
    {
      id: "bodc-ullapool-2017-zero",
      stations: ["bodc/ull"],
      since: null,
      until: "2022-04-14",
      handling: "corrected",
      error:
        "BODC's Ullapool levels up to 13 April 2022 are on a zero that reads about 14 cm higher than the one after.",
      response:
        "`bodc/ull`, which begins in April 2022, splits into a datum epoch on 14 April 2022, and the epoch before converts to today's zero by subtracting 0.14 m. The values stay as served.",
      evidence:
        "Found in December 2026. `bodc/ull`'s values from 1 to 13 April 2022 equal CMEMS's record of the gauge within a median 1 mm at 302 shared hours, and the offset is measured on that record (erratum `cmems-ullapool-2017-zero`). BODC flags every value it holds from May 2022 to December 2024 improbable, so nothing of its own measures the later zero.",
      reported: null,
      report: null,
      check: async (store) => {
        await splitInto(store, "bodc/ull", ["2022-04-14T00:00:00Z"], [-0.14, 0]);
        const gap = await medianGap(
          store,
          "cmems/Ullapool",
          "bodc/ull",
          "2022-04-01",
          "2022-04-14",
        );
        if (Math.abs(gap) > 0.02)
          throw new Error(`bodc/ull sits ${gap.toFixed(3)} m from CMEMS's record in April 2022`);
      },
    },
  ],
  questions: [
    {
      id: "bodc-processed-channel",
      stations: "every station",
      question:
        "Can each UK National Tide Gauge Network dataset on ERDDAP mark which channel holds the processed series, month by month? And are the site histories right to name `ASLVBG02` for Leith from 2022 to 2024 and for Hinkley Point in 2022, where GESLA's copy of your processed files holds `ASLVBG01` and `ASLVTD01`?",
      why: "The store chooses each gauge's channel from GESLA's copy and the site histories, which a mark in the data would replace.",
      meanwhile:
        "The adapter reads the channels listed in `CHANNELS` in `src/sources/bodc/index.ts`, following GESLA's copy where the two differ.",
    },
    {
      id: "bodc-radar-outside-processed",
      stations: ["bodc/bar", "bodc/bou", "bodc/fis", "bodc/imm"],
      question:
        "ERDDAP's `ASLVRADR` has readings, many flagged good, at Bournemouth and Fishguard from 2023 to August 2025, while your site histories name `ASLVBG02`, which holds only placeholder zeros, and at Barmouth and Immingham in months of 2023 to 2025, when the histories have both gauges off the network. Are those radar readings fit to use, and will they join the processed series?",
      why: "The store would hold up to two and a half more years of levels at Bournemouth and Fishguard, and parts of 2024 and 2025 at Barmouth and Immingham.",
      meanwhile:
        "The adapter reads the radar at those gauges only from September 2025, when the processed series moves to it. Some radar readings flagged good at Immingham in April and June 2024 are meters off CMEMS's record of the gauge.",
    },
    {
      id: "bodc-april-2026-offsets",
      stations: ["bodc/cro", "bodc/har"],
      question:
        "From 09:15 UTC on 31 March 2026 your processed levels at Cromer less the Environment Agency's readings change from 2.75 to 2.80 m, and at Harwich, between 09:30 that day and 08:00 on 8 April, from 2.02 to 2.01 m. Did chart datum, your processing or the Agency's zero change at either gauge?",
      why: "It decides whether either series needs a datum epoch from 31 March 2026.",
      meanwhile:
        "The store keeps both series as served, each in one datum, and measures the offsets between them from their levels.",
    },
  ],
  retired: ["bodc-ilfracombe-2023-offsets", "bodc-hinkley-channel"],
} satisfies ErrataFile;
