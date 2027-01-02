/**
 * Every file Stillwell publishes to the store: its path, each column's DuckDB
 * type, whether it can be null, and what it means, and how its rows are
 * sorted. The writers in `parquet.ts` take their columns and types from here,
 * the tests and the weekly bucket check compare written files with it
 * (`checkFile`), and publish writes it to the store as `datapackage.json`. It
 * imports nothing, so anything can read it without DuckDB, such as a docs site
 * rendering schema tables, and a change to a definition is a change to this
 * file, which the Publish workflow watches. Text that states a constant from
 * elsewhere, such as `SPAN_M`'s bounds, is held to it by a test. The store also holds files ingest keeps for itself,
 * under `.state/` and each source's `<source>/.state/`, which aren't defined here.
 */

/** `SPAN_M` (src/span.ts) as the definitions give it, which test/files.test.ts holds to the constant. */
export const SPAN_WORDS = { below: "−500 m", above: "9,000 m", span: "−500 to 9,000 m" } as const;

export interface Column {
  name: string;
  /** The DuckDB type the writer casts to, as `CREATE TABLE` spells it. */
  type: string;
  /** One line of Markdown. */
  description: string;
  /** Whether a row can hold null. */
  nullable?: boolean;
  /** Whether a file can lack the column: older files, or sources that don't give it. */
  optional?: boolean;
  /** A `STRUCT(...)[]` column's fields, which give its `type`. */
  fields?: Column[];
}

export interface ParquetFile {
  /** Its path in the store, with `<placeholders>` and `[optional parts]`. */
  path: string;
  /** A file in the public store that has this layout. */
  example: string;
  title: string;
  /** Markdown. */
  description: string;
  columns: Column[];
  /** SQL `ORDER BY` terms the rows are sorted by. */
  sort: string[];
}

/** A list of structs from its fields, such as `epochs`. */
function structList(fields: Column[]): string {
  return `STRUCT(${fields.map((f) => `${f.name} ${f.type}`).join(", ")})[]`;
}

const EPOCH_FIELDS: Column[] = [
  {
    name: "id",
    type: "INTEGER",
    description:
      "The epoch's number, counting up from 1 and never reused. Each epoch's files are in a directory of its number.",
  },
  {
    name: "datum",
    type: "VARCHAR",
    description: "The datum the epoch's levels are measured from.",
  },
  {
    name: "since",
    type: "TIMESTAMPTZ",
    nullable: true,
    description: "When the epoch starts, in UTC; null for a first epoch with no known start.",
  },
  {
    name: "until",
    type: "TIMESTAMPTZ",
    nullable: true,
    description: "When the epoch ends, in UTC; null for the current one.",
  },
  {
    name: "seen",
    type: "TIMESTAMPTZ",
    nullable: true,
    description: "The last station refresh whose fetch named the epoch's datum.",
  },
  {
    name: "reference",
    type: "VARCHAR",
    nullable: true,
    description:
      "The source's own name for the reference the levels are measured against, where it gives more than the datum's label, such as PEGELONLINE's `gaugeZero.validFrom` or the research-quality version of a UHSLC series. For USGS, Kartverket and DMI it is the reason the source gave for a series changing.",
  },
  {
    name: "reference_since",
    type: "TIMESTAMPTZ",
    nullable: true,
    description: "Where the source says `reference` starts, in UTC; null where it doesn't say.",
  },
  {
    name: "datums",
    type: "MAP(VARCHAR, DOUBLE)",
    description:
      "Meters to add to a level in the epoch's `datum` to refer it to each other datum that the source gives, as the source gives them: its tidal datums are here even where the station's `datums` takes its set of tidal datums from its fit or a linked station instead. In the current epoch they're the source's latest offsets, kept as they were when a refresh brings none, unless the source marks the ones it gave wrong, and while the station is held; they're frozen when the epoch closes.",
  },
  {
    name: "to_current",
    type: "DOUBLE",
    nullable: true,
    description:
      "Meters to add to the epoch's levels to put them in the station's current `datum`; null where they can't be converted.",
  },
  {
    name: "state",
    type: "VARCHAR",
    description: "`open`, `closed`, `held` (a change waiting for a decision) or `rejected`.",
  },
];

const EPOCHS: Column = {
  name: "epochs",
  type: structList(EPOCH_FIELDS),
  description: "Each span over which the station's levels share one reference.",
  fields: EPOCH_FIELDS,
};

const STATION_COLUMNS: Column[] = [
  {
    name: "id",
    type: "VARCHAR",
    description:
      "The station's ID, `<source>/<source_id>`, such as `rws/hoekvanholland`. Every other file names a station by it.",
  },
  {
    name: "source",
    type: "VARCHAR",
    description: "The source that publishes the station's data, its `id` in `sources.json`.",
  },
  {
    name: "source_id",
    type: "VARCHAR",
    description:
      "The source's own ID for the station, or one made from it: letters, digits, `.`, `_`, `~` and `-`, so series paths and URLs hold it as it is.",
  },
  { name: "name", type: "VARCHAR", description: "The station's name, as the source gives it." },
  {
    name: "lat",
    type: "DOUBLE",
    description:
      "Latitude in degrees, as the source gives it, or as the store corrects it where a source places a station away from its gauge.",
  },
  { name: "lon", type: "DOUBLE", description: "Longitude in degrees, as `lat`." },
  {
    name: "country_code",
    type: "VARCHAR",
    nullable: true,
    description: "ISO 3166-1 alpha-2 country code.",
  },
  {
    name: "kind",
    type: "VARCHAR",
    nullable: true,
    description:
      "`coastal`, `estuary`, `lake` or `river`, from the source or the store's own list; null where neither says.",
  },
  {
    name: "interval_s",
    type: "INTEGER",
    nullable: true,
    description:
      "The station's usual interval between values, in seconds: the source's, or where it gives none, the most common step between its last year's values (`step_s` in its analysis). The store measures the step at least once a year, so a change in sampling can take up to a year to show, and a station that samples irregularly, such as SFWMD, gets its most common gap. Null where neither says, as for a station not yet measured.",
  },
  {
    name: "datum",
    type: "VARCHAR",
    description:
      "What the station's levels are measured from, in the source's own name for it, such as `NAP`, `PNP` (gauge zero) or `STND`.",
  },
  {
    name: "datums",
    type: "MAP(VARCHAR, DOUBLE)",
    description:
      "Meters to add to a level in `datum` to refer it to each other datum, in the station's current epoch: one set of tidal datums, the height systems and fixed surfaces the source gives, and the chart datum, at zero where it is the zero of the station's levels.",
  },
  {
    name: "datums_source",
    type: "MAP(VARCHAR, VARCHAR)",
    description:
      "Where each offset in `datums` came from: `source`, `fit` for the datums reduced from the station's own harmonic fit (`<source>/datums.parquet`), or `computed` from another series of the gauge. A station's tidal datums are one set, so they share one value.",
  },
  {
    name: "datums_epoch",
    type: 'MAP(VARCHAR, STRUCT(start DATE, "end" DATE))',
    description:
      "The period each tidal datum in `datums` was reduced over, as `start` and `end` dates, where known.",
  },
  {
    name: "datums_attribution",
    type: "VARCHAR[]",
    description:
      "The credits owed for offsets in `datums` carried from another series of the gauge; empty where it holds only the source's own and its fit's.",
  },
  {
    name: "chart_datum",
    type: "VARCHAR",
    nullable: true,
    description:
      "The datum the station's waters are charted to, by its plain name, with its offset under that name in `datums`: the datum the source's agency charts to, such as `CD`, `SKN` or CO-OPS's `MLLW`, or else the datum charts use in the station's country or sea, such as `LAT`, `MLLW` or `RH2000`. Where it is a tidal datum and the station's set is its fit's, the offset is the fit's. `SKN` or `CD` is named only where it stands no more than 0.46 m above the LAT of the station's own fit; one that stands higher keeps its offset in `datums`. Null where the station has no offset to it or its country isn't known. The seas around the Baltic are the IHO's sea areas from Marine Regions, simplified (Flanders Marine Institute, 2018, https://doi.org/10.14284/323, CC BY 4.0).",
  },
  {
    name: "official_chart_datum_offset_m",
    type: "DOUBLE",
    nullable: true,
    optional: true,
    description:
      "Meters to add to a level in the station's current epoch to refer it to the chart datum as the agency publishes it for the station, its own source's or one carried from a linked series. Null where no agency publishes one, which is most stations. It differs from `datums[chart_datum]` where that offset is the station's own fit's, as at a fitted CO-OPS station, whose `datums.MLLW` is reduced from the fit's window and this is NOAA's MLLW on its tidal epoch.",
  },
  {
    name: "frame",
    type: "VARCHAR",
    description:
      "`gauge` where the station has constants fitted to its levels as they are now and its chart datum is the zero of those levels or a datum of its fit; `source` where the chart datum is the source's or carried from another series, or the station has no constants of its own; `unknown` with no chart datum.",
  },
  {
    name: "products",
    type: "VARCHAR[]",
    description:
      "Which of `levels`, `extremes`, `predictions` and `predicted_extremes` the station has.",
  },
  {
    name: "first",
    type: "TIMESTAMPTZ",
    nullable: true,
    description:
      "The station's first observation, over all its datum epochs; null before it has any.",
  },
  {
    name: "last",
    type: "TIMESTAMPTZ",
    nullable: true,
    description: "The station's last observation; null before it has any.",
  },
  {
    name: "missing_years",
    type: "INTEGER[]",
    nullable: true,
    description:
      "The UTC years of observed levels not accounted for: the store may lack some or all of their values. A backfill may still add them, or the source may have none. They run from the source's `backfill.since` in `sources.json` to this year for a live station, or for another to the year after its last stored one or the last year a backfill asked for, whichever is later, but not this year. Where the source states the span of a station's record and has nothing outside it, as a static release does, only the years of that span are listed, and a station that isn't live is judged through its last. A year is accounted for, and not listed, when no backfill can ask the source for it in the station's datum, or it's outside such a span; when its file is in the station's series, and at a source polled hourly from 2026 on a backfill also covered it or compaction carried it from the year's start, since compaction began in November 2026 and writes a station's first year from when it was first polled; or when a backfill asked for it, got nothing, and that answer is sure: the source answers an outage with an error, or the year is before the station's first stored year or, for an inactive station, after its last. When a year spans multiple datum epochs, each reachable part needs its own file or a recorded backfill. At hourly sources from 2026 on, each part needs recorded coverage even with a file. At a source that doesn't answer an outage with an error, an empty year inside the record, or after an active station's, stays listed, since it may have been an outage, and so does a year between the first and last years of the station's series whose files hold no more hours than a local-time source's offset from UTC, which may be only a neighbouring local year's. Where the source serves a station only its last days, so the poller's files are all of its record a backfill can't add to, no year is listed once any of its files is stored; until then a live station lists only the years of its last 31 days, the longest any such source serves, and one that isn't live lists none. Empty when every year judged is accounted for; null where it isn't known, while a run is writing the station's files, where nothing is stored and the station's stated record ends before the source's `backfill.since`, or where the station has no levels.",
  },
  {
    name: "license",
    type: "VARCHAR",
    description: "The license of the station's data, as its source's `license.id`.",
  },
  {
    name: "commercial_use",
    type: "BOOLEAN",
    description:
      "Whether the station's terms allow commercial use. Where a contributor's own terms apply, this follows them.",
  },
  {
    name: "attribution",
    type: "VARCHAR",
    description:
      "The credit the station's data requires, including a contributor's where its terms apply.",
  },
  {
    name: "tide_station",
    type: "VARCHAR",
    nullable: true,
    description: "The gauge's station in slackwater-database, the tide prediction database.",
  },
  {
    name: "same_as",
    type: "VARCHAR[]",
    description: "Other stations of the same physical gauge, by `id`.",
  },
  {
    name: "preferred",
    type: "VARCHAR",
    description:
      "The station to read for observed levels among this one and its `same_as`; its own `id` when it's the one. Worked out again each time this file is built, so it can change.",
  },
  {
    name: "errata",
    type: "VARCHAR[]",
    description:
      "The IDs of the errors found in what the source publishes for this station, or in the record it copies, in `errata.json`.",
  },
  {
    name: "status",
    type: "VARCHAR",
    description:
      "`active` or `inactive`. A station the source stops listing, lists as ended (such as a CO-OPS station with a `removed` date), or that has stopped reporting by its source's own test (as at DWR, JODC, CDEC, SFWMD, JMA and SMHI), stays in the store, inactive, with its history, so its ID is never reused; so does a record set aside as another gauge's, such as GESLA's Uddevalla. A station withheld, at its owner's request or because its values aren't water levels, is removed entirely.",
  },
  {
    name: "live",
    type: "BOOLEAN",
    description:
      "Whether the station's latest values are fetched as they come in. Its values are in `<source>/recent/`, one file per UTC day, with today's rewritten every hour.",
  },
  {
    name: "min_interval_s",
    type: "INTEGER",
    nullable: true,
    description:
      "The shortest time between requests for the station, in seconds: the source's own limit where it publishes one, or the store's choice where it doesn't; null where neither sets one.",
  },
  {
    name: "source_qc_start",
    type: "TIMESTAMPTZ",
    nullable: true,
    description:
      "Where the source's quality checks of the station's values start, in UTC; null where unknown. The source won't check the `preliminary` values before it.",
  },
  {
    name: "source_qc_start_inferred",
    type: "BOOLEAN",
    nullable: true,
    description:
      "Whether the store inferred `source_qc_start` from the source's flags (true) or the source stated it (false); null without one, or where the station refresh hasn't read one yet. An inferred date is the store's reading of the flags, worked out once and kept. Filter on `source_qc_start_inferred = false` to keep only dates the source stated.",
  },
  {
    name: "tidal",
    type: "BOOLEAN",
    nullable: true,
    description:
      "Whether the station's levels carry a tide, measured from its last year of levels rather than taken from `kind`, so a river can be tidal and the Baltic isn't; null where the levels can't say, or before they're first measured.",
  },
  {
    name: "tide_m",
    type: "DOUBLE",
    nullable: true,
    description:
      "The amplitudes of M2 and O1 added, in meters, that `tidal` is judged by. Null where the usable values span under 30 days or are sampled too coarsely to fit (median step over 3 hours), and before the station's first measurement.",
  },
  {
    name: "source_url",
    type: "VARCHAR",
    nullable: true,
    description: "The station's page at its source.",
  },
];

