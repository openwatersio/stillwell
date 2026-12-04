import { flaggedSpan, type ErrataFile } from "../../errata.ts";

const REPORT =
  "https://data.imas.utas.edu.au/attachments/f41b5349-1251-4f89-aaf3-46e12d692f1e/Tas_Tide_Monitoring_Project_30Jun2023.pdf";

export default {
  errata: [
    {
      id: "imas-tasmania-st-helens-benchmark",
      stations: ["imas-tasmania/GB_STHELENS"],
      handling: "corrected",
      error: "The St Helens CSV leaves the survey benchmark blank.",
      response: "Use the SPM9340 RM4 reference listed for St Helens in the technical report.",
      evidence: `Table 4 of the IMAS technical report identifies the mark. ${REPORT}`,
      async check(store, e) {
        const station = await store.station(e.stations![0]!);
        if (station?.epochs[0]?.reference !== "SPM9340 RM4")
          throw new Error("The store does not list St Helens with reference SPM9340 RM4");
      },
    },
    {
      id: "imas-tasmania-macquarie-heads-peak",
      stations: ["imas-tasmania/MH_MACQUARIEHEADS"],
      since: "2021-07-28",
      until: "2021-07-29",
      from: "2021-07-28T03:54Z",
      to: "2021-07-28T07:12Z",
      handling: "flagged",
      error:
        "Table 15 gives a maximum of 1.207 m AHD-TAS83 at Macquarie Heads. Four CSV observations on 28 July 2021 exceed that maximum at the report's precision.",
      response:
        "Keep the reported levels and flag the 33 samples from 03:54 UTC to before 07:12 UTC as suspect. This interval covers the repeated exceedances and the samples between them where the peak's shape remains uncertain.",
      evidence: `The CSV records 1.248112104 m at 03:54 UTC, 1.207515023 m at 05:12, 1.216695255 m at 06:06, and 1.286975147 m at 07:06. Strahan and Sarah Island also show high water during the event. Table 15 gives the lower maximum. ${REPORT}`,
      async check(store, e) {
        await flaggedSpan(store, e);
        const from = Date.parse(e.from!);
        const to = Date.parse(e.to!);
        const rows = await store.levels(e.stations![0]!, e.since!, e.until!);
        const span = rows.filter(({ time }) => time >= from && time < to);
        if (
          span.length !== 33 ||
          span.some(({ time }, i) => time !== from + i * 360_000) ||
          Math.round(span.at(-1)!.level * 1000) !== 1287
        )
          throw new Error(
            "The store does not hold the full disputed Macquarie Heads peak interval",
          );
      },
    },
  ],
  questions: [
    {
      id: "imas-tasmania-clock-references",
      stations: "every station",
      question:
        "Are comparison records or field clock checks available for the temporary gauges, particularly in the Huon Estuary, Georges Bay and Macquarie Harbour?",
      why: "Regional tide predictions show different phase lags across gauges. A same-site comparison could distinguish tidal travel from a logger clock offset.",
      meanwhile: "Keep the reported fixed UTC+10 convention.",
    },
    {
      id: "imas-tasmania-datum-references",
      stations: "every station",
      question:
        "Are independent AHD-TAS83 water-level comparisons available for any of the temporary gauges, especially Tinderbox and the Huon and Macquarie Harbour sites where the report cautions about survey differences?",
      why: "Comparisons at the same gauges would help distinguish local survey offsets from real differences in water level.",
      meanwhile: "Keep the surveyed AHD-TAS83 datum without estimating new offsets.",
    },
  ],
  retired: [],
} satisfies ErrataFile;
