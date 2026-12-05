import { CORUNA_CLOCK_WINDOWS, verifyCorunaIdentities, checkCorunaQuality } from "./check.ts";
import { dayAfter, flaggedSpan, type ErrataFile, type StoreReader } from "../../errata.ts";
import { compare } from "../gesla/check.ts";

/** Coruña's levels over the admitted interval, read once per check. */
const held = (store: StoreReader) => store.levels("ign/ACOR1", "2000-01-01", "2024-01-01");

/**
 * The hours IGN's files mark `-9999`, by year, from
 * docs/results/ign-coruna-2026-11-18/negative-missing-evidence.json. Every other hour holds a level, a
 * withdrawn one included.
 */
const GAPS: Record<number, number> = {
  2002: 46,
  2005: 27,
  2007: 539,
  2013: 110,
  2014: 37,
  2022: 33,
  2023: 48,
};

/** Pearson's r of two equal-length series. */
function correlation(a: number[], b: number[]): number {
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const [ma, mb] = [mean(a), mean(b)];
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    ab += (a[i]! - ma) * (b[i]! - mb);
    aa += (a[i]! - ma) ** 2;
    bb += (b[i]! - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}

/** Throws unless the store lists the admitted series and holds levels for it. */
async function listed(store: StoreReader) {
  if (!(await store.station("ign/ACOR1"))) throw new Error("the store doesn't list ign/ACOR1");
  if (!(await held(store)).length) throw new Error("the store holds no ign/ACOR1 levels");
}

/** Throws when the store lists a series the release leaves out, after confirming it lists the admitted one. */
async function absent(store: StoreReader, ids: string[]) {
  await listed(store);
  for (const id of ids)
    if (await store.station(id))
      throw new Error(`the store lists ${id}, which the release leaves out`);
}

export default {
  errata: [
    {
      id: "ign-duplicate-raw-rows",
      stations: [],
      handling: "dropped",
      error:
        "Some exports repeat identical rows. ALAC1’s 1633 daily file repeats 12 November 2026 at 04:05:00 three times with the same 798 mm value. Reviewed BM files also repeat identical rows, including TN021 in 2010, 2013 and 2018 and TN031 in 2013.",
      response:
        "Keep one copy of identical adjacent rows in raw and reviewed exports. Conflicting repeated timestamps and decreasing timestamps still refuse the fetch.",
      evidence:
        "Observed in https://datos-geodesia.ign.es/Red_de_Mareografos/ALAC1/observados/2026/220051_1633_20261112.txt on 15 November 2026 UTC: 1,442 rows, with three identical 04:05:00 rows. A recorded excerpt is test/fixtures/ign-duplicates.txt. The 17 November 2026 full annual audit also checked the reviewed duplicates byte for byte, including TN021 2010-02-15 12:11:00 -2251 twice and TN031 2013-01-01 00:00:00 -2302 twice.",
      check: (store) => absent(store, ["ign/ALAC1-1633", "ign/TN021-NGZ581", "ign/TN031"]),
    },
    {
      id: "ign-negative-sentinel",
      stations: [],
      handling: "flagged",
      error:
        "Reviewed exports use numeric -9999 both for missing data and for genuine -9.999 m heights, although Leeme.txt documents only positive 9999 as missing.",
      response:
        "Carry positive 9999 and explicit missing markers as source invalidations. A stored reading explicitly invalidated by the source retains its prior numeric level with bad source and quality flags; a marker without a stored reading writes no observation. Retain numeric -9999 with a suspect source flag so real heights are not deleted and ambiguous placeholders fail normal quality filters. The admitted Coruña hourly subset has separate source-specific evidence and handling in ign-coruna-hourly-gaps; it does not retain those unusable aggregates as levels.",
      evidence:
        "TN013's 2024 minute JM file has 506 numeric -9999 readings, all neighboring levels within 150 mm, including 1 January at 19:21 between -9987 and -10001. Its 2020 hourly JM file has 71 consecutive -9999 hours from 18 December 11:00 through 21 December 09:00. FUER1's 2005 minute JM file starts with -9999 and has 39,865 such rows. Source URLs are under https://datos-geodesia.ign.es/Red_de_Mareografos/<station>/procesados/; checked 15 November 2026.",
      check: (store) => absent(store, ["ign/TN013", "ign/FUER1"]),
    },
    {
      id: "ign-reviewed-marks",
      stations: [],
      handling: "refused",
      error:
        "Some reviewed files name marks that differ from the station sheet: MURC1's 2001 hourly file uses JM NAP-943 rather than NP-1744; TN021's 2008–2019 BM files use NGZ-581 rather than BM Inox; TN031's 2009–2021 BM files use NGAB-161 rather than Inox. CRI 1. Alborán headers abbreviate the sheet’s Clv. Mfo as C_Mfo.",
      response:
        "The affected series remain withheld by ign-release-coverage. The candidate parser validates named marks and separates the historical Tenerife BMs; none of these candidate reference conversions supplies the public Coruña release.",
      evidence:
        "Headers in MURC1/procesados/horarios/220046_horarios_2001_JM.txt, TN021/procesados/integros/370032_2008_BM.txt and TN031/procesados/integros/370033_2009_BM.txt, compared with fichas/MURC1.pdf, MURC2.pdf, TN021.pdf and TN031.pdf, under https://datos-geodesia.ign.es/Red_de_Mareografos/. MURC1's first -2260 mm reading is +0.053 m NMMA using the named NAP-943, versus +4.290 m using NP-1744. ALBO1/procesados/integros/220048_2024_BM.txt names C_Mfo; fichas/ALBO1.pdf names Clv. Mfo.",
      check: (store) => absent(store, ["ign/ALBO1", "ign/MURC1", "ign/TN021-NGZ581", "ign/TN031"]),
    },
    {
      id: "ign-murc1-chart-archive",
      stations: [],
      since: "2001-01-01",
      until: "2004-01-01",
      handling: "refused",
      error:
        "The MURC1 sheet labels sensor 0503 as a mechanical recorder operating in 1991–1998, but its archive publishes 2001–2003 observations. Those values increase downward, opposite to reviewed water heights.",
      response:
        "Withhold MURC1-0503 pending dated calibration evidence. The candidate parser demonstrates a sign reversal supported strongly in 2001, but this is not a published correction or clearance for 2002–2003.",
      evidence:
        "MURC1/observados/ficheros_anuales/ lists 220046_0503_2001.txt through 2003. In the first 64 KB of the 2001 export, 364 shared hours correlate -1.0 with procesados/horarios/220046_horarios_2001_JM.txt. At 2001-01-01 00:00 the raw distance is 583 mm and the reviewed height is -2260 mm. Files and fichas/MURC1.pdf under https://datos-geodesia.ign.es/Red_de_Mareografos/ checked 15 November 2026.",
      check: (store) => absent(store, ["ign/MURC1-0503"]),
    },
    {
      id: "ign-export-integrity",
      stations: [],
      handling: "refused",
      error:
        "Thirteen current-name annual exports fail strict header, timestamp, numeric-value or ordering validation. Examples include TN031 2019’s year 2109, headerless ALME2 2022, malformed ALBO1 values and truncated ACOR1 rows. Some raw exports also contain earlier-year rows beyond a normal terminal-midnight boundary. Affected series, none in the store: ign/ACOR1-0601, ign/ACOR1-0701, ign/ALAC1-0702, ign/ALBO1, ign/ALME2, ign/FUER2-1607, ign/FUER2-1621, ign/TN013-1301, ign/TN031.",
      response:
        "All affected series remain withheld by ign-release-coverage. Candidate parsers refuse the malformed exports rather than invent dates, marks, levels or units. Corrected exports or evidenced file-specific handling and full validation are required before admission.",
      evidence:
        "All 797 current-name annual water-level exports were checked on 17 November 2026: 784 parse, 13 refuse after exact reviewed duplicates are removed. Source URLs and byte hashes are in docs/results/ign-validation-2026-11-17/annual-files.csv; per-file parser errors are in syntax.csv.",
      check: (store) =>
        absent(store, [
          "ign/ACOR1-0601",
          "ign/ACOR1-0701",
          "ign/ALAC1-0702",
          "ign/ALBO1",
          "ign/ALME2",
          "ign/FUER2-1607",
          "ign/FUER2-1621",
          "ign/TN013-1301",
          "ign/TN031",
        ]),
    },
    {
      id: "ign-invalid-missing-dates",
      stations: [],
      handling: "dropped",
      error:
        "Some exports contain impossible-date missing placeholders. The confirmed example is MURC2’s reviewed 2024 export, with 1,440 rows labelled 31 November 2024, all carrying the explicit missing marker ---. Ignoring nonexistent missing timestamps is a general parser rule across water-level exports, not a date correction limited to this file.",
      response:
        "Discard a nonexistent timestamp only when its value is explicitly missing. Never roll it into another day or invalidate a real timestamp. Impossible dates with numerical observations still refuse the file; a file with no valid timestamp refuses too.",
      evidence:
        "Full audit of MURC2/procesados/integros/220047_2024_JM.txt on 17 November 2026: 31/11/2024 00:00:00 --- through 23:59:00 ---. Regression checks preserve the adjacent valid November 30 and December 1 observations without inventing dates.",
      check: (store) => absent(store, ["ign/MURC2"]),
    },
    {
      id: "ign-export-boundaries",
      stations: [],
      handling: "kept",
      error:
        "Historical exports vary between quoted, unquoted and omitted inline mm units and may include a terminal midnight belonging to the next day or year. Affected series, none in the store: ign/ACOR1-0302, ign/TN031.",
      response:
        "Use the agency-documented millimeter unit for catalogued water-level channels. Preserve a final midnight at its actual timestamp. When only the preceding file’s closing timestamp overlaps a request, inspect only its final row; unrelated malformed earlier rows do not block the requested period. Header and closing-row validation still apply when a closing row is present.",
      evidence:
        "The 17 November 2026 audit records unit variants in annual-audit.json. TN031 2021 BM ends at 1 January 2022 00:00. IGN Leeme.txt documents millimeters. These are supported export conventions, not inferred clock corrections.",
      check: (store) => absent(store, ["ign/ACOR1-0302", "ign/TN031"]),
    },
    ...CORUNA_CLOCK_WINDOWS.map((w) => ({
      id: w.id,
      stations: ["ign/ACOR1"],
      since: w.since,
      until: w.until,
      handling: "flagged" as const,
      error: `IGN's Coruña hourly levels run ${w.offset} in this span, against ${w.gauges}.`,
      response:
        "Keep the span suspect without moving any timestamp or changing a reviewed source flag. The edges are week boundaries from weekly fits, widened through the weeks where IGN is still 5 minutes off, and smaller or single-reference offsets can continue past them. No correction is inferred: the offset changes through the span.",
      evidence:
        "Each week of 2000 to 2023 was fitted to the minute against IEO's gauge (uhslc/830) and Puertos del Estado's REDMAR gauge (cmems/CorunaTG). A week counts where every gauge with a vote puts IGN at least 8 minutes off in one direction, and a run is at least 4 such weeks, at most 1 week apart. A span is a run widened, a week at a time and across at most 1 week, through the weeks beside it where every gauge with a vote puts IGN at least 5 minutes off the same way, which moves only the spans' starts: the offset builds before each run and ends in a step. A gauge has no vote while its lag against IGN ranges 20 minutes or more over the 13 weeks around a week both gauges cover and the other's ranges under 10, which in 2004 leaves out IEO's. Method and limits: https://github.com/openwatersio/stillwell/blob/main/docs/results/ign-coruna-windows-2026-11-28.md.",
      check: async (store: StoreReader, e: Parameters<typeof flaggedSpan>[1]) => {
        await flaggedSpan(store, e);
        const until = dayAfter(w.probe, 7);
        const reference = await store.levels(w.reference, w.probe, until);
        if (!reference.length) throw new Error(`the store holds no ${w.reference} control`);
        const observed = await store.levels("ign/ACOR1", w.probe, until);
        const zero = compare(observed, reference, 0);
        const shifted = compare(observed, reference, w.lag * 60_000);
        if (zero.n < 72 || !Number.isFinite(zero.spread))
          throw new Error("ign/ACOR1 lacks a usable zero-lag control");
        if (
          shifted.n < 72 ||
          !Number.isFinite(shifted.spread) ||
          shifted.spread >= zero.spread * 0.85
        )
          throw new Error("ign/ACOR1 no longer shows the recorded offset; review the erratum");
      },
    })),
    {
      id: "ign-coruna-clock",
      stations: ["ign/ACOR1"],
      since: "2000-01-01",
      until: "2024-01-01",
      handling: "kept",
      error:
        "IGN has not confirmed the historical time convention of these hourly labels. Outside the offset spans, each an ign-coruna-clock erratum named for its start month, IGN fits REDMAR's gauge within 10 minutes in all but one week.",
      response:
        "Store the labels as UTC without a shift and keep reviewed source flags. Values outside the offset spans keep their ordinary flags. The check compares 2020 with IGN's CMEMS copy for processing consistency, not independent clock certification, and reads back which values are suspect.",
      evidence:
        "No week of 2000 to 2023 that has another gauge to compare with shows IGN 25 minutes or more from every one. Outside the offset spans, 1,080 of 1,081 weeks with REDMAR data fit it within 10 minutes; 8 weeks there meet the offset rule in runs too short to make a span. From July 2005 to October 2008, in the 30 months outside the spans, IGN is 4 to 10 minutes late against REDMAR but between 3 minutes early and 9 late against IEO, 5 or less in 27 of them, and monthly fits against a harmonic prediction from IEO's constants put it 10 minutes late to the nearest 10; IEO's gauge is itself up to 9 minutes late against REDMAR's then, so no reference settles it. IGN's server README describes temporal-phase correction without naming UTC. See docs/results/ign-coruna-windows-2026-11-28.md, docs/results/ign-coruna-clock-check-2026-11-21.md and docs/results/ign-coruna-identity-2026-11-22.md.",
      check: async (store) => {
        await listed(store);
        // The CMEMS copy of the gauge, hourly from November 2019: its levels fit IGN's at zero lag, not an hour either way.
        const fit = async (lag: number) => {
          const copy = await store.levels(
            "gesla/coruna2tg-cor-esp-cmems",
            "2020-01-01",
            "2021-01-01",
          );
          if (!copy.length) throw new Error("the store holds no CMEMS Coruña levels in 2020");
          const ign = new Map(
            (await store.levels("ign/ACOR1", "2019-12-31", "2021-01-02")).map((o) => [
              o.time,
              o.level,
            ]),
          );
          const a: number[] = [];
          const b: number[] = [];
          for (const o of copy) {
            const w = ign.get(o.time - lag * 60_000);
            if (w !== undefined) {
              a.push(o.level);
              b.push(w);
            }
          }
          if (a.length < 5000)
            throw new Error(`only ${a.length} hours of 2020 are in both records`);
          return correlation(a, b);
        };
        const [early, now, late] = [await fit(-60), await fit(0), await fit(60)];
        if (!Number.isFinite(now) || now < 0.98 || now - Math.max(early, late) < 0.05)
          throw new Error(
            `ign/ACOR1 fits the CMEMS copy at r ${now.toFixed(3)}, against ${early.toFixed(3)} an hour early and ${late.toFixed(3)} an hour late`,
          );
        const levels = await held(store);
        checkCorunaQuality(levels);
      },
    },
    {
      id: "ign-release-coverage",
      stations: "every station",
      handling: "refused",
      error:
        "The broader IGN archive has unresolved historical clocks, changing raw signs/scales, undocumented channels, malformed exports and unconfirmed daily/annual authority.",
      response:
        "The registered source admits only ACOR1 hourly JM exports for 2000–2023. Every other series, product and period is excluded from the public adapter, with no live polling or monthly refetch. The candidate catalog and parsers are research utilities and do not widen registered source coverage. Admission also requires the documented Coruña instrument groups, preferences and prediction references to remain coherent. Extend admission only after the evidence and local/store readback for the added coverage are reviewed.",
      evidence:
        "Full census and 797-file annual syntax/tidal audit in docs/results/ign-validation-2026-11-17.md. Remaining agency and validation work is tracked by https://github.com/openwatersio/stillwell/issues/181; initial scope approved by the maintainer on 18 November 2026, and flagging only the clock spans, in place of every row, on 28 November 2026.",
      check: async (store) => {
        await listed(store);
        const rows = await store.rows("stations.parquet");
        verifyCorunaIdentities(rows);
        const others = rows.filter((s) => s.source === "ign" && s.id !== "ign/ACOR1");
        if (others.length)
          throw new Error(
            `the store lists other IGN stations: ${others.map((s) => s.id).join(", ")}`,
          );
      },
    },
    {
      id: "ign-coruna-hourly-gaps",
      stations: ["ign/ACOR1"],
      since: "2000-01-01",
      until: "2024-01-01",
      handling: "dropped",
      error:
        "The admitted Coruña hourly files contain 840 numeric -9999 aggregates that are unusable water levels, unlike other gauges where -9.999 m can be a genuine height.",
      response:
        "Treat -9999 only in this admitted hourly product as a withdrawal marker, not a numeric level. A fresh ingest writes no observation at those hours; a source revision invalidates a previously stored reading without inventing a replacement. The generic candidate parser continues to retain ambiguous -9999 values in other products and gauges.",
      evidence:
        "All 24 Coruña hourly exports checked: ordinary numeric values span -7046 to -1528 mm. Of the 840 -9999 hours, 798 have wholly missing reviewed full-resolution (integros) data, nine have partially missing full-resolution data, and 33 overlap a held -4154 mm run with boundary values in the 2022 integro product. These are missing/rejected hourly aggregates, not corroborating -9999 water heights. See docs/results/ign-coruna-2026-11-18/negative-missing-evidence.json and input receipts. No replacement heights are inferred.",
      check: async (store) => {
        // A genuine Coruña level is within a few meters of the mark, so the sentinel's -9.999 m would stand out.
        const sentinels = (await held(store)).filter((o) => o.level < -9);
        if (sentinels.length)
          throw new Error(
            `ign/ACOR1 holds ${sentinels.length} levels under -9 m, the -9999 sentinel`,
          );
      },
    },
    {
      id: "ign-coruna-hourly-grid",
      stations: ["ign/ACOR1"],
      since: "2000-01-01",
      until: "2024-01-01",
      handling: "refused",
      error:
        "A successful HTTP response can end at a row boundary or omit/off-shift hours, yielding a syntactically valid but incomplete hourly archive.",
      response:
        "Require each admitted own-year body to contain every on-the-hour timestamp of that calendar year, including explicit missing markers: 8760 or 8784 hours. Refuse a shortened or shifted grid even for a partial-year request. The last row must end with a newline. A terminal midnight outside the own year is ignored; no predecessor file is required because the own year must include its first hour.",
      evidence:
        "The 24 downloaded Coruña hourly exports all have complete regular own-year grids: 210384 hours before unusable aggregate markers are removed. Receipt hashes and complete local checks are in docs/results/ign-coruna-2026-11-18/. All 24 end with a newline and mark 840 hours -9999. Tests reproduce truncation, a cut inside the last value, an interior missing row and a half-hour timestamp.",
      check: async (store) => {
        const counts = new Map<number, number>();
        for (const o of await held(store)) {
          if (o.time % 3_600_000)
            throw new Error(`ign/ACOR1 holds a level off the hour at ${o.time}`);
          const year = new Date(o.time).getUTCFullYear();
          counts.set(year, (counts.get(year) ?? 0) + 1);
        }
        for (let year = 2000; year < 2024; year++) {
          const hours = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3_600_000;
          const held = counts.get(year) ?? 0;
          const expected = hours - (GAPS[year] ?? 0);
          if (held !== expected)
            throw new Error(`ign/ACOR1 holds ${held} levels in ${year}, not ${expected}`);
        }
      },
    },
  ],
  retired: [],
} satisfies ErrataFile;