/**
 * Station fields a source's list keeps as JSON in `extra`, beside the
 * source's own fields, so a station whose source hasn't been asked for its QC
 * start has none rather than null, and its adapter knows to ask.
 */
export const IN_LIST_EXTRA = ["source_qc_start", "source_qc_start_inferred"];

/** Station columns `<source>/stations.parquet` keeps in `extra`, or leaves to publish. */
const NOT_IN_LISTS = new Set([
  "first",
  "last",
  "missing_years",
  "preferred",
  "errata",
  "tidal",
  "tide_m",
  "datums_source",
  "datums_epoch",
  "datums_attribution",
  "chart_datum",
  "official_chart_datum_offset_m",
  "frame",
  ...IN_LIST_EXTRA,
]);

const LEVEL = (what: string): Column => ({
  name: "level_m",
  type: "FLOAT",
  description: `The ${what} in meters, in \`datum\`, as a 32-bit float.`,
});

const DATUM: Column = {
  name: "datum",
  type: "VARCHAR",
  description:
    "The datum `level_m` is measured from, the same on every row. It matches the epoch's `datum` in `stations.parquet`.",
};

const FLAG: Column = {
  name: "flag",
  type: "UTINYINT",
  description:
    "Quality, from best to worst: 0 good, 1 interpolated, 2 preliminary, 3 suspect, 4 bad, after the store's quality checks. `flag <= 2` keeps everything not flagged as a problem.",
};

/**
 * A pair's readings compared as they're stamped, month by month and slot by slot of the hour, where its
 * hourly levels agree only at a whole-hour lag or one copies the other (`readingLag` in src/reading-lag.ts,
 * judged by `confirmsMonth` in src/matches.ts).
 */
const SLOT_FIELDS: Column[] = [
  {
    name: "slot_min",
    type: "INTEGER",
    description:
      "The minute of the hour `reading_slots_of` stamps the slot's readings at, the most common one among them in the months that give the slot its lag.",
  },
  {
    name: "lag_min",
    type: "INTEGER",
    description: "The slot's lag, in minutes to add to `b`'s times.",
  },
];

const READING_COLUMNS: Column[] = [
  {
    name: "reading_months",
    type: "INTEGER",
    nullable: true,
    description:
      "Null unless the pair's hourly levels agree within 1 cm only at a `lag_h` other than 0, or the two are linked and one copies the other's gauge, a redistributor's record beside one that isn't or a relay of the other's source, until `matches` compares its good and preliminary readings over the same window as they're stamped, month by month: then the months measured, and 0 where none could be, as `reading_unmeasured` says. The record with the longer step between readings, `a` where they're the same, gives the months and slots. Where it's read every 15, 20 or 30 minutes, each of its readings in an hour has a slot, named by the minute it stamps there, with a lag of its own, and otherwise the hour is one slot. A slot's lag is the one, of those up to 3 hours either way that move its readings that month onto minutes the other record stamps, at which the most of its readings with a counterpart there equal it within 2 mm once the median difference is removed, and it needs 200 counterparts. A slot with more than 2,000 readings that month chooses its lag from a sample of them, which can miss the best one where few have a counterpart. A month is measured where every slot it has readings in has a lag and 200 of its readings have a counterpart both at their slot's lag and at the same time. Those are the readings compared.",
  },
  {
    name: "reading_unmeasured",
    type: "VARCHAR",
    nullable: true,
    description:
      "Where the readings were compared and no month was measured, why: `hourly_means`, where one record holds hourly means, which equal no reading, or `too_few_readings`, where no month has 200 readings shared at a lag in every slot and at the same times. Null otherwise.",
  },
  {
    name: "reading_confirmed",
    type: "INTEGER",
    nullable: true,
    description:
      "Of the months measured, how many confirm a clock offset the way most of the confirming months do, late or early, a tie going to early, so `reading_lags` is one offset: every slot's lag is other than 0 and all are the same way, which needn't be `lag_h`'s, at least 0.5 of each slot's own readings with a counterpart at its lag are equal there, at least 0.5 of the readings compared are equal at their slot's lag, and the share of the same readings equal at the same times is at least 0.2 lower, over the slots together, as a slot can have no reading at the same time as the other record's. One record then relays the other's readings at other times than the other gives them. A month that confirms the other way counts for neither. 6 such months, as many as `months` needs, confirm the pair.",
  },
  {
    name: "reading_on_time",
    type: "INTEGER",
    nullable: true,
    description:
      "Of the months measured, how many hold the two records' readings equal at the same times: in each slot of the hour, at least 0.5 of the readings with a counterpart both at the slot's lag and at the same time, at least 200 of them, are, and no fewer than at its lag, so still water an hour off, nearly as equal at the same times, doesn't count. A month with a slot that has fewer than 200 such readings doesn't count. Null where no month was measured or the readings weren't compared, and in a row written before the column.",
  },
  {
    name: "reading_lags",
    type: structList(SLOT_FIELDS),
    nullable: true,
    description:
      "Each slot of the coarser record's hour and its lag: the lag most of the months `reading_confirmed` counts give the slot, the one nearer 0 on a tie. Sorted by slot, and null where no month confirms. A relay that stamps two of the other's readings in each hour 105 and 120 minutes early has two slots with those lags.",
    fields: SLOT_FIELDS,
  },
  {
    name: "reading_slots_of",
    type: "VARCHAR",
    nullable: true,
    description:
      "The station whose minutes `reading_lags` gives, the coarser record, `a` or `b`, and null with `reading_lags`.",
  },
  {
    name: "reading_share",
    type: "DOUBLE",
    nullable: true,
    description:
      "The median, over the months `reading_confirmed` counts, of their shares of the readings compared that are equal at their slot's lag, and null where no month confirms.",
  },
  {
    name: "reading_share_zero",
    type: "DOUBLE",
    nullable: true,
    description:
      "The median, over the same months, of their shares of the same readings equal at the same times, and null where no month confirms.",
  },
];
const SOURCE_FLAG: Column = {
  name: "source_flag",
  type: "UTINYINT",
  nullable: true,
  optional: true,
  description:
    "The source's own flag on the same scale, before the store's quality checks; null in predictions and some older values, and missing from some older files. Where an older value's `source_flag` is null and its `flag` is better than suspect, the `flag` is the source's; a suspect or bad one may be the store's own quality check.",
};

const RECEIVED: Column = {
  name: "received",
  type: "TIMESTAMPTZ",
  nullable: true,
  optional: true,
  description:
    "When the store first saw the value arrive; null for backfilled history, and missing from some older files.",
};

const TIME: Column = {
  name: "time",
  type: "TIMESTAMPTZ",
  description: "The value's time, in UTC.",
};

/** The inventory's count of values with each `flag`, in flag order. */
export const FLAG_COUNTS = ["good", "interpolated", "preliminary", "suspect", "bad"];

const seriesPath = (folder: string) => `<source>/<station>/${folder}/<epoch>/<year>.parquet`;
const SERIES_NOTE =
  "`<station>` is the station's `source_id`, which needs no URL-encoding, and `<epoch>` the datum epoch's `id`, from 1.";

const OBSERVATION_COLUMNS = [TIME, LEVEL("level"), FLAG, SOURCE_FLAG, RECEIVED, DATUM];

const EXTREME_COLUMNS = (what: string): Column[] => [
  { ...TIME, description: `The time of the ${what} high or low water, in UTC.` },
  LEVEL(`${what} level`),
  {
    name: "type",
    type: "VARCHAR",
    description:
      "`high` or `low`. A source can give both lows of a double low water, so two lows can come in a row.",
  },
  { ...FLAG, description: "Quality on the same scale as observed levels' `flag`." },
];

