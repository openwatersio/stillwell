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
      handling: "avoided",
      error:
        "Three archive files hold readings from years other than the one they're named for: Pinkenba's 2017 file holds 2016, Tangalooma Jetty's 2021 file holds 2020, and Munna Point's 2020 file holds 2020 and 2021.",
      response:
        "A backfill refuses a file with a reading outside its year, and with it each UTC year that reads it: the store holds no Pinkenba levels for 2016 and 2017, Tangalooma levels for 2020 and 2021, or Munna Point levels for 2019 and 2020.",
      evidence: `The files r046047a_gateway-bridge-brisbane-river_2017_10min.csv, r101023_tangalooma-jetty_2021_10min.csv and r101484_munna-point-bridge-noosa-river_2020_10min.csv of their datasets (${CATALOGUE}), read on 2026-12-09, run through 2016, through 2020, and from 1 January 2020 to 31 December 2021, AEST.`,
      async check(store) {
        const refused = [
          ["qld/pinkenba", "2016-01-01", "2018-01-01"],
          ["qld/tangalooma", "2020-01-01", "2022-01-01"],
          ["qld/munna-point-noosa-river", "2019-01-01", "2021-01-01"],
        ] as const;
        for (const [id, from, to] of refused) {
          const rows = await store.levels(id, from, to);
          if (rows.length) throw new Error(`The store holds ${id} levels from ${from} to ${to}`);
          const later = await store.levels(id, "2023-01-01", "2024-01-01");
          if (!later.length) throw new Error(`The store holds no ${id} levels in 2023`);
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
        "A backfill refuses the file, since its station number isn't Tangalooma's, and the store holds no Tangalooma levels for 2020.",
      evidence: `The file read on 2026-12-09 from the tangalooma-jetty-tide-gauge-archived-interval-recordings dataset (${CATALOGUE}) opens with Tidal Station Number =,100903.`,
      async check(store, e) {
        const rows = await store.levels(e.stations![0]!, "2020-01-01", "2021-01-01");
        if (rows.length) throw new Error("The store holds Tangalooma levels in 2020");
        const later = await store.levels(e.stations![0]!, "2023-01-01", "2024-01-01");
        if (!later.length) throw new Error("The store holds no Tangalooma levels in 2023");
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
