import type { Extreme, Sample, TransitExtreme } from "./types.ts";

/**
 * Quality flags, ordered from best to worst so that combining two flags is
 * `Math.max`. Source flags fold into these, and QC can only make a flag worse.
 */
export const Flag = {
  good: 0,
  interpolated: 1,
  preliminary: 2,
  suspect: 3,
  bad: 4,
} as const;

export type Flag = (typeof Flag)[keyof typeof Flag];

export const FLAG_NAMES = Object.keys(Flag) as (keyof typeof Flag)[];

/**
 * One value in a series. `received` is when we first saw it, if we saw it
 * arrive. `flag` is the worse of the source's flag and QC's; `source_flag` is
 * the source's alone, kept so that whether the source finalized a value isn't
 * lost when QC marks it. Values written before it was kept have none.
 */
export interface Observation extends Sample {
  flag: Flag;
  source_flag?: Flag;
  received?: number;
}

/** A high or low water a source publishes, observed or predicted. */
export type PublishedExtreme = (Extreme | TransitExtreme) & { flag: Flag };

export type Kind = "coastal" | "estuary" | "lake" | "river";

/** What a station has in the store. */
export type Product = "levels" | "extremes" | "predictions" | "predicted_extremes";

export interface Station {
  /** `<source>/<source_id>`, e.g. `rws/hoekvanholland`. */
  id: string;
  source: string;
  source_id: string;
  name: string;
  lat: number;
  lon: number;
  country_code: string | null;
  kind: Kind | null;
  /** Native sampling interval of the observed series, in seconds; `stations.parquet` gives the measured step where it's null. */
  interval_s: number | null;
  /** What levels are measured from, e.g. `NAP`, `PNP`, `MLLW`. */
  datum: string;
  /** Meters to add to a level in `datum` to refer it to each other datum. */
  datums: Record<string, number>;
  /**
   * Where each of `datums` came from: the source, the station's own fit, or
   * computed from another series of the gauge (`src/datums.ts`). Set as
   * `stations.parquet` is built, as are `datums_epoch`, `chart_datum` and `frame`.
   */
  datums_source?: Record<string, "source" | "fit" | "computed">;
  /** The period each tidal datum in `datums` was reduced over, where known. */
  datums_epoch?: Record<string, { start: string; end: string }>;
  /** The credits owed for offsets in `datums` carried from another series of the gauge, one per series. */
  datums_attribution?: string[];
  /**
   * The datum the station's waters are charted to, by its plain name, such as
   * `CD`, `MLLW` or `LAT`, with its offset under that name in `datums`, or null
   * when the station has no offset to it (src/datums.ts).
   */
  chart_datum?: string | null;
  /**
   * Meters to add to a stored level to refer it to the chart datum as the
   * agency publishes it for the station, its own source's or one carried from
   * a linked series, or null where no agency publishes one. It differs from
   * `datums[chart_datum]` where that is the station's own fit's.
   */
  official_chart_datum_offset_m?: number | null;
  /**
   * `gauge` when the station has constants fitted to its levels as they are
   * now and its chart datum is the zero of those levels or a datum of its fit;
   * `source` when the chart datum is the source's or computed, or the station
   * has no constants; `unknown` with no chart datum.
   */
  frame?: "gauge" | "source" | "unknown";
  products: Product[];
  /**
   * First and last observation in the store, as ISO times; null until a store
   * job fills them in. Derived from the store, never committed.
   */
  first: string | null;
  last: string | null;
  /**
   * The years of levels not accounted for, from its source's earliest year
   * on, as far as `backfillStatus` in `src/backfilled.ts` judges the station.
   * Empty when every year judged is accounted for, or the source serves the
   * station only its last days (`pollOnly`) and some of it is stored, or it
   * has nothing stored and isn't live; only the years of its last 31 days, the
   * longest any such source serves, where such a live station has nothing
   * stored; null where it isn't
   * known.
   * Set as `stations.parquet` is built, never by an adapter.
   */
  missing_years?: number[] | null;
  license: string;
  commercial_use: boolean;
  attribution: string;
  /** slackwater-database station (`source/id`) for the same gauge. */
  tide_station: string | null;
  /** Other store series from the same physical gauge, by `src/same-as.ts`. */
  same_as: string[];
  /**
   * The series to use for the gauge's observed levels among this one and its
   * `same_as`, the station's own ID when it's the one. Set as
   * `stations.parquet` is built, never by an adapter.
   */
  preferred?: string;
  /** The IDs of the errata that affect the station: its source's, from `src/sources/<source>/errata.ts`, and those listing it as a copy. Set as `stations.parquet` is built. */
  errata?: string[];
  status: "active" | "inactive";
  /** Whether ingest asks for this station's current values: the poller. */
  live: boolean;
  /**
   * Where the source's quality checks of this station's values start, as a
   * UTC instant, stated by the source or inferred from its flags
   * (`source_qc_start_inferred`): it won't check the `preliminary` values
   * before it, so one is final as it stands, having passed only the store's
   * QC. Null or absent where none is known. Absent in a source's list means
   * the adapter hasn't asked yet.
   */
  source_qc_start?: string | null;
  /**
   * Whether `source_qc_start` is inferred from the source's own flags rather
   * than stated by the source: true or false with a date, null without one.
   */
  source_qc_start_inferred?: boolean | null;
  /**
   * Whether the station's levels carry a tide, measured from its last year in
   * the store (`<source>/analysis.parquet`, `src/store/analysis.ts`):
   * null where they can't say, or before its first analysis. QC's flatline
   * and outlier rules follow it (`qcFor`). Set as `stations.parquet` is built
   * and as ingest reads a list, never by an adapter.
   */
  tidal?: boolean | null;
  /** The lunar tide `tidal` is judged by, M2's and O1's amplitudes added, in meters. */
  tide_m?: number | null;
  /** How often the source lets us ask for this station, in seconds. */
  min_interval_s: number | null;
  source_url: string | null;
}