/** The columns of `checks.parquet`, which `checks-history.parquet` has too, but `detail`. */
const CHECK_COLUMNS: Column[] = [
  {
    name: "finding",
    type: "VARCHAR",
    description: `What was found: \`link_dropped\`, a link or a decision naming a station no list has, a GESLA record that holds another gauge's values, or one more than 10 km away; \`link_skipped\`, a link that would join stations the rules keep apart; \`group_wide\`, a group of linked stations more than 10 km across, or with a station without a position; \`levels_differ\`, linked stations whose levels in \`matches.parquet\` say two gauges; \`levels_shifted\`, stations whose levels agree only with one's times moved by whole hours, a likely clock error; \`datum_join_far\`, a slackwater-database record joined by ID but more than 10 km away, or without a position, so it isn't joined to the station; \`datum_differs_from_fit\`, a station's offset to LAT, MSL or MLLW in \`datums\` that differs from its own current fit's by more than 0.2 m, at 0.1 mm, at a station whose levels carry a tide (\`tidal\`), and for LAT, which comes from the fit's prediction, by more than the fit's held-out RMS too; \`chart_datum_above_lat\`, a chart datum fixed for a stretch of coast, \`SKN\` or \`CD\`, that stands more than 0.46 m above the LAT of the station's own current fit, at a tidal station whose fit's held-out RMS is no more than 0.46 m, so it isn't named its \`chart_datum\`; \`out_of_span\`, a station whose source sent levels outside ${SPAN_WORDS.span}, such as a fill value, which the store leaves out; \`inventory_unread\`, a source whose inventory is missing or publish couldn't read it, so none of its stations, which \`stations\` lists, has an \`out_of_span\` row; \`level_across_gap\` and \`datum_jump\`, a step in a station's level within one datum epoch, as \`<source>/steps.parquet\` has it, that nothing settles, in an epoch the station lists that isn't held or rejected; an erratum that names the station and isn't given its stations by a rule, or an epoch of it that isn't held or rejected, settles a step where one of its ends, or of a run of the erratum's \`days\`, lies within 60 days of either side of the gap for \`level_across_gap\`, the day after \`before\` or \`since\`, or within 30 days of \`since\` for \`datum_jump\`; such a step may be a zero that moved unmarked, a fault or real water, for review; \`steps_unread\`, a source whose zero steps are missing or publish couldn't read them, so none of its stations, which \`stations\` lists, has a \`level_across_gap\` or \`datum_jump\` row; \`steps_unscanned\`, a source whose last zero-step scan didn't reach the stations \`stations\` lists, whose \`level_across_gap\` and \`datum_jump\` rows, if any, are from the scan before, with an epoch listed or written since it, or that wait for their new epochs' files and have none until those are written, since the scan read their new epochs.`,
  },
  {
    name: "station",
    type: "VARCHAR",
    description:
      "The station the finding is about, its `id` in `stations.parquet`: `a` of a pair in `matches.parquet`, the first station of a group or of `inventory_unread`'s list, or the station that names a link. A `link_dropped` row can name one no list has, but never a withheld one.",
  },
  {
    name: "other",
    type: "VARCHAR",
    nullable: true,
    description:
      "The other station of a pair, `b` in `matches.parquet` or the station a link names; null where there is none. A `link_dropped` row can name one no list has, but never a withheld one.",
  },
  {
    name: "stations",
    type: "VARCHAR[]",
    nullable: true,
    description:
      "For `group_wide`, every station in the group, for `inventory_unread` and `steps_unread`, every station the source lists, and for `steps_unscanned`, the stations the source's last zero-step scan didn't reach, with an epoch listed or written since it, or that wait for their new epochs' files, sorted; null otherwise.",
  },
  {
    name: "how",
    type: "VARCHAR",
    nullable: true,
    description:
      "How the pair was linked or would have been, as in `same_as`: `id`, `data` (by levels), `near` (nearness and name), `copy` or `manual` (an entry in `LINKS`), or `group` where it was linked through other stations; null where it isn't known, or for `levels_shifted`, where the two aren't linked.",
  },
  {
    name: "months",
    type: "INTEGER",
    nullable: true,
    description: "For a finding from `matches.parquet`, its `months`.",
  },
  {
    name: "hours",
    type: "INTEGER",
    nullable: true,
    description: "For a finding from `matches.parquet`, its `hours`.",
  },
  {
    name: "rms_m",
    type: "DOUBLE",
    nullable: true,
    description:
      "For a finding from `matches.parquet`, its `rms_m`; for `datum_differs_from_fit`, the fit's `held_out_rms_m` in `<source>/fits.parquet`, to 0.1 mm, which a LAT gap must exceed, or null where the fit has none; for `chart_datum_above_lat`, the same, which is no more than 0.46 m.",
  },
  {
    name: "lag_h",
    type: "INTEGER",
    nullable: true,
    description: "For a finding from `matches.parquet`, its `lag_h`.",
  },
  {
    name: "lag_rms_m",
    type: "DOUBLE",
    nullable: true,
    description: "For a finding from `matches.parquet`, its `lag_rms_m`.",
  },
  ...READING_COLUMNS.map((c) => ({
    ...c,
    optional: true,
    description: `For \`levels_shifted\`, its \`${c.name}\` in \`matches.parquet\`: ${c.description[0]!.toLowerCase()}${c.description.slice(1)}`,
  })),
  {
    name: "km",
    type: "DOUBLE",
    nullable: true,
    description:
      "How far apart the two stations, or the station and `record`, are, in kilometers, for a finding about a distance; null where either has no position.",
  },
  {
    name: "record",
    type: "VARCHAR",
    nullable: true,
    description:
      "For `datum_join_far`, the slackwater-database record, as `tide_station` names one.",
  },
  {
    name: "datum",
    type: "VARCHAR",
    nullable: true,
    description:
      "For `datum_differs_from_fit`, the datum the two disagree on; for `chart_datum_above_lat`, the fixed chart surface not named.",
  },
  {
    name: "offset_m",
    type: "DOUBLE",
    nullable: true,
    description:
      "For `datum_differs_from_fit` and `chart_datum_above_lat`, the offset `datums` in `stations.parquet` holds, in meters to add to a level in the station's datum.",
  },
  {
    name: "fit_offset_m",
    type: "DOUBLE",
    nullable: true,
    description:
      "For `datum_differs_from_fit`, the offset to `datum` from the station's own fit in `<source>/datums.parquet`, in the same sense as `offset_m`: LAT from its `predicted` datums, MSL and MLLW from its `observed` ones; for `chart_datum_above_lat`, the offset to LAT from its `predicted` datums.",
  },
  {
    name: "offset_source",
    type: "VARCHAR",
    nullable: true,
    description:
      "For `datum_differs_from_fit` and `chart_datum_above_lat`, where `offset_m` came from, as the station's `datums_source` in `stations.parquet` gives it for `datum`: `source`, or `computed` from a linked series, and `source` where `datum` is the station's own zero. The credit for a carried offset is in the station's `datums_attribution`.",
  },
  {
    name: "above_m",
    type: "DOUBLE",
    nullable: true,
    description:
      "For `chart_datum_above_lat`, how far `datum` stands above the LAT of the station's own fit, in meters: `fit_offset_m` less `offset_m`.",
  },
  {
    name: "count",
    type: "INTEGER",
    nullable: true,
    optional: true,
    description: `For \`out_of_span\`, how many levels outside ${SPAN_WORDS.span} the source sent, over the months of its year files the source's inventory counts (\`below_span\` and \`above_span\`) that fall in each file's epoch.`,
  },
  {
    name: "below",
    type: "INTEGER",
    nullable: true,
    optional: true,
    description: `For \`out_of_span\`, how many of \`count\` are below ${SPAN_WORDS.below}.`,
  },
  {
    name: "above",
    type: "INTEGER",
    nullable: true,
    optional: true,
    description: `For \`out_of_span\`, how many of \`count\` are above ${SPAN_WORDS.above}.`,
  },
  {
    name: "years",
    type: "INTEGER[]",
    nullable: true,
    optional: true,
    description: "For `out_of_span`, the UTC years that hold them, in order.",
  },
  {
    name: "epoch",
    type: "INTEGER",
    nullable: true,
    optional: true,
    description: "For `level_across_gap` and `datum_jump`, the datum epoch the step is in.",
  },
  {
    name: "since",
    type: "TIMESTAMPTZ",
    nullable: true,
    optional: true,
    description:
      "For `level_across_gap` and `datum_jump`, the start of the first UTC day on the new level: for `level_across_gap`, the first day of the run of 5 days or more after the gap, a run shorter than that being part of the gap.",
  },
  {
    name: "before",
    type: "TIMESTAMPTZ",
    nullable: true,
    optional: true,
    description:
      "For `level_across_gap`, the start of the last UTC day of the run of 5 days or more before the gap; for `datum_jump`, of the last day before `since` with a mean.",
  },
  {
    name: "step_m",
    type: "DOUBLE",
    nullable: true,
    optional: true,
    description:
      "For `level_across_gap` and `datum_jump`, the level after less the level before, in meters: the medians of up to 30 days either side, so positive where the level rises.",
  },
  {
    name: "threshold_m",
    type: "DOUBLE",
    nullable: true,
    optional: true,
    description:
      "For `level_across_gap` and `datum_jump`, the rule's threshold, in meters, which `step_m` is beyond.",
  },
  {
    name: "detail",
    type: "VARCHAR",
    description: "The finding in one sentence.",
  },
  {
    name: "finding_id",
    type: "VARCHAR",
    optional: true,
    description:
      "The finding's stable ID, the same in every publish that finds it and in `checks-history.parquet`: 16 hex digits of a hash of its `finding` and the stations, `record` or `datum` it is about, with `how` for `link_skipped`, every station of a `group_wide` group and the source of `inventory_unread`, whatever it measured. A pair of `link_skipped`, `levels_differ` or `levels_shifted` is the same either way round, and a group whatever the order of its stations; a group that gains or loses a station is another finding, and a link dropped for two reasons is one. It is the reference for a decision or a report about the finding. The hash covers a version of this rule, so a change to what identifies a finding gives every finding a new ID.",
  },
  {
    name: "first_seen",
    type: "TIMESTAMPTZ",
    nullable: true,
    optional: true,
    description:
      "When a publish first found the finding, in UTC, which each publish since has carried forward; null for one found before publish kept the time, or by a publish of a build that keeps none.",
  },
  {
    name: "returned",
    type: "TIMESTAMPTZ",
    nullable: true,
    optional: true,
    description:
      "When a publish last found the finding again after one had cleared it (`cleared` in `checks-history.parquet`), in UTC; null where none has. It keeps its `first_seen`.",
  },
  {
    name: "last_seen",
    type: "TIMESTAMPTZ",
    nullable: true,
    optional: true,
    description:
      "When a publish last found the finding, in UTC: in `checks.parquet`, the time of the publish that wrote the file.",
  },
  {
    name: "offset_attribution",
    type: "VARCHAR[]",
    nullable: true,
    optional: true,
    description:
      "For a row whose `offset_source` is `computed`, the credits owed for `offset_m` and `above_m`, as the station's `datums_attribution` in `stations.parquet` gave them at the publish that last found the finding, or, for a finding last found before the credits were kept, at the first publish that kept them while the station still carried that offset; null otherwise. Show them wherever the offset is shown.",
  },
];

