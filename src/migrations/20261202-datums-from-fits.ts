import { TIDAL_DATUMS } from "../datums.ts";
import { currentEpoch } from "../epochs.ts";
import { readStationList } from "../store/parquet.ts";
import { stationListPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

// Datums are worked out at publish, so a publish is the whole change.
export default {
  description: "Take each station's tidal datums from its own fit",
  steps: [
    { ingest: "publish" },
    {
      check:
        "every chart datum has its offset in datums, every set comes from one place, and CO-OPS's MLLW is each station's official chart datum",
      async verify(store) {
        const stations = await readStationList(stationsPath(store));
        const coops = await readStationList(stationListPath(store, "coops"));
        if (!stations?.length || !coops?.length)
          throw new Error("no stations.parquet or CO-OPS list");
        const published = new Set(stations.map((s) => s.id));
        const absent = coops.filter((s) => !published.has(s.id)).map((s) => s.id);
        if (absent.length)
          throw new Error(`${absent.length} CO-OPS stations aren't published: ${absent[0]}`);
        let [official, fitted, zero] = [0, 0, 0];
        for (const s of stations) {
          const chart = s.chart_datum ?? null;
          if (chart !== null && s.datums[chart] === undefined)
            throw new Error(`${s.id}: no offset to its chart datum ${chart}`);
          if (chart === null && (s.official_chart_datum_offset_m ?? null) !== null)
            throw new Error(`${s.id}: an official chart datum with no chart datum`);
          for (const name of Object.keys(s.datums))
            if (name.includes("(") && !name.startsWith("NAVD88("))
              throw new Error(`${s.id}: a datum named ${name}`);
          // An agency's chart datum can stand beside a set that has no datum of its name, so it
          // isn't counted with the set.
          const beside = (s.official_chart_datum_offset_m ?? null) !== null ? chart : null;
          const from = new Set(
            TIDAL_DATUMS.flatMap((k) =>
              k in s.datums && k !== beside ? [s.datums_source?.[k]] : [],
            ),
          );
          if (from.size > 1) throw new Error(`${s.id}: tidal datums from ${[...from].join(", ")}`);
          for (const value of Object.values(s.datums_source ?? {}))
            if (!["source", "fit", "computed"].includes(value))
              throw new Error(`${s.id}: an offset from ${value}`);
          if (from.has("fit")) fitted++;
          if (chart !== null && chart === s.datum && s.datums[chart] === 0) zero++;
          if (from.has("fit") && s.tidal !== true && s.kind !== "coastal")
            throw new Error(`${s.id}: a fit's set at a station neither tidal nor on the coast`);
          if (s.frame === "gauge" && chart === null)
            throw new Error(`${s.id}: the gauge's frame with no chart datum`);
          // A station CO-OPS gives MLLW for has it as its chart datum, and CO-OPS's offset as
          // the official one, whichever set its `datums` holds. The offset is its published
          // current epoch's, which is the list's but while new epochs wait to be written.
          const mllw = s.source === "coops" ? currentEpoch(s.epochs).datums.MLLW : undefined;
          if (mllw === undefined) continue;
          if (chart !== "MLLW") throw new Error(`${s.id}: chart datum ${chart}, not MLLW`);
          if (s.official_chart_datum_offset_m !== mllw)
            throw new Error(
              `${s.id}: official chart datum ${s.official_chart_datum_offset_m}, not CO-OPS's ${mllw}`,
            );
          official++;
        }
        if (!official) throw new Error("no CO-OPS station has an official chart datum");
        if (!fitted) throw new Error("no station takes its tidal datums from its fit");
        if (!zero) throw new Error("no station has the zero of its levels as its chart datum");
      },
    },
  ],
} satisfies Migration;
