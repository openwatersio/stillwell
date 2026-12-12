import { dayAfter, flaggedSpan, span, type ErrataFile } from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { NAMES, SITES } from "./sites.ts";

const CATALOGUE =
  "https://www.data.qld.gov.au/api/3/action/package_search?q=%22archived+interval+recordings%22";

/** The feed sites paired with no MSQ archive, whose levels are on Queensland Port Datum. */
const PORT_DATUM_SITES = Object.keys(NAMES)
  .filter((site) => !SITES[site])
  .map((site) => `qld/${site}`);

export default {
  errata: [
    {
      id: "qld-karumba-listed-twice",
      stations: ["qld/karumba"],
      since: "2026-12-01",
      handling: "corrected",
      error: "The seven-day feed lists every Karumba row twice, with the same values.",
      response:
        "The store keeps one copy of each row. Were two copies to differ, the poller would refuse all of Karumba's values until that row left the seven-day feed.",
      evidence:
        "The feed read at 19:45 AEST on 2026-12-09 holds 2,254 Karumba rows over 1,127 times, each pair identical, and no repeated time at any other site.",
      // The poller refuses a site whose repeated rows differ, so Karumba's values in the last two
      // months show that its repeats have kept collapsing.
      async check(store, e) {
        const from = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
        const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
        const rows = await store.levels(e.stations![0]!, from, to);
        if (!rows.length) throw new Error(`The store holds no Karumba levels from ${from}`);
      },
    },
    {
      id: "qld-townsville-2020-day-listed-twice",
      stations: ["qld/townsville"],
      handling: "corrected",
      error:
        "Townsville's 2020 archive lists every reading of 2 October local time twice, with the same values, and counts both copies as valid readings.",
      response: "The store reads each time once.",
      evidence: `The 2020 file of townsville-tide-gauge-archived-interval-recordings (${CATALOGUE}), read on 2026-12-09, holds 144 repeated times from 2020-10-01T14:00Z to 2020-10-02T13:50Z.`,
      async check(store, e) {
        // The local day's 144 times, each read once.
        const [from, to] = [Date.parse("2020-10-01T14:00:00Z"), Date.parse("2020-10-02T14:00:00Z")];
        const rows = (await store.levels(e.stations![0]!, "2020-10-01", "2020-10-03")).filter(
          (r) => Number(r.time) >= from && Number(r.time) < to,
        );
        if (rows.length !== 144)
          throw new Error(
            `The store holds ${rows.length} Townsville levels on 2 October 2020, not 144`,
          );
      },
    },
    {
      id: "qld-years-without-header",
      stations: [
        "qld/bowen",
        "qld/bundaberg",
        "qld/cairns",
        "qld/capeferg",
        "qld/cardwell",
        "qld/clump-point",
        "qld/cooktown",
        "qld/fishermans-landing",
        "qld/gladstone-auckland-point",
        "qld/half-tide-tug-harbour",
        "qld/karumba-071004a",
        "qld/mackaynew",
        "qld/mooloolaba",
        "qld/mourilyan",
        "qld/portalma",
        "qld/rosslyn",
        "qld/southport",
        "qld/southtrees",
        "qld/thursday-island",
        "qld/townsville",
        "qld/urangan",
        "qld/weipa",
        "qld/whyteislandnx",
      ],
      handling: "kept",
      error:
        "MSQ's archive files from 1996 to about 2019, on www.tmr.qld.gov.au and some on www.data.qld.gov.au, hold bare DDMMYYYYHHMM level lines, with no header to state the gauge, datum or time zone.",
      response:
        "The adapter reads them as the gauge their file name's station number gives, on LAT, in AEST, as each gauge's later files with headers state theirs are. Question `qld-archive-route` asks MSQ to confirm this. A level of 9.999 would be read as no reading, as in the files with headers; none of these files holds one.",
      evidence: `December 2026. The 144 headerless files of the tide-gauge-archived-interval-recordings datasets (${CATALOGUE}) and the www.tmr.qld.gov.au year files they link, read on 2026-12-09, hold 15,639,112 lines, every one a reading to the millimetre at a ten-minute mark, with no time listed twice, no 9.999, and no year's readings the same as another gauge's.\n\nOther records of these gauges, read from the store with \`pair-check\` at the lag that fits best: UHSLC's Cape Ferguson (\`uhslc/343a\`), on UTC, at 0 minutes in 1997, 2003, 2009, 2014, 2017 and 2019, with 1.3 to 3.2 cm RMS, and BOM's own Cape Ferguson gauge (\`bom/995\`) the same in 2009, 2014 and 2019; BOM's own Rosslyn Bay gauge (\`bom/996\`) at 0 minutes in 2019, with 3.6 cm RMS. GESLA's copies of Cardwell, Cooktown, Fishermans Landing, Half Tide Tug Harbour, South Trees and Thursday Island, which BOM supplied on UTC before 2020, hold the same values at the same times, with 0.0 cm RMS and mean difference, in each of 1998, 2006, 2013 and 2018 that both have, so the readings are in AEST, on the datum of those copies, and are the gauge the file is named for. Each gauge's mean level in its last headerless year is within 3 cm of its first headed year's, but at Karumba (7 cm) and Weipa (6 cm), whose yearly means in the Gulf move by as much from one headed year to the next. Year by year at one-minute steps, Fishermans Landing's best lag against Port Alma is 4 minutes early to 2 late from 1998 to 2012 and 3 to 6 minutes early from 2013 to 2024, and South Trees' is within 3 minutes of its median in every year from 1996 to 2024, so no year holds a ten-minute clock error. Lags between two MSQ gauges can't test the time zone, which the UHSLC and GESLA records do.`,
      // Whole local years, each a file of 52,560 times less the gaps MSQ's file leaves; and GESLA's
      // copy of Cardwell, on UTC, holding the same values at the same times, as read in AEST.
      async check(store) {
        const local = async (id: string, year: number) =>
          (await store.levels(id, `${year - 1}-12-31`, `${year + 1}-01-01`)).filter(
            (r) => r.time >= Date.UTC(year - 1, 11, 31, 14) && r.time < Date.UTC(year, 11, 31, 14),
          ).length;
        for (const [id, year, count] of [
          ["qld/bowen", 1998, 52_560],
          ["qld/portalma", 2010, 52_560],
          ["qld/whyteislandnx", 2005, 52_019],
          ["qld/bundaberg", 2017, 51_777],
        ] as const) {
          const n = await local(id, year);
          if (n !== count)
            throw new Error(`The store holds ${n} ${id} levels in ${year} AEST, not ${count}`);
        }
        const [from, to] = ["2006-03-01", "2006-03-08"];
        const gesla = new Map(
          (await store.levels("gesla/cardwell-h035012a-aus-bom", from, to)).map((r) => [
            r.time,
            r.level,
          ]),
        );
        const shared = (await store.levels("qld/cardwell", from, to)).filter((r) =>
          gesla.has(r.time),
        );
        // A week holds 1,008 ten-minute times.
        if (shared.length < 1_000)
          throw new Error(`Cardwell and GESLA's copy share ${shared.length} times from ${from}`);
        const differ = shared.filter((r) => Math.abs(gesla.get(r.time)! - r.level) > 0.0005);
        if (differ.length)
          throw new Error(
            `${differ.length} of Cardwell's levels from ${from} to ${to} differ from GESLA's copy at the same time`,
          );
      },
    },
    {
      id: "qld-fishermans-landing-2012-lone-reading",
      stations: ["qld/fishermans-landing"],
      since: "2012-06-01",
      until: "2012-06-02",
      from: "2012-06-01T22:20Z",
      to: "2012-06-01T22:30Z",
      handling: "flagged",
      error:
        "Fishermans Landing's archive gives −2.577 m at 08:20 AEST on 2 June 2012, after two hours with no reading and between readings of 3.864 and 3.710 m.",
      response:
        "The reading, at 22:20 UTC on 1 June, is flagged `suspect`, up to 22:30. The store's QC doesn't catch it, since the gap before it leaves it no close neighbour on that side.",
      evidence: `The file H052003B_2011-2015.csv of fishermans-landing-tide-gauge-archived-interval-recordings (${CATALOGUE}), read on 2026-12-09. Of every file from before 2020, it's the only level below −0.3 m; LAT at the gauge is 0, and its other levels in 2011 to 2015 run from 0 to 5.251 m. GESLA's copy (\`gesla/fishermans_landing-h052003b-aus-bom\`) holds the same value, flagged \`suspect\` there.`,
      check: (store, e) => flaggedSpan(store, e, e.stations ?? []),
    },
    {
      id: "qld-sweers-island-1999-last-reading",
      stations: ["qld/inscription-point-sweers-island"],
      since: "1999-11-22",
      until: "1999-11-23",
      from: "1999-11-22T03:50Z",
      to: "1999-11-22T04:00Z",
      handling: "flagged",
      error:
        "Sweers Island's archive, which holds only 1999, ends with a reading of 9.81 m at 13:50 AEST on 22 November, after readings of 1.97 and 2.05 m.",
      response:
        "The reading, at 03:50 UTC, is flagged `suspect`, up to 04:00. The store's QC doesn't catch it, since as the last reading it has no neighbour after it.",
      evidence: `The file r100036_inscription-point-sweers-island_1999_10min.csv of sweers-island-tide-gauge-archived-interval-recordings (${CATALOGUE}), read on 2026-12-09. Its other 8,012 levels run from 0.61 to 4 m.`,
      // The file's last day: the readings before 13:50 AEST are sound.
      check: (store, e) => flaggedSpan(store, e, e.stations ?? [], { untilDay: false }),
    },
    {
      id: "qld-townsville-2020-no-reading",
      stations: ["qld/townsville"],
      handling: "dropped",
      error:
        "Townsville's 2020 archive gives 9.999 m, its stated maximum height, at 2,795 times where the gauge had no reading, among them every time from 23 to 25 June, 27 to 30 September and 27 November to 2 December local time.",
      response:
        "The adapter reads a level of 9.999 as no reading, so the store holds none of those times.",
      evidence: `The 2020 file of townsville-tide-gauge-archived-interval-recordings (${CATALOGUE}), h100447_2020.csv, read on 2026-12-09, holds 2,795 rows of 9.999 from 27 January to 18 December, as runs of whole days and single readings; the gauge's levels around them are 0 to 4 m. Of the 611 files the catalogue lists that aren't .ashx, no other holds a 9.999.`,
      async check(store, e) {
        const rows = await store.levels(e.stations![0]!, "2020-01-01", "2021-01-01");
        const bad = rows.filter((r) => r.level === 9.999).length;
        if (bad) throw new Error(`The store holds ${bad} Townsville levels of 9.999 in 2020`);
        // 28 January local time is all 9.999, and the days on either side are not.
        const day = rows.filter(
          (r) => r.time >= Date.UTC(2020, 0, 27, 14) && r.time < Date.UTC(2020, 0, 28, 14),
        ).length;
        if (day) throw new Error(`The store holds ${day} Townsville levels on 28 January 2020`);
        // Every other time the 2020 and 2021 files hold in UTC 2020.
        if (rows.length !== 49_909)
          throw new Error(`The store holds ${rows.length} Townsville levels in 2020, not 49,909`);
      },
    },
    {
      id: "qld-years-filed-under-another",
      stations: ["qld/pinkenba", "qld/tangalooma", "qld/munna-point-noosa-river"],
      handling: "corrected",
      error:
        "Three archive files hold readings from years other than the one they're named for: Pinkenba's 2017 file holds a copy of 2016, Tangalooma Jetty's 2021 file holds 2020, and Munna Point's 2020 file holds 2020 and a copy of 2021. No file holds Pinkenba's 2017 or Tangalooma's 2021.",
      response:
        "The adapter reads each of these files as holding the years listed here (`MISFILED` in index.ts), and refuses any other file with a reading outside its year. Where two files hold one time, their levels must agree. The store holds Pinkenba's 2016, Tangalooma's 2020 and Munna Point's 2020 and 2021, and no Pinkenba levels for 2017 or Tangalooma levels for 2021.",
      evidence: `The files r046047a_gateway-bridge-brisbane-river_2017_10min.csv, r101023_tangalooma-jetty_2021_10min.csv and r101484_munna-point-bridge-noosa-river_2020_10min.csv of their datasets (${CATALOGUE}), read on 2026-12-09, run through 2016 AEST, through 2020, and from 4 February 2020 to 31 December 2021. Pinkenba's 2017 file holds the same 50,235 readings of 2016 as its 2016 file, time for time and level for level, and Munna Point's 2020 file the same 52,540 readings of 2021 as its 2021 file. Tangalooma's 2020 readings, 52,526, fit a harmonic fit to its own 2024 file best at lag 0, with 8.4 cm RMS hourly, as its 2019 (8.6 cm) and 2022 (8.8 cm) do; the Shorncliffe readings filed as its 2020 fit it best 20 minutes late.`,
      async check(store) {
        // Each local year (AEST) in UTC, from 14:00 on 31 December before.
        const local = async (id: string, year: number) =>
          (await store.levels(id, `${year - 1}-12-31`, `${year + 1}-01-01`)).filter(
            (r) => r.time >= Date.UTC(year - 1, 11, 31, 14) && r.time < Date.UTC(year, 11, 31, 14),
          );
        // Most of what each file holds of the year, which gaps the poller can't fill leave short.
        const held = [
          ["qld/pinkenba", 2016, 49_000],
          ["qld/tangalooma", 2020, 51_000],
          ["qld/munna-point-noosa-river", 2020, 46_000],
          ["qld/munna-point-noosa-river", 2021, 51_000],
        ] as const;
        for (const [id, year, least] of held) {
          const n = (await local(id, year)).length;
          if (n < least) throw new Error(`The store holds ${n} ${id} levels in ${year} AEST`);
        }
        for (const [id, year] of [
          ["qld/pinkenba", 2017],
          ["qld/tangalooma", 2021],
        ] as const) {
          const n = (await local(id, year)).length;
          if (n) throw new Error(`The store holds ${n} ${id} levels in ${year} AEST`);
        }
      },
    },
    {
      id: "qld-cape-ferguson-clock-drift",
      stations: ["qld/capeferg"],
      since: "2019-03-12",
      until: "2022-02-03",
      handling: "flagged",
      error:
        "MSQ's Cape Ferguson archive (033007A) is stamped late, by a clock that wanders, from 12 March 2019 to early February 2022, as GESLA's copy of the same gauge's record is (erratum `gesla-cape-ferguson-clock-drift`).",
      response:
        "12 March 2019 to 2 February 2022 is flagged `suspect`. The adapter doesn't move the times, since the lag changes from day to day.",
      evidence:
        "December 2026. A `pair-check` of each year against BOM's Cape Ferguson record (`bom/995`), which runs on time, finds the best lag at 10 minutes in 2020, with 1.7 cm RMS against 6.1 at 0, and at 20 minutes in 2021, 3.3 cm against 9.0; in 2022, at 0 minutes, with 5.4 cm RMS, the late January included; in 2024 and 2025, at 0 minutes, with 1.9 and 2.2 cm. GESLA's erratum times the start and the end against UHSLC's and BOM's records.",
      check: (store, e) => flaggedSpan(store, e, e.stations ?? []),
    },
    {
      id: "qld-poruma-low-water-floor",
      stations: ["qld/poruma"],
      since: "2026-12-02",
      from: "2026-12-02T14:00Z",
      until: null,
      handling: "flagged",
      error:
        "The storm tide feed's Poruma gauge reads no lower than about 2.1 m. Whenever the tide falls below that, the feed gives the gauge's floor, 2.09 to 2.3 m, as the level.",
      response:
        "Poruma's levels from 14:00 UTC on 2 December 2026 (3 December AEST) on are flagged `suspect`, since a level near the floor can't be told from a low tide the gauge missed.",
      evidence:
        "Read from the feed on 2026-12-10, which held 3 to 10 December 2026 AEST, and compared with the feed's own prediction for Poruma and with Warraber's gauge, about 30 km away; no other record of Poruma exists. Poruma's lowest level each day was 2.09 to 2.18 m, while its prediction fell to 0.86 m and Warraber read down to 0.81 m. At the 189 readings whose prediction was below 1.5 m, Poruma read 1.14 m above it on average; at the 383 above 2.6 m, 0.04 m. Of the other feed sites, the next largest such difference between low and high tide is Tewantin's, upriver in the Noosa, at 0.35 m. Apart from the floor, 17 readings from 10:10 to 13:50 UTC on 9 December are 5.176 m, which QC flags. The feed's first reading already shows the floor, and the feed keeps only seven days, so it may have started earlier.",
      async check(store, e) {
        await flaggedSpan(store, e, e.stations ?? []);
        // The floor over the span's first three weeks and, while the span is open, the last 30 days, so a repaired
        // gauge fails the check until the entry is closed.
        const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
        const [start, end] = span(e);
        const first = dayAfter(e.since!, 21);
        const windows: [string, string][] = [
          [e.since!, e.until && e.until < first ? e.until : first],
        ];
        if (!e.until)
          windows.push([day(Date.now() - 30 * 86_400_000), day(Date.now() + 86_400_000)]);
        for (const [since, until] of windows) {
          const read = async (id: string) =>
            (await store.levels(id, since, until)).filter(
              (o) => o.flag < Flag.bad && o.time >= start && o.time < end,
            );
          const [poruma, warraber] = await Promise.all([read("qld/poruma"), read("qld/warraber")]);
          // Poruma must have read at Warraber's low tides, or there was no floor to see.
          const at = new Map(poruma.map((o) => [o.time, o.level]));
          const shared = warraber.filter((o) => o.level < 1.2 && at.has(o.time));
          if (shared.length < 12)
            throw new Error(
              `Poruma reads at only ${shared.length} of Warraber's levels below 1.2 m from ${since} to ${until}`,
            );
          // A gauge reading its low tides again goes below 2 m at many of them; one stray reading isn't that.
          const low = shared.filter((o) => at.get(o.time)! < 2);
          if (low.length >= 6)
            throw new Error(
              `Poruma reads below 2 m at ${low.length} of Warraber's ${shared.length} low tide readings from ${since} to ${until}, the first at ${new Date(low[0]!.time).toISOString()}: the floor this entry describes is gone`,
            );
        }
      },
    },
    {
      id: "qld-st-pauls-holds-kubin",
      stations: ["qld/stpauls"],
      handling: "avoided",
      error:
        "The catalogue's St Pauls (Moa Is) archive serves Kubin's files: station 100542, named kubin-moa-is-barge-ramp.",
      response:
        "The store reads Kubin's files only as Kubin's archive, and gives St Pauls no archive.",
      evidence: `Both datasets' 2011 and 2012 resources are r100542_kubin-moa-is-barge-ramp_<year>_10min.csv (${CATALOGUE}).`,
      async check(store, e) {
        const list = await store.list("qld");
        const stpauls = list?.stations.find((s) => s.id === e.stations![0]);
        if (!stpauls) throw new Error("The store doesn't list St Pauls");
        if ((stpauls as { dataset?: string | null }).dataset)
          throw new Error("The store reads an archive for St Pauls");
      },
    },
    {
      id: "qld-tangalooma-2020-holds-shorncliffe",
      stations: ["qld/tangalooma"],
      handling: "avoided",
      error:
        "Tangalooma Jetty's 2020 archive, r101023_tangalooma-jetty_2020_10min.csv, holds Shorncliffe Pier's readings: its header gives station 100903, SHORNCLIFFE PIER STORM SURGE.",
      response:
        "The adapter leaves this one file out (`ANOTHER_GAUGE` in index.ts), and refuses any other file whose station number isn't its gauge's. Tangalooma's 2020 levels come from its 2021 file, which holds them (erratum `qld-years-filed-under-another`).",
      evidence: `The file read on 2026-12-09 from the tangalooma-jetty-tide-gauge-archived-interval-recordings dataset (${CATALOGUE}) opens with Tidal Station Number =,100903.`,
      async check(store) {
        const [from, to] = ["2020-03-01", "2020-03-08"];
        const tangalooma = await store.levels("qld/tangalooma", from, to);
        if (!tangalooma.length)
          throw new Error(`The store holds no Tangalooma levels from ${from} to ${to}`);
        const shorncliffe = new Map(
          (await store.levels("qld/shorncliffe", from, to)).map((r) => [r.time, r.level]),
        );
        const shared = tangalooma.filter((r) => shorncliffe.has(r.time));
        // A week holds 1,008 ten-minute times; too few shared can't tell the gauges apart.
        if (shared.length < 500)
          throw new Error(
            `Tangalooma and Shorncliffe share ${shared.length} times from ${from} to ${to}`,
          );
        const same = shared.filter((r) => shorncliffe.get(r.time) === r.level).length;
        if (same > shared.length / 2)
          throw new Error(
            `${same} of Tangalooma's ${tangalooma.length} levels from ${from} to ${to} are Shorncliffe's`,
          );
      },
    },
  ],
  questions: [
    {
      id: "qld-storm-tide-datum",
      stations: PORT_DATUM_SITES,
      question:
        "Your department gives Queensland Port Datum as the datum of every storm-tide site. At these sites, is Queensland Port Datum the same surface as Lowest Astronomical Tide, or a local zero? At seven of them, Thursday Island, Kubin, Karumba, Weipa and three in the Noosa River, the feed sits 0.1 to 1.5 m from a fit to the nearby MSQ gauge's LAT archive.",
      why: "Where it is LAT, the store relabels a site's levels as LAT, so they can be compared with MSQ's gauges and converted to other datums.",
      meanwhile: "The levels are kept under their own datum, QPD, and not labelled LAT.",
    },
    {
      id: "qld-archive-route",
      stations: "every station",
      question:
        "The archived interval recordings before about 2020, on www.tmr.qld.gov.au, have no header: each file is bare DDMMYYYYHHMM level lines. Are their readings on Lowest Astronomical Tide, in AEST, as the later files with headers say theirs are? And could the multi-year .ashx files, which refuse scripted downloads, be served as plain files, or moved to data.qld.gov.au beside the later ones? Twelve gauges have years only in an .ashx file: Bundaberg, Gladstone, Karumba, Mooloolaba and Mourilyan 1996 to 2014, Southport 1999 to 2014, Bowen, Rosslyn Bay and Urangan 2001 to 2014, Cairns 2009 to 2014, and Townsville and Weipa 2011 to 2014.",
      why: "The store reads the headerless files as LAT in AEST (erratum `qld-years-without-header`), and would fill those twelve gauges' records back to the years the .ashx files hold.",
      meanwhile:
        "The headerless files are read as LAT in AEST. A year only an .ashx file holds fails, so a backfill leaves it missing, and the first 10 hours of the next local year, which fall in it, aren't read.",
    },
    {
      id: "qld-archive-gaps",
      stations: "every station",
      question:
        "The archives leave readings out, Tangalooma Jetty's 2025 file holding 16,959 of a possible 52,560 and counting them as valid readings. Are the missing readings ones MSQ removed in quality control, or ones never received?",
      why: "If they were removed, the store is right to drop the polled values the archive lacks; if never received, it keeps those values.",
      meanwhile: "Each year's archive replaces that year's polled values, month by month.",
    },
  ],
  retired: [],
} satisfies ErrataFile;