export const FILES = {
  stations: {
    path: "stations.parquet",
    example: "stations.parquet",
    title: "Stations",
    description: "One row per station: one source's series at one place.",
    columns: [...STATION_COLUMNS, EPOCHS],
    sort: ["id"],
  },
  lists: {
    path: "<source>/stations.parquet",
    example: "rws/stations.parquet",
    title: "Source station lists",
    description:
      "One source's list as ingest keeps it: every station it has listed but withheld ones. Ingest keeps each refresh's previous list for itself, in the layout of its time.",
    columns: [
      ...STATION_COLUMNS.filter((c) => !NOT_IN_LISTS.has(c.name)),
      EPOCHS,
      {
        name: "extra",
        type: "VARCHAR",
        description:
          "The source's own fields for the station, and `source_qc_start` and `source_qc_start_inferred` once the adapter has asked, as a JSON object.",
      },
    ],
    sort: ["id"],
  },
  offsets: {
    path: "offsets.parquet",
    example: "offsets.parquet",
    title: "Datum offsets",
    description:
      "Meters to add to a level in each station's epoch to refer it to each datum, with `to_current` already applied. It carries no terms of its own: join it to `stations.parquet` for `commercial_use` and `datums_attribution`.",
    columns: [
      {
        name: "station",
        type: "VARCHAR",
        description: "The station's `id` in `stations.parquet`.",
      },
      {
        name: "epoch",
        type: "INTEGER",
        description: "The datum epoch whose levels the offset applies to, its `id` in `epochs`.",
      },
      {
        name: "datum",
        type: "VARCHAR",
        description:
          "The datum the offset refers levels to, such as `NHN`, `MSL`, `LAT` or `MLLW`.",
      },
      {
        name: "offset_m",
        type: "DOUBLE",
        description: "Meters to add to a level in the epoch's files to refer it to `datum`.",
      },
    ],
    sort: ["station", "epoch", "datum"],
  },
  links: {
    path: "links.parquet",
    example: "links.parquet",
    title: "Linked series offsets",
    description:
      "Offsets measured once a month between linked stations within 1 km that share no reference datum.",
    columns: [
      {
        name: "a",
        type: "VARCHAR",
        description:
          "One station of the pair, its `id` in `stations.parquet`. It sorts before `b`.",
      },
      { name: "b", type: "VARCHAR", description: "The other station of the pair." },
      {
        name: "a_epoch",
        type: "INTEGER",
        description: "The datum epoch of `a` whose levels were measured.",
      },
      {
        name: "b_epoch",
        type: "INTEGER",
        description: "The datum epoch of `b` whose levels were measured.",
      },
      {
        name: "since",
        type: "TIMESTAMPTZ",
        description: "The start of the window measured, in UTC.",
      },
      {
        name: "until",
        type: "TIMESTAMPTZ",
        description:
          "The end of the window measured, in UTC, exclusive: the earliest of the end of the year measured, the end of either station's epoch, and one sampling interval (the source's `interval_s`, or a minute) after the last value either station holds. A row measured before November 2026 and not replaced since ends at the last value itself.",
      },
      {
        name: "hours",
        type: "INTEGER",
        description: "How many hours the offset is the median of, at least 30 days' worth.",
      },
      {
        name: "offset_m",
        type: "DOUBLE",
        description:
          "The median of `b`'s level less `a`'s, in meters, each in its own epoch's datum. Add it to a level of `a` to refer it to `b`'s datum.",
      },
      {
        name: "spread_m",
        type: "DOUBLE",
        description:
          "How far the medians of the measured months range, in meters, over months with at least 10 days.",
      },
    ],
    sort: ["a", "b"],
  },
  matches: {
    path: "matches.parquet",
    example: "matches.parquet",
    title: "Level matches",
    description:
      "Pairs of stations within 10 km, two of one source within 100 m, each pair an ID names farther apart, and every linked pair, compared once a month by their hourly levels: each series' value on the hour or, where one holds hourly means stamped at the middle of their hour, those and the other's mean over the same hour, which takes values at least every 15 minutes. Publish links a pair that holds the same values, and one within 10 km on tidal water whose levels agree within 1 cm.",
    columns: [
      {
        name: "a",
        type: "VARCHAR",
        description:
          "One station of the pair, its `id` in `stations.parquet`. It sorts before `b`.",
      },
      { name: "b", type: "VARCHAR", description: "The other station of the pair." },
      {
        name: "since",
        type: "TIMESTAMPTZ",
        description:
          "The start of the window compared, in UTC: the first of the years compared. A year inside the window with too few good or preliminary hours isn't compared.",
      },
      {
        name: "until",
        type: "TIMESTAMPTZ",
        description: "The end of the window compared, in UTC, exclusive.",
      },
      {
        name: "months",
        type: "INTEGER",
        description:
          "How many months both stations hold at least 15 days of the same hours in, while `a`'s levels move by 5 cm (a standard deviation); at least 6.",
      },
      {
        name: "hours",
        type: "INTEGER",
        description:
          "How many hours both stations hold a good or preliminary value at, in those months.",
      },
      {
        name: "rms_m",
        type: "DOUBLE",
        description:
          "The median of the months' RMS difference between the two, in meters, once each month's mean difference is removed. Under 0.01 is one gauge recorded twice.",
      },
      {
        name: "lag_h",
        type: "INTEGER",
        description:
          "Hours, from -2 to 2, to add to `b`'s times that agree best; 0 unless one halves `rms_m`. Another value is likely a clock error in one of them.",
      },
      {
        name: "lag_rms_m",
        type: "DOUBLE",
        description: "`rms_m` with `b`'s times moved by `lag_h`.",
      },
      ...READING_COLUMNS.map((c) => ({ ...c, optional: true })),
    ],
    sort: ["a", "b"],
  },
  checks: {
    path: "checks.parquet",
    example: "checks.parquet",
    title: "Checks",
    description:
      "What publish found wrong with links between stations, with their datums and with the levels their sources send, one row per finding, rewritten whole with `stations.parquet`, each with its stable `finding_id` and when a publish first found it (`first_seen`); the findings the latest publish no longer found are in `checks-history.parquet`. It names only stations of the store's own sources, and never a withheld one. A `datum_differs_from_fit` row compares a station's datums with its own harmonic fit: a fit counts while its datums row belongs to the station's current fit and epoch and a station waiting for its new epochs' files has none. A station not compared, as one not fitted yet, has no row, so no row is not agreement; publish prints how many stations of each source it compared and why it left out the rest. No row changes a published datum. The rows are derived from the stations' lists, levels, datums and fits and carry no terms of their own: join them to `stations.parquet` for each station's `commercial_use` and `attribution`. A `record` and the distance from its position come from slackwater-database, whose credit for the record applies. A `datum_differs_from_fit` row's `offset_m` from a linked series carries the credits in that station's `datums_attribution`, which apply wherever it is shown, as the terms guide says (https://stillwell.openwaters.io/docs/guides/terms/).",
    columns: CHECK_COLUMNS,
    sort: ["finding", "station", "other", "record", "datum", "detail"],
  },
  "checks-history": {
    path: "checks-history.parquet",
    example: "checks-history.parquet",
    title: "Checks history",
    description:
      "The findings an earlier publish wrote to `checks.parquet` that the latest one didn't, one row per finding, rewritten whole with `stations.parquet`. A row holds the finding as a publish last found it, with what it measured then and its `finding_id`, and no `detail`. `last_seen` is the time of that publish. A row with a `cleared` time is a finding a publish could look for and didn't find: its check ran and found nothing, or a station it names is no longer listed. A row without one is a finding no publish has been able to look for since `last_seen`, so its numbers are the evidence as it stood then and it isn't known to be gone: a station's `out_of_span` while its source's inventory can't be read, a `datum_differs_from_fit` whose datum wasn't compared though the station still has the offset, as at a station with no current fit or a LAT whose fit has no held-out RMS, a `chart_datum_above_lat` at a station that still has the surface and whose fit can't test it, a `levels_differ` or `levels_shifted` pair `matches.parquet` no longer holds, a `group_wide` or a `link_skipped` by levels while `matches.parquet` holds no pair at all, and a `level_across_gap` or `datum_jump` at a station the last zero-step scan didn't reach, or of a source whose steps can't be read. A finding that is found again goes back to `checks.parquet` and leaves this file. It names only stations of the store's own sources, and never a withheld one, as they stand at the latest publish. The file starts with the first publish that kept it, and holds nothing cleared before; a publish by a build that keeps no times leaves it as it was. The rows carry no terms of their own: join them to `stations.parquet` for each station's `commercial_use` and `attribution`, credit slackwater-database for a `record` one names, and show a row's `offset_attribution` with its `offset_m`, since the station may no longer carry that offset or its credit. A carried offset whose credit isn't known is left out: its `offset_m` and `above_m` are null.",
    columns: [
      ...CHECK_COLUMNS.filter((c) => c.name !== "detail").map((c) => ({
        ...c,
        optional: false,
        ...(c.name === "last_seen"
          ? {
              description:
                "When a publish last found the finding, in UTC; null for one last found by a publish whose time isn't known.",
            }
          : {}),
      })),
      {
        name: "cleared",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "When a publish first could look for the finding and didn't find it, in UTC; null while none has been able to.",
      },
    ],
    sort: ["finding", "station", "other", "how", "record", "datum", "finding_id"],
  },
  inventory: {
    path: "<source>/inventory.parquet",
    example: "rws/inventory.parquet",
    title: "Inventory",
    description:
      "One row per year file of a source's observed levels, in every epoch, with its path. A row with no `epoch` or `year` marks a station whose rows may be out of date. For a newly written file at a marked station, `hours`, flag counts and `version` can be null until the file is read again.",
    columns: [
      { name: "id", type: "VARCHAR", description: "The station's `id` in `stations.parquet`." },
      {
        name: "epoch",
        type: "INTEGER",
        nullable: true,
        description: "The datum epoch whose files hold the year; null in a mark.",
      },
      {
        name: "year",
        type: "INTEGER",
        nullable: true,
        description: "The UTC year; null in a mark.",
      },
      {
        name: "path",
        type: "VARCHAR",
        nullable: true,
        description:
          "The year file's path in the store, `<id>/levels/<epoch>/<year>.parquet`, to read it by; null in a mark.",
      },
      {
        name: "hours",
        type: "INTEGER",
        nullable: true,
        description:
          "How many UTC hours hold at least one value, of any flag. Null on a mark or while the file awaits statistics.",
      },
      ...FLAG_COUNTS.map((name, flag): Column => ({
        name,
        type: "INTEGER",
        nullable: true,
        description: `How many values have \`flag\` ${flag}.`,
      })),
      {
        name: "version",
        type: "VARCHAR",
        nullable: true,
        description:
          "Null on a mark or while the file awaits statistics. Otherwise a hash of the file's rows, which changes when any row's `time`, `level_m`, `flag`, `source_flag` or `received` does, and only then.",
      },
      {
        name: "below_span",
        type: "INTEGER[]",
        nullable: true,
        optional: true,
        description: `How many levels below ${SPAN_WORDS.below}, which no gauge can read, the source sent for each month of the year, January first, as the last fetch that got a level in the month counted them, each time once. The store leaves such levels out, so the file doesn't hold them, except in a year of nothing else, whose rows are flagged \`bad\`. A month is null where that fetch reached only part of it, where no fetch has got a level in it, and where it lies outside the file's epoch; the list is null where no fetch has counted the file.`,
      },
      {
        name: "above_span",
        type: "INTEGER[]",
        nullable: true,
        optional: true,
        description: `The same as \`below_span\`, for levels above ${SPAN_WORDS.above}.`,
      },
    ],
    sort: ["id", "epoch NULLS FIRST", "year NULLS FIRST"],
  },
  days: {
    path: "<source>/days.parquet",
    example: "rws/days.parquet",
    title: "Daily levels",
    description:
      "One row per year file of a source's observed levels, with the daily median and mean of its values that QC passes (`flag` under 3), which the zero-step rules read so they needn't read the level files. The Monthly workflow rewrites it after the backfills that follow each refresh, reading only the year files whose `version` in the inventory differs from the row's. The values are derived from each station's levels and carry its terms: join them to `stations.parquet` for its `commercial_use` and `attribution`.",
    columns: [
      { name: "id", type: "VARCHAR", description: "The station's `id` in `stations.parquet`." },
      { name: "epoch", type: "INTEGER", description: "The datum epoch whose files hold the year." },
      { name: "year", type: "INTEGER", description: "The UTC year." },
      {
        name: "version",
        type: "VARCHAR",
        description:
          "The year file's `version`, as the inventory gives it, when its days were read.",
      },
      {
        name: "days",
        type: "INTEGER[]",
        description:
          "Each UTC day with a value QC passes, as days since 1970-01-01, in order; empty where the file has none.",
      },
      {
        name: "median",
        type: "FLOAT[]",
        description: "The median of each day's levels that QC passes, in meters, by `days`.",
      },
      {
        name: "mean",
        type: "FLOAT[]",
        description:
          "The mean of each day's levels that QC passes, in meters, by `days`; null for a day whose values span under 12 hours.",
      },
    ],
    sort: ["id", "epoch", "year"],
  },
  steps: {
    path: "<source>/steps.parquet",
    example: "rws/steps.parquet",
    title: "Zero steps",
    description:
      "Where a station's level moves by more than a zero step's threshold within one datum epoch, as the Monthly workflow's scan of the daily levels found it, one row per step: a sign that the gauge's zero moved with no epoch to mark it, though a flood or a fault can also move it. Nothing changes a level for it. Publish lists in `checks.parquet` the steps no erratum or epoch settles. Each station epoch with year files the scan read has a row whose `rule` is `scanned`, whatever it found; a station whose daily levels aren't all read yet keeps the rows of its last scan, beside a row whose `rule` is `unscanned`, with no epoch. Publish takes a station epoch with year files and no `scanned` row for one listed or written since the scan. The steps are derived from each station's levels and carry its terms: join them to `stations.parquet` for its `commercial_use` and `attribution`.",
    columns: [
      {
        name: "station",
        type: "VARCHAR",
        description: "The station's `id` in `stations.parquet`.",
      },
      {
        name: "epoch",
        type: "INTEGER",
        nullable: true,
        description: "The datum epoch the step is in, or that was scanned; null for `unscanned`.",
      },
      {
        name: "rule",
        type: "VARCHAR",
        description:
          "The rule that found it, `scanned` for a station epoch the last scan read year files of, or `unscanned` for a station it didn't reach. `level_across_gap`: where the median of up to 30 days of daily medians after two or more days in a row without values differs from up to 30 before's by more than 0.5 m, each side read up to the next such break and at least 5 days long. `datum_jump`: where the median of 30 daily means after a day differs from the 30 before's by more than 0.5 m at a station whose levels carry a tide, or 0.75 m elsewhere, on a segment that sits that far from the epoch's longest.",
      },
      {
        name: "since",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "The start of the first UTC day on the new level, for `level_across_gap` the first day of the run of 5 days or more after the gap; null for `scanned` and `unscanned`.",
      },
      {
        name: "before",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "The start of the last UTC day before the step: the last day of the run of 5 days or more before the gap for `level_across_gap`, the last day before `since` with a mean for `datum_jump`; null for `scanned` and `unscanned`.",
      },
      {
        name: "step_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "The level after less the level before, in meters: the medians of up to 30 days either side; null for `scanned` and `unscanned`.",
      },
      {
        name: "threshold_m",
        type: "DOUBLE",
        nullable: true,
        description: "The rule's threshold, in meters; null for `scanned` and `unscanned`.",
      },
    ],
    sort: ["station", "epoch NULLS LAST", "since NULLS LAST", "rule"],
  },
  analysis: {
    path: "<source>/analysis.parquet",
    example: "rws/analysis.parquet",
    title: "Station analysis",
    description:
      "What the store measures from each station's levels, one row per station it has judged.",
    columns: [
      { name: "id", type: "VARCHAR", description: "The station's `id` in `stations.parquet`." },
      { name: "analyzed", type: "TIMESTAMPTZ", description: "When the station was last judged." },
      {
        name: "rules",
        type: "VARCHAR",
        description: "The version of the QC rules the verdict was judged under.",
      },
      {
        name: "judge",
        type: "VARCHAR",
        nullable: true,
        optional: true,
        description:
          "The version of the judgment that set `tidal`; null or missing where written before it was kept.",
      },
      {
        name: "tidal",
        type: "BOOLEAN",
        nullable: true,
        description: "Whether the station's levels carry a tide; null where its values can't say.",
      },
      {
        name: "tide_m",
        type: "DOUBLE",
        nullable: true,
        description: "The amplitudes of M2 and O1 added, in meters.",
      },
      {
        name: "days",
        type: "INTEGER",
        nullable: true,
        description: "Days of the last year with usable values.",
      },
      {
        name: "drains",
        type: "INTEGER",
        nullable: true,
        description:
          "Runs of the last year that a tide gauge's flatline rules flag and still water's don't.",
      },
      {
        name: "step_s",
        type: "INTEGER",
        nullable: true,
        // A file written before it was kept has no such column.
        optional: true,
        description:
          "The most common step between the last year's values, in seconds; null with under two values, or in a row judged before it was kept.",
      },
      {
        name: "level_m",
        type: "DOUBLE",
        nullable: true,
        // A file written before it was kept has no such column.
        optional: true,
        description:
          "The middle level of the last year's usable values, in meters above the zero of the station's current epoch; null with under 30 days of them, or in a row judged before it was kept. Publish doesn't take a fit's tidal datums where their mean sea level stands more than 0.5 m from it.",
      },
      {
        name: "sea_level",
        type: "VARCHAR",
        nullable: true,
        // A file written before it was kept has no such column.
        optional: true,
        description:
          "What the 10 m sea-level check read from the station's list when it was judged: `datum` and its gauge zero's height in meters above a sea-level datum, `ground` and its ground's altitude where it has no such offset, or null where it had neither. A station whose list gives something else is judged again.",
      },
      {
        name: "requalified",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "When the station's stored years were last requalified under its verdict; null while a change waits for it.",
      },
    ],
    sort: ["id"],
  },
  fits: {
    path: "<source>/fits.parquet",
    example: "smhi/fits.parquet",
    title: "Harmonic fits",
    description:
      "One row per station the store has tried to fit harmonic constants for: the window the fit read, how it scored on a year it didn't read, and what it read, or why the station has no constants. The constants are in `<source>/constituents.parquet`. A fit is a measurement, and no row says whether a gauge has enough tide to predict. A fit's terms are its station's: join `stations.parquet` on `id` for its license, commercial use and attribution.",
    columns: [
      { name: "id", type: "VARCHAR", description: "The station's `id` in `stations.parquet`." },
      { name: "fitted", type: "TIMESTAMPTZ", description: "When the fit ran." },
      {
        name: "reason",
        type: "VARCHAR",
        nullable: true,
        description:
          "Why the station has no constants, such as too short a record of final values; null where it has them.",
      },
      {
        name: "version",
        type: "VARCHAR",
        nullable: true,
        description:
          "A digest of the fit's window and kept constants, which changes when either does; null without constants.",
      },
      {
        name: "since",
        type: "TIMESTAMPTZ",
        nullable: true,
        description: "The start of the fit's window: up to 19 years before the held-out year.",
      },
      {
        name: "until",
        type: "TIMESTAMPTZ",
        nullable: true,
        description: "The end of the fit's window, exclusive: the start of the held-out year.",
      },
      {
        name: "hours",
        type: "INTEGER",
        nullable: true,
        description:
          "How many values the fit read: of its final values, the one nearest each UTC hour within half an hour, which is the value on the hour where the record has one.",
      },
      {
        name: "evidence_version",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description:
          "The version of the coverage, conditioning and fit evidence in this row: 1. Null on a legacy row retained during a partial refit. Its definitions can change only under another version.",
      },
      {
        name: "calendar_hours",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description:
          "UTC hours in the full fit window from `since` through before `until`. Null without a fit.",
      },
      {
        name: "coverage_fraction",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "Distinct represented UTC hours divided by `calendar_hours`. It describes sampling and is not an acceptance limit.",
      },
      {
        name: "months_observed",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description: "Distinct UTC calendar months that hold a value the fit read.",
      },
      {
        name: "longest_run_hours",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description: "The longest run of consecutive represented UTC hours in the fit window.",
      },
      {
        name: "largest_gap_hours",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description:
          "The longest run of unrepresented UTC hours anywhere in the full `since` to `until` window, including before its first and after its last represented hour.",
      },
      {
        name: "condition_number",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "The largest singular value over the smallest of the weighted design matrix of the robust fit the constants come from, from `@slackwater/engine`. That fit holds no inferred constituent, and holds a dropped Sa or Ssa unless the record couldn't separate it. Null without a fit.",
      },
      {
        name: "max_pair_correlation",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "The largest absolute correlation between the coefficients of two constituents in the robust fit the constants come from, from `@slackwater/engine`. That fit holds no inferred constituent, and holds a dropped Sa or Ssa unless the record couldn't separate it. Selection holds it to 0.8 before the robust weights, Sa and Ssa, so it can be higher. Null with fewer than two fitted constituents.",
      },
      {
        name: "max_pair_correlation_between",
        type: "VARCHAR[]",
        nullable: true,
        optional: true,
        description:
          "The two constituent names whose coefficients give `max_pair_correlation`, in design-matrix order; null with no measured pair.",
      },
      {
        name: "observations_per_parameter",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "`hours` over the parameters of the robust fit the constants come from: an offset and two for each constituent it holds. It holds a dropped Sa or Ssa unless the record couldn't separate it. Inferred constants add none. It describes support for the solve and is not an acceptance limit.",
      },
      {
        name: "fitted_score_hours",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description:
          "How many represented hours in the fitted window the Godin-filtered fitted score can measure. Gaps remove hours whose filter support is incomplete.",
      },
      {
        name: "fitted_variance_explained",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "The share of tidal-band variance the constants explain over the values they were fitted to, measured as `variance_explained` is on the held-out year.",
      },
      {
        name: "observed_tidal_sd_m",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "The standard deviation of the fitted window's observed levels in the tidal band after the Godin filter, in meters: the variation `fitted_variance_explained` is relative to.",
      },
      {
        name: "largest_amplitude_m",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description: "The largest amplitude among the kept constituents, in meters.",
      },
      {
        name: "largest_amplitude_constituent",
        type: "VARCHAR",
        nullable: true,
        optional: true,
        description: "The constituent whose amplitude is `largest_amplitude_m`.",
      },
      {
        name: "constituents_count",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description:
          "The number of kept prediction constituents this fit expects in its matching rows of `<source>/constituents.parquet`.",
      },
      {
        name: "constituents_digest",
        type: "VARCHAR",
        nullable: true,
        optional: true,
        description:
          "SHA-256 of the matching kept prediction constituents in rank order, covering fit identity, name, rank, inference, amplitude and phase. Together with `constituents_count`, it makes a partial or mismatched prediction basis detectable. Harmonic fits documents the exact encoding.",
      },
      {
        name: "candidates_count",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description:
          "The exact number of candidate diagnostic rows this fit expects in `<source>/constituents.parquet`, kept or not.",
      },
      {
        name: "candidates_digest",
        type: "VARCHAR",
        nullable: true,
        optional: true,
        description:
          "SHA-256 of the complete matching candidate diagnostics in rank order. Together with `candidates_count`, it detects a partial or mismatched diagnostics inventory separately from the prediction basis.",
      },
      {
        name: "z0_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "The mean level over the fit's window, in meters in the station's current datum: a prediction from the constants is added to it. A dropped Sa's or Ssa's average over the record is in it.",
      },
      {
        name: "rms_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "The RMS of the fit's residual over its window, in meters, under the fit's robust weights, which count surges and spikes for less.",
      },
      {
        name: "fitted_rms_m",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "The RMS of the tidal-band residual over the fit's window, in meters: observed minus predicted at the values the fit read, one for each hour, less its slow part by a Godin filter. It is `held_out_rms_m`'s measure on the years the fit read.",
      },
      {
        name: "residual_lines",
        type: "INTEGER",
        nullable: true,
        optional: true,
        description:
          "How many lines stand in the spectrum of the window's tidal-band residual: bins from 0.5 cycles a day up whose power is at least ln(bins / 0.05) times the continuum around them, which is the running median over ln 2; any bin of white noise reaches that level in 5% of spectra. Null, as `residual_lines_rms_m` is, where the window is too short for a spectrum or holds under half the hours from its first to its last. They are tide the constants don't hold: constituents the fit's list lacks, or ones whose size or timing changed over the window. Noise rises near the large constituents, so a few lines there aren't missing constituents.",
      },
      {
        name: "residual_lines_rms_m",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "What the `residual_lines` amount to together, in meters: the root of half the sum of their amplitudes squared.",
      },
      {
        name: "years",
        type: "INTEGER",
        nullable: true,
        description:
          "How many calendar years of the window, each with two thirds of its hours, were also fitted on their own for the yearly scatter in the constituents file.",
      },
      {
        name: "node_corrections",
        type: "VARCHAR",
        nullable: true,
        description:
          "The nodal corrections the fit used: `schureman`, for Schureman's (1958), as NOAA's analyses use. A prediction from the constants has to use the same one.",
      },
      {
        name: "engine",
        type: "VARCHAR",
        description:
          "The software that fitted and its version, as provenance. A prediction from the constants needs `node_corrections` and each constituent's Doodson numbers, and no particular software.",
      },
      {
        name: "held_out",
        type: "INTEGER",
        nullable: true,
        description:
          "The UTC year the fit is scored on, which it didn't read: the latest year in which half the station's hours can be scored, among the years up to its source's last year of final values and later years, before the current one, in which the station has final values and no preliminary ones, other than in a year that ended before its `source_qc_start`, an hour counting when it has a value and so do the 71 hours around it, apart from gaps of up to 3 hours, no more than 3 missing in any 33.",
      },
      {
        name: "held_out_hours",
        type: "INTEGER",
        nullable: true,
        description: "How many hours of the held-out year are scored.",
      },
      {
        name: "held_out_rms_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "The RMS of observed minus predicted levels over the held-out year in the tidal band, in meters: at the value nearest each hour, after a Godin filter (running means of 24, 24 and 25 hours) takes out the slower part.",
      },
      {
        name: "held_out_ratio",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "`held_out_rms_m` over `fitted_rms_m`. A fit predicts a later year a little worse than the years it read; a ratio well above one can be a tide that changed between them, as dredging or a moved gauge changes it, or weather or a fault in the held-out year.",
      },
      {
        name: "variance_explained",
        type: "DOUBLE",
        nullable: true,
        description:
          "The share of the tidal band's variance the constants explain over the held-out year: one minus the residual's variance over the observed levels', both after the Godin filter.",
      },
      {
        name: "d1_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The held-out residual's RMS in the diurnal band, in meters.",
      },
      {
        name: "d2_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The held-out residual's RMS in the semidiurnal band, in meters.",
      },
      {
        name: "d4_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The held-out residual's RMS in the quarter-diurnal band, in meters.",
      },
      {
        name: "d6_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The held-out residual's RMS in the sixth-diurnal band, in meters.",
      },
      {
        name: "turns",
        type: "INTEGER",
        nullable: true,
        description:
          "Observed high and low waters of the held-out year with a predicted one of the same kind within 3 hours. One picker finds the turns of both series, each read at the times of the value nearest each hour.",
      },
      {
        name: "turns_missed",
        type: "INTEGER",
        nullable: true,
        description: "Observed high and low waters of the held-out year without one.",
      },
      {
        name: "turn_time_mean_min",
        type: "DOUBLE",
        nullable: true,
        description:
          "Predicted minus observed time of the matched turns, in minutes: the mean. Negative is early.",
      },
      {
        name: "turn_time_rms_min",
        type: "DOUBLE",
        nullable: true,
        description: "Predicted minus observed time of the matched turns, in minutes: the RMS.",
      },
      {
        name: "turn_height_mean_m",
        type: "DOUBLE",
        nullable: true,
        description: "Predicted minus observed height of the matched turns, in meters: the mean.",
      },
      {
        name: "turn_height_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "Predicted minus observed height of the matched turns, in meters: the RMS.",
      },
      {
        name: "mean_range_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "Mean high water minus mean low water of the curve the constants predict over the held-out year, in meters.",
      },
      {
        name: "settled_before",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "For a source that never finalizes its values, the instant before which the fit read them as final (`settles_after_months` in `sources.json`, whose `settles_basis` says what that figure rests on); null for a source that finalizes.",
      },
      {
        name: "source_qc_start",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "The station's `source_qc_start` when the fit ran: preliminary values before it were read as final.",
      },
      {
        name: "inputs",
        type: "VARCHAR",
        description:
          "What the fit read, as JSON: `versions`, each year file's version by `<epoch> <year>`, as the inventory gives it; `epochs`, the station's datum epochs with their `to_current`; `errata`, each erratum touching the station in the years read, with its handling; and `digest`, of everything the fit depends on, which changes when the station is due another fit.",
      },
    ],
    sort: ["id"],
  },
  references: {
    path: "<source>/references.parquet",
    example: "smhi/references.parquet",
    title: "Reference scores",
    description:
      "One row per fit and slackwater-database record of the same gauge: how the record's constants predict the fit's held-out year, scored by the code that scores the fit, on the same hours. The fit's own scores are in `<source>/fits.parquet`. A station whose gauge has no record in the database has no rows, and a source that has never had one has no file. Each row carries its record's terms: a product that bars non-commercial data filters on `reference_commercial_use`. The rows are measurements: none says which constants are better.",
    columns: [
      {
        name: "id",
        type: "VARCHAR",
        description: "The station's `id` in `stations.parquet`.",
      },
      {
        name: "version",
        type: "VARCHAR",
        description:
          "The `version` of the fit the record is scored against, in `<source>/fits.parquet`. The files are written one after another, so join them on `id`, `version` and `fitted`.",
      },
      {
        name: "fitted",
        type: "TIMESTAMPTZ",
        description:
          "The `fitted` of that fit. A fit's `version` covers its window and constants and not the held-out year's values, so rows whose `fitted` isn't the fit's are from an earlier fit and aren't comparable with its scores.",
      },
      {
        name: "reference",
        type: "VARCHAR",
        description:
          "The record's ID in slackwater-database, such as `ticon/kungsvik-2130-swe-smhi`. Every record linked as `link` says is scored where the database accepts it or keeps it only as another's duplicate. One it rejects for its constants, clock, datum or range isn't.",
      },
      {
        name: "reference_source",
        type: "VARCHAR",
        description: "The name slackwater-database gives the record's source.",
      },
      {
        name: "reference_license",
        type: "VARCHAR",
        description:
          "The record's license in slackwater-database. A Creative Commons license is its SPDX ID, such as `CC-BY-4.0`, as in the `license` column of `stations.parquet`; another is as the database writes it, such as `public domain`.",
      },
      {
        name: "reference_commercial_use",
        type: "BOOLEAN",
        description:
          "Whether the record's terms allow commercial use. The row's scores are measured against the record's constants, so they follow its terms as well as the station's.",
      },
      {
        name: "reference_attribution",
        type: "VARCHAR",
        description: "The credit slackwater-database asks for wherever the record is shown.",
      },
      {
        name: "release",
        type: "VARCHAR",
        description:
          "The `@slackwater/database` release the constants were read from when the row was scored. A later release that leaves the record's constants as they were doesn't score it again, so this can be older than the latest release.",
      },
      {
        name: "digest",
        type: "VARCHAR",
        description:
          "A digest of the constants scored: the first 16 hex digits of the SHA-256 of the array of `[name, amplitude, phase]` in the record's order, as JavaScript's `JSON.stringify` writes it, with no spaces and each number in its shortest form that reads back the same, the amplitudes in meters and phases in degrees as the release's database file gives them. A score describes the record only while its constants have this digest.",
      },
      {
        name: "link",
        type: "VARCHAR",
        description:
          "Why the record counts as the station's gauge: `id`, it carries the station's own ID in its source and is within 10 km; `levels`, it carries the ID of `linked`, another series of the gauge whose hourly levels agree with the station's within 1 cm RMS with no lag in `matches.parquet`, which compares the latest years in which both have good or preliminary values.",
      },
      {
        name: "linked",
        type: "VARCHAR",
        nullable: true,
        description:
          "For `levels`, the `id` of the series the record belongs to, whose comparison with the station is in `matches.parquet`; null for `id`.",
      },
      {
        name: "node_corrections",
        type: "VARCHAR",
        description:
          "The nodal corrections the record's constants were predicted under for this score: `iho` or `schureman`. The fit itself is predicted under its own, in `<source>/fits.parquet`.",
      },
      {
        name: "node_corrections_assumed",
        type: "BOOLEAN",
        description:
          "False where the corrections the record's source fits under are known, as NOAA's are. True where they aren't, as for TICON's records, and the record is predicted under the IHO's, which slackwater-database's predictions use by default; constants fitted under other corrections then score worse than they would under their own.",
      },
      {
        name: "seen",
        type: "BOOLEAN",
        nullable: true,
        description:
          "Whether the span the record says it was analyzed over includes any of the held-out year, which then favors it over the fit, which didn't read the year; null where the record gives no span.",
      },
      {
        name: "constituents",
        type: "INTEGER",
        description: "How many constants the record has.",
      },
      {
        name: "unpredicted",
        type: "INTEGER",
        description:
          "How many of them the fitting engine doesn't define, which predict nothing in this score.",
      },
      {
        name: "scored",
        type: "TIMESTAMPTZ",
        description: "When the row was scored.",
      },
      {
        name: "held_out",
        type: "INTEGER",
        description: "The UTC year scored: the fit's `held_out`.",
      },
      {
        name: "held_out_hours",
        type: "INTEGER",
        description: "How many hours of the held-out year are scored: the same hours as the fit's.",
      },
      {
        name: "held_out_rms_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "The RMS of observed minus the record's predicted levels over the held-out year in the tidal band, in meters, taken as the fit's `held_out_rms_m` is.",
      },
      {
        name: "variance_difference_se_m2",
        type: "DOUBLE",
        nullable: true,
        description:
          "The standard error of the fit's residual variance minus the record's (`held_out_rms_m` squared, each), in square meters: how far that difference could move by chance in the year scored. It is taken from the means of 30-day blocks, so the weather's hour-to-hour correlation doesn't shrink it; null where fewer than two blocks have a week of scored hours.",
      },
      {
        name: "d1_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The record's held-out residual RMS in the diurnal band, in meters.",
      },
      {
        name: "d2_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The record's held-out residual RMS in the semidiurnal band, in meters.",
      },
      {
        name: "d4_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The record's held-out residual RMS in the quarter-diurnal band, in meters.",
      },
      {
        name: "d6_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "The record's held-out residual RMS in the sixth-diurnal band, in meters.",
      },
      {
        name: "turns",
        type: "INTEGER",
        description:
          "Observed high and low waters of the held-out year with one the record predicts, of the same kind, within 3 hours.",
      },
      {
        name: "turns_missed",
        type: "INTEGER",
        description: "Observed high and low waters of the held-out year without one.",
      },
      {
        name: "turn_time_mean_min",
        type: "DOUBLE",
        nullable: true,
        description:
          "Predicted minus observed time of the matched turns, in minutes: the mean. Negative is early.",
      },
      {
        name: "turn_time_rms_min",
        type: "DOUBLE",
        nullable: true,
        description: "Predicted minus observed time of the matched turns, in minutes: the RMS.",
      },
      {
        name: "turn_height_mean_m",
        type: "DOUBLE",
        nullable: true,
        description: "Predicted minus observed height of the matched turns, in meters: the mean.",
      },
      {
        name: "turn_height_rms_m",
        type: "DOUBLE",
        nullable: true,
        description: "Predicted minus observed height of the matched turns, in meters: the RMS.",
      },
    ],
    sort: ["id", "reference"],
  },
  constituents: {
    path: "<source>/constituents.parquet",
    example: "smhi/constituents.parquet",
    title: "Harmonic constituents",
    description:
      "One row per fitted station and candidate constituent, in the order of the fit's list of candidates within a station: the constants of the candidates the fit kept, and why it left each of the others out. Each row gives its constituent's name and Doodson numbers, so the constants can be used with any prediction software that applies the nodal corrections `<source>/fits.parquet` names. The name is needed with the numbers: NO1 and M1, and MO3 and 2MK3, share numbers and differ in their nodal correction.",
    columns: [
      { name: "id", type: "VARCHAR", description: "The station's `id` in `stations.parquet`." },
      {
        name: "version",
        type: "VARCHAR",
        description:
          "The `version` of the row's fit in `<source>/fits.parquet`. Join the two files on `id`, `version` and `fitted`.",
      },
      {
        name: "fitted",
        type: "TIMESTAMPTZ",
        nullable: true,
        optional: true,
        description:
          "The `fitted` instant of the row's fit. A missing or different value is a mismatched snapshot. Null on a legacy row retained during a partial refit; that row comes due for another fit.",
      },
      {
        name: "name",
        type: "VARCHAR",
        description:
          "The constituent's name, as the fitting engine's catalog spells it: IHO's spelling where IHO's list has the line. Two names can share Doodson numbers and differ in their nodal correction.",
      },
      {
        name: "rank",
        type: "INTEGER",
        description:
          "The candidate's place in the list of candidates its fit started from, from 1. [Harmonic fits](https://github.com/openwatersio/stillwell/blob/main/docs/fits.md#constituents) gives the rule for which constituent a candidate is tested against.",
      },
      {
        name: "doodson",
        type: "INTEGER[]",
        description:
          "The line the name means here: the multiples of τ, s, h, p, N′ and p′ in its argument, then its phase constant in quarter cycles.",
      },
      {
        name: "speed",
        type: "DOUBLE",
        description: "The constituent's speed, in degrees per hour.",
      },
      {
        name: "kept",
        type: "BOOLEAN",
        description:
          "Whether the constituent is one of the fit's constants. A prediction uses the kept rows.",
      },
      {
        name: "inferred",
        type: "BOOLEAN",
        optional: true,
        description:
          "Whether the constants are what the fit's M2 and N2 imply and not fitted to the levels: L2 and 2N2 of a record under 4.4 years, which can't separate them from the compounds 2MN2 and 2MK2. An inferred row has no intervals and no signal-to-noise ratio.",
      },
      {
        name: "reason",
        type: "VARCHAR",
        nullable: true,
        description:
          "Why a candidate isn't kept: `rayleigh`, the calendar span can't separate it from `conflict`; `correlation`, its coefficients at the actual sample times correlate over 0.8 with `conflict`; `snr`, its signal-to-noise ratio is under 12 in a fit without robust weights, which is how candidates are tested; `named`, its line is fitted under the name in `conflict`, whose nodal correction is the line's; `nyquist`, the sampling can't resolve it; `rankDeficient`, the fit can't tell it from the other candidates it holds; `seasonal`, Sa or Ssa whose amplitude is under twice the standard error of its mean over the yearly fits; `unknown`, the fitting engine doesn't define it. Null for a kept one.",
      },
      {
        name: "conflict",
        type: "VARCHAR",
        nullable: true,
        description:
          "The constituent a `rayleigh` or `correlation` candidate couldn't be separated from, or the name a `named` candidate's line is fitted under.",
      },
      {
        name: "amplitude_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "The fitted amplitude, in meters, unrounded; null for a candidate that wasn't fitted.",
      },
      {
        name: "phase_deg",
        type: "DOUBLE",
        nullable: true,
        description: "The fitted phase, in degrees: the Greenwich phase lag, with time in UTC.",
      },
      {
        name: "amplitude_ci_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "The half-width of the amplitude's 95% confidence interval, in meters, from the residual spectrum around the constituent.",
      },
      {
        name: "phase_ci_deg",
        type: "DOUBLE",
        nullable: true,
        description: "The half-width of the phase's 95% confidence interval, in degrees.",
      },
      {
        name: "snr",
        type: "DOUBLE",
        nullable: true,
        description:
          "The signal-to-noise ratio: amplitude squared over its variance. For a candidate cut for `snr`, its value in the fit that cut it.",
      },
      {
        name: "yearly_amplitude_sd_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "For M2, S2, K1 and O1: the standard deviation of the amplitude between the yearly fits, in meters.",
      },
      {
        name: "yearly_phase_sd_deg",
        type: "DOUBLE",
        nullable: true,
        description:
          "For M2, S2, K1 and O1: the circular standard deviation of the phase between the yearly fits, in degrees.",
      },
      {
        name: "yearly_se_m",
        type: "DOUBLE",
        nullable: true,
        description:
          "For Sa and Ssa: the standard error of the mean of the yearly fits, in meters, which decides whether they are kept.",
      },
    ],
    sort: ["id", "rank"],
  },
  "fit-datums": {
    path: "<source>/datums.parquet",
    example: "smhi/datums.parquet",
    title: "Tidal datums",
    description:
      "One row per station with constants in `<source>/fits.parquet`: tidal datums reduced from the station's own measured levels, and the datums of a 19-year prediction from its constants, each as heights above the station's zero, by `@slackwater/datums`. The observed datums cover the latest whole years of complete months the station has from the start of the fit's window to the end of its held-out year, and `reason` says why a station has none. `stations.parquet` takes a station's set of tidal datums from its row where the row has observed datums and is still the station's.",
    columns: [
      { name: "id", type: "VARCHAR", description: "The station's `id` in `stations.parquet`." },
      {
        name: "version",
        type: "VARCHAR",
        description:
          "The `version` of the fit whose constants filled gaps and made the prediction, in `<source>/fits.parquet`. The files are written one after another, so join them on `id`, `version` and `fitted`.",
      },
      {
        name: "fitted",
        type: "TIMESTAMPTZ",
        description:
          "The `fitted` of that fit. A row whose `version` or `fitted` isn't its fit's is from an earlier fit, kept until a reduction of the current one succeeds.",
      },
      { name: "reduced", type: "TIMESTAMPTZ", description: "When the datums were reduced." },
      {
        name: "reason",
        type: "VARCHAR",
        nullable: true,
        description:
          "Why the station has no observed datums, such as no whole year of complete months; null where it has them. The predicted datums don't depend on it.",
      },
      {
        name: "datum",
        type: "VARCHAR",
        description:
          "The zero every height in the row is above: the station's `datum` in its current epoch, which the fit moved every epoch's levels into.",
      },
      {
        name: "epoch",
        type: "INTEGER",
        description: "The station's current datum epoch, whose `datum` that is.",
      },
      {
        name: "since",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "The start of the observed reduction's window: the longest run of complete UTC calendar months that is a whole number of years, the latest on a tie, within the 19 years up to the last complete month read. Null without observed datums.",
      },
      {
        name: "until",
        type: "TIMESTAMPTZ",
        nullable: true,
        description: "The end of that window, exclusive.",
      },
      {
        name: "months",
        type: "INTEGER",
        nullable: true,
        description: "How many months the window holds, a multiple of 12.",
      },
      {
        name: "observed_hours",
        type: "INTEGER",
        nullable: true,
        description:
          "Hours of the window with a measured value: one flagged good or preliminary. A value a source marks both provisional and estimated is stored as preliminary, so it counts here.",
      },
      {
        name: "inferred_hours",
        type: "INTEGER",
        nullable: true,
        description:
          "Hours of the window filled from the fit's prediction plus the residual interpolated across a gap of up to 23 hours.",
      },
      {
        name: "observed",
        type: "MAP(VARCHAR, DOUBLE)",
        nullable: true,
        description:
          "The observed datums, NOAA's first reduction over the window: `MHHW`, `MHW`, `MSL`, `MTL`, `MLW` and `MLLW`, in meters above `datum`. Null without them.",
      },
      {
        name: "predicted_since",
        type: "TIMESTAMPTZ",
        nullable: true,
        description:
          "The start of the 19 years the fit's constants are predicted over: the epoch `@slackwater/datums` pins, the same for every station.",
      },
      {
        name: "predicted_until",
        type: "TIMESTAMPTZ",
        nullable: true,
        description: "The end of those 19 years, exclusive.",
      },
      {
        name: "predicted",
        type: "MAP(VARCHAR, DOUBLE)",
        nullable: true,
        description:
          "The datums of that prediction, in meters above `datum`, on top of the fit's `z0_m`, the mean level over its window: `HAT` and `LAT`, the highest and lowest predicted tide, the Large Tide levels `HHWLT` and `LLWLT`, `MHHW`, `MHW`, `MSL`, `MTL`, `MLW` and `MLLW` of the predicted turns, `MHWS` and `MLWS` from the M2 and S2 amplitudes, `NLLW` and `ALLW` (Indian Spring Low Water) and `TLT` (China's Theoretical Lowest Tide), each where the package can compute it. Null, with `predicted_since` and `predicted_until`, where the fit kept no daily or faster constituent.",
      },
      {
        name: "has_predicted_datums",
        type: "BOOLEAN",
        optional: true,
        description:
          "Whether `predicted` holds datums. It states that this matching fit has a prediction basis; it is not a product requirement.",
      },
      {
        name: "predicted_msl_minus_observed_msl_m",
        type: "DOUBLE",
        nullable: true,
        optional: true,
        description:
          "Predicted MSL minus observed MSL, in meters, with both heights measured above this row's `datum`; positive means the predicted MSL is higher. The two come from different windows, so the number is evidence of a mean-level difference and not by itself a datum rejection.",
      },
      {
        name: "ignored",
        type: "VARCHAR[]",
        description:
          "Constituents the fit kept that the package's prediction engine doesn't define, which neither filled gaps nor entered the prediction; empty where none.",
      },
      {
        name: "package",
        type: "VARCHAR",
        description:
          "The package that reduced the datums and its version, such as `@slackwater/datums@0.1.0-beta.0`.",
      },
      {
        name: "digest",
        type: "VARCHAR",
        description:
          "A digest of what the datums depend on besides their fit: the package's version and the method's. The row is reduced again when it changes.",
      },
    ],
    sort: ["id"],
  },
  recent: {
    path: "<source>/recent/<YYYY-MM-DD>.parquet",
    example: "rws/recent/2026-11-19.parquet",
    title: "Recent levels",
    description:
      "One UTC day of observed levels from a source's live stations, by `time`. Today's file is rewritten hourly and the 6 days before it each night. Failed uploads are retried until the last scheduled fold. Each file stays available for at least 30 days. Compaction keeps it longer if the archive still needs it. Older daily files can include withdrawn readings and outdated flags. Use the year files for history.",
    columns: [
      {
        name: "station",
        type: "VARCHAR",
        description: "The station's `id` in `stations.parquet`.",
      },
      TIME,
      { ...LEVEL("level"), description: "The level in meters, in the epoch's datum." },
      FLAG,
      SOURCE_FLAG,
      RECEIVED,
      {
        name: "epoch",
        type: "INTEGER",
        optional: true,
        description:
          "The datum epoch the value belongs to; rows from different epochs are in different datums.",
      },
    ],
    sort: ["station", "time"],
  },
  levels: {
    path: seriesPath("levels"),
    example: "rws/hoekvanholland/levels/1/2024.parquet",
    title: "Observed levels",
    description: `A station's observed levels for one UTC year. ${SERIES_NOTE}`,
    columns: OBSERVATION_COLUMNS,
    sort: ["time"],
  },
  extremes: {
    path: seriesPath("extremes"),
    example: "rws/hoekvanholland/extremes/1/2024.parquet",
    title: "Observed extremes",
    description: `The source's observed high and low waters for one UTC year. ${SERIES_NOTE}`,
    columns: [...EXTREME_COLUMNS("observed"), DATUM],
    sort: ["time"],
  },
  predictions: {
    path: seriesPath("predictions"),
    example: "rws/hoekvanholland/predictions/1/2024.parquet",
    title: "Predicted levels",
    description: `The source's predicted curve for one UTC year. ${SERIES_NOTE}`,
    columns: [
      TIME,
      LEVEL("predicted level"),
      FLAG,
      SOURCE_FLAG,
      {
        ...RECEIVED,
        description:
          "Always null: predictions are fetched in bulk, never as they come in; missing from some older files.",
      },
      DATUM,
    ],
    sort: ["time"],
  },
  "predicted-extremes": {
    path: seriesPath("predicted-extremes"),
    example: "bsh/506P/predicted-extremes/1/2026.parquet",
    title: "Predicted extremes",
    description: `The source's predicted high and low waters for one UTC year. ${SERIES_NOTE}`,
    columns: [
      ...EXTREME_COLUMNS("predicted"),
      {
        name: "transit",
        type: "INTEGER",
        optional: true,
        description:
          "BSH's number for the lunar transit the high or low water follows; only in BSH's files.",
      },
      {
        name: "event",
        type: "UTINYINT",
        optional: true,
        description:
          "Which one it is after that transit: 1 high water after the upper transit, 2 low water after it, 3 high water after the lower, 4 low water after it; only in BSH's files.",
      },
      DATUM,
    ],
    sort: ["time"],
  },
} satisfies Record<string, ParquetFile>;

