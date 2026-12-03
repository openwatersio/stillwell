import type { ErrataFile } from "../../errata.ts";

export default {
  errata: [
    {
      id: "dwr-b95620-another-header",
      stations: [],
      handling: "refused",
      error:
        "WDL's raw stage file for San Joaquin River at Rindge Pump (B95620) carries the header of another station, B95468 (Middle River at Middle River).",
      response:
        "The adapter refuses a file that names another station, so the store has no `dwr` station or values for B95620 until WDL fixes it. A refresh lists B95620 only while its file is usable. `stations` stays empty, since the store lists no such station.",
      evidence:
        "On 2026-12-03 the file's header names B95468, with variable code 821 and no notes, where B95620's own number and its stage variable, 233, belong. B95468's own stage file names B95468 with variable 233. Refreshes of the list on 2026-11-25 and 2026-12-03 found the same header.",
      // Another WDL station's levels show the read isn't empty for another reason.
      check: async (store) => {
        if (!(await store.levels("dwr/B95060", "2025-01-01", "2026-01-01")).length)
          throw new Error("the store holds no B95060 levels in 2025");
        if (await store.station("dwr/B95620")) throw new Error("the store lists dwr/B95620");
      },
    },
  ],
  retired: ["dwr-b95580-another-header"],
} satisfies ErrataFile;
