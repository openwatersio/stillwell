import type { Epoch, StoredStation } from "./schema.ts";

// The publisher and the API derive each conversion from one station row. This
// file has no runtime dependencies so the Worker needn't load the adapters.

/**
 * Tidal datums: the names a reduction of levels or a prediction gives, which
 * move with the years they are reduced over and make up a station's set.
 * Every other name is a height system or a fixed surface.
 */
export const TIDAL_DATUMS = [
  "HAT",
  "HHWLT",
  "MHWS",
  "MHHW",
  "MHW",
  "DTL",
  "MTL",
  "MSL",
  "MLW",
  "MLLW",
  "MLWS",
  "NLLW",
  "ALLW",
  "TLT",
  "LLWLT",
  "LAT",
];
export const isTidal = (key: string) => TIDAL_DATUMS.includes(key);

/** Chart datums fixed for a whole stretch of coast or river, which carry between series of a gauge however far apart. */
export const FIXED_CHARTS = ["SKN", "CD"];

export const roundOffset = (m: number) => Math.round(m * 1e4) / 1e4 + 0; // + 0 turns -0 into 0

/** One row of `offsets.parquet`. */
export type OffsetRow = {
  station: string;
  epoch: number;
  datum: string;
  offset_m: number;
};

type OffsetEpoch = Pick<Epoch, "id" | "state" | "to_current" | "datums">;
export type OffsetStation = Pick<StoredStation, "id" | "datum" | "datums" | "datums_source"> & {
  epochs: OffsetEpoch[];
};

/**
 * Meters to add to a level in each epoch to refer it to each named datum. An
 * epoch that converts to the current one reaches every current offset through
 * its `to_current`; one that doesn't has only its frozen offsets. A station's
 * own label (RWS's offshore `MSL`, `NAP`, `STND`) isn't the datum of that name,
 * so `datums` holds it only where it is the station's chart datum, as
 * Kartverket's `CD` is, and it gets a row only there or where it is a fixed
 * chart surface (`FIXED_CHARTS`), and only in an epoch that converts. A
 * reader takes a level in its own epoch's reference through `to_current`.
 * Every other row is a real conversion. Where the station's
 * set of tidal datums isn't its source's, an epoch that doesn't convert has no
 * row for a tidal datum: its frozen one is the source's, and under one name it
 * would sit beside the current epoch's from another reduction.
 */
export function offsetRows(s: OffsetStation): OffsetRow[] {
  // A zero named for a fixed chart surface is that surface, whether or not it is named the chart datum.
  const current = FIXED_CHARTS.includes(s.datum) ? { ...s.datums, [s.datum]: 0 } : s.datums;
  const set = TIDAL_DATUMS.map((k) => s.datums_source?.[k]).find((from) => from !== undefined);
  // A rejected epoch's levels read as the epoch before it, so frozen offsets are that one's too.
  const frozen = (e: OffsetEpoch) => {
    const datums =
      e.state === "rejected"
        ? (s.epochs
            .filter((b) => b.id < e.id && b.state !== "held" && b.state !== "rejected")
            .at(-1)?.datums ?? e.datums)
        : e.datums;
    return set === undefined || set === "source"
      ? datums
      : Object.fromEntries(Object.entries(datums).filter(([k]) => !isTidal(k)));
  };
  return s.epochs.flatMap((e: OffsetEpoch) =>
    Object.entries(
      e.to_current === null
        ? frozen(e)
        : Object.fromEntries(
            Object.entries(current).map(([k, v]) => [k, roundOffset(e.to_current! + v)]),
          ),
    ).map(([datum, offset_m]) => ({ station: s.id, epoch: e.id, datum, offset_m })),
  );
}