export type FileName = keyof typeof FILES;

/** A file's columns as `{ name: type }`, as DuckDB's `read_json` takes them. */
export function columnTypes(file: ParquetFile): Record<string, string> {
  return Object.fromEntries(file.columns.map((c) => [c.name, c.type]));
}

/** A JSON Schema (draft 2020-12), in the subset `jsonProblems` checks. */
export type JsonSchema = {
  $schema?: string;
  $id?: string;
  title?: string;
  description?: string;
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  /** Valid when it fits at least one of these. */
  anyOf?: JsonSchema[];
};

const nullable = (type: string) => [type, "null"];

export const SOURCES_SCHEMA: JsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://stillwell.openwaters.io/sources.schema.json",
  title: "sources.json",
  description: "Each source in the store, with its terms and where to report an error in its data.",
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: [
      "id",
      "name",
      "url",
      "license",
      "attribution",
      "contact",
      // `settles_after_months` and `settles_basis` aren't required, so a file published before they
      // were kept still passes.
      "finalizes",
      "stations",
      "backfill",
    ],
    properties: {
      id: { type: "string", description: "The source's ID, as in each station's `source`." },
      name: { type: "string", description: "The agency or service's name." },
      url: { type: "string", description: "The source's page." },
      license: {
        type: "object",
        description: "The source's terms.",
        additionalProperties: false,
        required: ["id", "name", "url", "commercial_use", "redistribution"],
        properties: {
          id: { type: "string", description: "An SPDX identifier, or the source's own name." },
          name: { type: "string", description: "The license's name." },
          url: { type: "string", description: "The license's text." },
          commercial_use: {
            type: "boolean",
            description:
              "True only where the source's terms and every one of its stations, inactive ones too, allow commercial use; read each station's own `commercial_use`.",
          },
          redistribution: {
            type: "boolean",
            description: "Whether the terms let anyone republish the data.",
          },
        },
      },
      attribution: { type: "string", description: "The credit the source's data requires." },
      contact: {
        type: "object",
        description: "Where to report an error in the source's data: a mailbox, a form, or both.",
        additionalProperties: false,
        properties: {
          email: { type: nullable("string"), description: "The agency's published mailbox." },
          url: { type: nullable("string"), description: "The agency's contact page." },
        },
        anyOf: [
          { required: ["email"], properties: { email: { type: "string" } } },
          { required: ["url"], properties: { url: { type: "string" } } },
        ],
      },
      terms: {
        type: nullable("string"),
        description:
          "Anything a user of the data should know about the source's conditions of use. Stillwell changes every source's data the same way: levels in meters, times in UTC, values the source marks missing left out, and a quality flag on each value. Each source's quality codes map to the flag as its README says. The source's README and errata describe any other change.",
      },
      prominent_notice: {
        type: "boolean",
        description: "When true, display the full source terms alongside the observations.",
      },
      finalizes: {
        type: "boolean",
        description:
          "Whether values the source publishes as preliminary become final later. Where false, `preliminary` values stay so.",
      },
      settles_after_months: {
        type: nullable("integer"),
        description:
          "For a source that never finalizes: how many months after a calendar year ends its values are read as final. `settles_basis` says what the figure rests on, and the source's README gives the reason. Null for a source that finalizes, and where none is set.",
      },
      settles_basis: {
        type: nullable("string"),
        enum: ["stated", "measured", "decided", null],
        description:
          "What `settles_after_months` rests on: `stated` where it follows from what the source says of its data, `measured` where it comes from the store's record of the source's revisions, and `decided` where the source says nothing that sets it and the figure is chosen for it. A decided figure doesn't mean the source won't revise a year after it. Null where `settles_after_months` is.",
      },
      stations: { type: "integer", description: "How many active stations the source has." },
      backfill: {
        type: nullable("object"),
        description:
          "How much of the source's history the store has, from `stations.parquet`'s `missing_years`; null where that isn't known.",
        additionalProperties: false,
        required: ["since", "complete", "incomplete"],
        properties: {
          since: {
            type: nullable("integer"),
            description:
              "The first UTC year any of the source's stations has a file of levels for; null before it has one.",
          },
          complete: {
            type: "integer",
            description:
              "How many stations with levels, active or not, have nothing in `missing_years`: from `since` on, as far as each is judged, the store has every year, the source answered that it has none, or the source can't have it.",
          },
          incomplete: {
            type: "integer",
            description:
              "How many stations with levels have a year in `missing_years`. A station a run is writing, whose `missing_years` is null, is in neither count.",
          },
        },
      },
    },
  },
};

