import type { ErrataFile } from "../../errata.ts";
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
        "The store keeps one copy of each row; were two copies to differ, it would take neither.",
      evidence:
        "The feed read at 19:45 AEST on 2026-12-09 holds 2,254 Karumba rows over 1,127 times, each pair identical, and no repeated time at any other site.",
      // The poller refuses a site whose repeated rows differ, so Karumba's values in the last two
      // months show that its repeats have kept collapsing.
      async check(store, e) {
        const from = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
        const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
        const rows = await store.levels(e.stations![0]!, from, to);
        if (!rows.length) throw new Error(`The store holds no Karumba levels from ${from}`);
        if (rows.some((r, i) => i > 0 && r.time <= rows[i - 1]!.time))
          throw new Error("The store holds a Karumba time twice");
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
        const rows = await store.levels(e.stations![0]!, "2020-10-01", "2020-10-04");
        if (!rows.length) throw new Error("The store holds no Townsville levels on 2 October 2020");
        if (rows.some((r, i) => i > 0 && r.time <= rows[i - 1]!.time))
          throw new Error("The store holds a Townsville time twice");
      },
    },
    {
      id: "qld-brisbane-bar-years-without-header",
      stations: ["qld/whyteislandnx"],
      handling: "avoided",
      error:
        "Brisbane Bar's 1996-2000, 2001-2010 and 2011-2014 archive files hold bare DDMMYYYYHHMM level lines, with no header to state the gauge, datum or time zone.",
      response:
        "A backfill refuses those files, and the store holds no Brisbane Bar levels before 2015.",
      evidence: `The three files of brisbane-bar-tide-gauge-archived-interval-recordings (${CATALOGUE}), read on 2026-12-09, open with lines such as 010120110000  0.726.`,
      async check(store, e) {
        const rows = await store.levels(e.stations![0]!, "1996-01-01", "2015-01-01");
        if (rows.length) throw new Error("The store holds Brisbane Bar levels before 2015");
        // The later years read, so the gauge was backfilled and the early ones refused.
        const later = await store.levels(e.stations![0]!, "2020-01-01", "2021-01-01");
        if (!later.length) throw new Error("The store holds no Brisbane Bar levels in 2020");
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
        "A backfill refuses the file, since its station number isn't Tangalooma's, and the store holds no Tangalooma levels for 2020.",
      evidence: `The file read on 2026-12-09 from the tangalooma-jetty-tide-gauge-archived-interval-recordings dataset (${CATALOGUE}) opens with Tidal Station Number =,100903.`,
      async check(store, e) {
        const rows = await store.levels(e.stations![0]!, "2020-01-01", "2021-01-01");
        if (rows.length) throw new Error("The store holds Tangalooma levels in 2020");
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
      meanwhile: "The levels are kept under their own datum, QPD, and not converted to any other.",
    },
    {
      id: "qld-archive-route",
      stations: "every station",
      question:
        "The archived interval recordings before about 2020 are hosted on www.tmr.qld.gov.au, which refuses scripted downloads, as do the catalogue's archived copies of them. Is there a route a script may use, or could those years be moved to data.qld.gov.au beside the later ones?",
      why: "The store would backfill each gauge's record from the 1990s rather than from about 2020.",
      meanwhile: "Those years aren't fetched.",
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
