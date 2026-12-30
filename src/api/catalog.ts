import type { Kind } from "../schema.ts";

/** What the API needs of a station from `stations.parquet`. */
export interface CatalogStation {
  id: string;
  source: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  country_code: string | null;
  kind: Kind | null;
  status: "active" | "inactive" | null;
  /** Whether the poller asks for the station's current values. */
  live: boolean;
  /** The station's first and last observation in the store, as ISO times. */
  first: string | null;
  last: string | null;
  /** The station to read for the gauge's observed levels, its own ID when it's the one. */
  preferred: string | null;
  /** The other stations of the same gauge, by ID. */
  same_as: string[];
  /** The current epoch's own reference, such as NAP, STND or PNP. */
  datum: string | null;
  chart_datum: string | null;
  /** Meters from a level in the current epoch to the chart datum as the station's agency publishes it, or null with none. */
  official_chart_datum_offset_m: number | null;
  frame: string | null;
  commercial_use: boolean;
  attribution: string;
  datums_attribution: string[];
  tide_station: string | null;
  min_interval_s: number | null;
  /** Whether the station has observed levels, in `products`. */
  levels: boolean;
  /** How often the station records a value, in seconds. */
  interval_s: number | null;
  /** The current epoch: the last one open. */
  epoch: number | null;
  /** Each epoch's span, and its meters to the current epoch, null where it doesn't convert. */
  epochs: ReadonlyMap<number, CatalogEpoch>;
  /** Each epoch's meters to add to refer a level in it to each named datum, as in `offsets.parquet`. */
  offsets: Map<number, Map<string, number>>;
}

/** An epoch's span in ms, either end null when open, and its meters to the current epoch. */
export interface CatalogEpoch {
  since: number | null;
  until: number | null;
  to_current: number | null;
}

export type Catalog = Map<string, CatalogStation>;

// Almost every station has just its original epoch. Share this read-only map
// so that a Worker can hold two catalogues while it reloads the station list.
const ORIGINAL: ReadonlyMap<number, CatalogEpoch> = new Map([
  [1, Object.freeze({ since: null, until: null, to_current: 0 })],
]);

/**
 * How long after its read began the levels Worker answers from a catalog: one
 * whose reads have failed longer stops answering, so no reader goes by
 * epochs from before a publish for longer than this. `misplaced` waits longer
 * after a publish before dropping rows from files the earlier epochs read
 * (`PUBLISHED_FOR_MS`).
 */
export const CATALOG_MAX_AGE_MS = 30 * 60_000;

/**
 * The catalog of `stations.parquet`'s rows, with each epoch's `id`, `since`,
 * `until`, `to_current` and `state` as arrays in step (`epoch_ids` for the
 * IDs), `first` and `last` as ISO times, and the offsets derived from them.
 * Pass the same map for each batch to add its stations as they're read.
 */
export function buildCatalog(
  stations: Record<string, unknown>[],
  offsets: Record<string, unknown>[],
  catalog: Catalog = new Map(),
): Catalog {
  for (const s of stations) {
    // Each epoch's fields, as arrays in step.
    const ids = (s.epoch_ids as (number | string)[]).map(Number);
    const [since, until, toCurrent, state] = [s.since, s.until, s.to_current, s.state] as [
      (string | null)[],
      (string | null)[],
      (number | null)[],
      string[],
    ];
    const open = ids.findLastIndex((_, i) => state[i] === "open");
    catalog.set(String(s.id), {
      id: String(s.id),
      source: String(s.source),
      name: String(s.name),
      latitude: (s.lat as number | null) ?? null,
      longitude: (s.lon as number | null) ?? null,
      country_code: (s.country_code as string | null) ?? null,
      kind: (s.kind as Kind | null) ?? null,
      status: (s.status as "active" | "inactive" | null) ?? null,
      live: s.live === true,
      first: (s.first as string | null) ?? null,
      last: (s.last as string | null) ?? null,
      preferred: (s.preferred as string | null) ?? null,
      same_as: (s.same_as as string[] | null) ?? [],
      datum: (s.datum as string | null) ?? null,
      chart_datum: (s.chart_datum as string | null) ?? null,
      official_chart_datum_offset_m: (s.official_chart_datum_offset_m as number | null) ?? null,
      frame: (s.frame as string | null) ?? null,
      commercial_use: s.commercial_use === true,
      attribution: String(s.attribution ?? ""),
      datums_attribution: (s.datums_attribution as string[] | null) ?? [],
      tide_station: (s.tide_station as string | null) ?? null,
      min_interval_s: (s.min_interval_s as number | null) ?? null,
      interval_s: (s.interval_s as number | null) ?? null,
      levels: ((s.products as string[] | null) ?? []).includes("levels"),
      epoch: open < 0 ? null : ids[open]!,
      // A held epoch waits on a decision, so its values aren't part of the series in any datum.
      epochs:
        ids.length === 1 &&
        ids[0] === 1 &&
        open === 0 &&
        since[0] === null &&
        until[0] === null &&
        toCurrent[0] === 0
          ? ORIGINAL
          : new Map(
              ids.flatMap((id, i) =>
                state[i] === "held"
                  ? []
                  : [
                      [
                        id,
                        { since: ms(since[i]!), until: ms(until[i]!), to_current: toCurrent[i]! },
                      ] as const,
                    ],
              ),
            ),
      offsets: new Map(),
    });
  }
  for (const o of offsets) {
    const station = catalog.get(String(o.station));
    if (!station) continue;
    const epoch = Number(o.epoch);
    let byDatum = station.offsets.get(epoch);
    if (!byDatum) station.offsets.set(epoch, (byDatum = new Map()));
    byDatum.set(String(o.datum), Number(o.offset_m));
  }
  return catalog;
}

function ms(time: string | null): number | null {
  return time === null ? null : Date.parse(time);
}