export const ERRATA_SCHEMA: JsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://stillwell.openwaters.io/errata.schema.json",
  title: "errata.json",
  description: "Errors found in what sources publish, and what the store does about them.",
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: [
      "id",
      "source",
      "stations",
      "since",
      "until",
      "error",
      "handling",
      "response",
      "evidence",
      "reported",
      "report",
      "url",
    ],
    properties: {
      id: {
        type: "string",
        description: "The erratum's ID, `<source>-<what>`, such as `uhslc-hong-kong-hour-early`.",
      },
      source: { type: "string", description: "The source that publishes the error." },
      stations: {
        type: nullable("array"),
        items: { type: "string" },
        description:
          "The station IDs known to be affected, including other sources' copies of the record that carry the same error; null for every station of the source. It can be partial or empty, and `error` says so.",
      },
      since: {
        type: nullable("string"),
        format: "date",
        description:
          "The first UTC day of values the error is in; null for an open start or none. Where only part of the first or last day is wrong, `response` gives the time.",
      },
      until: {
        type: nullable("string"),
        format: "date",
        description:
          "The UTC day after the last day of values the error is in; null for an open end or none.",
      },
      days: {
        type: nullable("array"),
        items: { type: "array", items: { type: "string", format: "date" } },
        description:
          "For an error that comes and goes, the runs of UTC days it's in, each the first day and the day after the last: `since` and `until` are the ends of the first and last run, and values between runs aren't affected. Null for any other erratum.",
      },
      error: { type: "string", description: "What the source publishes wrong." },
      handling: {
        type: "string",
        enum: ["corrected", "flagged", "dropped", "refused", "avoided", "kept"],
        description: "What the store does about it.",
      },
      response: {
        type: "string",
        description: "What the store does about it, in a sentence or two.",
      },
      evidence: {
        type: nullable("string"),
        description: "How the error was found and how sure it is, in Markdown.",
      },
      reported: {
        type: nullable("string"),
        format: "date",
        description: "The day the error was first reported to the agency; null until then.",
      },
      report: {
        type: nullable("string"),
        description: "Where the report went and what the agency answered.",
      },
      url: {
        type: "string",
        description: "The file in the Stillwell repository that holds the entry.",
      },
    },
  },
};

