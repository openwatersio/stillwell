import {
  flaggedSpan,
  impossibleDropped,
  type Check,
  type ErrataFile,
  medianGap,
} from "../../errata.ts";
import { POSITIONS } from "../../positions.ts";
import { Flag } from "../../schema.ts";
import { distanceKm, median } from "../../stats.ts";
import { dropped, fits, levels, station } from "./check.ts";

/** Each of the entry's records is listed within 0.5 km of its gauge's position in `POSITIONS`. */
const atPositions: Check = async (store, e) => {
  const rows = await store.rows("stations.parquet");
  for (const id of e.stations!) {
    const at = POSITIONS[id]?.at;
    if (!at) throw new Error(`POSITIONS holds no position for ${id}`);
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`stations.parquet doesn't list ${id}`);
    const off = distanceKm(row as { lat: number; lon: number }, at);
    if (!(off <= 0.5))
      throw new Error(`stations.parquet lists ${id} ${off.toFixed(1)} km from its gauge`);
  }
};

/**
 * A GESLA copy of a DWR gauge against DWR's record as the store keeps it, on
 * each epoch's own zero: the entry's span is flagged, and in each window, from
 * an instant to before another, the median of GESLA less DWR is as given, in
 * meters. `inside` marks an entry inside a longer flagged span, whose days
 * either side are flagged too.
 */
const dwrCopy =
  (dwr: string, windows: [string, string, number][], inside = false): Check =>
  async (store, e) => {
    await flaggedSpan(store, e, e.stations!, { sinceDay: !inside, untilDay: !inside });
    const id = station(e);
    for (const [from, to, expected] of windows) {
      const [start, end] = [Date.parse(from), Date.parse(to)];
      const days = [
        from.slice(0, 10),
        new Date(end + 86_400_000).toISOString().slice(0, 10),
      ] as const;
      const [copy, original] = await Promise.all([
        levels(store, id, ...days),
        levels(store, dwr, ...days),
      ]);
      const at = new Map(original.map((o) => [o.time, o.level]));
      const gaps = copy.flatMap((o) =>
        o.time >= start && o.time < end && at.has(o.time) ? [o.level - at.get(o.time)!] : [],
      );
      if (gaps.length < 20) throw new Error(`${id} and ${dwr} share ${gaps.length} times`);
      const got = median(gaps);
      if (Math.abs(got - expected) > 0.02)
        throw new Error(`${id} is ${got} m above ${dwr} from ${from}, not ${expected}`);
    }
  };

