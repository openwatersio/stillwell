# Scottish Environment Protection Agency (`sepa`)

Tidal levels every 15 minutes at SEPA's own tide gauges around Scotland, from its [time series API](https://timeseriesdoc.sepa.org.uk/). They aren't the UK National Tide Gauge Network's gauges, which the Environment Agency and BODC publish.

## Data included

- **Stations:** each gauge is `sepa/<station_no>`, with SEPA's station number (`sepa/490749` is Oban). Every station with a 15-minute series of SEPA's tidal level parameter is listed. A gauge whose levels stopped more than 365 days ago is inactive, as Gourock is. Renfrew, on the Clyde, and Newport, on the Firth of Tay, are `estuary` gauges, and the rest `coastal`.
- **Levels:** SEPA's `15m.Cmd` series, instantaneous readings on each quarter hour. SEPA's hourly, daily and monthly values, and its high and low waters, are derived from it and aren't read.

## Processing and revisions

- **Times:** UTC. SEPA says all its hydrometric data are [stamped in GMT](https://timeseriesdoc.sepa.org.uk/api-documentation/before-you-start/). The `clock-check` of each gauge against BODC-derived constants for the nearest National Tide Gauge Network gauge finds the same lag in winter and in summer, within 10 minutes, so none runs on British Summer Time. No other originator records any of these gauges, so a clock wrong by a few minutes all year can't be told from the time the tide takes between the two gauges. Musselburgh and Kingston, which dry at low water, fit too loosely to check as closely.
- **Datum:** `GZ`, each gauge's own zero, which differs from gauge to gauge. Where SEPA gives the zero's height above Ordnance Datum, `datums` has `AOD`. A height of 0, or one with no unit, can also be a field nobody filled in, so it's taken only at the gauges where that height was found to agree with the levels, and a new or changed one gives no offset. With their heights applied, gauges that don't dry have a mean level in 2026 within 0.2 m of the Environment Agency's nearest gauge. Kingston dries, so its high waters are compared, 0.07 m below Aberdeen's and 0.08 m above Wick's. The heights SEPA published in December 2026 were reviewed by hand, and those 0.3 m or more from the gauges around them left out: Arbroath's (0.50 m) and Tarbert's (0.32 m). Nothing repeats that review, so a nonzero height SEPA changes later, with its unit, is taken as given. Eriskay's was kept under that line, at 0.20 m below Tobermory, 91 km away, and 0.14 m below Ullapool, 158 km away. That doesn't settle a tenth or two of a meter, least of all at Eriskay and Berneray, whose nearest gauges for it are about 100 km off. Buckie, Clachnaharry and Corpach have no `AOD` (question `sepa-gauge-datum-zero`), nor do Arbroath and Tarbert (erratum `sepa-gauge-datum-heights`), nor Rothesay before its zero moved (erratum `sepa-rothesay-zero`). SEPA doesn't say which Ordnance Datum its island gauges use (question `sepa-island-ordnance-datum`).
- **Flags:** [SEPA's codes](https://timeseriesdoc.sepa.org.uk/api-documentation/before-you-start/how-data-validity-may-change/): 50, good, is `good`. 100, estimated, is `interpolated`. 140, provisional, 200, unchecked and brought from an earlier database, and 254, unchecked, are `preliminary`. 150, suspect, is `suspect`, and so is any other code.
- **Revisions:** SEPA says it checks each month by hand and then replaces its values and codes. Its codes show that some months were never checked. Ten gauges have levels of 1997 to 2014 still coded 200, so `source_qc_start` is inferred as 2015 at those ten, and their earlier preliminary values are final as they stand. Other gauges give none. Months coded 254 remain from old years too, such as Gourock's of 2014 to 2020 and Eyemouth's of 2016 to 2018, and stay preliminary. SEPA can rewrite older values at any time, and a year it rewrites after it has been checked isn't read again.

## Known limitations

- **Drying gauges:** Musselburgh and Kingston are dry for part of each tide and hold a flat level, which Stillwell's QC flags `suspect` at length. Newport and Arbroath lose the lowest waters of some spring tides.
- **Older levels:** many gauges sit tenths of a meter off, or lose the tide, for weeks at a time before about 2015, often coded good. The errata cover the runs of a week or more that stand about 0.4 m or further from the gauges around them. Shorter and smaller faults remain, such as Rothesay's fall to 0.00 m for two hours on 16 January 1999.

## Running ingest

- **Series:** the station list takes, for each station with the `TL` parameter, its series with the short name `15m.Cmd`. It fails on a gauge with two, on one that isn't in meters every 15 minutes, and on an incomplete row. A series' ID is the service's own and says nothing of the gauge's zero, so levels are asked for by station and short name, and only a new date for the zero opens a datum epoch.
- **Access:** no key is needed. SEPA gives a caller with no key 5,000 credits a day, shared with others at the same address, and [a caller that identifies itself in `Referer`](https://timeseriesdoc.sepa.org.uk/api-documentation/register-for-an-api-access-key/) a daily allowance by that value, of a size it doesn't state. It counts a URL by its host alone, so an address on `github.com` shares its credits with every other caller that sends one. The adapter sends `https://stillwell.openwaters.io/`, and every run shares its allowance, on a workstation too. A refusal that names credits stops the run.
- **Credits:** one for each 1,000 values a request spans, whether SEPA holds them or not, and at least one a request. A gauge's year costs 36, and the poller's request for every gauge's last 12 hours 2. Monthly's refetch of each gauge from its earliest preliminary value costs at most about 3,100.
- **Replies:** requests ask SEPA to [fill the whole span](https://timeseriesdoc.sepa.org.uk/api-documentation/api-function-reference/optioned-return-fields/) (`gapdetection=fillrange`), so a reply gives every quarter hour of the span, with no value where SEPA holds none. One that lacks, repeats or misdates a quarter hour fails, and so a short reply can't pass for a gap. A gauge's request also asks for its `HDay.Mean`, stamped with the start of its day at 09:00, and fails when a day with a mean has no level. The means aren't stored. A request for more than SEPA's limit of values is refused, not cut short, and a gauge's year is about a tenth of the limit. The poller asks for every gauge by path, since an ID SEPA no longer has fails the whole request.

### Backfill

The whole record costs about 15,500 credits by the end of 2026 and 800 more each year, so it takes a day for each of these, with a `stations` first:

```bash
node scripts/ingest.ts stations sepa
node scripts/ingest.ts backfill sepa all 2023 $(($(date -u +%Y) + 1)) --with-inactive
node scripts/ingest.ts backfill sepa all 2018 2023 --with-inactive --skip-written
node scripts/ingest.ts backfill sepa all 2010 2018 --with-inactive --skip-written
node scripts/ingest.ts backfill sepa all 1991 2010 --with-inactive --skip-written
```

A station-year takes a few seconds, so each run takes a few minutes. Follow the last with `compact sepa --rebuild-bounds` and `publish`.

### Scheduled runs

The poller reads every gauge's last 12 hours in one request an hour. Monthly refreshes the list, then reads each gauge again from its earliest preliminary value, up to three years back.