/** The JSON files the store publishes, by path, with their schemas. */
export const JSON_FILES: Record<string, JsonSchema> = {
  "sources.json": SOURCES_SCHEMA,
  "errata.json": ERRATA_SCHEMA,
};

/**
 * What in `value` breaks `schema`, by JSON path; none when it fits. Checks
 * only the keywords `JsonSchema` has, which are all these schemas use.
 */
export function jsonProblems(schema: JsonSchema, value: unknown, at = "$"): string[] {
  const kind =
    value === null
      ? "null"
      : Array.isArray(value)
        ? "array"
        : Number.isInteger(value)
          ? "integer"
          : typeof value;
  const types = schema.type === undefined ? [] : [schema.type].flat();
  if (types.length && !types.some((t) => t === kind || (t === "number" && kind === "integer")))
    return [`${at}: ${kind}, not ${types.join(" or ")}`];
  const problems: string[] = [];
  if (schema.anyOf && schema.anyOf.every((s) => jsonProblems(s, value, at).length))
    problems.push(`${at}: fits none of its ${schema.anyOf.length} forms`);
  if (schema.enum && !schema.enum.includes(value))
    problems.push(
      `${at}: ${JSON.stringify(value)} isn't one of ${schema.enum.map(String).join(", ")}`,
    );
  if (
    schema.format === "date" &&
    typeof value === "string" &&
    !(
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      new Date(Date.parse(`${value}T00:00:00Z`) || 0).toISOString().startsWith(value)
    )
  )
    problems.push(`${at}: ${value} isn't a date`);
  if (kind === "array" && schema.items)
    (value as unknown[]).forEach((v, i) =>
      problems.push(...jsonProblems(schema.items!, v, `${at}[${i}]`)),
    );
  if (kind === "object") {
    const object = value as Record<string, unknown>;
    for (const key of schema.required ?? [])
      if (!(key in object)) problems.push(`${at}: no ${key}`);
    for (const [key, v] of Object.entries(object)) {
      const property = schema.properties?.[key];
      if (property) problems.push(...jsonProblems(property, v, `${at}.${key}`));
      else if (schema.additionalProperties === false) problems.push(`${at}: unexpected ${key}`);
    }
  }
  return problems;
}

