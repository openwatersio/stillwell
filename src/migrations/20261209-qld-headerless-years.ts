import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { checkPublishedErrata } from "../store/errata-reader.ts";

const IDS = [
  "qld-years-without-header",
  "qld-townsville-2020-no-reading",
  "qld-cape-ferguson-clock-drift",
  "qld-fishermans-landing-2012-lone-reading",
  "qld-sweers-island-1999-last-reading",
];

/** The gauges with archive years before 2020 and none only an .ashx file holds, from Waddy Point's 1983 on. */
const WHOLE = [
  "burnett",
  "cairns-beacon-c1",
  "capeferg",
  "cardwell",
  "clump-point",
  "cooktown",
  "dauan-island",
  "fishermans-landing",
  "gold-coast-seaway",
  "golding-channel",
  "goldenbeach",
  "half-tide-tug-harbour",
  "hay-point",
  "hay-point-offshore-port-beacon-2",
  "inscription-point-sweers-island",
  "karumba-bar",
  "kingfisher-bay-jetty",
  "kubin-moa-is",
  "lizard-island",
  "lucinda",
  "mackaynew",
  "mossman",
  "number-2-beacon-weipa",
  "pinkenba",
  "port-office-brisbane-river",
  "portalma",
  "portdouglas",
  "red-island-point-bamaga",
  "scarborough",
  "shorncliffe",
  "skardon-river",
  "skardon-river-offshore",
  "southtrees",
  "tangalooma",
  "thursday-island",
  "tin-can-bay-snapper-creek",
  "townsville-north-cardinal-beacon",
  "waddy-point-k-gari",
  "whyteislandnx",
].join(",");

/**
 * The gauges whose first readable year is 2015 or 2016, with an .ashx file before it whose
 * years throw, so they're read from 2015: the catalogue lists no other file of theirs before 2015.
 */
const FROM_2015 = [
  "bundaberg",
  "cairns",
  "gladstone-auckland-point",
  "karumba-071004a",
  "mooloolaba",
  "mourilyan",
  "rosslyn",
  "southport",
  "urangan",
  "weipa",
].join(",");

// The store's MSQ records started in 2020: earlier years were never asked for, and those
// without a header were refused. The end year is exclusive, and a UTC year holds the first 10
// hours of the next local year. Bowen's 2001 to 2014 and Townsville's 2011 to 2014 are only in
// .ashx files; Townsville's 2020 is read again for the 9.999 levels the store kept from it.
export default {
  description: "Read the Queensland archive years before 2020",
  touches: ["qld"],
  steps: [
    { ingest: `backfill qld ${WHOLE} 1982 2020`, timeout: 360 },
    { ingest: `backfill qld ${FROM_2015} 2015 2020` },
    { ingest: "backfill qld bowen 1995 2001" },
    { ingest: "backfill qld bowen 2015 2020" },
    // Without --refetch the backfill skips 2020 as already complete.
    { ingest: "backfill qld townsville 2015 2021 --refetch" },
    { ingest: "compact qld --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "the Queensland early-years errata read back from the published store",
      async verify(store) {
        const entries = IDS.map((id) => {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          return e;
        });
        await checkPublishedErrata(store, entries);
      },
    },
  ],
} satisfies Migration;
