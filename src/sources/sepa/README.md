# Scottish Environment Protection Agency (`sepa`)

Tidal levels every 15 minutes at SEPA's own tide gauges around Scotland, from its [time series API](https://timeseriesdoc.sepa.org.uk/). They aren't the UK National Tide Gauge Network's gauges, which the Environment Agency and BODC publish.

## Data included

- **Stations:** each gauge is `sepa/<station_no>`, with SEPA's station number (`sepa/490749` is Oban). Every station with SEPA's tidal level parameter is listed. A gauge whose levels stopped more than a year ago is inactive, as Gourock is.
- **Levels:** SEPA's `15m.Cmd` series, instantaneous readings on each quarter hour. SEPA's hourly, daily and monthly values, and its high and low waters, are derived from it and aren't read.

## Processing and revisions

- **Times:** UTC. SEPA says all its hydrometric data are [stamped in GMT](https://timeseriesdoc.sepa.org.uk/api-documentation/before-you-start/). The `clock-check` of each gauge against BODC-derived constants for the nearest National Tide Gauge Network gauge finds the same lag in winter and in summer, within 10 minutes, so none runs on British Summer Time. No other originator records any of these gauges, so a clock wrong by a few minutes all year can't be told from the time the tide takes between the two gauges. Musselburgh and Kingston, which dry at low water, fit too loosely to check as closely.
- **Datum:** `GZ`, each gauge's own zero, which differs from gauge to gauge. Where SEPA gives the zero's height above Ordnance Datum, `datums` has `AOD`. A height of 0 is taken only where SEPA gives its unit and the gauge's levels agree with it, since it can also be a field nobody filled in. With their heights applied, gauges that don't dry have a mean level within 0.2 m of the Environment Agency's nearest gauge, and Kingston, which dries, has the high waters of Buckie, 9 km away. That doesn't settle a tenth or two of a meter, least of all at Eriskay and Berneray, whose nearest gauges for it are about 100 km off. Buckie, Clachnaharry and Corpach have no `AOD` (question `sepa-gauge-datum-zero`), nor do Arbroath and Tarbert (erratum `sepa-gauge-datum-heights`), nor Rothesay before its zero moved (erratum `sepa-rothesay-zero`). SEPA doesn't say which Ordnance Datum its island gauges use (question `sepa-island-ordnance-datum`).
- **Flags:** [SEPA's codes](https://timeseriesdoc.sepa.org.uk/api-documentation/before-you-start/how-data-validity-may-change/): 50, good, is `good`. 100, estimated, is `interpolated`. 140, provisional, 200, unchecked and brought from an earlier database, and 254, unchecked, are `preliminary`. 150, suspect, is `suspect`, and so is any other code.
- **Revisions:** SEPA checks each month by hand and then replaces its values and codes. It can rewrite older values at any time, and a year it rewrites after it has been checked isn't read again.

## Known limitations

- **Drying gauges:** Musselburgh and Kingston are dry for part of each tide and hold a flat level, which Stillwell's QC flags `suspect` at length. Newport and Arbroath lose the lowest waters of some spring tides.
- **Older levels:** many gauges sit tenths of a meter off, or lose the tide, for weeks at a time before about 2015, often coded good. The errata cover the runs of a week or more that stand about 0.4 m or further from the gauges around them. Shorter and smaller faults remain, such as Rothesay's fall to 0.00 m for two hours on 16 January 1999.

## Running ingest

- **Series:** the station list takes, for each station with the `TL` parameter, its series with the short name `15m.Cmd`, and keeps its `ts_id`. It fails on a gauge with two, or one that isn't in meters every 15 minutes. A gauge whose series changes ID opens a datum epoch (`seriesChanged`), and its levels are refused until the list is refreshed.
- **Access:** no key is needed. SEPA gives a caller with no key 5,000 credits a day, shared with others at the same address, and [a caller that identifies itself in `Referer`](https://timeseriesdoc.sepa.org.uk/api-documentation/register-for-an-api-access-key/) a daily allowance of its own, of a size it doesn't state. The adapter sends this repository's address. A refusal that names credits stops the run.
- **Credits:** one for each 1,000 values a request spans, whether SEPA holds them or not, and at least one a request. A gauge's year costs 36, and the poller's request for every gauge's last 12 hours 2. Monthly's refetch of each gauge from its earliest preliminary value costs at most about 3,100.
- **Replies:** each says how many rows it sent, and one with fewer fails. That count isn't of the rows SEPA holds, so a gauge's request also asks for its `HDay.Mean`, and fails when a day with a mean has no level. The means aren't stored. A request for more than SEPA's limit of values is refused, not cut short, and a gauge's year is about a tenth of the limit. A gap has no rows. An ID SEPA no longer has fails the whole request, so the poller asks by path.

### Backfill

The whole record costs about 15,500 credits, so it takes a day for each of these, with a `stations` first:

```bash
node scripts/ingest.ts stations sepa
node scripts/ingest.ts backfill sepa all 2023 2027 --with-inactive
node scripts/ingest.ts backfill sepa all 2018 2023 --with-inactive --skip-written
node scripts/ingest.ts backfill sepa all 2010 2018 --with-inactive --skip-written
node scripts/ingest.ts backfill sepa all 1991 2010 --with-inactive --skip-written
```

A station-year takes a few seconds, so each run takes a few minutes. Follow the last with `compact sepa --rebuild-bounds` and `publish`.

### Scheduled runs

The poller reads every gauge's last 12 hours in one request an hour. Monthly refreshes the list, then reads each gauge again from its earliest preliminary value, up to three years back.
