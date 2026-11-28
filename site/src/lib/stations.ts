// What a page works out from a station's row in stations.parquet, the same whether the row came from DuckDB at build
// time or from hyparquet in the Worker.

type Row = Record<string, any>;

/** A station's current datum epoch: its open one, else its latest that wasn't held or rejected. */
export function currentEpoch(station: Row): number {
  const epochs: Row[] = station.epochs ?? [];
  return (
    epochs.find((e) => e.state === "open")?.id ??
    Math.max(
      1,
      ...epochs.filter((e) => e.state !== "held" && e.state !== "rejected").map((e) => e.id),
    )
  );
}

// References an offset can be carried through between two stations of a gauge, from the store's own
// sharedReference in src/datums.ts: national height systems and Admiralty Chart Datum. Gauge zeros and tidal
// datums don't count, even under the same name, since two stations' can differ.
// shortcut: matches datum keys exactly, without the store's aliases, GESLA zeros or links.parquet's offsets; read
// links.parquet if a linked station's predictions go missing.
const REFERENCES = ["NAP", "NHN", "NN", "HN", "NGVD29", "RH2000", "AOD", "ACD"];
const isReference = (key: string) => REFERENCES.includes(key) || /^NAVD88\(.+\)$/.test(key);

/** Meters to add to a level in `from`'s datum to refer it to `to`'s, through a reference both have; undefined without one. */
export function shiftBetween(from: Row, to: Row): number | undefined {
  if (from.id === to.id) return 0;
  const [a, b] = [
    { ...from.datums, [from.datum]: 0 },
    { ...to.datums, [to.datum]: 0 },
  ];
  const keys = [...REFERENCES, ...Object.keys(a).filter((k) => k.startsWith("NAVD88("))];
  const shared = keys.find((k) => isReference(k) && a[k] !== undefined && b[k] !== undefined);
  return shared === undefined ? undefined : a[shared] - b[shared];
}