/**
 * A station as a source lists it, with `datum` null when the source didn't say
 * this time. `reference` names the reference its levels are measured against,
 * where the source says more than the datum's label: a new `id` under the same
 * label is a moved gauge zero. `since` is the first whole local day on it,
 * when the source says.
 */
export type ListedStation = Omit<Station, "datum"> & {
  datum: string | null;
  reference?: { id: string; since: string | null } | null;
  /**
   * True when `datums` is empty because the source's offsets for the station
   * are known to be wrong, so the refresh clears the stored ones rather than
   * keep them as it does for offsets the source left out.
   */
  no_datums?: boolean;
  /** A decision the refresh must flag after saving the list. Only the report keeps it. */
  review?: string;
};

/**
 * A span over which a station's levels share one reference. Each epoch has its
 * own series files, and `to_current` puts its levels in the current epoch's
 * datum, or is null when they can't be. See docs/stations.md.
 */
export interface Epoch {
  /** Counts up from 1 and is never reused. Each epoch's files are in a directory of its number. */
  id: number;
  datum: string;
  /** UTC instants; `since` is null for a first epoch with no known start, `until` for the current one. */
  since: string | null;
  until: string | null;
  /** The last refresh whose fetch named this epoch's datum. */
  seen: string | null;
  /** The source's own name for the reference, such as PEGELONLINE's `gaugeZero.validFrom`. */
  reference: string | null;
  /**
   * Where the source says `reference` starts, as a UTC instant, or null when it
   * doesn't say. A first epoch with no `since` learns it here, so a
   * later change can still be checked against it.
   */
  reference_since: string | null;
  /** Offsets to other datums, as `Station.datums`; frozen when the epoch closes. */
  datums: Record<string, number>;
  to_current: number | null;
  state: "open" | "closed" | "held" | "rejected";
}

/** A station as the store's lists hold it, with its datum epochs. */
export type StoredStation = Station & { epochs: Epoch[] };

