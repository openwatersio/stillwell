import {
  dayAfter,
  flaggedSpan,
  impossibleDropped,
  medianGap,
  splitInto,
  type ErrataFile,
  type StoreReader,
  OUT_OF_SPAN,
  listedOutsideSpan,
} from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { median } from "../../stats.ts";

const iso = (time: number) => new Date(time).toISOString();

/** A station's levels on `day`; throws when the store holds none. */
async function levels(store: StoreReader, id: string, day: string) {
  const rows = await store.levels(id, day, dayAfter(day, 1));
  if (!rows.length) throw new Error(`the store holds no ${id} levels on ${day}`);
  return rows;
}

/** Throws unless every level the store holds for `id` from `since` to before `until` is suspect or worse, and it holds some. */
async function allSuspect(store: StoreReader, id: string, since: string, until: string) {
  const rows = await store.levels(id, since, until);
  if (!rows.length) throw new Error(`the store holds no ${id} levels from ${since} to ${until}`);
  const missed = rows.filter((o) => o.flag < Flag.suspect);
  if (missed.length)
    throw new Error(
      `${missed.length} of ${id}'s ${rows.length} levels from ${since} to ${until} aren't suspect, the first at ${iso(missed[0]!.time)}`,
    );
}

/** `station` less `neighbor` over `span`, less the same over `ref`, from their hours in common. */
async function shiftAgainst(
  store: StoreReader,
  station: string,
  neighbor: string,
  span: string[],
  ref: string[],
) {
  const gap = ([since, until]: string[]) => medianGap(store, neighbor, station, since!, until!);
  return (await gap(span)) - (await gap(ref));
}

