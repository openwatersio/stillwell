import { flaggedSpan, type ErrataFile } from "../../errata.ts";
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
      stations: ["qld/whyteislandnx", "qld/portalma", "qld/bowen"],
      handling: "avoided",
      error:
        "Brisbane Bar's archive files for 1996 to 2014, Port Alma's for 1996 to 2019 and Bowen's for 1996 to 2000 hold bare DDMMYYYYHHMM level lines, with no header to state the gauge, datum or time zone.",
      response:
        "A backfill refuses those files, and the store holds none of those years' levels at these gauges.",
      evidence: `The files of the brisbane-bar, port-alma and bowen tide-gauge-archived-interval-recordings datasets (${CATALOGUE}) on www.data.qld.gov.au, read on 2026-12-09, open with lines such as 010120190000  1.047.`,
      async check(store, e) {
        const before = { "qld/whyteislandnx": 2015, "qld/portalma": 2020, "qld/bowen": 2001 };
        for (const [id, year] of Object.entries(before)) {
          const rows = await store.levels(id, "1996-01-01", `${year}-01-01`);
          if (rows.length) throw new Error(`The store holds ${id} levels before ${year}`);
          // A later year reads, so the gauge was backfilled and the early ones refused.
          const later = await store.levels(id, "2022-01-01", "2023-01-01");
          if (!later.length) throw new Error(`The store holds no ${id} levels in 2022`);
        }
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
      // The store holds no Cape Ferguson values before 2020, whose files it doesn't read, so the day before the span has none to read.
      check: (store, e) => flaggedSpan(store, e, e.stations ?? [], { sinceDay: false }),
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
        "The archived interval recordings before about 2020, on www.tmr.qld.gov.au, have no header: each year's file is bare DDMMYYYYHHMM level lines. Are their readings on Lowest Astronomical Tide, in AEST, as the later files with headers say theirs are? And could the multi-year .ashx files, which refuse scripted downloads, be served as plain files, or moved to data.qld.gov.au beside the later ones?",
      why: "The store would backfill each gauge's record from the 1990s rather than from about 2020.",
      meanwhile: "Those years aren't read.",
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