/**
 * A decision on one epoch, keyed in `Overrides.epochs` by
 * `epochKey`: confirm or reject a held one, reject one that never happened,
 * end the epoch before it earlier than the source said, start it at an instant
 * the values show, or say how to convert it when no shared reference does.
 */
export interface EpochDecision {
  confirm?: boolean;
  reject?: boolean;
  /** YYYY-MM-DD: the last whole local day the previous epoch is known to hold. */
  until?: string;
  /**
   * An instant in UTC (`2026-11-10T22:45:00Z`) the values show the epoch's reference
   * began, when the source dated the change late or not at all. The epoch before it
   * holds until then, so no reading falls between them. Only moves a start earlier,
   * and, since the decision is keyed by the start it replaces, applies once; it stands
   * alone, with none of the other fields.
   */
  since?: string;
  to_current?: number;
  note: string;
}

/**
 * A day or instant a station's zero moved though the source never said, found
 * from its values, against another record of the gauge or a neighbor where
 * the store has one. Never removed once applied, as backfill reads it.
 */
export interface EpochSplit {
  /**
   * The first local day on the new zero (YYYY-MM-DD), or, where the values show
   * it, the first instant on it (`2016-10-01T05:00:00Z`). A day leaves the
   * hours a local day may start in outside both epochs; an instant leaves none.
   */
  since: string;
  /**
   * YYYY-MM-DD: a day a store's list may already hold this split's epoch at.
   * That epoch moves to `since`, earlier, and the one before it ends there.
   * Where no epoch starts at that day, it does nothing. Only with a `since`
   * that is a day.
   */
  from?: string;
  /**
   * The offsets the source publishes were measured on the new zero, so the
   * epoch before the split keeps none, rather than a copy that reads as its own.
   * It applies as the split opens the epoch, not to one a store already holds.
   */
  new_offsets?: boolean;
  note: string;
}

/**
 * A station listed in the wrong datum before it held any values. When the
 * source first lists it in `datum`, its epochs are replaced by fresh ones
 * from the start of its record, rather than a new epoch opening at that
 * refresh. A decision made after checking what files the store holds for its
 * epochs, since they'd no longer be read. It applies once: never to a
 * station that already has an epoch in `datum`.
 */
export interface EpochRestart {
  datum: string;
  note: string;
}

/** Decisions made about a source's stations, kept in its adapter. */
export interface Overrides {
  epochs?: Record<string, EpochDecision>;
  /** By station (`EpochRestart`). */
  restarts?: Record<string, EpochRestart>;
  /** By station: where to split its epochs, each split opening an epoch from that day or instant. */
  splits?: Record<string, EpochSplit[]>;
  /**
   * By station: spans of UTC days, from the first to before the second, whose readings the source no
   * longer serves, found by asking it. The store keeps them, and no backfill can write them into a
   * new epoch's files, so publish doesn't wait for them (`src/store/splits.ts`).
   */
  withdrawn?: Record<string, [string, string][]>;
}

