import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { stationsPath } from "../store/paths.ts";
import { readRows } from "../store/parquet.ts";
import { CHART_ABOVE_M } from "../datums.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list column as DuckDB returns it. */
const list = (value: unknown): string[] =>
  (value as { items?: string[] } | null)?.items ?? (value as string[] | null) ?? [];

/** A map column as DuckDB returns it. */
const map = (value: unknown): Record<string, number> =>
  Object.fromEntries(
    ((value as { entries?: { key: string; value: number }[] } | null)?.entries ?? []).map((e) => [
      e.key,
      e.value,
    ]),
  );

// PEGELONLINE gauges BSH gives SKN at NHN for, a meter or two above their lowest tide.
const ABOVE = ["4930010", "4940030", "5970018", "5970023", "5970042"];
// Baltic gauges, where SKN at NHN is within centimeters of the lowest tide.
const BALTIC = ["9610066", "9620085", "9640015"];

// Links and `chart_datum` are worked out at publish, so the unlink of erratum `bsh-geesthacht-uuid` and the
// rule for fixed chart surfaces reach `stations.parquet` at the next one. This publishes now.
export default {
  description: "Publish Geesthacht's corrected link and chart datums measured against LAT",
  steps: [
    { ingest: "publish" },
    {
      check:
        "BSH's Geesthacht is linked to the gauge below the weir, and no SKN or CD named a chart datum stands over 0.5 m above LAT",
      async verify(store) {
        const rows = await readRows(stationsPath(store));
        const byId = new Map(rows.map((r) => [String(r.id), r]));
        const row = (id: string) => {
          const r = byId.get(id);
          if (!r) throw new Error(`${id} isn't in stations.parquet`);
          return { same_as: list(r.same_as), datums: map(r.datums), chart: r.chart_datum };
        };
        const e = errata.find((x) => x.id === "bsh-geesthacht-uuid");
        if (!e?.check) throw new Error("no erratum bsh-geesthacht-uuid with a check");
        await e.check(
          errataReader(() => store, store),
          e,
        );
        const upper = row("pegelonline/5930060");
        if (upper.datums.SKN !== undefined || upper.chart !== null)
          throw new Error("pegelonline/5930060, above the weir, has SKN or a chart datum");
        const lower = row("pegelonline/5930062");
        if (lower.datums.SKN === undefined)
          throw new Error("pegelonline/5930062, below the weir, has no SKN");
        // No station names a surface too high. Then both ways at gauges that show each: the name refused
        // and the offset kept where SKN is far above the lowest tide, and the name kept on the Baltic.
        for (const r of rows) {
          const datums = map(r.datums);
          const chart = r.chart_datum;
          if ((chart !== "SKN" && chart !== "CD") || datums.LAT === undefined) continue;
          // Rounded as the rule rounds it.
          const above = Math.round((datums.LAT - (datums[chart] ?? 0)) * 1e4) / 1e4;
          if (above > CHART_ABOVE_M)
            throw new Error(`${String(r.id)} names ${chart}, ${above.toFixed(3)} m above its LAT`);
        }
        for (const number of ABOVE) {
          const s = row(`pegelonline/${number}`);
          if (s.chart === "SKN") throw new Error(`pegelonline/${number} still names SKN`);
          if (s.datums.SKN === undefined || s.datums.LAT === undefined)
            throw new Error(`pegelonline/${number} lost its offset to SKN or LAT`);
        }
        for (const number of BALTIC)
          if (row(`pegelonline/${number}`).chart !== "SKN")
            throw new Error(`pegelonline/${number}, on the Baltic, no longer names SKN`);
      },
    },
  ],
} satisfies Migration;