export default {
  errata: [
    {
      id: "cmems-baltic-names",
      stations: [
        "cmems/Ahus",
        "cmems/Angelholm",
        "cmems/Arko",
        "cmems/Barseback",
        "cmems/Bjorn",
        "cmems/Bonan",
        "cmems/Degerby",
        "cmems/Draghallan",
        "cmems/Dragor",
        "cmems/E4BronSodertalje",
        "cmems/Faaborg",
        "cmems/Furuogrund",
        "cmems/GavleHamn",
        "cmems/GoteborgAgnesberg",
        "cmems/GoteborgEriksberg",
        "cmems/GoteborgGotaalvbron",
        "cmems/GoteborgHisingsbron",
        "cmems/GoteborgKlippan",
        "cmems/GoteborgKrossholmen",
        "cmems/GoteborgLarjeholm",
        "cmems/GoteborgTingstadstunneln",
        "cmems/GoteborgTorshamnen",
        "cmems/Grena",
        "cmems/Haademeeste",
        "cmems/Hamina",
        "cmems/Hanko",
        "cmems/KalixStoron",
        "cmems/Kaskinen",
        "cmems/Kobenhavn",
        "cmems/Koege",
        "cmems/Korsor",
        "cmems/Malmo",
        "cmems/MalmoHamn",
        "cmems/Montu",
        "cmems/NarvaJoesuu",
        "cmems/NarvaJoesuu2",
        "cmems/NordreRose",
        "cmems/NynasFiskehamn",
        "cmems/OlandsNorraUdde",
        "cmems/Oulu",
        "cmems/OxelosundVinterklasen",
        "cmems/Parnu",
        "cmems/Pietarsaari",
        "cmems/Pori",
        "cmems/Porvoo",
        "cmems/Rauma",
        "cmems/Rodby",
        "cmems/Rodvig",
        "cmems/Ronne",
        "cmems/Sillamae",
        "cmems/Skanor",
        "cmems/Smogen",
        "cmems/Sonderborg",
        "cmems/Soru",
        "cmems/Stromoren",
        "cmems/TanguddenGBGHamn",
        "cmems/Turku",
        "cmems/Vastervik",
        "cmems/Verko",
      ],
      handling: "avoided",
      error:
        'The Baltic production unit\'s files cut a `platform_name` with letters beyond ASCII short, a byte for each byte past the first that such a letter takes in UTF-8 ("Fåbor" for Fåborg, "Göteborg-Agnesber" for Göteborg-Agnesberg), and in five put U+FFFD in a letter\'s place ("Ark�" for Arkö, "Malm�", "Verk�", "Gren�", "Hanko Pikku Kolalahti / Hang�"). The attribute\'s length counts the name\'s letters, not its bytes.',
      response:
        "Every station from a Baltic file (`BO_TS_TG_`) whose name has a letter beyond ASCII is named by its platform code instead, such as `Faaborg`, which is whole.",
      evidence:
        '`ncdump -h` of the latest window\'s files on 14 November 2026, such as `BO_TS_TG_Faaborg_20261015.nc` (`platform_name = "Fåbor"`, 6 bytes `46 c3 a5 62 6f 72`) and `BO_TS_TG_Arko_20261015.nc` (`Ark` and `ef bf bd`). Names from the other units\' files, such as Puertos del Estado\'s "A Coruña 2 tide gauge", are whole.',
      check: async (store, e) => {
        for (const id of e.stations!) {
          const s = await store.station(id);
          if (!s) throw new Error(`the store doesn't list ${id}`);
          if (s.name !== id.slice("cmems/".length))
            throw new Error(`the store names ${id} "${s.name}", not its platform code`);
        }
      },
    },
    {
      id: "cmems-list-2024-level",
      stations: ["cmems/ListTG", "gesla/listtg-lis-deu-cmems"],
      since: "2024-08-21",
      handling: "flagged",
      error:
        "CMEMS's record of the WSV's List auf Sylt gauge has sat 6 to 25 cm lower against DMI's Havneby since 21 August 2024 than before, as PEGELONLINE's does (erratum `pegelonline-list-2024-level`).",
      response:
        "Values from 21 August 2024 on are flagged `suspect`, keeping the source flag as `source_flag`, as PEGELONLINE's are. GESLA's copy of the record is flagged over the same span.",
      evidence:
        "Found with erratum `pegelonline-list-2024-level`, November 2026. The record's monthly median against Havneby (`dmi/9006802`, 11 km) is −2.4 to 0.6 cm in every month from January 2023 to July 2024 and −24.4 to −8.4 cm in every month from September 2024 to November 2026. Its daily median goes from −1.4 cm on 20 August 2024 to −13.4 cm on the 21st and −24.4 cm on the 22nd, the days PEGELONLINE's record steps. The record isn't a copy of PEGELONLINE's values, which it differs from by up to tens of centimeters at single times, so it has an entry of its own. GESLA's copy, which ends on 31 May 2026, equals it at all 92,626 times they share from 21 August 2024, on 645 days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        // Each record has to reach the later years, which its gone files wouldn't show.
        for (const id of e.stations!)
          for (const day of ["2025-06-15", "2026-05-15"]) await levels(store, id, day);
        // The step itself: the record against Havneby, over the weeks before and after it.
        const against = async (since: string, until: string) => {
          const other = new Map(
            (await store.levels("dmi/9006802", since, until)).map((o) => [o.time, o.level]),
          );
          const d = (await store.levels(e.stations![0]!, since, until))
            .flatMap((o) => (other.has(o.time) ? [o.level - other.get(o.time)!] : []))
            .sort((x, y) => x - y);
          if (d.length < 500)
            throw new Error(`ListTG and Havneby share ${d.length} times from ${since} to ${until}`);
          return d[d.length >> 1]!;
        };
        const moved =
          (await against(dayAfter(e.since!, 4), dayAfter(e.since!, 29))) -
          (await against("2024-08-01", dayAfter(e.since!, -7)));
        if (moved > -0.05)
          throw new Error(
            `ListTG moves ${(moved * 100).toFixed(1)} cm against Havneby, not down 5 cm`,
          );
      },
    },
    {
      id: "cmems-wangerooge-west-2026-dropout",
      stations: ["cmems/WangeroogeTG"],
      since: "2026-10-26",
      until: "2026-10-30",
      to: "2026-10-29T13:50Z",
      handling: "flagged",
      error:
        "CMEMS's copy of the WSV's Wangerooge West gauge reads −7.45 m from 20:30 UTC on 25 October 2026 to 13:40 UTC on 29 October, as PEGELONLINE's −2.40 m (erratum `pegelonline-wangerooge-west-2026-dropout`). CMEMS flags 293 of the 363 values below −4 m probably bad and leaves the other 70 unflagged, with its preliminary flag. The store holds no value on 28 October.",
      response:
        "From 26 October to before 13:50 UTC on 29 October 2026 is flagged `suspect`, keeping the source flag as `source_flag`. QC flags the 20 unflagged −7.45 m values of 25 October, and the span flags the 50 of 26 and 27 October.",
      evidence:
        "Found with erratum `pegelonline-wangerooge-west-2026-dropout`, November 2026. The store's 2026 file for the gauge has 363 values below −4 m, none before 20:30 UTC on 25 October and none after 13:40 UTC on 29 October: 20 on 25 October, 116 on 26, 144 on 27 and 83 on 29. CMEMS flags 90 of the 26th's, 120 of the 27th's and all of the 29th's, and none of the 25th's. The 20 on 25 October are from 20:30 to 23:50 UTC, the 26 on 26 October from 00:00 to 16:10, and the 24 on 27 October from 12:00 to 15:50. A fresh fetch of the gauge's 2026 levels in November 2026 returns none for 28 October either, while PEGELONLINE's has 1,440, all −2.40 or −2.41 m. Read from the store in December 2026: the last value below −4 m is at 13:40 UTC on 29 October, and the 60 values from 13:50 to the day's end run from −1.50 to 1.42 m as a tide.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        const low = (await levels(store, id, dayAfter(e.since!, 1))).filter(
          (o) => o.level < -7,
        ).length;
        if (low < 100)
          throw new Error(`the store holds ${low} Wangerooge levels below −7 m on 27 October 2026`);
        const late = (await levels(store, id, dayAfter(e.until!, -1))).filter(
          (o) => o.level < -4 && o.flag < Flag.suspect,
        );
        if (late.length)
          throw new Error(
            `${late.length} Wangerooge levels below −4 m on 29 October 2026 aren't suspect, the first at ${iso(late[0]!.time)}`,
          );
        // CMEMS leaves 25 October's dropout unflagged; QC flags it.
        const first = (await levels(store, id, dayAfter(e.since!, -1))).filter((o) => o.level < -7);
        if (!first.length)
          throw new Error("the store holds no Wangerooge levels below −7 m on 25 October 2026");
        const missed = first.filter((o) => o.flag < Flag.suspect);
        if (missed.length)
          throw new Error(
            `${missed.length} of ${first.length} Wangerooge levels below −7 m on 25 October 2026 aren't suspect, the first at ${iso(missed[0]!.time)}`,
          );
        if (!first.some((o) => (o.source_flag ?? Flag.good) < Flag.suspect))
          throw new Error("CMEMS flags every Wangerooge level below −7 m on 25 October 2026");
        const held = await store.levels(id, "2026-10-28", "2026-10-29");
        if (held.length)
          throw new Error(`the store holds ${held.length} Wangerooge levels on 28 October 2026`);
        for (const day of ["2026-10-27", "2026-10-29"]) await levels(store, id, day);
      },
    },
    {
      id: "cmems-holyhead-2026-erratic",
      stations: ["cmems/Holyhead", "gesla/holyhead-hol-gbr-cmems"],
      since: "2026-02-03",
      until: "2026-02-21",
      handling: "flagged",
      error:
        "CMEMS's copy of the Holyhead gauge carries the erratic readings of the EA's record of it from 3 to 20 February 2026: 86 of the 430 values it holds read above 7 m, up to 12.05 m, where the highest water in the rest of 2026, outside 1 to 20 February and 8 to 14 April, is 6.51 m. CMEMS flags none of them.",
      response:
        "3 to 20 February 2026 is flagged `suspect`, keeping the source flag as `source_flag`. QC flags 14 of the 86 values above 7 m, so the span flags the rest and the readings between them.",
      evidence:
        "Found in November 2026 while reading back the EA's Holyhead record (`ea/E70539`), whose readings from 1 to 20 February are erratic, between the −3.05 m floor and 8.94 m above Ordnance Datum, 3.46 m being the highest water in the rest of 2026. CMEMS's values agree with the EA's at −3.05 m, its datum difference, through 31 January and from 21 February. The store holds no CMEMS value on 1 February and 9 on 2 February, all within the tide, and GESLA's copy of the CMEMS record (`gesla/holyhead-hol-gbr-cmems`) holds the same values at all 421 times the two share, on all 18 days of the span. The good values of BODC's `ASLVBG02` on ERDDAP, a sensor the store doesn't read there, stay between 0.4 and 6.2 m on those days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await allSuspect(store, id, e.since!, e.until!);
        const high = (await levels(store, id, "2026-02-10")).filter((o) => o.level > 7);
        if (!high.length) throw new Error(`the store holds no ${id} level above 7 m on 2026-02-10`);
        // CMEMS flags none of them, as the entry says.
        const flagged = high.filter((o) => (o.source_flag ?? Flag.good) >= Flag.suspect);
        if (flagged.length)
          throw new Error(
            `CMEMS flags ${flagged.length} of ${id}'s ${high.length} levels above 7 m on 2026-02-10`,
          );
        for (const day of ["2026-01-25", "2026-02-25"]) {
          const top = Math.max(...(await levels(store, id, day)).map((o) => o.level));
          if (top > 6.7) throw new Error(`${id}'s highest level on ${day} is ${top} m, past 6.7 m`);
        }
      },
    },
    {
      id: "cmems-holyhead-2026-april-erratic",
      stations: ["cmems/Holyhead", "gesla/holyhead-hol-gbr-cmems"],
      since: "2026-04-10",
      until: "2026-04-11",
      handling: "flagged",
      error:
        "CMEMS's copy of the Holyhead gauge reads 7.88, 10.37, 8.82 and 9.81 m at 14:00, 15:00, 16:00 and 19:00 UTC on 10 April 2026, above 6.51 m, the highest water in the rest of 2026 outside 1 to 20 February and 8 to 14 April. CMEMS flags none of them.",
      response:
        "10 April 2026 is flagged `suspect`, keeping the source flag as `source_flag`. QC flags the 9.81 m value, so the span flags the other three and the day's other readings.",
      evidence:
        "Found in November 2026 while reading back the EA's Holyhead record (`ea/E70539`), which is erratic from 8 to 14 April. The store holds 10 CMEMS values on 10 April, from 14:00 to 23:00 UTC, and no value from 8 to 14 April outside 0.3 to 6.5 m on any other day. GESLA's copy of the CMEMS record (`gesla/holyhead-hol-gbr-cmems`) holds the same 10 values that day.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        await allSuspect(store, id, e.since!, e.until!);
        const high = (await levels(store, id, "2026-04-10")).filter((o) => o.level > 7);
        if (!high.length) throw new Error(`the store holds no ${id} level above 7 m on 2026-04-10`);
        // CMEMS flags none of them, as the entry says.
        const flagged = high.filter((o) => (o.source_flag ?? Flag.good) >= Flag.suspect);
        if (flagged.length)
          throw new Error(
            `CMEMS flags ${flagged.length} of ${id}'s ${high.length} levels above 7 m on 2026-04-10`,
          );
        for (const day of ["2026-04-05", "2026-04-20"]) {
          const top = Math.max(...(await levels(store, id, day)).map((o) => o.level));
          if (top > 6.7) throw new Error(`${id}'s highest level on ${day} is ${top} m, past 6.7 m`);
        }
      },
    },
    {
      id: "cmems-fill-values",
      stations: OUT_OF_SPAN,
      since: "2013-01-01",
      handling: "dropped",
      error:
        "CMEMS series send levels no gauge can read, outside the store's span of −500 to 9,000 m. In November 2026 the store held 17,626 of them in 14 series, in 63 station-years from 2013 to 2026. AWG, K14 and L9 use 999,999.06 m as a fill value. The series of England's regional coastal monitoring gauges (Arun Platform, Brighton, Deal Pier, Exmouth, Hastings Pier, Sandown Pier, Scarborough, Second Severn Crossing and Swanage Pier) hold hundreds of different values from about −1.05 × 10¹¹ m to 214,000 m, Marienleuchte −3,350 m in 2026 and Saint-Pierre-et-Miquelon up to 2.4 × 10¹² m.",
      response:
        "The adapter leaves out a value outside the store's span (`SPAN_M` in src/span.ts) as missing, counts them, and requalify drops any the store holds, values CMEMS keeps (`keepsStored`) among them. Backfill writes a year of nothing else as its rows flagged `bad`, and requalify and compaction keep such a file, with a warning.",
      evidence:
        "November 2026. A scan of the range of levels in every one of the store's GESLA and CMEMS year files (145,149 files) found 205 holding a level outside the span, which were then read in full; each of them also has a `bad` value, as QC flags every level outside the span. GESLA's copies of the same gauges hold the same values (erratum `gesla-fill-values`). GESLA's records of Bayonne, Villefranque, Pont Seudre and Teignmouth also hold fill values in years CMEMS's own series no longer serve, and CMEMS's Ceuta series (`IDSL-Ceuta`) has no value outside the span. REFMAR's own Saint-Pierre-et-Miquelon series (`refmar/115`) holds levels of 0.2 to 2.9 m in 2024, with no value outside the span.",
      // Marienleuchte's 2026 is the one station-year the entry names.
      check: (store, e) => listedOutsideSpan(store, e, [["cmems/MarienleuchteTG", 2026]]),
    },
    {
      id: "cmems-kornwerderzand-2025-10-05-ramp",
      stations: ["cmems/KornwerderzandBuitenTG", "cmems/KornwerderzandTG"],
      since: "2025-10-05",
      until: "2025-10-06",
      from: "2025-10-05T04:40Z",
      to: "2025-10-05T08:50Z",
      handling: "flagged",
      error:
        "CMEMS's Kornwerderzand levels from 04:40 to 08:40 UTC on 5 October 2025 fall slowly from 1.60 to 1.49 m, flagged good, through a storm high water of about 2.75 m.",
      response:
        "5 October 2025 is flagged `suspect` from 04:40 to before 08:50 UTC in both CMEMS records, keeping CMEMS's own flag as `source_flag`. GESLA's copies of these records hold the same values (erratum `gesla-kornwerderzand-2025-10-05-ramp`).",
      evidence:
        "RWS's own record of the gauge (rws/kornwerderzand.waddenzee.buitenhaven) reads 2.66 to 2.77 m falling to 1.76 m over the same 25 values, RWS Harlingen peaks at 2.86 m at 05:30 UTC, and a prediction of the gauge from Harlingen and West-Terschelling reads 2.74 to 1.73 m. CMEMS has no values from 04:00 to 04:30 UTC and matches RWS again from 08:50 UTC. `cmems/KornwerderzandTG` and `cmems/KornwerderzandBuitenTG` hold the same values and flags on every row of the day, and on all 85,513 rows of 2025 and 2026. CMEMS's copies of RWS's Harlingen, Den Oever, Vlieland and Den Helder gauges follow the storm that morning, Harlingen's to the centimeter of RWS's own, and `cmems/KornwerderzandBinnenTG`, on the IJsselmeer side of the locks, doesn't see it. Checked in November 2026. Read from the store in December 2026: the values on 5 October outside 04:40 to 08:50 UTC are within 0.01 m of RWS's own.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!) {
          const ramp = (await levels(store, id, e.since!)).filter(
            (o) => o.time >= Date.UTC(2025, 9, 5, 4, 40) && o.time <= Date.UTC(2025, 9, 5, 8, 40),
          );
          if (ramp.length < 20 || ramp.some((o) => o.level > 1.7))
            throw new Error(
              `${id} doesn't hold the ramp below 1.7 m from 04:40 to 08:40 on 5 October 2025: ${ramp.length} values up to ${Math.max(...ramp.map((o) => o.level))} m`,
            );
        }
      },
    },
    {
      id: "cmems-kornwerderzand-2026-07-26-off",
      stations: ["cmems/KornwerderzandBuitenTG", "cmems/KornwerderzandTG"],
      since: "2026-07-26",
      until: "2026-07-28",
      from: "2026-07-26T00:30Z",
      to: "2026-07-27T02:10Z",
      handling: "flagged",
      error:
        "CMEMS's Kornwerderzand levels at 00:30, 06:30, 19:40 and 19:50 UTC on 26 July 2026 and 01:50 to 02:00 UTC on 27 July are 13 to 27 cm off the tide.",
      response:
        "From 00:30 UTC on 26 July to before 02:10 UTC on 27 July 2026 is flagged `suspect` in both CMEMS records, keeping CMEMS's own flag as `source_flag`. The sound values of 26 July between the off readings are flagged too.",
      evidence:
        "Against a prediction of the gauge from RWS Harlingen and Den Oever (2.8 cm RMS where the copies agree), while RWS's record of the gauge is within 7 cm. At 2026-07-27 02:00 UTC CMEMS reads -0.37 m, RWS -0.07 m and the prediction -0.10 m. The values carry CMEMS's good flag (`source_flag` 0), so they come from CMEMS's history files. Both CMEMS records hold the same values and flags on every row of the two days. CMEMS's copies of RWS Harlingen and Den Oever match RWS's own on both days, and GESLA's copies of these records end on 2026-05-31. Checked in November 2026. Read from the store in December 2026: both records read within 0.03 m of RWS's own from 00:00 to 00:20 UTC on 26 July and 0.17 m off at 00:30, and within 0.06 m of it from 02:10 on 27 July.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!) {
          // The tide doesn't rise 0.2 m in the 10 minutes after the 02:00 value.
          const at = new Map(
            (await levels(store, id, dayAfter(e.until!, -1))).map((o) => [o.time, o.level]),
          );
          const [off, next] = [
            at.get(Date.UTC(2026, 6, 27, 2)),
            at.get(Date.UTC(2026, 6, 27, 2, 10)),
          ];
          if (off === undefined || next === undefined)
            throw new Error(`${id} has no levels at 02:00 and 02:10 on 27 July 2026`);
          if (next - off <= 0.2)
            throw new Error(
              `${id} rises ${(next - off).toFixed(2)} m from 02:00 to 02:10 on 27 July 2026, not over 0.2 m`,
            );
        }
      },
    },
    {
      id: "cmems-buesum-spikes",
      stations: ["cmems/BuesumTG", "gesla/buesumtg-bue-deu-cmems"],
      since: "2024-02-25",
      until: "2025-05-05",
      handling: "flagged",
      error:
        "CMEMS's Büsum record has spikes of up to 3 m and repeated values from February 2024 to early May 2025 that PEGELONLINE's record of the gauge doesn't have. GESLA's copy of the CMEMS record carries the same values.",
      response:
        "25 February 2024 to 4 May 2025 is flagged `suspect`, keeping each record's own flag as `source_flag`.",
      evidence:
        "Found by the cross-station checks in `scripts/cross-check.ts` ([#121](https://github.com/openwatersio/stillwell/pull/121)), November 2026, in GESLA's copy of the CMEMS record (`gesla/buesumtg-bue-deu-cmems`). The copy equals PEGELONLINE's Büsum (`pegelonline/9510095`) to 0.0 cm through January 2024. From 25 February 2024 it differs by 3 cm RMS on most days, from values held for several 10-minute steps, and by 34 to 101 cm on 25 February, 18 March, 22 April and 1 to 3 August 2024, from spikes of up to 3 m. From 5 May 2025 to the copy's end in May 2026 it matches PEGELONLINE's again, within 2 cm RMS every day. CMEMS's own record (`cmems/BuesumTG`) holds the same values at all 21,581 times the two share, on 150 days in five 30-day pieces spread over the span's 435, so the spikes are CMEMS's.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "cmems-kilrush-2025-01-09-offset",
      stations: ["cmems/KilrushLough", "gesla/kilrushlough-kil-irl-cmems"],
      since: "2025-01-09",
      until: "2025-01-10",
      handling: "flagged",
      error:
        "CMEMS's hourly Kilrush Lough record holds 4 values about 6 m low, from 02:00 to 05:00 UTC on 9 January 2025, unflagged, from the drop the Marine Institute's own record has. GESLA's copy of the CMEMS record carries the same values, with GESLA's good flag.",
      response:
        "9 January 2025 is flagged `suspect`, keeping each record's own flag as `source_flag`. The whole day is flagged, since hourly values don't show where the drop starts and ends.",
      evidence:
        "In the store, checked in November 2026: GESLA's copy of the CMEMS record (`gesla/kilrushlough-kil-irl-cmems`) has 4 values below −3 m, down to −5.95 m, from 02:00 to 05:00 with flag good, against daily medians of 0.13 m on 8 January and 0.07 m on 10 January. CMEMS's own hourly record (`cmems/KilrushLough`) holds the same values at all 24 times the two share that day. The drop is the one in erratum `marine-institute-kilrush-2025-01-09-offset`; CMEMS's hourly values aren't a copy of the Marine Institute's value for value, so the entry is CMEMS's own.",
      // The drop is kept, flagged, in each record.
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!) {
          const low = (await levels(store, id, e.since!)).filter((o) => o.level < -3);
          if (low.length !== 4)
            throw new Error(
              `the store holds ${low.length} ${id} levels below −3 m on ${e.since}, not 4`,
            );
        }
      },
    },
    {
      id: "cmems-emden-2025-07-whole-centimeters",
      stations: ["cmems/EmdenTG", "gesla/emdentg-emd-deu-cmems"],
      since: "2025-07-01",
      handling: "kept",
      error:
        "CMEMS's Emden levels are whole centimeters from 00:00 UTC on 1 July 2025; the 10-minute values before it have millimeters. The gauge itself reports whole centimeters.",
      response:
        "The store keeps CMEMS's values as served. The adapter reads each value as it is and doesn't round, so the whole centimeters come from CMEMS's files. GESLA's copy of the record holds the same values.",
      evidence:
        "Every one of `cmems/EmdenTG`'s levels from 2025-07-01 is a whole centimeter, and none before is, to 2025-06-30 23:50 UTC. Before July 2025, each level is PEGELONLINE's Emden Neue Seeschleuse level (`pegelonline/3970010`, whole centimeters in its own PNP datum) less 5.011 m, at all 21,768 times the two share; from July 2025 it is less 5.01 m at 60,755 of 65,724 shared times and less 5.02 m at 3,739 more, and the other 1,230 differ by other amounts, so CMEMS's values aren't PEGELONLINE's value for value. GESLA's copy (`gesla/emdentg-emd-deu-cmems`) holds `cmems/EmdenTG`'s value at all 47,996 times it has from 2025-07-01 to its end on 2026-05-31. PEGELONLINE's own values are whole centimeters throughout, so the change is in how CMEMS's source offsets the series, not in the gauge.",
      check: async (store, e) => {
        const whole = (o: { level: number }) =>
          Math.abs(o.level * 100 - Math.round(o.level * 100)) < 1e-4;
        for (const id of e.stations!)
          for (const day of [e.since!, "2025-12-15", "2026-03-01"]) {
            const rows = await levels(store, id, day);
            const fine = rows.filter((o) => !whole(o));
            if (fine.length)
              throw new Error(
                `${fine.length} of ${rows.length} ${id} levels on ${day} aren't whole centimeters`,
              );
          }
        const before = await levels(store, e.stations![0]!, dayAfter(e.since!, -1));
        if (before.every(whole))
          throw new Error("Emden's levels on 2025-06-30 are whole centimeters, not millimeters");
      },
    },
    {
      id: "cmems-st-pauli-wrong-minute",
      stations: ["cmems/StPauliTG", "gesla/stpaulitg-stp-deu-cmems"],
      since: "2025-03-01",
      until: "2026-07-01",
      handling: "kept",
      error:
        "From March 2025, CMEMS's St. Pauli record (`cmems/StPauliTG`) and GESLA 4.1's copy of it have about 20% of their 10-minute values taken from a different minute than their timestamp says. Most are 1 or 2 cm off, but some are up to 42 cm off at mid-tide. GESLA flags all of them as correct and usable, and CMEMS flags 8 of the 25 that are over 8 cm.",
      response:
        "The store keeps the values as GESLA and CMEMS serve them. The group's preferred station is `pegelonline/5952050`, which takes its history from HPA's own archive on kuestendaten.de, and that archive has the right values through June 2026. The span ends where HPA's file does: later months have no file to compare with, and the 9 November 2026 value is in erratum `pegelonline-st-pauli-2026-11-09-dip`.",
      evidence:
        "I compared GESLA's record (`stpaulitg-stp-deu-cmems`, created 2026-07-19) with HPA's 1-minute file for gauge 5952050 from kuestendaten.de (downloaded 2026-11-09, shifted from UTC+1 to UTC).\n\n- From 1999-11-01 to 2025-02-28, every one of about 1.3 million shared 10-minute times differs by exactly 5.004 m, which is the gauge zero's offset to NHN. That holds for all 12,954 times in December 2024 to February 2025 too.\n- From 2025-03-01 03:40 to the end of the record on 2026-05-31, 12,838 of 65,622 shared times differ in that download. Of those, 10,207 are off by 1 cm, 1,991 by 2 cm, 640 by 3 cm or more, 101 of them by more than 5 cm, up to 42 cm. The store's own files give 65,600 shared times and 71 over 5 cm, a difference of counting that isn't explained. Every month from March 2025 to May 2026 has between 759 and 931.\n- At 11,803 of the 12,838, GESLA's value equals HPA's value from a minute within 10 minutes of the stated time, most often 1 minute before or after. The large differences come from minutes 5 to 29 away, on the steep part of the tide. 5,495 are single points with both 10-minute neighbors matching HPA exactly.\n- HPA's series is smooth around these times. Its largest 1-minute step near the 101 large differences is 3 cm. Against Seemannshöft and Blankenese, two HPA gauges downstream, HPA's St. Pauli value is the one that fits the local difference between the gauges at 100 of the 101 large differences. The median departure is 1 cm for HPA and 6 cm for GESLA.\n- Example (UTC, meters above gauge zero): on 2025-05-14 06:10, HPA has 6.12 and GESLA 5.82. Seemannshöft has 6.04, and both copies have 6.29 at 06:00 and 5.98 at 06:20.\n- In the store's files, `cmems/StPauliTG` holds the same values as GESLA's at all 126,816 times the two share from 2024 to 31 May 2026, and carries on after GESLA's copy ends. Against the store's `pegelonline/5952050`, which holds HPA's file, 12,838 of 65,600 shared times from 2025-03-01 03:40 to 31 May 2026 differ, and 850 of 4,282 in June 2026, the last month of HPA's file. Of the 13,688, 71 differ by more than 5 cm in the 65,600, and 25 by more than 8 cm over the whole span, each 8 to 40 cm below the CMEMS record's own neighbors where HPA's file is smooth. CMEMS flags 8 of the 25, 30 to 42 cm off; the other 17 are 9 to 26 cm off and unflagged. Example: on 2026-06-05 00:20, HPA's file has 3.540 m above gauge zero (−1.464 m NHN) and CMEMS −1.554 m.\n- From 9 October to 23 November 2026 the store's `pegelonline/5952050` holds values from PEGELONLINE's REST API, which equal the CMEMS record at all 4,537 shared times, including a value 42 cm below its neighbors at 04:10 UTC on 9 November with 04:11 missing (erratum `pegelonline-st-pauli-2026-11-09-dip`). The wrong minutes may come from the WSV's live feed, not from CMEMS or GESLA. No HPA file covers those months, so that isn't confirmed.\n\nNo other record of the gauge covers March 2025 to June 2026, and none of later months has HPA's file to compare with. BSH's `508P` holds predictions only.",
      // Kept as served: 2025-05-14 06:10 holds a value from another minute, 16 cm below the next on a falling tide (HPA has it 14 cm above).
      check: async (store, e) => {
        for (const id of e.stations!) {
          const rows = await levels(store, id, "2025-05-14");
          const at = (hhmm: string) =>
            rows.find((o) => o.time === Date.parse(`2025-05-14T${hhmm}:00Z`))?.level;
          const [before, wrong, after] = [at("06:00"), at("06:10"), at("06:20")];
          if (before === undefined || wrong === undefined || after === undefined)
            throw new Error(
              `the store holds no ${id} value at 06:00, 06:10 or 06:20 on 2025-05-14`,
            );
          if (!(wrong < after - 0.1 && after < before))
            throw new Error(
              `${id} reads ${before}, ${wrong} and ${after} m at 06:00, 06:10 and 06:20 on 2025-05-14, not the dip`,
            );
        }
        // HPA's file is in meters above gauge zero, 5.004 m below NHN, which CMEMS reports in.
        const hpa = await levels(store, "pegelonline/5952050", "2026-06-05");
        const cmems = await levels(store, "cmems/StPauliTG", "2026-06-05");
        const time = Date.parse("2026-06-05T00:20:00Z");
        const [h, c] = [hpa.find((o) => o.time === time), cmems.find((o) => o.time === time)];
        if (!h || !c) throw new Error("the store holds no St. Pauli value at 00:20 on 2026-06-05");
        if (!(h.level - 5.004 - c.level > 0.05))
          throw new Error(
            `CMEMS reads ${c.level} m at 00:20 on 2026-06-05 and HPA's file ${h.level - 5.004} m, not the 9 cm dip`,
          );
      },
    },
    {
      id: "cmems-west-bay-harbour-offset",
      stations: ["cmems/WestBayHarbourTG", "gesla/westbayharbourtg-wes-gbr-cmems"],
      since: "2024-09-24",
      until: "2025-11-06",
      handling: "flagged",
      error:
        "CMEMS's West Bay Harbour record reads about 0.093 m lower than the Channel Coastal Observatory's (`cco/95`) from 24 September 2024 to 13:00 UTC on 5 November 2025, and equals it to 0.0 m before and after. GESLA's copy of the CMEMS record carries the same values.",
      response:
        "24 September 2024 to 5 November 2025 is flagged `suspect`, keeping each record's own flag as `source_flag`. Errata spans are whole days, so the 11 matching hours after the step ends on 5 November are flagged too. The Observatory's record, which has no step, is the one to use.",
      evidence:
        "In the store, checked in November 2026: at the 58,227 times the two records share in that span they differ by a median of 0.093 m (CMEMS lower), and at every shared time before and after by 0.0 m. Against Weymouth, a different gauge 25 km east, CMEMS's West Bay Harbour reads 1.46 m above it in August 2024, 1.36 to 1.39 m above in every month from October 2024 to October 2025, and 1.48 m above in December 2025, while the Observatory's West Bay Harbour reads 1.46 to 1.49 m above it in all of them. The step is in the CMEMS record, not the Observatory's, which has no step at either end. The start falls in a gap in the CMEMS record from 20 to 24 September 2024; the last offset reading is at 13:00 UTC on 5 November 2025 and the first matching one at 13:10. Why CMEMS's values differ isn't known.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!) await allSuspect(store, id, e.since!, e.until!);
        // The step stays in the stored records; a refetch that removes it means the entry needs looking at again.
        const day = "2025-03-01";
        const cco = await levels(store, "cco/95", day);
        const at = new Map(cco.map((o) => [o.time, o.level]));
        for (const id of e.stations!) {
          const own = await levels(store, id, day);
          const diffs = own
            .flatMap((o) => (at.has(o.time) ? [at.get(o.time)! - o.level] : []))
            .sort((a, b) => a - b);
          const median = diffs[Math.floor(diffs.length / 2)];
          if (median === undefined || median < 0.08 || median > 0.11)
            throw new Error(
              `${id} is ${median?.toFixed(3)} m from cco/95 on ${day} at ${diffs.length} shared times, not about 0.093 m`,
            );
        }
      },
    },
    {
      id: "cmems-constanta2-early-zeros",
      stations: ["cmems/IOC-csta2", "gesla/ioc_csta2-ioc-rou-cmems"],
      until: "2022-11-09",
      handling: "flagged",
      error:
        "CMEMS's Constanta2 levels from January 2016 to November 2020 move between several zeros, about 0.15 to 0.65 m below the one its levels from 9 November 2022 are on, in one record with no change marked. From December 2019 they switch between two levels about 0.23 m apart, on many days from April to September 2020 and now and then before. CMEMS flags all of them good. GESLA's copy of the record carries the same values.",
      response:
        "Every value before 9 November 2022 is flagged `suspect`, keeping each record's own flag as `source_flag`, and stays as served. Three spans that each keep one zero are flagged with the rest: 1 January to 11 October 2016, 28 June 2017 to 14 May 2019 and 7 June to 3 December 2019. They don't get datum epochs, since the neighbors give their offsets only to 0.05 to 0.1 m, about the size of the gauge's whole tide. An epoch with no offset would stay out of the fits, as flagged values do, and out of the combined series too, where flagged values are still served, marked.",
      evidence:
        "Found in January 2027, from daily medians of the record less its neighbors'.\n\n| Days | Below the zero from November 2022 | Found against |\n| --- | --- | --- |\n| 1 January to 11 October 2016 | about 0.3 m, to 0.1 m | Pomorie and Balchik, through the 2017 to 2019 span |\n| 12 October 2016 to 27 June 2017 | about 0.6 m, moving by about 0.1 m; 0.57 m in May and June | Mangalia to January, through the span before; then Sinop |\n| 28 June 2017 to 14 May 2019 | 0.41 to 0.45 m | Sinop; Balchik through `cmems/PTM3066` |\n| 7 June to 3 December 2019 | 0.16 to 0.19 m | the same |\n| 4 December 2019 to 11 November 2020 | 0.16 to 0.19 m or about 0.4 m, switching | the same, and Igneada |\n\nThe neighbors have faults of their own. Balchik (`gesla/balchik-bal-bgr-cmems`) moves 0.1 to 0.2 m against Sinop and Pomorie between late 2017 and April 2018, which is why the first row is so uncertain. Mangalia (`cmems/IOC-mang`) has steps of 0.3 to 0.5 m, so it is used only across spans where it holds steady against Balchik.\n\nIn the minute values of IOC's Sea Level Station Monitoring the first fall, of about 0.3 m, starts at 09:43 UTC on 12 October 2016. The level is back up from 13 to 15 October, then falls again. On 10, 14 and 18 April 2017 it reads up to 1 m high for two or three hours. From 05:45 UTC on 25 November to 07:45 on 27 November 2017 IOC's values for Constanta2 are Mangalia's, to the millimeter. The rise of 0.25 m in 2019 is in a gap from 14 May to 7 June.\n\nAgainst Sinop, the record moves by more than 0.15 m from one hour to the next 35 times in April 2020 and 34 times in July 2020, and never in July 2019 or July 2023. It is mostly high by day and low by night in those two months, and mostly low from August. IOC has one radar sensor there, whose readings move by about 0.23 m within a minute, so it isn't two sensors in one record. The cause isn't known.\n\nThe last rise, of 0.40 to 0.44 m against Igneada, Sinop and `cmems/PTM3066`, is in the gap from 11 November 2020 to 9 November 2022. Mangalia rises about 0.3 m in a gap that ends the same day, and IOC says both gauges changed to another data service on 25 October 2022. Constanta2's monthly median is then 9.54 to 9.58 m below Igneada's from November 2022 to September 2023 and again in October and November 2026, with no values between.\n\nThe clock doesn't change: M2's Greenwich phase is 35° to 40° in each span of the table that has enough values to fit and in 2022 to 2023, where an hour is 29°. It is 33° to 35° at Mangalia and 21° to 23° at Igneada. GESLA's copy (`gesla/ioc_csta2-ioc-rou-cmems`) holds the same values at all 33,233 times before 9 November 2022, on 1,478 days, once CMEMS's times are rounded to the minute, since it stamps a third of them a second early.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!) {
          // Each steady span, or the fall of October 2016, against another span.
          for (const [neighbor, span, ref, low, high] of [
            ["cmems/Pomorie", ["2016-05-01", "2016-08-01"], ["2018-05-01", "2018-07-24"], 0, 0.16],
            [
              "cmems/IOC-mang",
              ["2016-11-01", "2017-01-01"],
              ["2016-08-01", "2016-10-01"],
              -0.36,
              -0.2,
            ],
            [
              "cmems/IOC-sino",
              ["2017-05-01", "2017-07-01"],
              ["2023-05-01", "2023-07-01"],
              -0.65,
              -0.48,
            ],
            [
              "cmems/IOC-sino",
              ["2018-07-01", "2018-10-01"],
              ["2023-07-01", "2023-10-01"],
              -0.5,
              -0.35,
            ],
            [
              "cmems/IOC-sino",
              ["2019-07-01", "2019-10-01"],
              ["2023-07-01", "2023-10-01"],
              -0.24,
              -0.08,
            ],
          ] as const) {
            const shift = await shiftAgainst(store, id, neighbor, [...span], [...ref]);
            if (shift < low || shift > high)
              throw new Error(
                `${id} against ${neighbor} shifts ${shift.toFixed(2)} m from ${ref[0]} to ${span[0]}, not ${low} to ${high}`,
              );
          }
          // The switching: moves of over 0.15 m in an hour that Sinop doesn't share.
          const hourly = async (station: string) =>
            new Map(
              (await store.levels(station, "2020-04-01", "2020-05-01")).map((o) => [
                Math.round(o.time / 3_600_000),
                o.level,
              ]),
            );
          const [own, sinop] = [await hourly(id), await hourly("cmems/IOC-sino")];
          const shared = [...own.keys()].filter((h) => sinop.has(h));
          if (shared.length < 300)
            throw new Error(`${id} and cmems/IOC-sino share ${shared.length} hours in April 2020`);
          const gap = (hour: number) => own.get(hour)! - sinop.get(hour)!;
          const moves = shared.filter((h) => Math.abs(gap(h) - gap(h - 1)) > 0.15).length;
          if (moves < 20)
            throw new Error(
              `${id} moves over 0.15 m in an hour ${moves} times in April 2020, not over 20`,
            );
        }
      },
    },
    {
      id: "cmems-cco-repeated-hour",
      stations: [
        "cmems/BrightonTG",
        "cmems/DealPierTG",
        "cmems/ExmouthTG",
        "cmems/HastingsPierTG",
        "cmems/HerneBayTG",
        "cmems/LymingtonTG",
        "cmems/PortIsaacTG",
        "cmems/SandownPierTG",
        "cmems/ScarboroughTG",
        "cmems/SecondSevernCrossingTG",
        "cmems/SwanagePierTG",
        "cmems/WestBayHarbourTG",
        "cmems/WhitbyHarbourTG",
        "gesla/brightontg-bri-gbr-cmems",
        "gesla/dealpiertg-dea-gbr-cmems",
        "gesla/exmouthtg-exm-gbr-cmems",
        "gesla/hastingspiertg-has-gbr-cmems",
        "gesla/hernebaytg-her-gbr-cmems",
        "gesla/lymingtontg-lym-gbr-cmems",
        "gesla/portisaactg-por-gbr-cmems",
        "gesla/sandownpiertg-san-gbr-cmems",
        "gesla/scarboroughtg-sca-gbr-cmems",
        "gesla/secondseverncrossingtg-sec-gbr-cmems",
        "gesla/swanagepiertg-swa-gbr-cmems",
        "gesla/westbayharbourtg-wes-gbr-cmems",
        "gesla/whitbyharbourtg-whi-gbr-cmems",
      ],
      days: [
        ["2024-10-27", "2024-10-28"],
        ["2025-10-26", "2025-10-27"],
        ["2026-10-25", "2026-10-26"],
      ],
      handling: "flagged",
      error:
        "CMEMS's copies of the Channel Coastal Observatory's gauges, and GESLA's copies of those, hold the observatory's misplaced readings on the days UK clocks went back in 2024, 2025 and 2026: readings of 01:00 to 01:59 UTC stamped 00:00 to 00:59, with the second hour empty (erratum `cco-repeated-hour`). GESLA's own records of the observatory's gauges don't, and mostly hold both hours.",
      response:
        "Those three days are flagged `suspect` whole, keeping each record's own flag as `source_flag`. The days are listed, not worked out by a rule, so a later year's is added once a copy is seen to hold it.",
      evidence:
        "The store's files of every CMEMS and GESLA record within a few hundred meters of a CCO gauge, read on 2026-11-28 against CCO's. The listed stations hold readings in those two hours on 63 station-days of the three, each time six in the first hour and none in the second, and 276 of the 378 are CCO's stored values at the same stamps. Arun Platform's copies hold none there. A harmonic fit of the hours around each puts them an hour later, except Second Severn Crossing's on 27 October 2024, which fits at its stamps and is flagged with the rest, since one hour alone can't be placed from the record.",
      check: async (store, e) => {
        // The day before the first run is inside erratum `cmems-west-bay-harbour-offset`'s span at West Bay.
        const west = e.stations!.filter((id) => /westbay/i.test(id));
        await flaggedSpan(
          store,
          e,
          e.stations!.filter((id) => !west.includes(id)),
        );
        await flaggedSpan(store, e, west, { sinceDay: false });
      },
    },
    {
      id: "cmems-aberdeen-2018-low-readings",
      stations: ["cmems/Aberdeen", "gesla/aberdeen-abe-gbr-cmems"],
      since: "2018-03-02",
      until: "2018-06-01",
      handling: "flagged",
      error:
        "CMEMS's Aberdeen levels from 2 March to 31 May 2018 fall up to 2 m below the tide for part of each day, so daily means sit about 0.6 m low. CMEMS flags them good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Found in December 2026. Each gauge's CMEMS levels less a harmonic tide fitted to them, compared by day with the median of the eight nearest UK gauges, sit 0.4 to 0.65 m low from 3 March to 31 May 2018, and within 0.1 m just before and after. BODC flags its processed values of the span improbable: GESLA's copy of them (`gesla/aberdeen-abe-gbr-bodc`) holds none of its 8,736 as good. GESLA's copy of the CMEMS record (`gesla/aberdeen-abe-gbr-cmems`) holds the same values at all 2,184 times the two share, on 91 of the span's days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const shift = await shiftAgainst(
          store,
          e.stations![0]!,
          "cmems/NorthShields",
          ["2018-03-03", "2018-06-01"],
          ["2019-03-03", "2019-06-01"],
        );
        if (shift > -0.5)
          throw new Error(
            `${e.stations![0]} against cmems/NorthShields shifts ${shift.toFixed(2)} m from 2019-03-03 to 2018-03-03`,
          );
      },
    },
    {
      id: "cmems-aberdeen-2025-low-readings",
      stations: ["cmems/Aberdeen", "gesla/aberdeen-abe-gbr-cmems"],
      since: "2025-02-13",
      until: "2025-03-13",
      handling: "flagged",
      error:
        "CMEMS's Aberdeen levels from 13 February to 12 March 2025 are about 2.9 m low. CMEMS flags them good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Found in December 2026. Against a harmonic tide and the eight nearest UK gauges, the daily means sit 2.8 to 2.9 m low from 14 February to 11 March 2025, partly so on 13 February and 12 March, and within 0.1 m before and after. The values equal BODC's `ASLVBG02` channel, which BODC flags improbable there, while its `ASLVBH01` channel stays on the tide. GESLA's copy of the CMEMS record (`gesla/aberdeen-abe-gbr-cmems`) holds the same values at all 672 times the two share, on 28 of the span's days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const shift = await shiftAgainst(
          store,
          e.stations![0]!,
          "cmems/NorthShields",
          ["2025-02-14", "2025-03-12"],
          ["2024-02-14", "2024-03-12"],
        );
        if (shift > -2.5)
          throw new Error(
            `${e.stations![0]} against cmems/NorthShields shifts ${shift.toFixed(2)} m from 2024-02-14 to 2025-02-14`,
          );
      },
    },
    {
      id: "cmems-millport-2018-high-readings",
      stations: ["cmems/Millport", "gesla/millport-mil-gbr-cmems", "gesla/millport-mil-gbr-bodc"],
      since: "2017-12-31",
      until: "2018-05-07",
      handling: "flagged",
      error:
        "CMEMS's Millport levels read high from late on 31 December 2017, by about 0.8 m on 2 January 2018, falling to about 0.1 m by early May. CMEMS flags them good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Found in December 2026. Against a harmonic tide and the eight nearest UK gauges, the daily means step up by 0.54 m on 1 January 2018 and 0.82 m on the 2nd, then fall to about 0.1 m by 5 May and to nothing on 7 May; on 31 December single hours reach 0.9 m above the tide. BODC flags its processed values of the span improbable but for 45, on 30 April, 1 May and 6 May, which GESLA's copy of them (`gesla/millport-mil-gbr-bodc`) holds good within 7 mm of CMEMS. GESLA's copy of the CMEMS record (`gesla/millport-mil-gbr-cmems`) holds the same values at all 3,048 times the two share, on 127 of the span's days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const shift = await shiftAgainst(
          store,
          e.stations![0]!,
          "cmems/Portpatrick",
          ["2018-01-01", "2018-02-01"],
          ["2019-01-01", "2019-02-01"],
        );
        if (shift < 0.4)
          throw new Error(
            `${e.stations![0]} against cmems/Portpatrick shifts ${shift.toFixed(2)} m from 2019-01-01 to 2018-01-01`,
          );
      },
    },
    {
      id: "cmems-ullapool-2022-low-readings",
      stations: ["cmems/Ullapool", "gesla/ullapool-ull-gbr-cmems"],
      since: "2022-04-14",
      until: "2022-09-30",
      handling: "flagged",
      error:
        "CMEMS's Ullapool levels from 14 April to 29 September 2022 fall up to 5 m below the tide for part of each day, so daily means sit 0.25 to 2 m low. CMEMS flags all but two of them good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Found in December 2026. Against a harmonic tide and the eight nearest UK gauges, the daily means drop on 14 April 2022 and stay 0.25 to 0.8 m low, and about 2 m low on 29 September, after which the record holds no values until 6 October. The values follow BODC's `ASLVBG02` channel, which BODC flags improbable throughout: GESLA's copy of its processed values (`gesla/ullapool-ull-gbr-bodc`) holds none of its 16,224 as good. GESLA's copy of the CMEMS record (`gesla/ullapool-ull-gbr-cmems`) holds the same values at all 3,941 times the two share, on 169 of the span's days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const [own, copy] = e.stations!;
        await flaggedSpan(store, e, [own!]);
        // The copy's day before the span is flagged for its raised zero (erratum `gesla-ullapool-2017-offset`).
        await flaggedSpan(store, e, [copy!], { sinceDay: false });
        const shift = await shiftAgainst(
          store,
          e.stations![0]!,
          "cmems/Tobermory",
          ["2022-05-01", "2022-09-27"],
          ["2023-05-01", "2023-09-27"],
        );
        if (shift > -0.4)
          throw new Error(
            `${e.stations![0]} against cmems/Tobermory shifts ${shift.toFixed(2)} m from 2023-05-01 to 2022-05-01`,
          );
      },
    },
    {
      id: "cmems-leith-2018-erratic",
      stations: ["cmems/Leith", "gesla/leith-lei-gbr-cmems", "gesla/leith-lei-gbr-bodc"],
      since: "2018-06-12",
      until: "2018-09-02",
      handling: "flagged",
      error:
        "CMEMS's Leith levels are erratic from 12 June to 1 September 2018, reading up to several meters above the tide, to 11.95 m. CMEMS flags 1,361 of the 1,400 good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Found in December 2026. Against a harmonic tide and the eight nearest UK gauges, the daily means jump on 12 June 2018 and reach 4 m high in late June, and spikes continue to 1 September; the days from 8 to 11 June are within 0.1 m and those after 1 September within 0.12 m. BODC flags most of its processed values of the span improbable, and 394 of the 7,872 in GESLA's copy of them (`gesla/leith-lei-gbr-bodc`) are good; 79 of the 96 of those that fall on a CMEMS hour are within 5 cm of CMEMS. GESLA's copy of the CMEMS record (`gesla/leith-lei-gbr-cmems`) holds the same values at all 1,400 times the two share, on 73 of the span's days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const shift = await shiftAgainst(
          store,
          e.stations![0]!,
          "cmems/Whitby",
          ["2018-06-12", "2018-09-02"],
          ["2019-06-12", "2019-09-02"],
        );
        if (shift < 0.3)
          throw new Error(
            `${e.stations![0]} against cmems/Whitby shifts ${shift.toFixed(2)} m from 2019-06-12 to 2018-06-12`,
          );
      },
    },
    {
      id: "cmems-leith-2005-offset",
      stations: ["cmems/Leith", "gesla/leith-lei-gbr-cmems", "gesla/leith-lei-gbr-bodc"],
      since: "2005-12-14",
      until: "2006-03-02",
      handling: "flagged",
      error:
        "Leith's levels from 14 December 2005 to 1 March 2006, a block between gaps, sit about 0.25 m high. CMEMS and BODC's processed files flag them good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Found in December 2026. Against a harmonic tide and the eight nearest UK gauges, the daily means of the block sit about 0.25 m high, with low and high waters raised alike, while the years before and after it sit within 0.1 m. The block's median difference from North Shields, Aberdeen and Whitby is 0.16 to 0.25 m higher than in the same months of 2006 to 2007. GESLA's copy of BODC's processed values (`gesla/leith-lei-gbr-bodc`) holds all 6,824 good, within 5 cm of CMEMS at 1,688 of the 1,690 hours they share. GESLA's copy of the CMEMS record (`gesla/leith-lei-gbr-cmems`) holds the same values at all 1,690 times the two share, on 73 of the span's days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const shift = await shiftAgainst(
          store,
          e.stations![0]!,
          "cmems/Whitby",
          ["2005-12-14", "2006-03-02"],
          ["2006-12-14", "2007-03-02"],
        );
        if (shift < 0.15 || shift > 0.3)
          throw new Error(
            `${e.stations![0]} against cmems/Whitby shifts ${shift.toFixed(2)} m from 2006-12-14 to 2005-12-14`,
          );
      },
    },
    {
      id: "cmems-ullapool-2017-zero",
      stations: ["cmems/Ullapool"],
      since: "2017-04-07",
      until: "2022-04-14",
      handling: "corrected",
      error:
        "CMEMS's Ullapool levels from 7 April 2017 to 13 April 2022 are on a zero that reads about 14 cm higher than the one before and after, in one record with one datum. CMEMS flags them good.",
      response:
        "The record splits into datum epochs on 7 April 2017 and 14 April 2022. The middle epoch converts to today's zero by subtracting 0.14 m, and the first, on today's zero within the neighbors' noise, by adding nothing. The values stay as served. CMEMS serves nothing of 15 to 30 October 2026, as asked on 7 December 2026, so the store's readings of those days stay in the first epoch's files, outside the series, until a refetch finds them.",
      evidence:
        "Found in December 2026. Median differences of CMEMS's Ullapool from Tobermory, Kinlochbervie, Stornoway and Wick, good values only. April 2017 to April 2022 against November 2022 to November 2024 is 0.11 to 0.15 m higher, and against November 2022 to May 2026 0.12 to 0.16 m. April 2007 to April 2017 against the same two later spans differs by -0.03 to 0.03 m, and 6 to 31 October 2022 by -0.09 to 0.01 m. A harmonic tide fitted to each gauge shows the same step in low and high waters alike. From 14 April 2022 the sensor fails (erratum `cmems-ullapool-2022-low-readings`), and from November 2022 CMEMS's values equal BODC's radar channel.",
      reported: null,
      report: null,
      check: async (store) => {
        await splitInto(
          store,
          "cmems/Ullapool",
          ["2017-04-07T00:00:00Z", "2022-04-14T00:00:00Z"],
          [0, -0.14, 0],
        );
        // Each earlier span against 2023, less each of three neighbors.
        const against = async (since: string, until: string) =>
          median(
            await Promise.all(
              ["cmems/Tobermory", "cmems/Kinlochbervie", "cmems/Stornoway"].map(
                async (n) =>
                  (await medianGap(store, n, "cmems/Ullapool", since, until)) -
                  (await medianGap(store, n, "cmems/Ullapool", "2023-04-07", "2024-04-07")),
              ),
            ),
          );
        const middle = await against("2020-04-07", "2022-04-07");
        const first = await against("2013-04-07", "2017-04-07");
        if (middle < 0.1 || middle > 0.19 || Math.abs(first) > 0.05)
          throw new Error(
            `Ullapool reads ${middle.toFixed(3)} m high in 2020 to 2022 and ${first.toFixed(3)} m in 2013 to 2017, not about 0.14 and 0`,
          );
      },
    },
  ],
  retired: [],
} satisfies ErrataFile;