export interface SourceMetadata {
  id: string;
  name: string;
  url: string;
  license: {
    id: string;
    name: string;
    url: string;
    /**
     * The default for the source's stations; a station's own terms can differ.
     * `sources.json` publishes it as true only where every station allows it.
     */
    commercial_use: boolean;
    /**
     * Whether the terms let anyone republish the data, which the public store
     * does. A source that withholds it keeps its list and series in the
     * restricted store. A source whose terms ask for permission to republish,
     * once it's asked for, is in the public store with `commercial_use` false
     * until it's given. This, not `commercial_use`, decides the store.
     */
    redistribution: boolean;
  };
  attribution: string;
  /**
   * Where to report an error in the source's data: the agency's published
   * mailbox or contact form, at least one of them. Never a person's own
   * address, since `sources.json` publishes it.
   */
  contact: { email: string; url?: string } | { email?: string; url: string };
  /**
   * Conditions of use beyond the license and credit. The changes Stillwell
   * makes to every source are stated in the `sources.json` schema.
   */
  terms?: string;
  /** Shows the full source notice alongside observations and embeds it in their files. */
  prominent_notice?: boolean;
  /**
   * `current` when the source serves past values measured from each station's
   * current reference, as PEGELONLINE's raw-data download does, so a backfill
   * can reach back before the date the source gives that reference.
   * `previous` when it serves past values in the reference of their time, as
   * RWS does across the 2005 NAP revision, so those before the reference's
   * start go to an epoch of their own, which backfill fills too.
   */
  archive?: "current" | "previous";
  /**
   * Whether the source publishes values within hours, so the poller polls
   * its live stations into recent/. A source that delivers later, as UHSLC's
   * monthly fast-delivery files do, is left to backfill and the refetch.
   */
  hourly: boolean;
  /**
   * Whether values the source first publishes as preliminary become final
   * later, so the monthly refetch fetches them again until they do.
   * `sources.json` publishes it, telling readers that a false source's
   * `preliminary` values stay so, so it follows what the source does, never
   * only what a refetch costs.
   */
  finalizes: boolean;
  /**
   * For a source that never finalizes: how many months after a calendar year
   * ends a harmonic fit takes that year's values as final
   * (`src/fit/series.ts`): the source's own figure where it states one,
   * otherwise one decided for it, from its record of revisions where the
   * store has one, with what it rests on beside it. Absent where none is
   * set, and then the source's values never count as final.
   */
  settles_after_months?: number;
  /**
   * What `settles_after_months` rests on, set wherever it is: `stated` where
   * it follows from what the source says of its data, `measured` where it
   * comes from the store's record of the source's revisions, and `decided`
   * where the source says nothing that sets it and the figure is chosen for
   * it, which doesn't mean the source won't revise a year after it. `sources.json`
   * publishes it beside the figure, and the source's README gives the reason.
   */
  settles_basis?: "stated" | "measured" | "decided";
  /**
   * Whether the adapter answers an outage with an error, never with no values,
   * so a year it returns nothing for has none. A `--skip-written` backfill
   * then records such years, but for those outside a stated record
   * (`recordSpan`), and skips them for 30 days (`src/empty-years.ts`).
   */
  empty_means_none?: boolean;
  /**
   * Whether a `--skip-written` backfill records a year with no file that came back empty and skips
   * it for 30 days (`src/empty-years.ts`), though the adapter can't show the empty answer wasn't an
   * outage, so publish still counts such a year inside a station's record missing. `empty_means_none`
   * implies it.
   */
  skip_empty?: boolean;
  /**
   * The range of the source's local UTC offsets in hours, such as [-6, -4] for
   * US Central and Eastern time, so a date it gives can be turned into the
   * instants its day surely starts after and ends before. Defaults to [0, 0].
   */
  utc_offsets?: [number, number];
  /**
   * `hourly` when the poller asks each station once an hour whatever its
   * interval, for a source whose terms allow one read of each site an hour.
   */
  poller?: "hourly";
  /**
   * The surface the source's agency fixes for its charts, by the name the
   * source's stations give their levels or an offset in. A station that has it
   * takes it as its `chart_datum`, with the source's offset to it as its
   * `official_chart_datum_offset_m` (src/datums.ts).
   */
  chart_datum?: string;
  /**
   * The source's datum names that are another name for a reference, such as
   * `{ CD: "ACD" }` where its chart datum is Admiralty Chart Datum, so an
   * offset can be carried through it to another series of the gauge.
   */
  datum_aliases?: Record<string, string>;
}

/**
 * One station's rows from a file its source publishes, as the adapter reads
 * them. `from` and `to` are the times of the first and last, in milliseconds:
 * the file says nothing of a time outside them. `modified` is when the source
 * last changed one of them, so the file is at least that recent.
 */
export interface BulkFile {
  from: number;
  to: number;
  modified: number;
  rows: unknown[];
}

/**
 * Reads the rows of a Parquet file's bytes whose `where` columns hold the
 * values given, in the file's order, with `times` columns as milliseconds.
 * Throws when the bytes aren't a whole Parquet file or lack a column. Passed
 * to adapters, which import no packages.
 */
