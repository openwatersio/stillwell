import { flaggedSpan, type ErrataFile } from "../../errata.ts";

export default {
  errata: [
    {
      id: "imas-tasmania-macquarie-heads-peak",
      stations: ["imas-tasmania/MH_MACQUARIEHEADS"],
      since: "2021-07-28",
      until: "2021-07-29",
      from: "2021-07-28T03:54Z",
      to: "2021-07-28T07:12Z",
      handling: "flagged",
      error:
        "Table 15 gives a maximum of 1.207 m AHD-TAS83 at Macquarie Heads. Four CSV observations on 28 July 2021 exceed that maximum even after rounding to the report's precision. The highest is 1.287 m at 07:06 UTC. Nearby gauges in the same archive also record high water around that time.",
      response:
        "Keep the reported levels and flag the interval from 03:54 UTC to before 07:12 UTC as suspect pending clarification from IMAS.",
      evidence:
        "https://data.imas.utas.edu.au/attachments/f41b5349-1251-4f89-aaf3-46e12d692f1e/Tas_Tide_Monitoring_Project_30Jun2023.pdf",
      check: flaggedSpan,
    },
  ],
  retired: [],
} satisfies ErrataFile;
