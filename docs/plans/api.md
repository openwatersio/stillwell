# Water levels API

The API this repo will serve at `https://api.openwaters.io/water-levels`, and the bulk files behind it. Parameter names, defaults and response fields follow the [tides API](https://github.com/openwatersio/slackwater/blob/main/packages/api/src/openapi.ts) wherever the two overlap, so a client of one already knows the other. This is the design to build against; [plan.md](plan.md) says when each part lands (realtime levels in phase 9, the rest in phase 10, bulk in phase 12). Two endpoints are built so far, both by [workers/api](../../workers/api/README.md): `levels`, from D1 for the last 8 days and from the year files on R2 for older ranges, and the station list, with the filters its section names.

## Conventions

- **Stations** are addressed as `/stations/{source}/{id}`, as in the tides API: `/stations/coops/9447130`, `/stations/rws/hoekvanholland`, `/stations/pegelonline/5990020`. A station is one source's series at one place; a gauge is the instrument, and `same_as` links stations that share one, such as a gauge whose observations come from one source and predictions from another. Some stations, such as BSH's predictions derived from a neighboring gauge, have no gauge of their own.
- **Times** are ISO 8601 in UTC with a `Z` suffix, in requests and responses.
- **Levels** are meters, rounded to the millimeter, positive up, or feet with `units=feet`.
- **Datums.** Every level is in one datum, named in the response as `datum`. The `datum` parameter accepts:
  - Omitted: the station's chart datum, as in the tides API (MLLW in the US, LAT in most of Europe), when the station has an offset to it. Otherwise the source's own reference, such as NAP or gauge zero (PNP).
  - A datum name the tides API accepts, such as `MSL`, `LAT` or `MLLW`, or `NAVD88`: converted with the station's offsets.
  - `station`: the source's own reference, unconverted. A source's datum keeps the source's name and isn't assumed to be the tides API's datum of the same name: RWS's offshore platforms report against RWS's own MSL, so `datum=MSL` there converts through the station's offsets like anywhere else, and is a 400 until one is known, while `datum=station` returns RWS's MSL as is.
  - A datum the station has no offset for is a 400 error, never a silent fallback.
  - `official=true`, with no `datum`: the chart datum as the station's agency publishes it, such as NOAA's MLLW on its tidal epoch, in place of the store's own. A station with none is a 400 error. The response's `official` says which it is in. Its `datum` is the chart datum's name either way, its `datums` are heights above the agency's, so the entry under that name is the store's own and not zero, and its `frame` is `source`.
- **Flags** on every value: `good`, `preliminary`, `suspect`, `bad`, `interpolated`. Real-time values are `preliminary` until the source verifies them. `bad` values are left out unless `includeBad=true`.
- **Licenses.** Until tokens exist, only stations whose terms allow commercial use (`commercial_use`) are served; the public store also holds stations that don't. The API's terms cover access to the service. The data is CC BY 4.0, as in the [README](../../README.md#license), except `commercial_use` false stations, which keep their contributor's terms. Each station carries its source's license, which still applies alongside CC BY, and every response that returns data lists the attribution lines its stations require. Displaying them is a condition of use.
- **Not for navigation.** Every data response includes `notice`. Observations are preliminary, and a gauge can fail without warning.
- **Source.** The code is AGPL-3.0, whose section 13 has a modified version offer its source to its network users. The API docs and a `/water-levels` root response, to be added to the endpoints below, link to its source, [openwatersio/stillwell](https://github.com/openwatersio/stillwell).
- **Requests** need a descriptive `User-Agent`. The open API allows 100 requests a minute and 10,000 a day per IP address, as the tides API does. Enforcing them is the api.openwaters.io gateway's job, for every API, so `workers/api` doesn't.
- **Parameters** are camelCase, as in the tides API (`maxResults`, `includeBad`). Responses use the tides API's field names where they overlap (`latitude`, `longitude`, `distance`, `datums`), and snake_case for fields of their own.
- **Errors** are JSON like the tides API's: `{"message": "…"}`, with `errors` listing each bad parameter on a 400. Status is 400 for bad parameters or a range too long, 404 for an unknown station, 451 for a station whose terms bar commercial use, as the tides API refuses a station whose source forbids redistribution, and 503 when the station list cannot be verified or levels cannot be read and no compatible copy is cached.
- **Versioning.** Fields are only ever added. A breaking change gets a new path.
- Values in the examples are illustrative.

## Endpoints

### `GET /water-levels/sources`

Each source with its operator, license, attribution line, terms URL, where to report an error in its data, how often it updates, and how many stations it has.

### `GET /water-levels/stations`

Lists stations, at most `maxResults` of them. Filters combine:

| Parameter                          | Meaning                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `query`                            | Full-text search on name, ID or place, as in the tides API                                          |
| `latitude`, `longitude`            | Stations nearest the point, nearest first, each with `distance` in kilometers                       |
| `maxDistance`                      | Search radius for `latitude` and `longitude`, in kilometers                                         |
| `maxResults`                       | How many stations to return, 1 to 100; default 10                                                   |
| `bbox=minLon,minLat,maxLon,maxLat` | Stations inside the box, longitude first as in GeoJSON. `minLon > maxLon` crosses the antimeridian  |
| `kind`                             | `coastal`, `estuary`, `lake`, `river`                                                               |
| `source`                           | A source ID, such as `coops`                                                                        |
| `tide_station=noaa/9447130`        | Every station of each gauge linked to a slackwater-database station, the gauge's `preferred` first. |
| `live=true`                        | Only stations polled in real time. `live=false`, the default, lists the rest too                    |
| `status`                           | `active` (default) or `all`                                                                         |

```json
{
  "stations": [
    {
      "id": "coops/9447130",
      "source": "coops",
      "name": "Seattle",
      "latitude": 47.6026,
      "longitude": -122.3393,
      "country_code": "US",
      "kind": "coastal",
      "status": "active",
      "live": true,
      "interval_s": 360,
      "first": "1898-01-01T00:00:00Z",
      "last": "2026-11-03T15:42:00Z",
      "tide_station": "noaa/9447130",
      "distance": 1.2
    }
  ],
  "attribution": ["NOAA National Ocean Service"],
  "notice": "Preliminary observations. Not for navigation."
}
```

`attribution` lists the credit of each station in `stations`, each line once, in the order the stations come. No station matching is a 200 with an empty list.

The list holds only the stations `levels` answers for and that hold values: those whose terms allow commercial use, that have observed levels among their products, and whose `first` isn't null. A client that asks which gauge belongs to a tide station asks for its levels next, and a station `levels` then refused with a 451 or 404, or answered with no values, would be no answer. So a station with predictions only, one whose terms bar commercial use, and one the store holds nothing of yet aren't listed, though the store's `stations.parquet` holds them.

Stations whose `preferred` is their own `id` come first, then those with `live` true, then by `id`.

`tide_station` lists gauges, not only the stations that name the record asked for. A station with no slackwater-database record of its own carries its gauge's, but the stations of one gauge can name different records, so a gauge's `preferred` station may name another. So the list takes every station whose `tide_station` is the ID asked for, and for each one its gauge: the station, its `preferred` and its `same_as`. It lists those of them that pass the rule above and the other filters, each once, each with its own `tide_station`, which can differ from the one asked for. Each gauge's `preferred` station comes first, then those with `live` true, then by `id`. The other filters apply to every station of the gauge, so the default `status=active` leaves out a `preferred` station that is inactive, and the first station is then another of the gauge's; `status=all` lists the inactive one first. A subordinate slackwater-database station lists only the gauges linked to it directly: resolving it to its reference gauge isn't built.

Of the parameters, `tide_station`, `source`, `kind`, `live`, `status` and `maxResults` are served. The rest of the table isn't, and neither is `distance` in a station. A request is a 400 that lists each bad parameter, never a list that leaves a filter out, for:

- `query`, `latitude`, `longitude`, `maxDistance` or `bbox`, until they're served;
- a parameter the table doesn't name, such as a misspelled `tideStation`;
- a parameter given twice;
- a `kind` or `status` the table doesn't list, a `live` that isn't `true` or `false`, or a `maxResults` that isn't a whole number from 1 to 100;
- a `tide_station` that isn't a source and an ID with a slash between, a `source` that isn't lowercase letters, digits and `-` from a letter, or either over 100 characters.

One of the parameters above with an empty value is taken as not given, unless it is given twice, which is a 400 even when empty. A parameter the list doesn't know is a 400 whatever its value.

A list is cached for 5 minutes. No last good copy of a response is kept, since it could name a station withheld since: when the station list can't be read at all the response is a 503. A Worker that has read the list goes on answering from its own copy while new reads fail, for up to 30 minutes, as `levels` does.

### `GET /water-levels/stations/{source}/{id}`

One station in full: the fields above plus

```json
{
  "datum": "MLLW",
  "datums": { "MSL": 1.983, "LAT": -0.912, "NAVD88": 0.692 },
  "datums_source": {
    "MSL": "fit",
    "LAT": "fit",
    "NAVD88": "source"
  },
  "chart_datum": "MLLW",
  "datums_attribution": [],
  "frame": "gauge",
  "license": {
    "type": "public-domain",
    "commercial_use": true,
    "url": "https://www.tidesandcurrents.noaa.gov/disclaimers.html"
  },
  "attribution": "NOAA National Ocean Service",
  "same_as": [],
  "preferred": "coops/9447130",
  "errata": [],
  "source_url": "https://tidesandcurrents.noaa.gov/stationhome.html?id=9447130",
  "min_interval_s": 360
}
```

`datum` is the datum the response is in, the station's chart datum unless `datum` asks for another. The store keeps each series in its source's own datum instead (station datum, STND, for CO-OPS; gage datum, GAGE, for USGS gage height), and the API will convert where the station has offsets; a USGS gage with no surveyed altitude has none, so its levels stay in gage datum. `datums` gives each other datum's height above `datum`, in meters, as the tides API's `datums` does: the opposite of the store's offsets, which are the meters to add to a level to refer it to each datum. `frame` is `gauge` when the station has constants fitted to its levels as they are now and its chart datum is the zero of those levels or a datum of its fit, so observed levels and predictions from its constants, both in chart datum, describe the same years. It's `source` when the chart datum's offset is the source's own or carried from another series of the gauge, or the station has no constants, and `unknown` when there's no chart datum. `stations.parquet` carries `frame`, `chart_datum` and `official_chart_datum_offset_m` ([stations reference](https://stillwell.openwaters.io/docs/reference/stations/)).

`same_as` lists the other stations for the same gauge, and `preferred` names the one to use for its observed levels, as in `stations.parquet` ([Stations guide](https://stillwell.openwaters.io/docs/guides/stations/#the-preferred-station)). Among the gauge's stations with observed levels in the store, `preferred` names one whose terms allow commercial use where there is one.

`errata` names the errors found in what the source publishes for the station, each an entry in the source's [`errata.ts`](https://github.com/openwatersio/stillwell/tree/main/src/sources), such as a clock the store corrects or a span it flags.

### `GET /water-levels/stations/{source}/{id}/levels`

Observed levels, from the last minutes back through the archive, for apps, station pages and analysis. The last 8 days come from the poller's D1 database and older ones from the year files ([workers/api](../../workers/api/README.md)). Stations with `live` true are polled at their source's interval, so their newest values are minutes old.

| Parameter      | Default               | Meaning                                                                                                                                                                                         |
| -------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`, `end` | The 7 days before now | ISO 8601, as in the tides API. At most 366 days per request at a step, and 31 days at `raw`. A range that would read more than 1.1 million stored values, or return more than 270,000, is a 400 |
| `step`         | `6m`                  | `6m`, `15m`, `1h`, `1d`, or `raw` for the source's own interval. Each step takes the sample nearest its time, not a mean                                                                        |
| `datum`        | Chart datum           | As above                                                                                                                                                                                        |
| `units`        | `meters`              | `meters` or `feet`                                                                                                                                                                              |
| `include`      | none                  | Comma-separated: `predicted` (Slackwater's prediction from the linked slackwater-database station), `residual` (observed minus predicted), `received` (when each value arrived)                 |
| `includeBad`   | `false`               | `true` to include values flagged `bad`                                                                                                                                                          |

```json
{
  "station": { "id": "coops/9447130", "name": "Seattle", "tide_station": "noaa/9447130" },
  "datum": "MLLW",
  "datums": { "MSL": 1.983, "MLLW": 0 },
  "official": false,
  "frame": "gauge",
  "status": "reporting",
  "as_of": "2026-11-03T15:42:00Z",
  "updated": "2026-11-03T15:44:10Z",
  "levels": [
    { "time": "2026-10-27T15:48:00Z", "level": 2.871, "flag": "preliminary" },
    { "time": "2026-11-03T15:42:00Z", "level": 2.905, "flag": "preliminary" }
  ],
  "attribution": ["NOAA National Ocean Service"],
  "notice": "Preliminary observations. Not for navigation."
}
```

Each row is `{time, level, flag}`, plus `predicted`, `residual` and `received` when asked for. At a step, each row is the value nearest a step time in the range, within half a step, with the value's own time, which can lie up to half a step outside the range, so a station reporting less often than the step lists each value once. `predicted` and `residual` aren't served yet, and asking for them is a 400. When `include` asks for predictions, the response names the slackwater-database version it used (`"database": "2026.11.01"`). `predicted` and `residual` come from the linked slackwater-database station, which has a license of its own: until tokens exist they are served only where that station's terms allow commercial use, as well as the series', and otherwise left out, with the response saying why.

`status` is `reporting`; `stale` when the newest value is older than three of the station's intervals and at least two hours, since many sources send values in hourly batches, or when the levels couldn't be read and the [last good copy](../../workers/api/README.md) still matches the station's metadata and conversion rules; or `offline` when the station has sent nothing for a day. `as_of` is the newest value's time and `updated` is when the poller last finished asking the source for the station. A range that ends within the last 7 days, which late values and QC can still change, carries `Cache-Control: public, max-age=<min_interval_s>`, at most 300, or the time left on the copy a cache answers with, and one that ended before that is cached for a day.

Slackwater asks for the last 96 hours (`start` 96 hours back) and computes the residual against its own bundled prediction, so the number matches the curve the user sees.

### `GET /water-levels/stations/{source}/{id}/extremes`

High and low waters over `start` to `end`, in `datum` and `units`, with the same defaults as `levels`.

- `kind=observed` (default): turning points taken from the observed series, one high and one low per tidal cycle.
- `kind=published`: the source's own extremes where it publishes them (RWS measured and astronomical, BSH predictions), with `transit` and `event` for BSH.

Each row is `{time, level, high, low, label}` like the tides API's extremes: `high` or `low` is true, and `label` is "High" or "Low".

### `GET /water-levels/at`

The best estimate of the water level at a point and time, for places without a gauge. Needs `latitude`, `longitude` and `time`; takes `datum` and `units` as above.

```json
{
  "time": "2025-07-14T18:00:00Z",
  "level": 1.42,
  "datum": "MLLW",
  "uncertainty_m": 0.12,
  "method": "prediction+residual",
  "components": {
    "predicted": { "level": 1.31, "tide_station": "noaa/9446484", "distance": 3.4 },
    "residual": { "level": 0.11, "stations": ["coops/9446484"], "distance": 3.4 }
  },
  "attribution": ["NOAA National Ocean Service"],
  "notice": "Estimate. Not for navigation."
}
```

`method` is one of:

1. `observed`: a gauge within 1 km with data at that time.
2. `prediction+residual`: the nearest slackwater-database prediction, plus the residual from gauges within about 100 km (fast) or a few hundred km (slow), as crowd-depth uses today.
3. `prediction+surge`: the prediction plus modeled surge (STOFS-2D or GTSM).
4. `model`: modeled total water level only.

`uncertainty_m` comes from validating each method against held-out gauges, not from the components' own spread.

## Bulk data

The API serves what the store holds, and the store's files stay readable without an account, as [Getting started](https://stillwell.openwaters.io/docs/getting-started/) describes. Phase 12 adds quarterly snapshots, with a DOI:

```
bulk/<YYYY-Qn>/<source>.parquet
```

## Not in the API

- Stations with `commercial_use` false, such as JODC's and UNAM's, until tokens and plans exist; then non-commercial users get them. They're in the public store.
- Data whose source bars republishing, such as IOC's sea level monitoring facility and the restricted GESLA contributors. It goes to the private store for research and for fitting slackwater-database constants where the operator agrees.
- CHS data in any form. Its license bars third-party transfer and commercial derivatives; Slackwater fetches it on the device.
- Data from vessels. See [plan.md](plan.md#out-of-scope).