export type ReadParquet = (
  bytes: Uint8Array,
  columns: { times: string[]; values: string[] },
  where: Record<string, string>,
) => Promise<Record<string, unknown>[]>;

/**
 * One upstream source. Adapters use only `fetch` (through `src/http.ts`) so the
 * same code runs in Actions and on the Stillwell server.
 */
export interface Source {
  metadata: SourceMetadata;
  /** Decisions made about the source's stations. */
  overrides?: Overrides;
  /** `previous` is the store's list, for a source that keeps choices it made before. */
  stations(previous?: Station[]): Promise<ListedStation[]>;
  /**
   * Why a station, by its `source_id`, is withheld from the store, or null.
   * Withheld means its owner refused republication, the station has a new
   * ID, or its values aren't water levels: the adapter never lists
   * or fetches it, a refresh drops it from the store's list and the bounds and
   * recent window, publishing leaves it out, and `ingest withhold` deletes its
   * files (src/withhold.ts).
   */
  withheld?(sourceId: string): string | null;
  /** Exclusive UTC cutoff in milliseconds for folding exports from before a change of ownership. */
  exportUntil?(station: ListedStation): number;
  /**
   * Why a listed station no longer measures from what its committed record
   * does, though its datum's name is unchanged; null when it still does.
   */
  seriesChanged?(committed: Station, listed: ListedStation): string | null;
  /** Why all and preliminary skip this station and named or erratum requests fail, preserving its bound. */
  backfillHold?(station: Station): string | null;
  /**
   * Whether the source's own record of `station`, as its list holds it, names
   * `id`, an ID in the station's `same_as`, rather than the adapter deriving
   * it from a table in the adapter, a match by name, number or file name, or
   * an ID it builds from the record's.
   * Only such an ID is the source's word that the two are one gauge, which a
   * report to it can quote (src/checks.ts). Without it, none is.
   */
  linkInRecord?(station: Station, id: string): boolean;
  /**
   * The span of a station's record as the source states it, for one that has
   * no values outside it and will add none, such as a static release: the UTC
   * instants it starts and ends, null for an end it doesn't state. It may hold
   * no values at either one.
   * Publish judges the station's `missing_years` from the first one's year
   * through the last one's.
   */
  recordSpan?(station: Station): { first: string | null; last: string | null };
  /**
   * Whether the source serves a station's levels only for its last days, so
   * a backfill can fill only those days and the poller's files are the rest of
   * its record. Publish judges none of the station's years missing once it
   * has any file stored.
   */
  pollOnly?(station: Station): boolean;
  /**
   * Whether a station's observed levels are means over a UTC hour, each stamped
   * at its middle, half past. Level matching (src/matches.ts) compares them with
   * another series' mean over the same hour, not its value on the hour.
   */
  hourlyMeans?(station: Station): boolean;
  /**
   * Observed levels over [start, end) for many stations in one sweep, by
   * station ID, with an Error for a station the sweep refused, for sources
   * where asking each station would take too many requests. `recent` uses it
   * in place of `observations` when it's there.
   */
  recent?(stations: Station[], start: Date, end: Date): Promise<Map<string, Observation[] | Error>>;
  /** Whether a recent snapshot can omit readings that are still valid. */
  recentKeepsStored?: boolean;
  /**
   * Whether `recent` reads the same snapshot whatever span it's asked for, so
   * asking further back costs no more requests.
   */
  sweepsWhole?: boolean;
  /**
   * An ISO time: until a clean pass of a `sweepsWhole` source finishes after
   * it, each pass reaches back as a first pass does, to take back days a
   * pass made before such passes reached that far left out.
   */
  sweepAgain?: string;
  /**
   * Observed levels over [start, end). Every product comes in `station.datum`,
   * and throws rather than return values in another, so a file never mixes two.
   */
  observations?(station: Station, start: Date, end: Date, file?: BulkFile): Promise<Observation[]>;
  /**
   * The station's readings in a file the source publishes for reading in bulk,
   * which `observations` reads in place of its requests when it's given one. For
   * a source whose file holds the same readings as its API, and whose API limit
   * is too low for the stations `verify` asks about in a night. Throws where
   * there's no file, or it can't be read whole or is out of date; the caller
   * then asks `observations` without one.
   */
  bulk?(station: Station, read: ReadParquet): Promise<BulkFile>;
  /**
   * Whether backfill keeps every level the store holds, replacing only those
   * at times it fetched, not each month it fetched: for a source that never
   * withdraws a value, and whose archive can lack what the poller kept,
   * such as a whole day or a late reading.
   */
  keepsStored?: boolean;
  /**
   * Whether the source's recent values can arrive long after their times, as
   * PEGELONLINE's do when a gauge that sent nothing for days sends them all
   * at once. A few times a day (`gapsDue`), the poller then asks a station
   * from the first gap in its last days, or from where its values stopped
   * (`gapStart`), where it otherwise asks only the last hours. A fetch that
   * reaches back so adds and replaces values, and deletes none. A source with a `recent`
   * sweep isn't asked so, and a station with no `interval_s` only from where
   * its values stopped.
   */
  fillsLate?: boolean;
  /** Explicit errata spans for live rows, daily files and saved analysis, available without the whole record. */
  flaggedSpans?(station: Pick<Station, "id">): [number, number][];
  /**
   * Spans of a station's values that the store's own errata flag `suspect`,
   * beyond the spans its `errata.ts` names, which the registry adds, worked
   * out from the source's levels and flags alone, so requalify flags
   * them again without fetching. `record` reads the values of one epoch that
   * the caller holds, a year at a time, which can be only part of it, such as
   * the recent window; one that needs the whole record throws `Unjudged` when
   * it isn't, or when the store holds only part of it for good.
   * `record` shows the values in the store's errata spans already
   * `suspect`, in `flag` and `source_flag`, so a rule judges the rest and an
   * erratic span can't move what it measures.
   * The adapter flags the same spans in what it fetches, keeping
   * `source_flag` the source's.
   */
  suspect?(
    station: Station,
    record: () => AsyncIterable<Observation[]>,
  ): Promise<[number, number][]>;
  /** High and low waters the source selects from its observations. */
  extremes?(station: Station, start: Date, end: Date): Promise<PublishedExtreme[]>;
  /** The source's own predicted curve over [start, end). */
  predictions?(station: Station, start: Date, end: Date): Promise<Observation[]>;
  /** The source's own predicted high and low waters over [start, end). */
  predictedExtremes?(station: Station, start: Date, end: Date): Promise<PublishedExtreme[]>;
  /**
   * The `backfill` runs the source's monthly jobs make, each the arguments
   * after `backfill <source>`, given the day the job runs (scripts/schedule.ts).
   * `lists` runs after the list refresh; none by default. `refetch` replaces
   * the default refetch, `preliminary` from January `REFETCH_YEARS` back to this
   * month, for a source with new or final values the default refetch doesn't
   * reach.
   */
  schedule?: {
    lists?(today: Date): string[][] | Promise<string[][]>;
    refetch?(today: Date): string[][] | Promise<string[][]>;
  };
}

/** Fields every station from a source shares. */
export function stationDefaults(
  metadata: SourceMetadata,
): Pick<Station, "source" | "license" | "commercial_use" | "attribution"> {
  return {
    source: metadata.id,
    license: metadata.license.id,
    commercial_use: metadata.license.commercial_use,
    attribution: metadata.attribution,
  };
}

/**
 * A source's `suspect` can't judge the part of a record the caller holds, as
 * GESLA's datum-jump check can't where the store holds only part of a record.
 * `spans` are the ones it can still give, the source's `errata.ts` spans,
 * which the registry adds. Requalify keeps the record's stored flags and adds
 * these, and analysis judges with them, each with a warning; the recent window
 * keeps its stored flags.
 */
export class Unjudged extends Error {
  readonly spans: [number, number][];
  constructor(message: string, spans: [number, number][] = []) {
    super(message);
    this.name = "Unjudged";
    this.spans = spans;
  }
}
