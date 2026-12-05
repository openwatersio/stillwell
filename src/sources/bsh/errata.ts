import type { ErrataFile } from "../../errata.ts";

export default {
  errata: [
    {
      id: "bsh-geesthacht-uuid",
      stations: ["bsh/732D"],
      handling: "corrected",
      error:
        "BSH's file for gauge 732D, 'Geesthacht, Elbe, Wehr, Unterpegel', gives `pegelonline_uuid` 44f7e955-c97d-45c8-9ed7-19406806fb4c, which is PEGELONLINE's GEESTHACHT (5930060), a gauge above the weir, 2.7 km upstream. The gauge below the weir, at BSH's position, is WEHR GEESTHACHT UP (5930062, UUID 0f7f58a8-411f-43d9-b42a-e897e63c4faa).",
      response:
        "The link to `pegelonline/5930060` is refused by a decision in `UNLINKS` (src/same-as.ts), so 732D's SKN isn't carried to the gauge above the weir. Nearness and name link 732D to `pegelonline/5930062`, which takes its SKN.",
      evidence:
        "December 2026. BSH's `DE__732D_tides.json` places 732D at 53.42333 N 10.33472 E, with its zero 5.02 m below NHN and SKN 0.81 m below NHN. PEGELONLINE's station list gives the UUID in BSH's file to GEESTHACHT (5930060), at Elbe km 583.393, 53.426505 N 10.374522 E, 2.66 km from BSH's position, with its zero 0.024 m below NHN; the store's levels there stand about 4.1 m above NHN in the mean, with a mean tidal range of 8 cm, the river impounded above the weir. PEGELONLINE's WEHR GEESTHACHT UP (5930062) is at km 585.99, 53.423294 N 10.334765 E, 5 m from BSH's position, with its zero 5.016 m below NHN, within 4 mm of the zero BSH gives. Carried through NHN along BSH's link, 732D's SKN stood 4.9 m below the lowest tide at 5930060.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        const row = (await store.rows("stations.parquet")).find((r) => r.id === id);
        if (!row) throw new Error(`stations.parquet doesn't list ${id}`);
        const sameAs = (row.same_as as { items: string[] }).items;
        if (sameAs.includes("pegelonline/5930060") || !sameAs.includes("pegelonline/5930062"))
          throw new Error(`${id} is linked to ${sameAs.join(", ") || "nothing"}`);
        // 732D's SKN reaches the gauge below the weir and not the one above it.
        const offsets = await store.rows("offsets.parquet");
        const skn = (station: string) =>
          offsets.some((r) => r.station === station && r.datum === "SKN");
        if (skn("pegelonline/5930060")) throw new Error("pegelonline/5930060 has an offset to SKN");
        if (!skn("pegelonline/5930062"))
          throw new Error("pegelonline/5930062 has no offset to SKN");
      },
    },
  ],
  questions: [
    {
      id: "bsh-skn-at-nhn",
      stations: [
        "bsh/685P",
        "bsh/691R",
        "bsh/692A",
        "bsh/693P",
        "bsh/700R",
        "bsh/704R",
        "bsh/706P",
        "bsh/710P",
        "bsh/718P",
        "bsh/750A",
        "bsh/750B",
        "bsh/750C",
        "bsh/810A",
        "bsh/810P",
      ],
      question:
        "At 28 gauges, your files for 2026 and 2027 give `SKN (unter NHN)` as 0, and where they give PNP, `SKN (ueber PNP)` equals its depth below NHN. Four are on the Baltic (Kalkgrund, Kiel-Holtenau, Travemünde, Warnemünde), and at the three with levels from the WSV, SKN is within 0.13 m of the lowest astronomical tide we compute from them. The rest are on tidal tributaries of the Elbe, Weser and Ems. At 14 of those, SKN is above the mean low water (MNW) the same file gives for 2027, by 0.15 to 1.38 m: Hechthausen (685P), Kasenort (691R), Itzehoe Hafen (692A), Breitenberg (693P), Krückau-Sperrwerk Binnenpegel (700R), Pinnau-Sperrwerk Binnenpegel (704R), Uetersen (706P), Stade (710P), Buxtehude (718P), Wasserhorst (750A), Ritterhude (750B), Niederblockland (750C), Nortmoor (810A) and Westringaburg (810P). At nine of them the lowest astronomical tide we compute from the WSV's levels is 0.5 to 2.0 m below SKN. Is SKN at these gauges defined as NHN, as on the Baltic, or does the 0 stand for a chart datum that hasn't been set? Are these waters charted, and to which datum?",
      why: "If the 0 marks a gauge with no chart datum, the adapter would give no SKN there, at every gauge of that kind, and none would be carried to the WSV's series. If SKN is defined as NHN in these waters, the store would name it their chart datum whatever its height above the lowest tide, and say in its documentation that SKN isn't a low-water datum there.",
      meanwhile:
        "The store keeps the offset BSH gives in `datums` at every gauge and at the PEGELONLINE series linked to it. It names SKN a station's `chart_datum` only where SKN stands no more than 0.5 m above the station's LAT (`CHART_ABOVE_M` in src/datums.ts). Where it stands higher, `chart_datum` is a linked series' chart datum, or null. A BSH gauge with no LAT in the store keeps SKN as its chart datum.",
      asked: null,
      answer: null,
    },
  ],
  retired: [],
} satisfies ErrataFile;