export default {
  errata: [
    {
      id: "gesla-dwr-antioch-before-1995",
      stations: ["gesla/san_joaquin_river_at_antioch-b95020-usa-cdwr"],
      since: null,
      until: "1995-10-02",
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Antioch gauge carries the change of zero in DWR's file on 1 October 1995, so its earlier readings are on a zero about 7.5 cm from its later one.",
      response:
        "Everything before 2 October 1995 (UTC) is flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings in a datum epoch of their own.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/B95020`), compared with GESLA's copy at shared times, December 2026. GESLA less the file is -0.034 m on both sides of 00:00 PST on 1 October 1995, where the file steps down 0.075 m against the other DWR gauges. NOAA's Port Chicago (9415144) shows the step too.",
      check: dwrCopy("dwr/B95020", [
        ["1995-08-01T08:00:00Z", "1995-09-01T08:00:00Z", -0.034],
        ["1995-11-01T08:00:00Z", "1995-12-01T08:00:00Z", -0.034],
      ]),
    },
    {
      id: "gesla-dwr-miner-slough-before-1996",
      stations: ["gesla/miner_slough_at_five_points-b91475-usa-cdwr"],
      since: null,
      until: "1996-10-02",
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Miner Slough gauge carries the change of zero in DWR's file on 1 October 1996, a step of about 1.2 m that nothing measures closely.",
      response:
        "Everything before 2 October 1996 (UTC) is flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings in a datum epoch of their own.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/B91475`), compared with GESLA's copy at shared times, December 2026. GESLA holds the file's values on both sides of 00:00 PST on 1 October 1996, where the file steps up about 1.2 m.",
      check: dwrCopy("dwr/B91475", [
        ["1996-08-01T08:00:00Z", "1996-09-01T08:00:00Z", 0],
        ["1996-11-01T08:00:00Z", "1996-12-01T08:00:00Z", 0],
      ]),
    },
    {
      id: "gesla-dwr-bryte-before-1988",
      stations: ["gesla/sacramento_river_at_bryte_lab-a02104-usa-cdwr"],
      since: null,
      until: "1988-10-02",
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Bryte gauge changes zero on 1 October 1988, as DWR's file does, by an amount nothing measures closely.",
      response:
        "Everything before 2 October 1988 (UTC) is flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings in a datum epoch of their own.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/A02104`), compared with GESLA's copy at shared times, December 2026. GESLA less the file is 0 m before 00:00 PST on 1 October 1988 and -0.165 m, the NAVD88 adjustment, after it, while the file steps up about 0.74 m, so GESLA steps about 0.58 m.",
      check: dwrCopy("dwr/A02104", [
        ["1988-08-01T08:00:00Z", "1988-09-01T08:00:00Z", 0],
        ["1988-11-01T08:00:00Z", "1988-12-01T08:00:00Z", -0.165],
      ]),
    },
    {
      id: "gesla-dwr-antioch-zero-day-early",
      stations: ["gesla/san_joaquin_river_at_antioch-b95020-usa-cdwr"],
      since: "1985-09-30",
      until: "1985-10-02",
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Antioch gauge moves between zeros a day before DWR's record does, so it is about 0.91 m low on 30 September 1985 (PST).",
      response:
        "30 September and 1 October 1985 (UTC) are flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/B95020`), compared with GESLA's copy at shared times, December 2026. The file steps up 3 ft at 00:00 PST on 1 October 1985. GESLA less the file is 0.881 m before 30 September, -0.034 m from 00:00 PST that day, and stays there.",
      check: dwrCopy(
        "dwr/B95020",
        [["1985-09-30T08:00:00Z", "1985-10-01T08:00:00Z", -0.034]],
        true,
      ),
    },
    {
      id: "gesla-dwr-union-point-zero-day-early",
      stations: ["gesla/middle_river_at_union_point-b95500-usa-cdwr"],
      since: "1987-09-30",
      until: "1987-10-02",
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Middle River at Union Point gauge moves between zeros a day before DWR's record does, so it is about 0.91 m low on 30 September 1987 (PST).",
      response:
        "30 September and 1 October 1987 (UTC) are flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/B95500`), compared with GESLA's copy at shared times, December 2026. The file steps up 3 ft at 00:00 PST on 1 October 1987. GESLA less the file is 0.771 m before 30 September, -0.143 m from 00:00 PST that day, and stays there.",
      check: dwrCopy("dwr/B95500", [
        ["1987-09-30T08:00:00Z", "1987-10-01T08:00:00Z", -0.143],
        ["1987-09-01T08:00:00Z", "1987-09-29T08:00:00Z", 0.771],
      ]),
    },
    {
      id: "gesla-dwr-old-river-head-zero-early",
      stations: ["gesla/old_river_head-b95400-usa-cdwr"],
      since: "1987-07-21",
      until: "1987-10-02",
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Old River at Head gauge moves between zeros on 21 July 1987, ten weeks before DWR's record does, so it is about 0.91 m low until 1 October.",
      response:
        "21 July to 1 October 1987 (UTC) is flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/B95400`), compared with GESLA's copy at shared times, December 2026. The file steps up 3 ft at 00:00 PST on 1 October 1987. GESLA less the file is 0.756 m before 21 July, -0.158 m from that day, and stays there.",
      check: dwrCopy("dwr/B95400", [
        ["1987-08-01T08:00:00Z", "1987-09-01T08:00:00Z", -0.158],
        ["1987-07-01T08:00:00Z", "1987-07-20T08:00:00Z", 0.756],
      ]),
    },
    {
      id: "gesla-dwr-san-andreas-low",
      stations: ["gesla/san_joaquin_river_at_san_andreas_landing_ssa-b95100-usa-cdwr"],
      since: "2022-09-02",
      until: null,
      handling: "flagged",
      error:
        "GESLA's copy of DWR's San Andreas gauge is about 1.5 m below DWR's record from the record's resumption on 2 September 2022, after a gap.",
      response:
        "2 September 2022 on is flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/B95100`), compared with GESLA's copy at shared times, December 2026. The two are equal before the gap and 1.475 m apart after it. Across the gap DWR's file falls about 0.17 m against five neighboring DWR gauges, and GESLA's copy about 1.6 m.",
      check: dwrCopy("dwr/B95100", [
        ["2023-01-01T00:00:00Z", "2023-03-01T00:00:00Z", -1.475],
        ["2020-06-01T00:00:00Z", "2020-07-01T00:00:00Z", 0],
      ]),
    },
    {
      id: "gesla-dwr-middle-river-high",
      stations: ["gesla/middle_river_at_middle_river-b95468-usa-cdwr"],
      since: "2025-01-30",
      until: null,
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Middle River at Middle River gauge is about 0.85 m or more above DWR's record from 30 January 2025.",
      response:
        "30 January 2025 on is flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/B95468`), compared with GESLA's copy at shared times, December 2026. The two are equal until 21:00 UTC on 30 January 2025 and mostly 0.85 m apart after. DWR's file stays within 1 cm of its neighbor at Bacon Island (`dwr/B95460`) across that day.",
      check: dwrCopy("dwr/B95468", [
        ["2025-02-01T00:00:00Z", "2025-03-01T00:00:00Z", 0.85],
        ["2025-01-01T00:00:00Z", "2025-01-29T00:00:00Z", 0],
      ]),
    },
    {
      id: "gesla-dwr-i-street-before-2016",
      stations: ["gesla/sacramento_river_at_sacramento_i_street-a02100-usa-cdwr"],
      since: null,
      until: "2016-09-08",
      handling: "flagged",
      error:
        "GESLA's copy of DWR's Sacramento at I Street gauge reads 7 cm low before September 2016: it adds 0.649 m to DWR's earlier readings, where DWR lists 0.722 m to its later zero.",
      response:
        "Everything before 8 September 2016 (UTC) is flagged `suspect`, keeping GESLA's own flag as `source_flag`. DWR's own record of the gauge holds the readings.",
      evidence:
        "DWR's Water Data Library stage file for the gauge (`dwr/A02100`), compared with GESLA's copy at shared times, December 2026. The file steps up about 0.71 m at midday on 6 September 2016, DWR's page of October 2016 lists 2.37 ft (0.722 m), and daily means against DWR's Bryte gauge 1.2 km upstream (`dwr/A02104`) rise 0.714 m between the 30 days before and after. GESLA less the file is 0.649 m before the step and zero from 7 September.",
      check: dwrCopy("dwr/A02100", [
        ["2015-01-01T00:00:00Z", "2015-03-01T00:00:00Z", 0.649],
        ["2016-10-01T00:00:00Z", "2016-11-01T00:00:00Z", 0],
      ]),
    },
    {
      id: "gesla-wsv-hourly-means-early",
      stations: [
        "gesla/altengamme-5930070-deu-wsv",
        "gesla/althagen-9650024-deu-wsv",
        "gesla/anklam-9660001-deu-wsv",
        "gesla/bakea-9510063-deu-wsv",
        "gesla/bakez-9510066-deu-wsv",
        "gesla/barhft-9650040-deu-wsv",
        "gesla/barth-9650030-deu-wsv",
        "gesla/belum-5980060-deu-wsv",
        "gesla/bhvalterleuchtturm-4990010-deu-wsv",
        "gesla/borgfeld-4940010-deu-wsv",
        "gesla/borkumfischerbalje-9340020-deu-wsv",
        "gesla/borkumsdstrand-9340030-deu-wsv",
        "gesla/brake-4970020-deu-wsv",
        "gesla/breitenberg-5970038-deu-wsv",
        "gesla/bremervrdeuw-5980010-deu-wsv",
        "gesla/brokdorf-5970050-deu-wsv",
        "gesla/brunsbttelmpm-5970094-deu-wsv",
        "gesla/bsum-9510095-deu-wsv",
        "gesla/buttelerhrne-4960060-deu-wsv",
        "gesla/buxtehude-5950080-deu-wsv",
        "gesla/cranz-5950070-deu-wsv",
        "gesla/cuxhavensteubenhft-5990020-deu-wsv",
        "gesla/dagebll-9570040-deu-wsv",
        "gesla/dreyschloot-3880010-deu-wsv",
        "gesla/dukegat-3990020-deu-wsv",
        "gesla/dwarsgat-9460020-deu-wsv",
        "gesla/eckernfrde-9610045-deu-wsv",
        "gesla/eidersperrwerkap-9530010-deu-wsv",
        "gesla/eidersperrwerkbp-9520081-deu-wsv",
        "gesla/elmshornhafen-5970022-deu-wsv",
        "gesla/elsfleth-4970010-deu-wsv",
        "gesla/elsflethohrt-4960080-deu-wsv",
        "gesla/emdenneueseeschleuse-3970010-deu-wsv",
        "gesla/emshrn-9340010-deu-wsv",
        "gesla/esteinneressperrwerkbp-5950081-deu-wsv",
        "gesla/fahrenholzup-5940060-deu-wsv",
        "gesla/farge-4950020-deu-wsv",
        "gesla/flensburg-9610010-deu-wsv",
        "gesla/friedrichstadtstrassenbrcke-9520060-deu-wsv",
        "gesla/friedrichstadttreene-9520061-deu-wsv",
        "gesla/glckstadt-5970035-deu-wsv",
        "gesla/grauerortreede-5970026-deu-wsv",
        "gesla/greifswaldoie-9690078-deu-wsv",
        "gesla/greifswaldwieck-9650073-deu-wsv",
        "gesla/grnhude-5970037-deu-wsv",
        "gesla/grosseweserbrcke-4910050-deu-wsv",
        "gesla/hechthausen-5980030-deu-wsv",
        "gesla/heiligenhafen-9610070-deu-wsv",
        "gesla/helgolandbinnenhafen-9510070-deu-wsv",
        "gesla/helgolandsdhafen-9510075-deu-wsv",
        "gesla/herbrumhafendamm-3770030-deu-wsv",
        "gesla/hetlingen-5970010-deu-wsv",
        "gesla/hollersiel-4960050-deu-wsv",
        "gesla/hooksielplate-9430020-deu-wsv",
        "gesla/horneburg-5960020-deu-wsv",
        "gesla/hrnum-9570050-deu-wsv",
        "gesla/hundsmhlen-4960020-deu-wsv",
        "gesla/huntebrck-4960070-deu-wsv",
        "gesla/husum-9530020-deu-wsv",
        "gesla/ilmenausperrwerkap-5940080-deu-wsv",
        "gesla/itzehoehafen-5970042-deu-wsv",
        "gesla/jadeweserport-9430050-deu-wsv",
        "gesla/kappeln-9610035-deu-wsv",
        "gesla/karlshagen-9690085-deu-wsv",
        "gesla/karnin-9690084-deu-wsv",
        "gesla/kielholtenau-9610066-deu-wsv",
        "gesla/kloster-9670050-deu-wsv",
        "gesla/knock-3990010-deu-wsv",
        "gesla/kollmar-5970025-deu-wsv",
        "gesla/koserow-9690093-deu-wsv",
        "gesla/krautsandreede-5970031-deu-wsv",
        "gesla/krckausperrwerkap-5970024-deu-wsv",
        "gesla/krckausperrwerkbp-5970023-deu-wsv",
        "gesla/langballigau-9610015-deu-wsv",
        "gesla/langeoog-9390010-deu-wsv",
        "gesla/lauterbach-9670063-deu-wsv",
        "gesla/lbeckbauhof-9620090-deu-wsv",
        "gesla/ledasperrwerkup-3880050-deu-wsv",
        "gesla/leerort-3910010-deu-wsv",
        "gesla/leuchtturmalteweser-9460040-deu-wsv",
        "gesla/lhort-5960010-deu-wsv",
        "gesla/listaufsylt-9570070-deu-wsv",
        "gesla/ltkiel-9610050-deu-wsv",
        "gesla/marienleuchte-9610075-deu-wsv",
        "gesla/mellumplate-9420010-deu-wsv",
        "gesla/mittelgrund-9510132-deu-wsv",
        "gesla/neuendorfhafen-9670046-deu-wsv",
        "gesla/neustadt-9610080-deu-wsv",
        "gesla/niederblockland-4940020-deu-wsv",
        "gesla/nokbrunsbttel-5970091-deu-wsv",
        "gesla/nokkielaussen-5650068-deu-wsv",
        "gesla/nokkielbinnen-5979020-deu-wsv",
        "gesla/nordenham-4970040-deu-wsv",
        "gesla/norderneyriffgat-9360010-deu-wsv",
        "gesla/nordfeldoberwasser-9520040-deu-wsv",
        "gesla/nordfeldunterwasser-9520050-deu-wsv",
        "gesla/oldenburgdrielake-4960030-deu-wsv",
        "gesla/oslebshausen-4910060-deu-wsv",
        "gesla/osteriffmpm-5970096-deu-wsv",
        "gesla/otterndorfmpm-5990011-deu-wsv",
        "gesla/over-5950010-deu-wsv",
        "gesla/papenburg-3790010-deu-wsv",
        "gesla/pellwormanleger-9550021-deu-wsv",
        "gesla/pinnausperrwerkap-5970019-deu-wsv",
        "gesla/pinnausperrwerkbp-5970018-deu-wsv",
        "gesla/pogum-3950020-deu-wsv",
        "gesla/rechtenfleth-4970030-deu-wsv",
        "gesla/reithrne-4960040-deu-wsv",
        "gesla/ritterhude-4940030-deu-wsv",
        "gesla/robbensdsteert-9460010-deu-wsv",
        "gesla/ruden-9690077-deu-wsv",
        "gesla/sassnitz-9670065-deu-wsv",
        "gesla/scharhrn-9510060-deu-wsv",
        "gesla/schillig-9430030-deu-wsv",
        "gesla/schleimndesp-9610025-deu-wsv",
        "gesla/schulau-5950090-deu-wsv",
        "gesla/spiekeroog-9410010-deu-wsv",
        "gesla/stadersand-5970013-deu-wsv",
        "gesla/stahlbrode-9650070-deu-wsv",
        "gesla/stralsund-9650043-deu-wsv",
        "gesla/terborg-3910020-deu-wsv",
        "gesla/thiessow-9670067-deu-wsv",
        "gesla/timmendorfpoel-9630007-deu-wsv",
        "gesla/tnning-9520070-deu-wsv",
        "gesla/travemnde-9620085-deu-wsv",
        "gesla/ueckermnde-9690088-deu-wsv",
        "gesla/uetersen-5970016-deu-wsv",
        "gesla/vegesack-4950010-deu-wsv",
        "gesla/wangeroogenord-9420030-deu-wsv",
        "gesla/wangeroogewest-9420040-deu-wsv",
        "gesla/warnemnde-9640015-deu-wsv",
        "gesla/wasserhorst-4930010-deu-wsv",
        "gesla/weener-3790020-deu-wsv",
        "gesla/wehrgeesthachtup-5930062-deu-wsv",
        "gesla/weserwehruw-4910040-deu-wsv",
        "gesla/whvaltervorhafen-9440020-deu-wsv",
        "gesla/whvneuervorhafen-9440030-deu-wsv",
        "gesla/wittdn-9570010-deu-wsv",
        "gesla/wittowerfhre-9670055-deu-wsv",
        "gesla/wolgast-9650080-deu-wsv",
        "gesla/zehnerloch-9510010-deu-wsv",
        "gesla/zollenspieker-5930090-deu-wsv",
      ],
      handling: "corrected",
      error:
        "GESLA 4.1 stamps WSV's hourly means at the start of the hour they average, so every WSV value is labeled 30 minutes before the middle of its hour.",
      response:
        "The adapter moves every WSV record's times 30 minutes later, to the middle of the hour each value averages.",
      evidence:
        "At Cuxhaven Steubenhöft in 2015, the value `gesla/cuxhavensteubenhft-5990020-deu-wsv` labels T equals the mean of PEGELONLINE's 1-minute values (`pegelonline/5990020`, in the store) from T to T + 60 minutes, with a standard deviation of 3.7 mm over 8,757 hours. Against PEGELONLINE's single value at T the spread is 266 mm, and at T + 30 minutes it's 19 mm. BfG's copy of the same gauge (`cuxhaven_steubenhoft-cux-deu-bfg`) matches PEGELONLINE at T exactly, so the offset is in the WSV records only. With the shift, `scripts/clock-check.ts` fits Cuxhaven (against UHSLC's and BfG's TICON records) and Helgoland (against CMEMS's) at 0 minutes. 4.1 fixed 4.0's local time labeled as UTC at WSV; this half hour is what's left.",
      // Cuxhaven Steubenhöft's hourly means, moved to the middle of their hour, line up with PEGELONLINE's minute values.
      check: (store) =>
        fits(
          store,
          "gesla/cuxhavensteubenhft-5990020-deu-wsv",
          "pegelonline/5990020",
          "2015-06-01",
          "2015-06-08",
          0,
          [-30, 0, 30],
        ),
    },
    {
      id: "gesla-hong-kong-hour-early",
      stations: [
        "gesla/hong_kong-329-hkg-uhslc_fd",
        "gesla/hong_kong-329a-hkg-uhslc_rq",
        "gesla/hong_kong-329b-hkg-uhslc_rq",
      ],
      handling: "corrected",
      error:
        "GESLA 4.1 copies UHSLC's Hong Kong (Quarry Bay) records with UHSLC's times, which are an hour early: the height labeled T was measured at T + 1 h UTC.",
      response:
        "The adapter moves the three records' times an hour later, as the `uhslc` adapter does for UHSLC's own series (erratum `uhslc-hong-kong-hour-early`).",
      evidence:
        "GESLA's values are UHSLC's at the same labels: on 2010-06-01 at 00:00, 01:00 and 02:00, `hong_kong-329b-hkg-uhslc_rq` gives 2.13, 2.23 and 2.28 m, and UHSLC's ERDDAP (`global_hourly_rqds`, 329 version B) 2130, 2230 and 2280 mm; on 2024-06-01 the fast-delivery record matches `global_hourly_fast` the same way. slackwater-database found UHSLC's hour against the Hong Kong Observatory's predictions ([openwatersio/slackwater-database#360](https://github.com/openwatersio/slackwater-database/issues/360)). With the shift, `scripts/clock-check.ts` on 2015 fits 329 and 329b at 0 minutes against slackwater-database's re-fit.",
      // Both records line up with the `uhslc` source's Quarry Bay, which it moves the same hour.
      check: async (store) => {
        await fits(
          store,
          "gesla/hong_kong-329b-hkg-uhslc_rq",
          "uhslc/329",
          "2010-06-01",
          "2010-06-15",
          0,
          [-60, 0, 60],
        );
        await fits(
          store,
          "gesla/hong_kong-329-hkg-uhslc_fd",
          "uhslc/329",
          "2024-06-01",
          "2024-06-08",
          0,
          [-60, 0, 60],
        );
      },
    },
    {
      id: "gesla-spain-uhslc-hour-early",
      stations: [
        "gesla/las_palmas-217a-esp-uhslc_rq",
        "gesla/las_palmas-217b-esp-uhslc_rq",
        "gesla/las_palmas-217c-esp-uhslc_rq",
        "gesla/vigo-208a-esp-uhslc_rq",
      ],
      handling: "corrected",
      error:
        "GESLA 4.1 copies UHSLC's research-quality versions of Vigo (208a) and its older ones of Las Palmas (217a, 217b, 217c, to 1991) with UHSLC's times, which are an hour early (erratum `uhslc-spain-hour-early`). Its copies of Las Palmas's later versions (217, 217d) are on time.",
      response:
        "The adapter moves the four records' times an hour later, as the `uhslc` adapter does for UHSLC's own series.",
      evidence:
        "M2's phase in GESLA's four copies is 240 to 245° a year at Vigo and 189 to 201° at Las Palmas, the same as UHSLC's versions and 29° (an hour) below IEO's records of the gauges, Puertos del Estado's (CMEMS) and Las Palmas's later UHSLC versions in GESLA, 217 and 217d, at 220 to 225°.",
      // Vigo's UHSLC copy lines up with IEO's record of the gauge, which is on time.
      check: (store) =>
        fits(
          store,
          "gesla/vigo-208a-esp-uhslc_rq",
          "gesla/vigo-vigo-esp-ieo",
          "1980-06-01",
          "1980-06-15",
          0,
          [-60, 0, 60],
        ),
    },
    {
      id: "gesla-santa-cruz-de-la-palma-hour-early",
      stations: ["gesla/cruz-cruz-esp-ieo"],
      since: "1949-04-30",
      until: "1987-01-01",
      handling: "corrected",
      error:
        "GESLA 4.1's IEO record of Santa Cruz de la Palma (`cruz-cruz-esp-ieo`) is an hour early from its start in 1949 to the end of 1986: the height labeled T was measured at T + 1 h UTC. The record has no values from 1987 to 1995, and from 1996 it is on time.",
      response:
        "The adapter moves the record's values labeled before 1990, within its gap, an hour later.",
      evidence:
        "November 2026. UHSLC's versions of the gauge (`uhslc/206a`, `uhslc/206b`) equal the record an hour later in every year they share, 1949 to 1980, at a standard deviation of 0.6 to 6 cm a year. M2's phase in the record is 189 to 198° a year to 1986 and 223 to 230° from 1996, against 218 to 228° in UHSLC's versions (1949 to 1990) and in CMEMS's La Palma gauge (from 2007). Of GESLA's 12 IEO records, only this one changes phase by an hour. The store's level match of November 2026 found it equal to UHSLC's only at an hour's offset.",
      // Moved, the record lines up with UHSLC's version B in 1970; unmoved after its gap, with CMEMS's La Palma in 2010.
      check: async (store, e) => {
        const id = station(e);
        await fits(store, id, "uhslc/206b", "1970-06-01", "1970-06-15", 0, [-60, 0, 60]);
        await fits(
          store,
          id,
          "gesla/lapalmatg-lap-esp-cmems",
          "2010-06-01",
          "2010-06-15",
          0,
          [-60, 0, 60],
        );
      },
    },
    {
      id: "gesla-progreso-uhslc-721a-six-hours-late",
      stations: ["gesla/progreso_yuc-721a-mex-uhslc_rq"],
      handling: "corrected",
      error:
        "GESLA 4.1 copies UHSLC's Progreso version A (721a) with UHSLC's times, which are 6 hours late (erratum `uhslc-progreso-721a-six-hours-late`).",
      response:
        "The adapter moves the record's times 6 hours earlier, as the `uhslc` adapter does for UHSLC's own series.",
      evidence:
        "K1's and M2's phases in GESLA's copy are 119° and 282°, the same as UHSLC's version A. November 2026. GESLA's copy of UNAM's historical Progreso record (`progreso-402-mex-unam_hist`) equals UHSLC's version A 6 hours later in 1982 and 1983 (r 0.998, standard deviation 1.4 cm), against r 0.88 or less at any other whole hour. K1's and M2's phases in version A are 119° and 282°; in UNAM's record from 1952 to 1993 they are 21° and 105°, in UHSLC's versions B (1999 to 2004) and C (2012 to 2013) 28° and 110° and 10° and 105°, and at the Yucatán gauges either side, Celestún, Sisal and Telchac, 13 to 15° and 101 to 109°. Six hours moves K1 by 90° and M2 by 174°.",
      // Moved, version A lines up with UNAM's historical Progreso record.
      check: (store, e) =>
        fits(
          store,
          station(e),
          "gesla/progreso-402-mex-unam_hist",
          "1982-06-01",
          "1982-06-15",
          0,
          [-360, -60, 0, 60, 360],
        ),
    },
    {
      id: "gesla-scott-base-ttw-nzst",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2016-01-05",
      until: "2025-01-01",
      handling: "corrected",
      error:
        "GESLA 4.1's Toitū Te Whenua record of Scott Base, Antarctica (`scott_base_antarctica-scot-nzl-ttw`, 2016 to 2024) is on New Zealand Standard Time (UTC+12) labeled UTC, except from November 2023 to October 2024, when it is on UTC+13 (erratum `gesla-scott-base-ttw-nzdt-2023`): the height labeled T was measured at T − 12 h UTC.",
      response: "The adapter moves the record's times 12 hours earlier.",
      evidence:
        "November 2026. The record equals UHSLC's Scott Base (`uhslc/663a`) 12 hours earlier in every month they share, February 2016 to June 2017 (r 0.93 to 1.00 a month, 0.97 in all, standard deviation 5.9 cm, slope 0.97); at its own times they're anti-correlated (r −0.4 to −0.86), since Scott Base's tide is diurnal. K1's phase in the record is 18 to 32° a year from 2016 to 2024, against 182 to 204° in UHSLC's record (2001 to 2017) and 181 to 217° in Toitū Te Whenua's Cape Roberts record nearby; 12 hours moves K1 by 180°. Toitū Te Whenua's other GESLA records match UHSLC's at the same times. LINZ's README for the gauge says its early times are NZST (see the `linz` source's README). The store's level match of November 2026 found the two 45 cm apart at every lag up to 2 hours.",
      // Moved, the record lines up with UHSLC's Scott Base, on UTC.
      check: (store, e) =>
        fits(
          store,
          station(e),
          "uhslc/663a",
          "2016-06-01",
          "2016-06-15",
          0,
          [-720, -60, 0, 60, 720],
        ),
    },
    {
      id: "gesla-queensland-2020-aest",
      stations: [
        "gesla/cape_ferguson-h033007a-aus-bom",
        "gesla/cardwell-h035012a-aus-bom",
        "gesla/cooktown-h066003a-aus-bom",
        "gesla/fishermans_landing-h052003b-aus-bom",
        "gesla/half_tide_tug_harbour-h060010a-aus-bom",
        "gesla/south_trees-h052026a-aus-bom",
        "gesla/thursday_island-h057022b-aus-bom",
      ],
      since: "2019-12-31",
      until: "2026-01-01",
      handling: "corrected",
      error:
        "From 2020, GESLA 4.1's seven Queensland records that run past 2019 (Cape Ferguson, Cardwell, Cooktown, Fishermans Landing, Half Tide Tug Harbour, South Trees and Thursday Island) are on Australian Eastern Standard Time (UTC+10), labeled UTC: the height labeled T was measured at T − 10 h UTC. Before 2020 they're on UTC, and each ends at 13:50 UTC on 31 December 2019, local midnight; each 2020 part starts at a label of 00:00 on 1 January. From 2020 a label on day 1 to 12 of a month also has its day and month swapped: the values labeled 1 March were measured on 3 January, and those labeled 3 January on 1 March.",
      response:
        "For the records' times labeled from 1 January 2020, the adapter swaps the day and month of a date whose day is 12 or less, then moves the time 10 hours earlier. That joins the two parts with no gap or overlap and gives one time for each label.",
      evidence:
        "November 2026. In each of the seven records K1's phase moves by +148 to +152° and M2's by −69 to −72° from 2019 to 2020 and stays there through 2025, the shift 10 hours makes (+150° and −70°), while UHSLC's and BOM's own Cape Ferguson series (`uhslc/343a`, `gesla/cape_ferguson-59260-aus-bom`) hold their phases. Before March 2019 Cape Ferguson's record equals UHSLC's at the same times to 1 to 3 cm (standard deviation) a year; in 2020 and 2021 it equals it 10 hours earlier on 409 of 730 days (r 0.99 or more a day, 3 to 4 cm). Most of the hours that differ are on days 1 to 12 of a month: in 2020, after the 10-hour move, 2,704 of 3,456 hours on those days are more than 10 cm from UHSLC's (standard deviation 50 cm), and with day and month swapped 26 are (1.6 cm). On days 13 to 31, 47 of 5,328 hours are. With both fixes, Cape Ferguson's record differs from UHSLC's by 1.7 cm (standard deviation) in 2020 and 4.4 cm in 2021, each read at the lag the record has by then (erratum `gesla-cape-ferguson-clock-drift`), against 32 and 35 cm with the 10-hour move alone. In the raw file the label 2020/03/01 00:00 follows 2020/02/29 23:50 with a step of 84 cm, both flagged correct. In all seven records the mean step where day 12 meets day 13 and where a month meets the next is 3 to 13 cm a year to 2019, the size of the records' 10-minute steps, and 38 to 113 cm from 2020 to 2025; with day and month swapped back they're 1 to 12 cm in every record and year, against 3.5 to 10.6 cm for the records' other 10-minute steps, and no two values share a time. The same step test on the stored values of every other GESLA record with values from 2020 (3,131 with such joins) finds no other record with the swap. The store's level match of November 2026 found the record 75 cm from UHSLC's.",
      // Fixed, Cape Ferguson's record lines up with UHSLC's about 10 minutes later, as in 2019 from April, on days 1 to 12 of March as well as after.
      check: (store) =>
        fits(
          store,
          "gesla/cape_ferguson-h033007a-aus-bom",
          "uhslc/343a",
          "2020-03-01",
          "2020-03-31",
          -10,
          [-600, -60, -10, 0, 60, 600],
        ),
    },
    {
      id: "gesla-cape-ferguson-clock-drift",
      stations: ["gesla/cape_ferguson-h033007a-aus-bom"],
      since: "2019-03-12",
      until: "2022-02-03",
      handling: "flagged",
      error:
        "GESLA 4.1's Cape Ferguson record from Queensland (`cape_ferguson-h033007a-aus-bom`) is stamped late, by a clock that wanders, from 12 March 2019 to early February 2022. Against UHSLC's Cape Ferguson (`uhslc/343a`) the lag grows from nothing on 11 March 2019 to 7 minutes by 21 March, is 6 to 9 minutes through 2019, 8 to 15 in 2020, 11 to 13 to May 2021, 16 to 18 from June to August 2021 and 20 to 23 from September to December 2021, and reaches 28 on 31 December 2021, UHSLC's last value, and 38 on 30 January 2022. From 3 February 2022 the lag is 7 minutes or less in the other direction, and the span leaves those days unflagged. The level stamped T was measured 17 to 38 minutes before T from 22 January to 1 February 2022, and less earlier.",
      response:
        "12 March 2019 to 2 February 2022 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. The adapter doesn't move the times, since the lag changes from day to day.",
      evidence:
        "November 2026. Against UHSLC's hourly record, each month's best lag of the 10-minute record, at exact hours with a parabola through the neighboring lags, is 0 to −1 minutes in every month from January 2018 to February 2019, −6 to −9 from April to December 2019, −8 to −15 in 2020, −11 to −13 from January to May 2021, −16 to −18 from June to August 2021 and −20 to −23 from September to December 2021 (a negative lag means GESLA's stamps run late: 2019-09 fits at −10 minutes with 1.5 cm RMS, against 4.6 at 0; 2021-10 fits at −20 against 6.1 at −10). Cape Ferguson's other two copies, `bom/995` and `gesla/cape_ferguson-59260-aus-bom`, equal UHSLC's to 0.1 cm or less in every span tried (2012 to 2021), so they don't show it. Independently of UHSLC, a harmonic fit of the record's own 2016 to 2018 hourly values times its later 30-day windows 8 to 14 minutes late from March 2019 to December 2019, 13 to 19 minutes in 2020, 15 to 26 minutes in 2021, and 0 to 3 minutes from February 2022 to November 2025 (−2 to +1 minute in 2016 to 2018; windows every 90 days). The harmonic timing underestimates lags past half an hour. The other six Queensland records (erratum `gesla-queensland-2020-aest`) stay within 10 minutes of their own 2016 to 2018 fit in the windows sampled, three months apart, from 2018 to 2023, with no run of windows late by more than 9 minutes: Cardwell's 6.2 in August 2022 and Thursday Island's −9.3 in November 2023 are single windows between smaller ones. BOM's own Cape Ferguson record in the store (`bom/995`) equals UHSLC's to 0.1 cm through 2021 and continues into 2022, so it times the end: against it the daily lag of this record is 17 to 38 minutes from 22 January to 1 February 2022 and 3 to 4 minutes the other way from 3 February. From 5 February 2022 to the end of 2025, in 475 windows of three days, the lag against `bom/995` is −2 to 7 minutes with a median of 3, bar one window at −11 and one with too few values; no stretch like 2019 to 2022 follows.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const id = station(e);
        // The lag is of the time UHSLC's record fits best, on a grid of 10 minutes.
        await fits(store, id, "uhslc/343a", "2019-09-01", "2019-09-15", -10, [-20, -10, 0, 10]);
        await fits(store, id, "uhslc/343a", "2021-10-01", "2021-10-15", -20, [-30, -20, -10, 0]);
        // On time before the span.
        await fits(store, id, "uhslc/343a", "2019-02-01", "2019-02-15", 0, [-10, 0, 10]);
        // BOM's own record runs past UHSLC's: late before 3 February 2022, on time after.
        await fits(store, id, "bom/995", "2022-01-22", "2022-01-27", -20, [-30, -20, -10, 0]);
        await fits(store, id, "bom/995", "2022-02-05", "2022-02-15", 0, [-10, 0, 10]);
      },
    },
    {
      id: "gesla-sfwmd-est",
      stations: [
        "gesla/biscaynebay_s123_t-s123-usa-sfwmd",
        "gesla/biscaynebay_s20f_t-s20f-usa-sfwmd",
        "gesla/biscaynebay_s20g_t-s20g-usa-sfwmd",
        "gesla/biscaynebay_s21_t-s21_t-usa-sfwmd",
        "gesla/biscaynebay_s21a_t-s21a-usa-sfwmd",
        "gesla/biscaynebay_s22_t-s22_t-usa-sfwmd",
        "gesla/calahootchieriver_markh-markh-usa-sfwmd",
        "gesla/calahootchieriver_s79_t-s79_t-usa-sfwmd",
        "gesla/calahootchieriver_vali_75-vali7-usa-sfwmd",
        "gesla/cocohatchee_river_coco1_t-coco1-usa-sfwmd",
        "gesla/g54_t_westfortlauderdale-g54_t-usa-sfwmd",
        "gesla/g56_t_pampanobay-g56_t-usa-sfwmd",
        "gesla/g57_t_navd88-g57_t-usa-sfwmd",
        "gesla/g58_h_navd88-g58_h-usa-sfwmd",
        "gesla/g93_t-g93_t-usa-sfwmd",
        "gesla/gg1_floridawestcoast-gg1_t-usa-sfwmd",
        "gesla/gordon_floridawestcoast-gordo-usa-sfwmd",
        "gesla/gordy_t_navd88-gordy-usa-sfwmd",
        "gesla/haldeman_navd88-halde-usa-sfwmd",
        "gesla/hendersoncreek_southwestflorida_hc1_t-hc1_t-usa-sfwmd",
        "gesla/mbts_navd88-mbts-usa-sfwmd",
        "gesla/mdts-mdts-usa-sfwmd",
        "gesla/miami_north_s27_t-s27_t-usa-sfwmd",
        "gesla/miami_north_s28_t-s28_t-usa-sfwmd",
        "gesla/miami_s25_t-s25_t-usa-sfwmd",
        "gesla/miami_s25b_t-s25b-usa-sfwmd",
        "gesla/miami_s25bm_t_navd88-s25bm-usa-sfwmd",
        "gesla/miamiriver_mrms1-mrms1-usa-sfwmd",
        "gesla/miamiriver_mrms4-mrms4-usa-sfwmd",
        "gesla/miamiriver_s26_t-s26_t-usa-sfwmd",
        "gesla/s13_navd88_t-s13_t-usa-sfwmd",
        "gesla/s155_t_lakeworthlagoon-s155-usa-sfwmd",
        "gesla/s197_t-s197-usa-sfwmd",
        "gesla/s29_t_biscaynebaynorth_navd88-s29_t-usa-sfwmd",
        "gesla/s36_t-s36_t-usa-sfwmd",
        "gesla/s37a-s37a-usa-sfwmd",
        "gesla/s40_t-s40_t-usa-sfwmd",
        "gesla/s41_t_boyntonbeach-s41_t-usa-sfwmd",
        "gesla/s44_t-s44_t-usa-sfwmd",
        "gesla/s46_t_loxahatchee_southwestfork-s46_t-usa-sfwmd",
        "gesla/s49_t_st_lucie_northfork-s49_t-usa-sfwmd",
        "gesla/tpts_navd88-tpts-usa-sfwmd",
        "gesla/wcoco_t_navd88-wcoco-usa-sfwmd",
      ],
      handling: "corrected",
      error:
        "GESLA 4.1's 43 South Florida Water Management District records are on Eastern Standard Time (UTC−5) all year, labeled UTC: the height labeled T was measured at T + 5 h UTC.",
      response:
        "The adapter moves every SFWMD record's times 5 hours later. They also sit on another zero than SFWMD's own NAVD88 series, about 47 cm apart, which the store measures as a link offset.",
      evidence:
        "November 2026. Each of the 36 records with an SFWMD series of its gauge in the store and a year in common was compared with it, in its first, middle and last such year, at every whole hour from −8 to +8. 34 fit best 5 hours later, from 1974 to 2024, at r 0.98 to 1.00 and a standard deviation of 0.0 to 3.7 cm, against r 0.94 or less at any other hour, but for S-197 from January to June 1998, which fits best 4 hours later and is moved 5 like the rest. Thursday Point and West Coconut Grove, where the tide is weak, fit at r 0.8 or less at 5 to 8 hours; Thursday Point's M2 phase is 140° from SFWMD's, about 5 hours. Gordon River and Haldeman Creek equal SFWMD's `GORDON_2_T` and `HALDEMAN_T` 5 hours later (r 1.00). S-79, S-37A, S-46 and Henderson Creek have no series to compare in the same years and are moved with the rest. Lake Worth Lagoon's S155 record equals CO-OPS's Lake Worth ICW gauge (8722669) 5 hours later too (r 0.997, 2009). The store's level match of November 2026 found GESLA's SFWMD records 20 to 54 cm from SFWMD's own series at the same times.",
      // Moved, S-123's record lines up with SFWMD's own series of the gauge.
      check: (store) =>
        fits(
          store,
          "gesla/biscaynebay_s123_t-s123-usa-sfwmd",
          "sfwmd/S123_T",
          "2010-06-01",
          "2010-06-15",
          0,
          [-300, -60, 0, 60, 300],
        ),
    },
    {
      id: "gesla-vardo-uhslc-2007-2018-five-minutes-late",
      stations: ["gesla/vardo-805-nor-uhslc_fd", "gesla/vardo-805a-nor-uhslc_rq"],
      since: "2007-01-01",
      until: "2019-01-01",
      handling: "kept",
      error:
        "GESLA 4.1 copies UHSLC's Vardø records (805 and 805a) with UHSLC's times, whose values from 2007 to 2018 are 5 minutes late (erratum `uhslc-vardo-2007-2018-five-minutes-late`).",
      response:
        "Kept as served, as UHSLC's own series is (erratum `uhslc-vardo-2007-2018-five-minutes-late`). Kartverket's own series of the gauge is the group's preferred series.",
      evidence:
        "Both copies fit Kartverket's series best 300 seconds earlier in 2010 and 2016, and at their own times in 2005, as UHSLC's own series does. GESLA's NHS and CMEMS copies of the gauge fit at their own times in all three years.",
      // Kept late: the research-quality copy lines up with Kartverket's Vardø 5 minutes earlier.
      check: (store) =>
        fits(
          store,
          "gesla/vardo-805a-nor-uhslc_rq",
          "kartverket/VAW",
          "2010-06-01",
          "2010-06-15",
          -5,
          [-10, -5, 0, 5, 10],
        ),
    },
    {
      id: "gesla-vardo-uhslc-1989-2003-decimeters",
      stations: ["gesla/vardo-805-nor-uhslc_fd", "gesla/vardo-805a-nor-uhslc_rq"],
      since: "1989-11-01",
      until: "2004-01-01",
      handling: "kept",
      error:
        "GESLA 4.1 copies UHSLC's Vardø records (805 and 805a) with UHSLC's values, which from 1 November 1989 to 2003 are whole decimeters (erratum `uhslc-vardo-1989-2003-decimeters`).",
      response:
        "Kept as served, as UHSLC's own series is. Kartverket's own series of the gauge is the group's preferred series.",
      evidence:
        "November 2026. Both copies hold whole decimeters throughout 1998, as `uhslc/805` does, and finer values in 2005.",
      check: async (store) => {
        for (const [id, year, whole] of [
          ["gesla/vardo-805a-nor-uhslc_rq", 1998, true],
          ["gesla/vardo-805-nor-uhslc_fd", 1998, true],
          ["gesla/vardo-805-nor-uhslc_fd", 2005, false],
        ] as const) {
          const rows = await levels(store, id, `${year}-03-01`, `${year}-04-01`);
          const share =
            rows.filter((o) => Math.abs(o.level * 10 - Math.round(o.level * 10)) < 1e-6).length /
            rows.length;
          if (whole ? share < 0.99 : share > 0.2)
            throw new Error(
              `${(100 * share).toFixed(1)}% of ${id}'s March ${year} values are whole decimeters`,
            );
        }
      },
    },
    {
      id: "gesla-vardo-uhslc-zero-steps",
      stations: ["gesla/vardo-805-nor-uhslc_fd", "gesla/vardo-805a-nor-uhslc_rq"],
      since: "1989-11-01",
      handling: "kept",
      error:
        "GESLA 4.1 copies UHSLC's Vardø records (805 and 805a) with UHSLC's values, whose readings sit at four different heights above Kartverket's, which uses chart datum, from 1989 (erratum `uhslc-vardo-zero-steps`).",
      response:
        "Kept as served, as UHSLC's own series is. Kartverket's own series of the gauge is the group's preferred series.",
      evidence:
        "November 2026. Against `kartverket/VAW` at the same hours, the research-quality copy's median difference is 866 mm in March 1998 and 925 to 926 in June 2010, and the fast-delivery copy's is 907 mm in June 2022, as `uhslc/805`'s are.",
      check: async (store) => {
        for (const [id, span, expected] of [
          ["gesla/vardo-805a-nor-uhslc_rq", ["1998-03-01", "1998-04-01"], 866],
          ["gesla/vardo-805a-nor-uhslc_rq", ["2010-06-01", "2010-07-01"], 925],
          ["gesla/vardo-805-nor-uhslc_fd", ["2022-06-01", "2022-07-01"], 907],
        ] as const) {
          const kartverket = new Map(
            (await levels(store, "kartverket/VAW", span[0], span[1])).map((o) => [o.time, o.level]),
          );
          const d = (await levels(store, id, span[0], span[1]))
            .filter((o) => kartverket.has(o.time))
            .map((o) => o.level - kartverket.get(o.time)!);
          if (d.length < 500) throw new Error(`${id} shares ${d.length} hours with Kartverket`);
          const mm = median(d) * 1000;
          if (Math.abs(mm - expected) > 6)
            throw new Error(`${id} sits ${mm.toFixed(0)} mm above kartverket/VAW, not ${expected}`);
        }
      },
    },
    {
      id: "gesla-tregde-uhslc-1987-2003-decimeters",
      stations: ["gesla/tregde-804-nor-uhslc_fd", "gesla/tregde-804a-nor-uhslc_rq"],
      since: "1987-12-11",
      until: "2004-01-01",
      handling: "kept",
      error:
        "GESLA 4.1 copies UHSLC's Tregde records (804 and 804a) with UHSLC's values, which from 11 December 1987 to 2003 are whole decimeters (erratum `uhslc-tregde-1987-2003-decimeters`).",
      response: "Kept as served, as UHSLC's own series is.",
      evidence:
        "November 2026. Both copies hold whole decimeters throughout 1998, as `uhslc/804` does.",
      check: async (store) => {
        for (const id of ["gesla/tregde-804-nor-uhslc_fd", "gesla/tregde-804a-nor-uhslc_rq"]) {
          const rows = await levels(store, id, "1998-03-01", "1998-04-01");
          const share =
            rows.filter((o) => Math.abs(o.level * 10 - Math.round(o.level * 10)) < 1e-6).length /
            rows.length;
          if (share < 0.99)
            throw new Error(
              `${(100 * share).toFixed(1)}% of ${id}'s March 1998 values are whole decimeters`,
            );
        }
      },
    },
    {
      id: "gesla-crms-hour-early",
      stations: [
        "gesla/crms0002-crms0002-usa-crms",
        "gesla/crms0003-crms0003-usa-crms",
        "gesla/crms0006-crms0006-usa-crms",
        "gesla/crms0008-crms0008-usa-crms",
        "gesla/crms0030-crms0030-usa-crms",
        "gesla/crms0033-crms0033-usa-crms",
        "gesla/crms0034-crms0034-usa-crms",
        "gesla/crms0035-crms0035-usa-crms",
        "gesla/crms0038-crms0038-usa-crms",
        "gesla/crms0039-crms0039-usa-crms",
        "gesla/crms0046-crms0046-usa-crms",
        "gesla/crms0047-crms0047-usa-crms",
        "gesla/crms0056-crms0056-usa-crms",
        "gesla/crms0058-crms0058-usa-crms",
        "gesla/crms0059-crms0059-usa-crms",
        "gesla/crms0061-crms0061-usa-crms",
        "gesla/crms0063-crms0063-usa-crms",
        "gesla/crms0065-crms0065-usa-crms",
        "gesla/crms0086-crms0086-usa-crms",
        "gesla/crms0089-crms0089-usa-crms",
        "gesla/crms0097-crms0097-usa-crms",
        "gesla/crms0103-crms0103-usa-crms",
        "gesla/crms0108-crms0108-usa-crms",
        "gesla/crms0114-crms0114-usa-crms",
        "gesla/crms0115-crms0115-usa-crms",
        "gesla/crms0117-crms0117-usa-crms",
        "gesla/crms0118-crms0118-usa-crms",
        "gesla/crms0119-crms0119-usa-crms",
        "gesla/crms0120-crms0120-usa-crms",
        "gesla/crms0121-crms0121-usa-crms",
        "gesla/crms0125-crms0125-usa-crms",
        "gesla/crms0129-crms0129-usa-crms",
        "gesla/crms0131-crms0131-usa-crms",
        "gesla/crms0132-crms0132-usa-crms",
        "gesla/crms0135-crms0135-usa-crms",
        "gesla/crms0136-crms0136-usa-crms",
        "gesla/crms0139-crms0139-usa-crms",
        "gesla/crms0146-crms0146-usa-crms",
        "gesla/crms0147-crms0147-usa-crms",
        "gesla/crms0148-crms0148-usa-crms",
      ],
      handling: "corrected",
      error:
        "GESLA 4.1's copies of 40 CRMS gauges in Louisiana, at sites CRMS0002 to CRMS0148, are an hour early: the height labeled T was measured at T + 1 h UTC. TICON-4's records fitted from these copies share the hour.",
      response:
        "The adapter moves the 40 records' times an hour later, as it does Hong Kong's, over each whole record: the 35 record-years CPRA's export doesn't cover are moved on the same record's clock. Of GESLA's other 300 CRMS records, CRMS0090 and CRMS0128 hold the site's marsh well an hour early and are flagged whole, kept as served (erratum `gesla-crms0090-marsh-well`, erratum `gesla-crms0128-marsh-well`). The other 298 hold another site's values and are dropped (erratum `gesla-crms-wrong-site`). CPRA's own series (`crms`) are preferred to every GESLA CRMS record.",
      evidence:
        "Compared hour by hour with the store's `crms` series, from CPRA's export of 8 November 2026, after removing each year's median offset (GESLA's values before October 2013 sit a few centimeters to decimeters off CPRA's GEOID99 ones, 0.107 m at CRMS0002). Moved one hour later, each of the 40 records equals CPRA's series to the millimeter on 94 to 100% of hours in every one of its 714 years that CPRA's export covers (median 100%, 5.27 million hours, 2006 to 2025). At GESLA's own times, and at two hours later or one hour earlier, the same years match on a median 7% or less, the hours when a calm marsh doesn't change. The records' other 35 record-years, between 2007 and 2012, hold the site's marsh well, which they equal to the millimeter at the same shift (flagged by nine errata such as erratum `gesla-crms0008-marsh-well`). Of GESLA's other CRMS records, 270 match CPRA's series on fewer than 30% of hours at every shift from one hour earlier to two hours later, and 30 have no CPRA values in the years compared, CRMS0090's and CRMS0128's among them. Independently, GESLA's CRMS0061 equals USGS's real-time relay of the gauge (CRMS0061-H01-RT, site 301324090382400) to 0.0 mm through 2015 at one hour later, and CPRA's export is on Central Standard Time by the tide's phase against NOAA gauges (see the `crms` README).",
      // Moved, CRMS0061's record lines up with CPRA's own series of the gauge.
      check: (store) =>
        fits(
          store,
          "gesla/crms0061-crms0061-usa-crms",
          "crms/CRMS0061-H01",
          "2015-06-01",
          "2015-06-15",
          0,
          [-120, -60, 0, 60, 120],
        ),
    },
    {
      id: "gesla-crms-wrong-site",
      stations: [
        "gesla/crms0151-crms0151-usa-crms",
        "gesla/crms0153-crms0153-usa-crms",
        "gesla/crms0154-crms0154-usa-crms",
        "gesla/crms0156-crms0156-usa-crms",
        "gesla/crms0157-crms0157-usa-crms",
        "gesla/crms0159-crms0159-usa-crms",
        "gesla/crms0161-crms0161-usa-crms",
        "gesla/crms0162-crms0162-usa-crms",
        "gesla/crms0163-crms0163-usa-crms",
        "gesla/crms0164-crms0164-usa-crms",
        "gesla/crms0171-crms0171-usa-crms",
        "gesla/crms0172-crms0172-usa-crms",
        "gesla/crms0173-crms0173-usa-crms",
        "gesla/crms0174-crms0174-usa-crms",
        "gesla/crms0175-crms0175-usa-crms",
        "gesla/crms0176-crms0176-usa-crms",
        "gesla/crms0178-crms0178-usa-crms",
        "gesla/crms0179-crms0179-usa-crms",
        "gesla/crms0181-crms0181-usa-crms",
        "gesla/crms0184-crms0184-usa-crms",
        "gesla/crms0185-crms0185-usa-crms",
        "gesla/crms0188-crms0188-usa-crms",
        "gesla/crms0189-crms0189-usa-crms",
        "gesla/crms0190-crms0190-usa-crms",
        "gesla/crms0192-crms0192-usa-crms",
        "gesla/crms0194-crms0194-usa-crms",
        "gesla/crms0197-crms0197-usa-crms",
        "gesla/crms0200-crms0200-usa-crms",
        "gesla/crms0206-crms0206-usa-crms",
        "gesla/crms0209-crms0209-usa-crms",
        "gesla/crms0211-crms0211-usa-crms",
        "gesla/crms0217-crms0217-usa-crms",
        "gesla/crms0218-crms0218-usa-crms",
        "gesla/crms0219-crms0219-usa-crms",
        "gesla/crms0220-crms0220-usa-crms",
        "gesla/crms0224-crms0224-usa-crms",
        "gesla/crms0225-crms0225-usa-crms",
        "gesla/crms0226-crms0226-usa-crms",
        "gesla/crms0232-crms0232-usa-crms",
        "gesla/crms0234-crms0234-usa-crms",
        "gesla/crms0237-crms0237-usa-crms",
        "gesla/crms0241-crms0241-usa-crms",
        "gesla/crms0248-crms0248-usa-crms",
        "gesla/crms0251-crms0251-usa-crms",
        "gesla/crms0253-crms0253-usa-crms",
        "gesla/crms0258-crms0258-usa-crms",
        "gesla/crms0260-crms0260-usa-crms",
        "gesla/crms0261-crms0261-usa-crms",
        "gesla/crms0263-crms0263-usa-crms",
        "gesla/crms0268-crms0268-usa-crms",
        "gesla/crms0272-crms0272-usa-crms",
        "gesla/crms0273-crms0273-usa-crms",
        "gesla/crms0276-crms0276-usa-crms",
        "gesla/crms0278-crms0278-usa-crms",
        "gesla/crms0282-crms0282-usa-crms",
        "gesla/crms0287-crms0287-usa-crms",
        "gesla/crms0290-crms0290-usa-crms",
        "gesla/crms0292-crms0292-usa-crms",
        "gesla/crms0293-crms0293-usa-crms",
        "gesla/crms0294-crms0294-usa-crms",
        "gesla/crms0296-crms0296-usa-crms",
        "gesla/crms0400-crms0400-usa-crms",
        "gesla/crms0403-crms0403-usa-crms",
        "gesla/crms0409-crms0409-usa-crms",
        "gesla/crms0411-crms0411-usa-crms",
        "gesla/crms0414-crms0414-usa-crms",
        "gesla/crms0416-crms0416-usa-crms",
        "gesla/crms0421-crms0421-usa-crms",
        "gesla/crms0434-crms0434-usa-crms",
        "gesla/crms0461-crms0461-usa-crms",
        "gesla/crms0463-crms0463-usa-crms",
        "gesla/crms0464-crms0464-usa-crms",
        "gesla/crms0465-crms0465-usa-crms",
        "gesla/crms0479-crms0479-usa-crms",
        "gesla/crms0482-crms0482-usa-crms",
        "gesla/crms0484-crms0484-usa-crms",
        "gesla/crms0488-crms0488-usa-crms",
        "gesla/crms0489-crms0489-usa-crms",
        "gesla/crms0490-crms0490-usa-crms",
        "gesla/crms0493-crms0493-usa-crms",
        "gesla/crms0494-crms0494-usa-crms",
        "gesla/crms0496-crms0496-usa-crms",
        "gesla/crms0498-crms0498-usa-crms",
        "gesla/crms0499-crms0499-usa-crms",
        "gesla/crms0501-crms0501-usa-crms",
        "gesla/crms0504-crms0504-usa-crms",
        "gesla/crms0507-crms0507-usa-crms",
        "gesla/crms0508-crms0508-usa-crms",
        "gesla/crms0511-crms0511-usa-crms",
        "gesla/crms0513-crms0513-usa-crms",
        "gesla/crms0514-crms0514-usa-crms",
        "gesla/crms0517-crms0517-usa-crms",
        "gesla/crms0520-crms0520-usa-crms",
        "gesla/crms0522-crms0522-usa-crms",
        "gesla/crms0523-crms0523-usa-crms",
        "gesla/crms0524-crms0524-usa-crms",
        "gesla/crms0527-crms0527-usa-crms",
        "gesla/crms0528-crms0528-usa-crms",
        "gesla/crms0529-crms0529-usa-crms",
        "gesla/crms0530-crms0530-usa-crms",
        "gesla/crms0531-crms0531-usa-crms",
        "gesla/crms0532-crms0532-usa-crms",
        "gesla/crms0535-crms0535-usa-crms",
        "gesla/crms0536-crms0536-usa-crms",
        "gesla/crms0541-crms0541-usa-crms",
        "gesla/crms0542-crms0542-usa-crms",
        "gesla/crms0543-crms0543-usa-crms",
        "gesla/crms0544-crms0544-usa-crms",
        "gesla/crms0545-crms0545-usa-crms",
        "gesla/crms0547-crms0547-usa-crms",
        "gesla/crms0549-crms0549-usa-crms",
        "gesla/crms0550-crms0550-usa-crms",
        "gesla/crms0551-crms0551-usa-crms",
        "gesla/crms0552-crms0552-usa-crms",
        "gesla/crms0553-crms0553-usa-crms",
        "gesla/crms0554-crms0554-usa-crms",
        "gesla/crms0556-crms0556-usa-crms",
        "gesla/crms0557-crms0557-usa-crms",
        "gesla/crms0560-crms0560-usa-crms",
        "gesla/crms0562-crms0562-usa-crms",
        "gesla/crms0565-crms0565-usa-crms",
        "gesla/crms0567-crms0567-usa-crms",
        "gesla/crms0568-crms0568-usa-crms",
        "gesla/crms0570-crms0570-usa-crms",
        "gesla/crms0571-crms0571-usa-crms",
        "gesla/crms0572-crms0572-usa-crms",
        "gesla/crms0574-crms0574-usa-crms",
        "gesla/crms0575-crms0575-usa-crms",
        "gesla/crms0576-crms0576-usa-crms",
        "gesla/crms0580-crms0580-usa-crms",
        "gesla/crms0581-crms0581-usa-crms",
        "gesla/crms0583-crms0583-usa-crms",
        "gesla/crms0584-crms0584-usa-crms",
        "gesla/crms0587-crms0587-usa-crms",
        "gesla/crms0588-crms0588-usa-crms",
        "gesla/crms0589-crms0589-usa-crms",
        "gesla/crms0590-crms0590-usa-crms",
        "gesla/crms0593-crms0593-usa-crms",
        "gesla/crms0595-crms0595-usa-crms",
        "gesla/crms0599-crms0599-usa-crms",
        "gesla/crms0600-crms0600-usa-crms",
        "gesla/crms0603-crms0603-usa-crms",
        "gesla/crms0604-crms0604-usa-crms",
        "gesla/crms0605-crms0605-usa-crms",
        "gesla/crms0608-crms0608-usa-crms",
        "gesla/crms0609-crms0609-usa-crms",
        "gesla/crms0610-crms0610-usa-crms",
        "gesla/crms0614-crms0614-usa-crms",
        "gesla/crms0615-crms0615-usa-crms",
        "gesla/crms0616-crms0616-usa-crms",
        "gesla/crms0618-crms0618-usa-crms",
        "gesla/crms0619-crms0619-usa-crms",
        "gesla/crms0622-crms0622-usa-crms",
        "gesla/crms0623-crms0623-usa-crms",
        "gesla/crms0624-crms0624-usa-crms",
        "gesla/crms0626-crms0626-usa-crms",
        "gesla/crms0630-crms0630-usa-crms",
        "gesla/crms0632-crms0632-usa-crms",
        "gesla/crms0633-crms0633-usa-crms",
        "gesla/crms0635-crms0635-usa-crms",
        "gesla/crms0638-crms0638-usa-crms",
        "gesla/crms0639-crms0639-usa-crms",
        "gesla/crms0641-crms0641-usa-crms",
        "gesla/crms0642-crms0642-usa-crms",
        "gesla/crms0644-crms0644-usa-crms",
        "gesla/crms0645-crms0645-usa-crms",
        "gesla/crms0647-crms0647-usa-crms",
        "gesla/crms0648-crms0648-usa-crms",
        "gesla/crms0650-crms0650-usa-crms",
        "gesla/crms0651-crms0651-usa-crms",
        "gesla/crms0655-crms0655-usa-crms",
        "gesla/crms0656-crms0656-usa-crms",
        "gesla/crms0658-crms0658-usa-crms",
        "gesla/crms0660-crms0660-usa-crms",
        "gesla/crms0661-crms0661-usa-crms",
        "gesla/crms0662-crms0662-usa-crms",
        "gesla/crms0663-crms0663-usa-crms",
        "gesla/crms0665-crms0665-usa-crms",
        "gesla/crms0669-crms0669-usa-crms",
        "gesla/crms0672-crms0672-usa-crms",
        "gesla/crms0677-crms0677-usa-crms",
        "gesla/crms0680-crms0680-usa-crms",
        "gesla/crms0682-crms0682-usa-crms",
        "gesla/crms0683-crms0683-usa-crms",
        "gesla/crms0684-crms0684-usa-crms",
        "gesla/crms0685-crms0685-usa-crms",
        "gesla/crms0687-crms0687-usa-crms",
        "gesla/crms0691-crms0691-usa-crms",
        "gesla/crms0693-crms0693-usa-crms",
        "gesla/crms0694-crms0694-usa-crms",
        "gesla/crms0697-crms0697-usa-crms",
        "gesla/crms0978-crms0978-usa-crms",
        "gesla/crms1024-crms1024-usa-crms",
        "gesla/crms1069-crms1069-usa-crms",
        "gesla/crms1100-crms1100-usa-crms",
        "gesla/crms1130-crms1130-usa-crms",
        "gesla/crms1205-crms1205-usa-crms",
        "gesla/crms1277-crms1277-usa-crms",
        "gesla/crms1409-crms1409-usa-crms",
        "gesla/crms1413-crms1413-usa-crms",
        "gesla/crms1446-crms1446-usa-crms",
        "gesla/crms1650-crms1650-usa-crms",
        "gesla/crms1738-crms1738-usa-crms",
        "gesla/crms1743-crms1743-usa-crms",
        "gesla/crms1838-crms1838-usa-crms",
        "gesla/crms1858-crms1858-usa-crms",
        "gesla/crms1965-crms1965-usa-crms",
        "gesla/crms2041-crms2041-usa-crms",
        "gesla/crms2154-crms2154-usa-crms",
        "gesla/crms2156-crms2156-usa-crms",
        "gesla/crms2166-crms2166-usa-crms",
        "gesla/crms2189-crms2189-usa-crms",
        "gesla/crms2219-crms2219-usa-crms",
        "gesla/crms2334-crms2334-usa-crms",
        "gesla/crms2418-crms2418-usa-crms",
        "gesla/crms2493-crms2493-usa-crms",
        "gesla/crms2568-crms2568-usa-crms",
        "gesla/crms2608-crms2608-usa-crms",
        "gesla/crms2614-crms2614-usa-crms",
        "gesla/crms2627-crms2627-usa-crms",
        "gesla/crms2634-crms2634-usa-crms",
        "gesla/crms2785-crms2785-usa-crms",
        "gesla/crms2825-crms2825-usa-crms",
        "gesla/crms2830-crms2830-usa-crms",
        "gesla/crms2854-crms2854-usa-crms",
        "gesla/crms2862-crms2862-usa-crms",
        "gesla/crms2881-crms2881-usa-crms",
        "gesla/crms2887-crms2887-usa-crms",
        "gesla/crms2939-crms2939-usa-crms",
        "gesla/crms2991-crms2991-usa-crms",
        "gesla/crms3054-crms3054-usa-crms",
        "gesla/crms3136-crms3136-usa-crms",
        "gesla/crms3166-crms3166-usa-crms",
        "gesla/crms3169-crms3169-usa-crms",
        "gesla/crms3296-crms3296-usa-crms",
        "gesla/crms3565-crms3565-usa-crms",
        "gesla/crms3590-crms3590-usa-crms",
        "gesla/crms3601-crms3601-usa-crms",
        "gesla/crms3617-crms3617-usa-crms",
        "gesla/crms3626-crms3626-usa-crms",
        "gesla/crms3639-crms3639-usa-crms",
        "gesla/crms3641-crms3641-usa-crms",
        "gesla/crms3650-crms3650-usa-crms",
        "gesla/crms3664-crms3664-usa-crms",
        "gesla/crms3667-crms3667-usa-crms",
        "gesla/crms3680-crms3680-usa-crms",
        "gesla/crms3784-crms3784-usa-crms",
        "gesla/crms3800-crms3800-usa-crms",
        "gesla/crms3913-crms3913-usa-crms",
        "gesla/crms3985-crms3985-usa-crms",
        "gesla/crms4014-crms4014-usa-crms",
        "gesla/crms4016-crms4016-usa-crms",
        "gesla/crms4045-crms4045-usa-crms",
        "gesla/crms4094-crms4094-usa-crms",
        "gesla/crms4103-crms4103-usa-crms",
        "gesla/crms4107-crms4107-usa-crms",
        "gesla/crms4110-crms4110-usa-crms",
        "gesla/crms4218-crms4218-usa-crms",
        "gesla/crms4245-crms4245-usa-crms",
        "gesla/crms4355-crms4355-usa-crms",
        "gesla/crms4406-crms4406-usa-crms",
        "gesla/crms4407-crms4407-usa-crms",
        "gesla/crms4448-crms4448-usa-crms",
        "gesla/crms4455-crms4455-usa-crms",
        "gesla/crms4529-crms4529-usa-crms",
        "gesla/crms4548-crms4548-usa-crms",
        "gesla/crms4551-crms4551-usa-crms",
        "gesla/crms4557-crms4557-usa-crms",
        "gesla/crms4572-crms4572-usa-crms",
        "gesla/crms4596-crms4596-usa-crms",
        "gesla/crms4626-crms4626-usa-crms",
        "gesla/crms4690-crms4690-usa-crms",
        "gesla/crms5003-crms5003-usa-crms",
        "gesla/crms5035-crms5035-usa-crms",
        "gesla/crms5116-crms5116-usa-crms",
        "gesla/crms5167-crms5167-usa-crms",
        "gesla/crms5255-crms5255-usa-crms",
        "gesla/crms5267-crms5267-usa-crms",
        "gesla/crms5373-crms5373-usa-crms",
        "gesla/crms5414-crms5414-usa-crms",
        "gesla/crms5452-crms5452-usa-crms",
        "gesla/crms5536-crms5536-usa-crms",
        "gesla/crms5672-crms5672-usa-crms",
        "gesla/crms5770-crms5770-usa-crms",
        "gesla/crms5845-crms5845-usa-crms",
        "gesla/crms5858-crms5858-usa-crms",
        "gesla/crms5992-crms5992-usa-crms",
        "gesla/crms6008-crms6008-usa-crms",
        "gesla/crms6038-crms6038-usa-crms",
        "gesla/crms6042-crms6042-usa-crms",
        "gesla/crms6088-crms6088-usa-crms",
        "gesla/crms6090-crms6090-usa-crms",
        "gesla/crms6209-crms6209-usa-crms",
        "gesla/crms6299-crms6299-usa-crms",
        "gesla/crms6301-crms6301-usa-crms",
        "gesla/crms6302-crms6302-usa-crms",
        "gesla/crms6303-crms6303-usa-crms",
        "gesla/crms6304-crms6304-usa-crms",
      ],
      handling: "dropped",
      error:
        "298 of GESLA 4.1's 340 CRMS records in Louisiana hold another CRMS site's surface-water series, an hour early, under their own site's name and position. Most hold one site's series throughout, often the next site in GESLA's own list of CRMS records (CRMS0153's record holds CRMS0154's series, CRMS0154's CRMS0156's, CRMS5414's CRMS5845's, CRMS6209's CRMS4014's), seven switch to yet another site in 2019 (CRMS1838's record holds CRMS2154 to 2019 and CRMS0661 after), and ten (CRMS0190, 0192, 0194, 0217, 0234, 0268, 2862, 3800, 5267 and 5373) hold an unidentified site's values that match no surface-water series in CPRA's export. Only the 40 records of `gesla-crms-hour-early` and the two marsh-well records (`gesla-crms0090-marsh-well`, `gesla-crms0128-marsh-well`) hold their own site. TICON-4's records fitted from these copies carry the wrong site's tide.",
      response:
        "The store lists the 298 records as inactive, with no products and no links, and never fetches them, as it does Uddevalla's (`gesla-uddevalla-is-arko`). No link joins them to a group, a link to one from an adapter's `same_as` or from `LINKS` is dropped, each is its own preferred series, and the TICON inventory doesn't offer them as GESLA copies. TICON's records fitted from them give no datums, since their tide is another site's. CPRA's own series (`crms`) carry every gauge the 288 matched records hold, and `ingest drop gesla` deletes their stored files. The ten unidentified records hold values the store has nowhere else, so their files stay (`KEEP_FILES`) and can still be read under their wrong names and positions, though the records are listed inactive with no products.",
      evidence:
        "Every GESLA CRMS record was compared with every `crms` series in the store, from CPRA's export of 8 November 2026, hour by hour to the millimeter, at GESLA's own times and an hour either way, for each year from 2014 to 2025 (after the GEOID12B switch, when the two sit on the same datum). 283 of the 298 records equal another site's series moved an hour later, on a median 95% of hours (52 to 100% a year, 24.1 million of 25.4 million hours, 3,279 record-years), and never their own site's. Five more (CRMS0554, 0556, 0575, 0599, 2041) correlate at r 1.00 with another site's series an hour later (CRMS0562, 0565, 0583, 0605, 2189) at a fixed offset, and ten (CRMS0190, 0192, 0194, 0217, 0234, 0268, 2862, 3800, 5267, 5373) match no `crms` series better than r 0.88. The 40 hour-early records equal their own site on 94 to 100% of hours a year once moved. GESLA's positions agree with CPRA's for the site each record is named for, so the values, not the names, are another site's. Within each stretch of GESLA's list of CRMS records, every matched record holds the series of the record a fixed number of places further on (two around CRMS0190, four around CRMS0550, five around CRMS5300). At that offset nine of the ten unidentified records fall on sites with no surface-water series in CPRA's export since 2014 (CRMS0194, 0197, 0200, 0219, 0241, 0273, 2991, 5672 and 5770), which is why they match nothing; CRMS3800's, where the list's order wraps, is unknown. CPRA's series are on time: USGS's own relays of two CRMS gauges, read from USGS's API with explicit UTC offsets, equal the store's `crms/CRMS0282-H01` (June 2024) and `crms/CRMS0061-H01` (January 2024) at the same times to 0.03 cm, and GESLA's CRMS0061 record, once moved an hour later, equals USGS's to the millimeter in June 2023. Matched by the store's cross-station level match of November 2026, which found GESLA's CRMS0153 equal to CRMS0154 an hour early at 0.03 cm.",
      // CRMS0153's record holds CRMS0154's series; CRMS0190's, an unidentified site's, which the store keeps.
      check: async (store) => {
        await dropped(
          store,
          "gesla/crms0153-crms0153-usa-crms",
          2021,
          "gesla/crms0061-crms0061-usa-crms",
        );
        await dropped(store, "gesla/crms0190-crms0190-usa-crms", 2020);
      },
    },
    {
      id: "gesla-datum-jumps",
      stations: [
        "gesla/cape_dor-240-can-meds",
        "gesla/mazatlan_flotador-16-mex-unam",
        "gesla/mazatlan_radar-16-mex-unam",
        "gesla/ominato-hd04-jpn-jodc_jcg",
        "gesla/gorge_at_craigflower_bc-7124-can-meds",
        "gesla/papeeteuhslctg_01minute-pap-fra-cmems",
        "gesla/tadotsu-7319-jpn-jodc_pahb",
        "gesla/soma-gs18-jpn-jodc_giaj",
        "gesla/ponce_de_leon_inlet_south-8721147-usa-noaa",
      ],
      handling: "flagged",
      error:
        "Some GESLA 4.1 records change datum partway through while every value stays flagged correct and usable, so a record mixes two zeros meters apart.",
      response:
        "The adapter checks every coastal record's raw levels for jumps of more than 0.75 m in the 30-day median, and flags each segment that sits more than 0.75 m from the record's longest segment as suspect, keeping GESLA's own flag in `source_flag`. The stations listed are the ones found so far; the check covers any other coastal record. `datumJumps` takes daily means of the usable values on days they span at least 12 hours of, finds where the median of the next 30 such days differs from the previous 30 days (as few as 5 near the record's ends) by more than 0.75 m, places the jump at the largest day-to-day step nearby (at least half of 0.75 m, since a jump partway through a day splits across two days), and flags every segment whose median is more than 0.75 m from the longest segment's. Values in another erratum's span are suspect already, so requalify leaves them out of the medians, and erratic readings, such as Holyhead's in February 2026, don't flag the sound ones around them. Rivers and lakes aren't checked, tidal ones included, since their floods move monthly medians that far: the check would flag 30% of the Connecticut at Hartford's values and 15% of the Columbia at Vancouver's. It leaves the earthquake steps at Ayukawa and Onahama (Tōhoku, 2011), Kaikōura and Wellington (2016) alone.",
      evidence:
        "Monthly means of the usable values (QC flag 1, use flag 1):\n\n| Record | Off segment | Main level |\n| --- | --- | --- |\n| Cape d'Or, MEDS 240 | 1965-06 to 1965-10: 23.5 to 32.3 m | 5.7 to 6.3 m, 1969 to 1979 |\n| Mazatlán float, UNAM 16 | 2021-06-20 to 2021-11-24: −0.1 to 1.5 m | 2.2 to 2.4 m |\n| Mazatlán radar, UNAM 16 | to 2021-11-25: 2.8 to 3.4 m | 2.2 to 2.6 m |\n| Ōminato, JCG HD04 | 1952: 3.6 to 3.8 m | 1.4 to 1.8 m, 1953 on |\n| Gorge at Craigflower, MEDS 7124 | 1969: 2.0 to 2.3 m | 0.8 m, 2011 |\n| Papeete, UHSLC's gauge, from CMEMS | 2010-09-14 to 2011-09-12: 1.43 to 1.52 m | 0.44 to 0.56 m, 2009 to 2012 |\n| Tadotsu, JODC 7319 | 2021 on: about 3.2 m | about 2.0 m, 2011 to 2020 |\n| Soma, JODC GS18 | 2015-09 on: about 3.6 m | about 2.7 m, 1973 to 2011 |\n| Ponce de Leon Inlet, NOAA 8721147 | 2006 to 2010: about 1.3 m | about −0.1 m, 2022 on |\n\nGESLA's metadata marks Cape d'Or and the Mazatlán float record \"Possible datum and quality control issues\", and Ōminato and Gorge at Craigflower \"Possible datum issues\", but leaves the values usable. The check found Ōminato and Gorge at Craigflower in a random sample of 80 coastal records, and nothing in the other 78. Papeete's CMEMS record of UHSLC's gauge (`papeeteuhslctg_01minute-pap-fra-cmems`) has the same 0.95 m step, on the same days, as REFMAR's own record of that gauge (erratum `refmar-papeete-uhslc-2010-offset`), and the check flags it in the store. GESLA's other Papeete records covering 2010 and 2011 (UHSLC's 015 and 015B, REFMAR's 383 and CMEMS's copy of it) don't have it.",
      check: async (store, e) => {
        // The entry has no span, so each record's off segment is one. Ōminato's runs from the record's start to 31 October 1952, and its values resume, clear, on 19 November.
        const ominato = "gesla/ominato-hd04-jpn-jodc_jcg";
        await flaggedSpan(store, { id: e.id, stations: null, since: null, until: "1952-11-01" }, [
          ominato,
        ]);
        const clear = await levels(store, ominato, "1952-11-19", "1952-11-20");
        if (clear.some((o) => o.flag >= Flag.suspect))
          throw new Error(`some of ${ominato}'s levels on 1952-11-19 are suspect`);
        await flaggedSpan(
          store,
          { id: e.id, stations: null, since: "2010-09-14", until: "2011-09-13" },
          ["gesla/papeeteuhslctg_01minute-pap-fra-cmems"],
        );
        // A year of each off segment of the records the store also splits at their originals.
        for (const [id, year] of [
          ["gesla/tadotsu-7319-jpn-jodc_pahb", 2022],
          ["gesla/soma-gs18-jpn-jodc_giaj", 2016],
          ["gesla/ponce_de_leon_inlet_south-8721147-usa-noaa", 2007],
        ] as const)
          await flaggedSpan(
            store,
            {
              id: e.id,
              stations: null,
              since: null,
              until: `${year + 1}-01-01`,
              days: [[`${year}-01-01`, `${year + 1}-01-01`]],
            },
            [id],
            { untilDay: false },
          );
      },
    },
    {
      id: "gesla-wewak-time-zone",
      stations: ["gesla/wewak-56070-png-bom"],
      handling: "avoided",
      error:
        "GESLA 4.1's Wewak record (BOM 56070, Papua New Guinea) says its times are UTC+1 (`TIME ZONE HOURS 1`, in the file's header and the metadata CSV), but its values are on UTC. It's the only record in the release that isn't labeled UTC.",
      response:
        "The adapter keeps Wewak's times as served, on UTC, and ignores the header's time zone. Any other record labeled off UTC is refused rather than converted.",
      evidence:
        "`scripts/clock-check.ts` on 1990, against UHSLC's TICON record for the same gauge (`wewak-063a-png-uhslc_rq`): as served, the series fits best at −10 minutes (r 0.962) and K1 at −5 minutes. Moved by the header's hour to UTC, it fits best at −70 minutes. UTC+1 isn't Papua New Guinea's time zone either (UTC+10).",
      // Kept on UTC, the record lines up with UHSLC's Wewak, not an hour off.
      check: (store, e) =>
        fits(store, station(e), "uhslc/063a", "1990-06-01", "1990-06-15", 0, [-60, 0, 60]),
    },
    {
      id: "gesla-uhslc-positions",
      stations: [
        "gesla/port_stanley-290a-gbr-uhslc_rq",
        "gesla/port_stanley-290-gbr-uhslc_fd",
        "gesla/port_stanley-290b-gbr-uhslc_rq",
        "gesla/meulaboh-914-idn-uhslc_fd",
        "gesla/acapulco_gro-316c-mex-uhslc_rq",
        "gesla/kaumalapau_hi-548a-usa-uhslc_rq",
        "gesla/thule_pituffik-808-dnk-uhslc_fd",
        "gesla/castletownbere-835-irl-uhslc_fd",
        "gesla/castletownsend-835a-irl-uhslc_rq",
        "gesla/langkawi-142a-mys-uhslc_rq",
        "gesla/sao_tome-225a-stp-uhslc_rq",
        "gesla/macae-719a-bra-uhslc_rq",
        "gesla/sadeng-417-idn-uhslc_fd",
        "gesla/ammassalik-297a-dnk-uhslc_rq",
        "gesla/port_sonara-816-cmr-uhslc_fd",
        "gesla/alotau-069a-png-uhslc_rq",
        "gesla/nouakchott-806-mrt-uhslc_fd",
        "gesla/inhambane-900-moz-uhslc_fd",
        "gesla/davao-372-phl-uhslc_fd",
        "gesla/bundaberg-332-aus-uhslc_fd",
        "gesla/ofunato-351-jpn-uhslc_fd",
        "gesla/st_helena-292-shn-uhslc_fd",
      ],
      handling: "corrected",
      error:
        "GESLA 4.1's copies of UHSLC series keep positions UHSLC had when GESLA copied them. UHSLC has corrected most of them since, and 22 records sit 5 to 112 km from their gauge, some at sea or inland.",
      response:
        "The station refresh moves each record to the gauge's position, listed with its source in `POSITIONS` in `src/positions.ts`. An entry applies only while GESLA still serves the position it was written against; a release that moves the record keeps GESLA's position, and the refresh reports the entry and fails the run until a person checks it. With the positions corrected, eleven GESLA records whose UHSLC links were dropped as 10 to 91 km apart link to UHSLC's series again.",
      evidence:
        "Positions are GESLA's and the gauge's, from UHSLC's current metadata unless the source says otherwise:\n\n| Record | GESLA | Gauge | Source of the gauge's position |\n| --- | --- | --- | --- |\n| Port Stanley 290A (1964–1974) | -52.7, -57.867 | -51.6903, -57.8649 | PSMSL Stanley (1082); UHSLC carries the same error (`uhslc-positions`) |\n| Port Stanley 290, 290B (1992 on) | -51.75, -57.933 | -51.6924, -57.8205 | PSMSL Stanley II (1796) |\n| Meulaboh 914 | 5.128, 96.132 | 4.1275, 96.1319 | IOC (meul) |\n| Acapulco 316C | 16.842, -99.852 | 16.8379, -99.903 | IOC (acap2) |\n| Kaumalapau 548A | 20.78, -156.9 | 20.79, -156.995 | CO-OPS 1614465, as GESLA's own 548 FD and NOAA records have it |\n| Thule 808 | 76, -68 | 76.5434, -68.8626 | IOC (thul) |\n| Castletownbere 835, 835A | 51.533, -9.183 | 51.6496, -9.9034 | IOC (cast); GESLA's is near Castletownshend, 51 km east |\n| Langkawi 142A | 6.87, 99.77 | 6.4305, 99.7629 | PSMSL (1676) |\n| São Tomé 225A | 0.017, 6.513 | 0.3483, 6.7367 | IOC (saot) |\n| Macaé 719A | -22.233, -41.467 | -22.385, -41.77 | GLOSS (352) |\n| Sadeng 417 | -8.5, 110.783 | -8.1902, 110.798 | IOC (sade) |\n| Ammassalik 297A | 65.6, -37 | 65.615, -37.625 | IOC (tasw) |\n| Port Sonara 816 | 4.217, 9.133 | 4.0067, 9.1267 | IOC (sona) |\n| Alotau 069A | -10.168, 150.453 | -10.3167, 150.4533 | PSMSL (1607) |\n| Nouakchott 806 | 18.1, -15.95 | 17.99, -16.0367 | UHSLC's FD and RQ series; GESLA's is 8 km inland |\n| Inhambane 900 | -23.917, 35.5 | -23.8683, 35.3767 | UHSLC's FD and RQ series, on Inhambane's waterfront |\n| Davao 372 (1998 on) | 7.083, 125.633 | 7.1537, 125.6629 | IOC (davo); GESLA's is PSMSL's older Davao gauge, which 372A keeps |\n| Bundaberg 332 | -24.833, 152.35 | -24.7667, 152.38 | PSMSL (1154) |\n| Ofunato 351 | 39.067, 141.717 | 39.0167, 141.75 | JMA (jma/OF) and IOC (ofun) |\n| St Helena 292 | -15.967, -5.7 | -15.9167, -5.7167 | IOC (sthl2) |\n\nAmbon 133, Sabang 123 and Davao 372A also disagree with UHSLC by 5 to 7 km, but other sources don't settle which is right, so they're kept as served. slackwater-database tracks the same positions in TICON's copies in [openwatersio/slackwater-database#375](https://github.com/openwatersio/slackwater-database/issues/375). Among the 22, Meulaboh sits 111 km north of its gauge and Langkawi 49 km north, in Thailand.",
      check: atPositions,
    },
    {
      id: "gesla-uddevalla-is-arko",
      stations: ["gesla/uddevalla-2541-swe-smhi"],
      since: "2014-04-02",
      until: "2026-06-18",
      handling: "dropped",
      error:
        "GESLA 4.1's Uddevalla record (`uddevalla-2541-swe-smhi`) holds Arkö's data. Its rows are identical to `arko-2545-swe-smhi`, from a Baltic gauge 300 km east, so it has no Skagerrak tide and carries Arkö's mean level. TICON-4's Uddevalla record, fitted from it, has the same error.",
      response:
        "SMHI's own series (`smhi/2541`) and GESLA's CMEMS copy (`gesla/uddevalla-udd-swe-cmems`) carry Uddevalla. The store lists it as inactive, with no products and no links, and never fetches it. No link joins it to a group, a link to it from an adapter's `same_as` or from `LINKS` is dropped, it is its own preferred series, and the TICON inventory doesn't offer it as a GESLA copy.",
      evidence:
        "The data rows of the two files from GESLA's CloudFront links are byte-identical, and both match the store's `smhi/2545` (Arkö) to 0 mm on all 98,855 shared hours. Against SMHI's own Uddevalla series they correlate at r 0.19 to 0.36 hourly. SMHI's Uddevalla matches GESLA's CMEMS copy to 0 mm and nearby Stenungsund at r 0.98. The record starts at Arkö's first hour (2014-04-02), not Uddevalla's (2010-12-15). TICON-4's two records have identical constants (M2 0.008 m) and MSL (0.108 m), while TICON-4's CMEMS Uddevalla has M2 0.141 m. Of GESLA's 71 SMHI records, this is the only one whose start disagrees with SMHI's station of the same ID.",
      check: (store, e) => dropped(store, station(e), 2015, "gesla/arko-2545-swe-smhi"),
    },
    {
      id: "gesla-usgs-nj-2003-daylight-time",
      stations: [
        "gesla/absecon_creek_at_absecon_nj-1410510-usa-usgs",
        "gesla/barnegat_bay_at_barnegat_light_nj-1409125-usa-usgs",
        "gesla/barnegat_bay_at_mantoloking_nj-1408168-usa-usgs",
        "gesla/cape_may_harbor_at_cape_may_nj-1411390-usa-usgs",
        "gesla/cohansey_river_at_greenwich_nj-1413038-usa-usgs",
        "gesla/east_thorofare_at_ship_bottom_nj-1409146-usa-usgs",
      ],
      since: "2003-04-06",
      until: "2003-05-10",
      handling: "flagged",
      error:
        "GESLA's records of six USGS tide gauges in New Jersey run an hour late from 6 April to 9 May 2003, starting the day daylight saving time began.",
      response:
        "6 April to 9 May 2003 is flagged `suspect` at the six gauges, keeping GESLA's own flag as `source_flag`.",
      evidence:
        "Found by the cross-station checks in `scripts/cross-check.ts` ([#121](https://github.com/openwatersio/stillwell/pull/121)), November 2026: the tide-timing check put all six 49 to 71 minutes late in the windows from 8 April to 8 May 2003, and nowhere near that before or after. Day by day, Cape May Harbor's tide best matches CO-OPS's Atlantic City (`coops/8534720`) at a 60-minute lag before 6 April and after 9 May, and at 120 minutes between. The store's own USGS series of these gauges start later, so only GESLA's records hold the span.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-unam-carmen-number",
      stations: ["gesla/ciudadcarmen_radar-4-mex-unam"],
      handling: "corrected",
      error:
        "GESLA 4.1 and TICON-4 number SMN's Ciudad del Carmen radar record 4 (`ciudadcarmen_radar-4-mex-unam`), which is Celestún's station number. SMN numbers Ciudad del Carmen 5.",
      response:
        "The record links to `unam/5-radar`, SMN's Ciudad del Carmen radar, not to Celestún's station 4.",
      evidence:
        "SMN's station menu lists Ciudad del Carmen as station 5 and Celestún as station 4, and GESLA's Celestún records (`celestun_radar-4-mex-unam`, `celestun_flotador-4-mex-unam`) also carry 4.",
      check: async (store, e) => {
        const id = station(e);
        const row = (await store.rows("stations.parquet")).find((r) => r.id === id);
        if (!row) throw new Error(`stations.parquet doesn't list ${id}`);
        const sameAs = (row.same_as as { items: string[] }).items;
        if (!sameAs.includes("unam/5-radar") || sameAs.some((s) => s.startsWith("unam/4-")))
          throw new Error(`${id} is linked to ${sameAs.join(", ") || "nothing"}`);
      },
    },
    {
      id: "gesla-crms0008-marsh-well",
      stations: ["gesla/crms0008-crms0008-usa-crms"],
      since: "2008-01-25",
      until: "2011-11-15",
      handling: "flagged",
      error:
        "GESLA's CRMS0008 record holds the site's marsh well (`CRMS0008-W01`), which measures water in the marsh soil, from 25 January 2008 to 14 November 2011, and the site's surface-water gauge (`CRMS0008-H01`) after it, all as one surface-water record.",
      response:
        "25 January 2008 to 14 November 2011 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 14 November 2011 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 32,879 hours equals `CRMS0008-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.171 m below it. From its next value the record equals `CRMS0008-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0058-marsh-well",
      stations: ["gesla/crms0058-crms0058-usa-crms"],
      since: "2007-06-19",
      until: "2011-06-17",
      handling: "flagged",
      error:
        "GESLA's CRMS0058 record holds the site's marsh well (`CRMS0058-W01`), which measures water in the marsh soil, from 19 June 2007 to 16 June 2011, and the site's surface-water gauge (`CRMS0058-H01`) after it, all as one surface-water record.",
      response:
        "19 June 2007 to 16 June 2011 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 16 June 2011 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 33,660 hours equals `CRMS0058-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.155 m below it. From its next value the record equals `CRMS0058-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0059-marsh-well",
      stations: ["gesla/crms0059-crms0059-usa-crms"],
      since: "2007-06-21",
      until: "2012-01-18",
      handling: "flagged",
      error:
        "GESLA's CRMS0059 record holds the site's marsh well (`CRMS0059-W01`), which measures water in the marsh soil, from 21 June 2007 to 17 January 2012, and the site's surface-water gauge (`CRMS0059-H01`) after it, all as one surface-water record.",
      response:
        "21 June 2007 to 17 January 2012 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 17 January 2012 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 35,734 hours equals `CRMS0059-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.110 m below it. From its next value the record equals `CRMS0059-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0065-marsh-well",
      stations: ["gesla/crms0065-crms0065-usa-crms"],
      since: "2008-01-28",
      until: "2011-06-18",
      handling: "flagged",
      error:
        "GESLA's CRMS0065 record holds the site's marsh well (`CRMS0065-W01`), which measures water in the marsh soil, from 28 January 2008 to 17 June 2011, and the site's surface-water gauge (`CRMS0065-H01`) after it, all as one surface-water record.",
      response:
        "28 January 2008 to 17 June 2011 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 17 June 2011 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 28,097 hours equals `CRMS0065-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.271 m below it. From its next value the record equals `CRMS0065-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0089-marsh-well",
      stations: ["gesla/crms0089-crms0089-usa-crms"],
      since: "2007-06-21",
      until: "2011-06-18",
      handling: "flagged",
      error:
        "GESLA's CRMS0089 record holds the site's marsh well (`CRMS0089-W01`), which measures water in the marsh soil, from 21 June 2007 to 17 June 2011, and the site's surface-water gauge (`CRMS0089-H01`) after it, all as one surface-water record.",
      response:
        "21 June 2007 to 17 June 2011 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 17 June 2011 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 34,245 hours equals `CRMS0089-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.155 m below it. From its next value the record equals `CRMS0089-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0090-marsh-well",
      stations: ["gesla/crms0090-crms0090-usa-crms"],
      since: "2007-06-21",
      until: "2025-04-11",
      handling: "flagged",
      error:
        "GESLA's CRMS0090 record holds the site's marsh well (`CRMS0090-W01`), which measures water in the marsh soil, over the whole record, 21 June 2007 to 10 April 2025, as a surface-water gauge. CPRA's export has no surface-water gauge at the site. The record is also an hour early, as the 40 in `gesla-crms-hour-early` are.",
      response:
        "The whole record is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Its times are kept as served.",
      evidence:
        "Moved an hour later, all 151,805 of its hours equal `CRMS0090-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.119 m below it before October 2013 and level with it from then on. At GESLA's own times they match on 45 to 51% of hours, those when the slow-moving well doesn't change.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0114-marsh-well",
      stations: ["gesla/crms0114-crms0114-usa-crms"],
      since: "2007-10-29",
      until: "2013-03-08",
      handling: "flagged",
      error:
        "GESLA's CRMS0114 record holds the site's marsh well (`CRMS0114-W01`), which measures water in the marsh soil, from 29 October 2007 to 7 March 2013, and the site's surface-water gauge (`CRMS0114-H01`) after it, all as one surface-water record.",
      response:
        "29 October 2007 to 7 March 2013 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 7 March 2013 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 45,513 hours equals `CRMS0114-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.085 m below it. From its next value the record equals `CRMS0114-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0115-marsh-well",
      stations: ["gesla/crms0115-crms0115-usa-crms"],
      since: "2007-10-29",
      until: "2008-09-10",
      handling: "flagged",
      error:
        "GESLA's CRMS0115 record holds the site's marsh well (`CRMS0115-W01`), which measures water in the marsh soil, from 29 October 2007 to 9 September 2008, and the site's surface-water gauge (`CRMS0115-H01`) after it, all as one surface-water record.",
      response:
        "29 October 2007 to 9 September 2008 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 9 September 2008 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 7,436 hours equals `CRMS0115-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.113 m below it. From its next value the record equals `CRMS0115-H01` at the same offset.",
      // The record has no values from 10 September 2008 to 8 April 2009.
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0117-marsh-well",
      stations: ["gesla/crms0117-crms0117-usa-crms"],
      since: "2007-10-29",
      until: "2013-03-07",
      handling: "flagged",
      error:
        "GESLA's CRMS0117 record holds the site's marsh well (`CRMS0117-W01`), which measures water in the marsh soil, from 29 October 2007 to 6 March 2013, and the site's surface-water gauge (`CRMS0117-H01`) after it, all as one surface-water record.",
      response:
        "29 October 2007 to 6 March 2013 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 6 March 2013 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 42,971 hours equals `CRMS0117-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.177 m below it. From its next value the record equals `CRMS0117-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0120-marsh-well",
      stations: ["gesla/crms0120-crms0120-usa-crms"],
      since: "2007-10-29",
      until: "2009-08-19",
      handling: "flagged",
      error:
        "GESLA's CRMS0120 record holds the site's marsh well (`CRMS0120-W01`), which measures water in the marsh soil, from 29 October 2007 to 18 August 2009, and the site's surface-water gauge (`CRMS0120-H01`) after it, all as one surface-water record.",
      response:
        "29 October 2007 to 18 August 2009 is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Errata spans are whole days, so the surface-water values of 18 August 2009 are flagged too.",
      evidence:
        "Once `gesla-crms-hour-early` moves it, every one of the span's 8,875 hours equals `CRMS0120-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, 0.119 m below it. From its next value the record equals `CRMS0120-H01` at the same offset.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-crms0128-marsh-well",
      stations: ["gesla/crms0128-crms0128-usa-crms"],
      since: "2013-10-01",
      until: "2025-04-24",
      handling: "flagged",
      error:
        "GESLA's CRMS0128 record holds the site's marsh well (`CRMS0128-W01`), which measures water in the marsh soil, over the whole record, 1 October 2013 to 23 April 2025, as a surface-water gauge. The site's surface-water gauge, `CRMS0128-H01`, ends in October 2012, a year before the record starts. The record is also an hour early, as the 40 in `gesla-crms-hour-early` are.",
      response:
        "The whole record is flagged `suspect`, keeping GESLA's own flag as `source_flag`. Its times are kept as served.",
      evidence:
        "Moved an hour later, all 90,749 of its hours equal `CRMS0128-W01`'s adjusted elevation in CPRA's export of 8 November 2026 to the millimeter, level with it. At GESLA's own times they match on 45 to 51% of hours, those when the slow-moving well doesn't change.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-ttw-longitudes",
      stations: [
        "gesla/boat_cove-rbct-nzl-ttw",
        "gesla/fishing_rock-rfrt-nzl-ttw",
        "gesla/owenga-chit-nzl-ttw",
      ],
      handling: "kept",
      error:
        "GESLA 4.1 gives Boat Cove and Fishing Rock (Raoul Island) longitudes of 177.9°E, and Owenga (Chatham Islands) 176.37°E, where LINZ's READMEs give 177.89°W, 177.90°W and 176.37°W. Each record sits about 410 to 580 km from its gauge, on the wrong side of the antimeridian.",
      response:
        "The three records keep GESLA's positions. Each is linked to LINZ's gauge by decision in `LINKS` (`src/same-as.ts`), so the copy rule's distance limit doesn't leave it unlinked.",
      evidence:
        "LINZ's READMEs for RBCT, RFRT and CHIT, November 2026; the three GESLA TTW records' positions in the store's list.",
      // Kept east of the antimeridian, and linked to LINZ's gauge by decision.
      check: async (store, e) => {
        const rows = await store.rows("stations.parquet");
        for (const id of e.stations!) {
          const linz = `linz/${id.split("-")[1]!.toUpperCase()}`;
          const row = rows.find((r) => r.id === id);
          if (!row) throw new Error(`stations.parquet doesn't list ${id}`);
          if (!((row.lon as number) > 0))
            throw new Error(`${id} is listed at ${String(row.lon)}°, not GESLA's east longitude`);
          if (!(row.same_as as { items: string[] }).items.includes(linz))
            throw new Error(`${id} isn't linked to ${linz}`);
        }
      },
    },
    {
      id: "gesla-fill-values",
      stations: [
        "gesla/arun_platform-arn-gbr-cco",
        "gesla/arunplatformtg-aru-gbr-cmems",
        "gesla/awgtg-awg-nld-cmems",
        "gesla/bayonnepontblanctg_05minute-bay-fra-cmems",
        "gesla/brighton-btn-gbr-cco",
        "gesla/brightontg-bri-gbr-cmems",
        "gesla/cape_roberts-robt-nzl-ttw",
        "gesla/deal_pier-dlp-gbr-cco",
        "gesla/dealpiertg-dea-gbr-cmems",
        "gesla/exmouth-exm-gbr-cco",
        "gesla/exmouthtg-exm-gbr-cmems",
        "gesla/hastings_pier-hgp-gbr-cco",
        "gesla/hastingspiertg-has-gbr-cmems",
        "gesla/idsl_ceuta-ids-esp-cmems",
        "gesla/k141tg-k14-nld-cmems",
        "gesla/l91tg-l91-nld-cmems",
        "gesla/marienleuchtetg-mar-deu-cmems",
        "gesla/pontseudretg_05minute-pon-fra-cmems",
        "gesla/saint_pierre_et_miquelon-115-fra-refmar",
        "gesla/saintpierreetmiquelontg_60minute-sai-fra-cmems",
        "gesla/sandown_pier-sdp-gbr-cco",
        "gesla/sandownpiertg-san-gbr-cmems",
        "gesla/scarborough-sca-gbr-cco",
        "gesla/scarboroughtg-sca-gbr-cmems",
        "gesla/secondseverncrossingtg-sec-gbr-cmems",
        "gesla/severn_bridge-ssc-gbr-cco",
        "gesla/swanage_pier-swp-gbr-cco",
        "gesla/swanagepiertg-swa-gbr-cmems",
        "gesla/teignbridgepiertg-tei-gbr-cmems",
        "gesla/teignmouth_pier-tnp-gbr-cco",
        "gesla/villefranquetg_05minute-vil-fra-cmems",
      ],
      since: "2008-01-01",
      handling: "dropped",
      error:
        "These 31 GESLA records hold levels no gauge can read, outside the store's span of −500 to 9,000 m, as values rather than as GESLA's null of −99.9999: 42,040 values in 142 record-years from 2008 to 2026. Most are fill values: 999,999.06 m in CMEMS's AWG, K14 and L9 records, 99,999.01 m at Ceuta, −9,999.99 m at Pont Seudre, −10,000 m at Bayonne and Villefranque, and −6,999 m in Toitū Te Whenua's Cape Roberts. The CCO and CMEMS records of England's regional coastal monitoring gauges (Arun Platform, Brighton, Deal Pier, Exmouth, Hastings Pier, Sandown Pier, Scarborough, Second Severn Crossing, Swanage Pier and Teignmouth) hold hundreds of different values from about −1.05 × 10¹¹ m to 214,000 m, and Marienleuchte's and Saint-Pierre-et-Miquelon's records similar ones.",
      response:
        "The adapter leaves out a value outside the store's span (`SPAN_M` in src/span.ts) as missing, as it does GESLA's null, counts them, and requalify drops any the store holds. Backfill writes a year of nothing else as its rows flagged `bad`, and requalify and compaction keep such a file, with a warning.",
      evidence:
        "November 2026. A scan of the range of levels in every one of the store's GESLA and CMEMS year files (145,149 files) found 205 holding a level outside the span, which were then read in full; each of them also has a `bad` value, as QC flags every level outside the span.",
      // Cape Roberts' −6,999 m, most of its 2010, are left out, or kept flagged bad where nothing else is left.
      check: (store) => impossibleDropped(store, "gesla/cape_roberts-robt-nzl-ttw", 2010),
    },
    {
      id: "gesla-kornwerderzand-2025-10-05-ramp",
      stations: [
        "gesla/kornwerderzandbuitentg-kor-nld-cmems",
        "gesla/kornwerderzandtg-kor-nld-cmems",
      ],
      since: "2025-10-05",
      until: "2025-10-06",
      from: "2025-10-05T04:40Z",
      to: "2025-10-05T08:50Z",
      handling: "flagged",
      error:
        "GESLA's CMEMS records of Kornwerderzand fall slowly from 1.60 m at 04:40 UTC to 1.49 m at 08:30 UTC on 5 October 2025, with GESLA's good flag, through a storm high water of about 2.75 m, as CMEMS's own records do.",
      response:
        "5 October 2025 is flagged `suspect` from 04:40 to before 08:50 UTC in both CMEMS records, keeping GESLA's own flag as `source_flag`. GESLA's RWS record (`gesla/kornwerderzand_waddenzee_buitenhaven-kor-nld-rws`) reads the storm as RWS does, so it isn't listed.",
      evidence:
        "In the store, checked in November 2026: both records hold the same 10-minute values as CMEMS's on that morning (erratum `cmems-kornwerderzand-2025-10-05-ramp`), 1.59 m at 05:00 UTC and 1.49 m at 08:30 UTC, while GESLA's RWS record reads 2.75 m and 1.83 m and RWS Harlingen peaks at 2.86 m at 05:30 UTC. GESLA's CMEMS records rise again from 08:40 UTC and match the RWS record from 08:50 UTC. They end on 2026-05-31, before CMEMS's July 2026 offsets. Read from the store in December 2026: both records equal RWS's own again from 08:50 UTC, 1.72 m.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-scott-base-ttw-nzdt-2023",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2023-11-24",
      until: "2024-10-29",
      handling: "corrected",
      error:
        "From the logger's reinstallation on 25 November 2023 to late October 2024, the Toitū Te Whenua record of Scott Base is on UTC+13, not the New Zealand Standard Time (UTC+12) of the rest of the record (erratum `gesla-scott-base-ttw-nzst`), so after the 12-hour move its times are an hour late: the height labeled T was measured at T − 13 h UTC. The labels of 29 to 31 October 2024, in which the clock changed back, can't be placed (erratum `gesla-scott-base-ttw-clock-2024-10`).",
      response:
        "The adapter moves the record's times 13 hours earlier from labels of 25 November 2023 to before 29 October 2024.",
      evidence:
        "November 2026. The record's hourly values equal the `linz` source's Scott Base levels at the same minute at a lag of one hour from December 2023 to October 2024 (83% of 8,693 hours of 2024 within 1.5 mm, against 18% at none), and at none in 2016 to 2022. Against Cape Roberts' record (UTC) the phases of K1, O1, M2 and S2 are 9, 9, 12 and 19 degrees at UTC+13 and -7, -5, -19 and -11 at UTC+12 over the span.",
      // Moved 13 hours, the record lines up with the `linz` source's Scott Base, which it moves the same.
      check: (store, e) =>
        fits(store, station(e), "linz/SCOT", "2024-03-01", "2024-03-15", 0, [-60, 0, 60]),
    },
    {
      id: "gesla-scott-base-ttw-clock-2024-10",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2024-10-28",
      until: "2024-11-01",
      handling: "flagged",
      error:
        "The Toitū Te Whenua record of Scott Base changes from UTC+13 to UTC+12 on a day from 29 to 31 October 2024, and its labels run on without a break, so the clock of those three days can't be settled: the fit of the tide moves from UTC+13 on 28 October to UTC+12 on 1 November.",
      response:
        "The labels of 29 to 31 October 2024 are moved 12 hours earlier and flagged `suspect`, keeping the source's own flag as `source_flag`. The `linz` source leaves those days out (erratum `linz-scott-base-clock`).",
      evidence:
        "November 2026. Daily fits of the tide against the prediction from UHSLC's Scott Base (`uhslc/663a`) favor UTC+13 until 28 October, are even on the 29th to 31st (by 0.013 m, 0.017 m the other way and 0.004 m), and favor UTC+12 from 1 November.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-scott-base-ttw-held-2016",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2016-03-02",
      until: "2016-03-30",
      handling: "flagged",
      error:
        "From 06:00 UTC on 2 March to 00:00 on 29 March 2016 the Toitū Te Whenua record of Scott Base holds one value for all 643 hours, the last before the gauge failed, where LINZ's files have no levels. These aren't measurements: a tide at Scott Base changes by up to 0.05 m an hour.",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay. The `linz` source's Scott Base series is the measured record and has no values in these gaps.",
      evidence:
        "The store's 2016 file, November 2026: all 643 hourly steps are 0.000 m; the `linz` source's Scott Base has no level from 3 March to 29 March.",
      // `gesla-scott-base-ttw-failed-2016` flags the days before it.
      check: (store, e) => flaggedSpan(store, { ...e, since: "2016-02-28" }),
    },
    {
      id: "gesla-scott-base-ttw-held-2022",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2022-03-09",
      until: "2022-10-31",
      handling: "flagged",
      error:
        "From 02:00 UTC on 9 March to 23:00 UTC on 30 October 2022 the Toitū Te Whenua record of Scott Base holds one value, changing by at most 0.0001 m an hour, for all 5,662 hours, where LINZ's file has no levels. These aren't measurements: a tide at Scott Base changes by up to 0.05 m an hour, and the record is flagged good throughout.",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay. The `linz` source's Scott Base series is the measured record and has no values in these gaps.",
      evidence:
        "The store's 2022 file, November 2026: every hourly step is 0.0000 to 0.0001 m; the `linz` source's Scott Base has no level from 9 March to 30 October 2022.",
      // `gesla-scott-base-ttw-failed-2022` flags the days before it, and GESLA flags 31 October's afternoon bad.
      check: (store, e) => flaggedSpan(store, { ...e, since: "2022-03-06" }),
    },
    {
      id: "gesla-scott-base-ttw-held-2023-08",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2023-08-02",
      until: "2023-11-25",
      handling: "flagged",
      error:
        "From 03:00 UTC on 2 August to 11:00 on 24 November 2023, the gauge's failure and its reinstallation, the Toitū Te Whenua record of Scott Base changes by 0.0001 to 0.0002 m an hour for all 2,745 hours. These aren't measurements: a tide at Scott Base changes by up to 0.05 m an hour, and the record is flagged good throughout.",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay. The `linz` source's Scott Base series is the measured record and has no values in these gaps.",
      evidence:
        "The store's 2023 file, November 2026: every hourly step in the span is between -0.0002 and -0.0001 m; LINZ's file has no levels from 2 August to 25 November (erratum `linz-scott-base-clock` for its labels). The span's first and last day also hold the hours either side, which are measured.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-scott-base-ttw-held-2023-12",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2023-11-30",
      until: "2024-01-01",
      handling: "flagged",
      error:
        "From 12:00 UTC on 30 November to 10:00 on 31 December 2023 the Toitū Te Whenua record of Scott Base falls by 0.0004 to 0.0005 m an hour for all 743 hours, from 2.48 m to 2.27 m, where LINZ's files have measured levels from 10 December. These aren't measurements: a tide at Scott Base changes by up to 0.05 m an hour, and the record is flagged good throughout.",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay. The `linz` source's Scott Base series is the measured record and has no values in these gaps.",
      evidence:
        "The store's 2023 file, November 2026: every hourly step in the span is between -0.0005 and -0.0004 m. For the 528 hours from 10 to 31 December that the `linz` source also holds, the correlation with its levels is 0.06 at lags of -3 to +3 hours, the mean absolute difference 0.30 m, and LINZ's range 1.39 m against 0.47 m. The span's first day also holds measured hours.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-scott-base-ttw-failed-2016",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2016-02-28",
      until: "2016-03-02",
      handling: "flagged",
      error:
        "The Toitū Te Whenua record of Scott Base holds the gauge's failed readings as LINZ's file does (0.01 to 0.4 m from 23:00 UTC on 28 February), some as levels flagged correct and usable, where the `linz` source leaves them out (erratum `linz-scott-base-step-2016`).",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay.",
      evidence:
        "November 2026. The record's hourly values in the span equal the `linz` source's raw levels at the same hour, every hour both hold, in the store's 2016 to 2022 files.",
      // `gesla-scott-base-ttw-held-2016` flags the days after it.
      check: (store, e) => flaggedSpan(store, { ...e, until: "2016-03-30" }),
    },
    {
      id: "gesla-scott-base-ttw-failed-2018-12",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2018-12-13",
      until: "2018-12-19",
      handling: "flagged",
      error:
        "The Toitū Te Whenua record of Scott Base holds the gauge's failed readings as LINZ's file does (spikes to 0.02 m and a constant 2.10 m from 09:35 UTC on 13 December to 19:55 on 18 December), some as levels flagged correct and usable, where the `linz` source leaves them out (erratum `linz-scott-base-stuck-2018-12`).",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay.",
      evidence:
        "November 2026. The record's hourly values in the span equal the `linz` source's raw levels at the same hour, every hour both hold, in the store's 2016 to 2022 files.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-scott-base-ttw-failed-2019",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2019-02-24",
      until: "2019-11-04",
      handling: "flagged",
      error:
        "The Toitū Te Whenua record of Scott Base holds the gauge's failed readings as LINZ's file does (0.01 m, with spells of 7.999 m, from about 12:00 UTC on 24 February to 01:00 UTC on 3 November), some as levels flagged correct and usable, where the `linz` source leaves them out (erratum `linz-scott-base-step-2019`).",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay.",
      evidence:
        "November 2026. The record's hourly values in the span equal the `linz` source's raw levels at the same hour, every hour both hold, in the store's 2016 to 2022 files.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-scott-base-ttw-failed-2020",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2020-01-25",
      until: "2020-05-13",
      handling: "flagged",
      error:
        "The Toitū Te Whenua record of Scott Base holds the gauge's failed readings as LINZ's file does (0.27, 0.03, 0.000 and 0.01 m from 06:40 UTC on 25 January to 04:05 UTC on 12 May), some as levels flagged correct and usable, where the `linz` source leaves them out (erratum `linz-scott-base-step-2020`).",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay.",
      evidence:
        "November 2026. The record's hourly values in the span equal the `linz` source's raw levels at the same hour, every hour both hold, in the store's 2016 to 2022 files.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "gesla-scott-base-ttw-failed-2021",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2021-03-16",
      until: "2021-11-18",
      handling: "flagged",
      error:
        "The Toitū Te Whenua record of Scott Base holds the gauge's failed readings as LINZ's file does (a drift from 1.5 to 0.1 m with a shrunken tide, from 19:45 UTC on 16 March to 01:45 UTC on 17 November), some as levels flagged correct and usable, where the `linz` source leaves them out (erratum `linz-scott-base-step-2021`).",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay.",
      evidence:
        "November 2026. The record's hourly values in the span equal the `linz` source's raw levels at the same hour, every hour both hold, in the store's 2016 to 2022 files.",
      // `linz-scott-base-unreliable-2021` flags the days before it.
      check: (store, e) => flaggedSpan(store, e, undefined, { sinceDay: false }),
    },
    {
      id: "gesla-scott-base-ttw-failed-2022",
      stations: ["gesla/scott_base_antarctica-scot-nzl-ttw"],
      since: "2022-03-06",
      until: "2022-03-09",
      handling: "flagged",
      error:
        "The Toitū Te Whenua record of Scott Base holds the gauge's failed readings as LINZ's file does (0.01 to 0.04 m and a spell of 8.0 m from 08:15 UTC on 6 March to 01:45 on the 8th), some as levels flagged correct and usable, where the `linz` source leaves them out (erratum `linz-scott-base-step-2022`).",
      response:
        "The span is flagged `suspect`, keeping the source's own flag as `source_flag`. The GESLA adapter can't drop a span, so the values stay.",
      evidence:
        "November 2026. The record's hourly values in the span equal the `linz` source's raw levels at the same hour, every hour both hold, in the store's 2016 to 2022 files.",
      // `gesla-scott-base-ttw-held-2022` flags the days after it, and GESLA flags 31 October's afternoon bad.
      check: (store, e) => flaggedSpan(store, { ...e, until: "2022-10-31" }),
    },
    {
      id: "gesla-sciacca-position",
      stations: ["gesla/sciacca-sci-ita-ispra"],
      handling: "corrected",
      error:
        "GESLA 4.1 places its ISPRA record of Sciacca at 37.2212, 13.0765, 31 km south of the gauge and at sea. The longitude is right.",
      response:
        "The station refresh moves the record to ISPRA's position for the gauge, in `POSITIONS` in `src/positions.ts`, as it does for GESLA's UHSLC records (erratum `gesla-uhslc-positions`). The entry applies only while GESLA still serves the position it was written against. With the position corrected, the record links to ISPRA's series and Copernicus's copy of the gauge.",
      evidence:
        "ISPRA's RDF dump gives its Sciacca tide gauge at 37.50454, 13.07646, and Copernicus's In Situ TAC lists RMN-Sciacca at 37.5045, 13.0765; GESLA's own record of the Copernicus copy (`gesla/rmn_sciacca-rmn-ita-cmems`) is at 37.5045, 13.0765. Only GESLA's ISPRA record differs, checked in November 2026.",
      check: atPositions,
    },
    {
      id: "gesla-liberty-island-2015-2019-zero",
      stations: ["gesla/liberty_island_at_approx_cntr_s_end-lib-usa-cdwr"],
      since: "2015-01-30",
      until: "2019-10-09",
      handling: "flagged",
      error:
        "GESLA's copy of CDEC's Liberty Island stage from January 2015 to 8 October 2019 reads 5.19 m higher than on the zero its later values are on (erratum `cdec-lib-2019-zero`).",
      response:
        "30 January 2015 to 8 October 2019 is flagged `suspect`, keeping GESLA's own flag in `source_flag`, since GESLA's record has one datum.",
      evidence:
        "The copy's values equal CDEC's within 5 mm at all but 20 of the 108,372 times the two share, from December 2010 to May 2025.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // The days before are flagged by erratum `cdec-lib-early-zero-moves`.
        await flaggedSpan(store, e, e.stations!, { sinceDay: false });
      },
    },
    {
      id: "gesla-soma-2011-zero",
      stations: ["gesla/soma-gs18-jpn-jodc_giaj"],
      since: "2011-06-15",
      until: "2015-09-01",
      handling: "flagged",
      error:
        "GESLA's copy of JODC's Soma record from June 2011 to August 2015 is on other zeros than its values before the 2011 tsunami (erratum `jodc-soma-zero-moves`).",
      response:
        "15 June 2011 to 31 August 2015 is flagged `suspect`, keeping GESLA's own flag in `source_flag`. The step of about 0.7 m in 2011 is under what the jump check (erratum `gesla-datum-jumps`) catches; the check flags the values from September 2015 on.",
      evidence: "The copy's values equal JODC's at all 427,813 times the two share.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // The days after are flagged by the jump check (erratum `gesla-datum-jumps`).
        await flaggedSpan(store, e, e.stations!, { untilDay: false });
      },
    },
    {
      id: "gesla-ullapool-2017-offset",
      stations: ["gesla/ullapool-ull-gbr-bodc", "gesla/ullapool-ull-gbr-cmems"],
      since: "2017-04-07",
      until: "2022-04-14",
      handling: "flagged",
      error:
        "GESLA's Ullapool levels from 7 April 2017 to 13 April 2022 are on a zero that reads about 14 cm higher than the rest of the record, and many are flagged good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. A split would leave GESLA's datum-jump check unable to judge either part, and CMEMS's record keeps these readings on a datum epoch of their own (erratum `cmems-ullapool-2017-zero`).",
      evidence:
        "The same offset as CMEMS's record of the gauge (erratum `cmems-ullapool-2017-zero`). `gesla/ullapool-ull-gbr-cmems` holds the same values at all 42,466 times the two share, on 1,805 of the span's days. `gesla/ullapool-ull-gbr-bodc`, BODC's processed values, holds 117,240 of its 175,939 as good, and 41,291 of the 42,466 that fall on a CMEMS hour are within 5 cm of CMEMS.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const [processed, copy] = e.stations!;
        await flaggedSpan(store, e, [processed!]);
        // The day the span ends, the copy of CMEMS is flagged for the sensor's failure (erratum `cmems-ullapool-2022-low-readings`).
        await flaggedSpan(store, e, [copy!], { untilDay: false });
        const gap = (since: string, until: string) =>
          medianGap(
            store,
            "gesla/kinlochbervie-kin-gbr-bodc",
            "gesla/ullapool-ull-gbr-bodc",
            since,
            until,
          );
        const step =
          (await gap("2020-04-07", "2021-04-07")) - (await gap("2016-04-07", "2017-04-07"));
        if (step < 0.08 || step > 0.22)
          throw new Error(
            `gesla/ullapool-ull-gbr-bodc against Kinlochbervie steps ${step.toFixed(3)} m, not about 0.14`,
          );
      },
    },
  ],
  retired: [
    "gesla-st-pauli-wrong-minute",
    "gesla-kilrush-2025-01-09-offset",
    "gesla-eemshaven-waddenzee-2016-offset",
    "gesla-buesum-cmems-spikes",
    "gesla-petten-meetraai3-2012-zero",
    "gesla-eriksberg-2018-tingstadstunneln",
    "gesla-borkum-suedstrand-2014-offset",
    "gesla-mittelgrund-2012-offset",
    "gesla-bake-z-2004-offset",
    "gesla-helgoland-suedhafen-2013-clock",
    "gesla-helgoland-suedhafen-2001-offset",
    "gesla-helgoland-binnenhafen-2000-offset",
    "gesla-cuxhaven-uhslc-2024-summer",
    "gesla-cuxhaven-uhslc-2024-march",
    "gesla-goteborg-2011-hour-early",
    "gesla-goteborg-2007-hour-early",
  ],
} satisfies ErrataFile;
