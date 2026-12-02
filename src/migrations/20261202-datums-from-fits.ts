import { TIDAL_DATUMS } from "../datums.ts";
import { readStationList } from "../store/parquet.ts";
import { stationListPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

// A CO-OPS station's chart datum is named by the tidal epoch its list gives (`datums_tidal_epoch`),
// which a refresh of the list reads from CO-OPS. Datums are worked out at publish.
export default {
  description: "Name each CO-OPS chart datum by its tidal epoch",
  steps: [
    { ingest: "stations coops --no-publish" },
    { ingest: "publish" },
    {
      check:
        "every chart datum has an offset, every set comes from one place, and CO-OPS's chart datums carry their epochs",
      async verify(store) {
        const stations = await readStationList(stationsPath(store));
        const coops = await readStationList(stationListPath(store, "coops"));
        if (!stations?.length || !coops?.length)
          throw new Error("no stations.parquet or CO-OPS list");
        const epochs = new Map(
          coops.map((s) => [
            s.id,
            (s as { datums_tidal_epoch?: string | null }).datums_tidal_epoch ?? null,
          ]),
        );
        if (![...epochs.values()].some((e) => e !== null))
          throw new Error("no CO-OPS station lists a tidal epoch");
        let named = 0;
        for (const s of stations) {
          const chart = s.chart_datum ?? null;
          if (chart !== null && chart !== s.datum && s.datums[chart] === undefined)
            throw new Error(`${s.id}: no offset to its chart datum ${chart}`);
          const from = new Set(
            TIDAL_DATUMS.flatMap((k) => (k in s.datums ? [s.datums_source?.[k]] : [])),
          );
          if (from.size > 1) throw new Error(`${s.id}: tidal datums from ${[...from].join(", ")}`);
          for (const value of Object.values(s.datums_source ?? {}))
            if (!["source", "fit", "computed"].includes(value))
              throw new Error(`${s.id}: an offset from ${value}`);
          if (from.has("fit") && s.tidal !== true && s.kind !== "coastal")
            throw new Error(`${s.id}: a fit's set at a station neither tidal nor on the coast`);
          if (s.frame === "gauge" && chart === null)
            throw new Error(`${s.id}: the gauge's frame with no chart datum`);
          if (s.source !== "coops") continue;
          // A station CO-OPS gives MLLW for has it as its chart datum, under its epoch's name.
          const listed = coops.find((c) => c.id === s.id);
          if (listed?.datums.MLLW === undefined) continue;
          const name = `MLLW(${epochs.get(s.id) ?? "coops"})`;
          if (chart !== name) throw new Error(`${s.id}: chart datum ${chart}, not ${name}`);
          if (s.datums[name] !== listed.datums.MLLW)
            throw new Error(`${s.id}: ${name} is ${s.datums[name]}, not CO-OPS's MLLW`);
          if (epochs.get(s.id)) named++;
        }
        if (!named) throw new Error("no CO-OPS chart datum carries a tidal epoch");
        const seattle = stations.find((s) => s.id === "coops/9447130");
        if (seattle?.chart_datum !== "MLLW(1983-2001)")
          throw new Error(`Seattle's chart datum is ${seattle?.chart_datum}`);
      },
    },
  ],
} satisfies Migration;