/** A Frictionless Table Schema field type for a DuckDB type. */
function fieldType(type: string): string {
  if (type.endsWith("[]")) return "array";
  if (/^(MAP|STRUCT)\(/.test(type)) return "object";
  if (type === "TIMESTAMPTZ") return "datetime";
  if (type === "DATE") return "date";
  if (type === "BOOLEAN") return "boolean";
  if (/^(FLOAT|DOUBLE)$/.test(type)) return "number";
  if (/INT$/.test(type) || type === "INTEGER") return "integer";
  return "string";
}

function field(c: Column): object {
  return {
    name: c.name,
    type: fieldType(c.type),
    description: c.description,
    duckdbType: c.type,
    ...(c.nullable || c.optional ? {} : { constraints: { required: true } }),
    ...(c.optional ? { optional: true } : {}),
    ...(c.fields ? { fields: c.fields.map(field) } : {}),
  };
}

/**
 * `datapackage.json`: a Frictionless Data Package (v2) with a resource per
 * file. A file with a `<placeholder>` in its path has its `example` as `path`
 * and its pattern as `pattern`. Beside the Table Schema properties, each field
 * has `duckdbType`, the type written, and `optional` where a file can lack it,
 * and a list of structs has its `fields`. A JSON file has its JSON Schema's
 * path as `jsonSchema`, since a resource's `schema` is a Table Schema.
 */
export function dataPackage(): object {
  return {
    $schema: "https://datapackage.org/profiles/2.0/datapackage.json",
    name: "stillwell",
    title: "Stillwell",
    description:
      "Observed and predicted water levels from tide and river gauges, from each source's own service.",
    homepage: "https://github.com/openwatersio/stillwell",
    resources: [
      ...Object.entries(FILES).map(([name, f]) => ({
        name,
        title: f.title,
        description: f.description,
        path: f.example,
        ...(f.path === f.example ? {} : { pattern: f.path }),
        format: "parquet",
        mediatype: "application/vnd.apache.parquet",
        type: "table",
        sort: f.sort,
        schema: {
          $schema: "https://datapackage.org/profiles/2.0/tableschema.json",
          fields: f.columns.map(field),
        },
      })),
      ...Object.entries(JSON_FILES).map(([path, schema]) => ({
        name: path.replace(/\.json$/, ""),
        title: schema.title,
        description: schema.description,
        path,
        format: "json",
        mediatype: "application/json",
        jsonSchema: path.replace(/\.json$/, ".schema.json"),
      })),
    ],
  };
}
