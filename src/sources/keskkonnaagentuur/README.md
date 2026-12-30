# Estonian Environment Agency (`keskkonnaagentuur`)

Hourly mean sea levels at the coastal stations of the Estonian Environment Agency (Keskkonnaagentuur), which runs Estonia's weather and water monitoring. The store reads them from the agency's [open hydrological data service](https://keskkonnaandmed.envir.ee/f_hydroseire), a public JSON API its [data services page](https://keskkonnaportaal.ee/et/avaandmed/keskkonna-ja-ilma-valdkonna-andmeteenused) documents.

## Data included

- **Stations:** the stations whose full name in the service says they're coastal (`rannikujaam` or `rannikumere veetasemejaam`). Each is `keskkonnaagentuur/<code>`, the agency's five-digit station code, such as `keskkonnaagentuur/26045` for Kunda, with the service's name and position. Narva-Jõesuu and Pärnu are in river mouths, and the agency counts them among its coastal stations.
- **Levels:** the mean of each hour, `WL avg` in the service, from 2012. Ruhnu, Häädemeeste and Mõntu start late that year, and Paldiski in December 2016. Mõntu was closed from 2015 to 2018. The service also has each hour's lowest and highest level (`WL min`, `WL max`), which the store doesn't read, and the levels of rivers and lakes.

## Processing and revisions

- **Units:** centimeters above the gauge zero, which the agency's [description of the dataset](https://keskkonnaportaal.ee/et/avaandmed/hudroloogilise-seire-andmestik/hudroloogilise-seire-andmestiku-kirjeldus) puts at −500 cm in EH2000 at every coastal station. The store takes 500 off and rounds to the millimeter.
- **Datum:** `EH2000`, Estonia's height system and its realization of the European EVRS, tied to the Amsterdam zero. Estonia used the Baltic system (BK77, the Kronstadt zero) until 2018, and the agency's older publications give levels in it. The service's values are on one zero throughout, with no step at the change against Tallinn University of Technology's, the Finnish Meteorological Institute's and SMHI's gauges, so no station has a datum epoch.
- **Times:** the service gives each hour in UTC and in local time, and the two agree at every value through every change of summer time. The time is the start of the hour averaged, which the agency doesn't say, so each mean is stored half an hour later, at the middle of its hour (erratum `keskkonnaagentuur-hours-stamped-at-start`).
- **Flags:** the service has none. A value is `preliminary` until the agency replaces its year with checked data. After that it's `good`, or `interpolated` inside a long straight line that fills a gap (erratum `keskkonnaagentuur-straight-lines`). Levels copied from another station, stuck, stepped or spiking are flagged `suspect`, each by an erratum.
- **When values count as final:** the agency replaces a calendar year's telemetry with checked data, after the first quarter of the next year by its own account, at the same address and with nothing to say so. The two can be told apart by their digits: about nine in ten telemetry values have a hundredth of a centimeter, and in every checked year some stations have none that do. By that test the change falls exactly at a UTC new year. `checked` in `index.ts` holds the last year replaced, and the weekly canary fails once any station's next year is. After it's moved on, the monthly refetch reads that year again as `good`. It goes on reading the newest checked year at every station, since the agency may replace some stations' later than others'. Until it does, those stations' telemetry is `good` too.
- **Freshness:** the service is updated once a day with the values up to the end of the local day before, so no station is polled hourly.
- **Independent checks:** the Baltic has almost no tide, so `clock-check` has nothing to work with. Hourly levels were compared at shifted times with Tallinn University of Technology's gauge at Virtsu instead, 190 m from the agency's. The comparison tells an hour's start, middle and end apart, and can't show an error of a few minutes. That gauge, the university's others and the Finnish and Swedish ones are also the reference for the datum and the errata. Copernicus's records of the agency's gauges come from the agency too, so they aren't independent.

## Known limitations

- **Wandering zeroes:** a station's monthly level can sit about 0.1 m from its neighbors' for months, most of all at Ruhnu from 2016 to 2024, and also at Dirhami, Heltermaa, Roomassaare and Mõntu. Nothing shows whether the gauge or its zero moved, so the values are kept unflagged. They suit storms and daily changes better than trends in mean sea level.
- **Filled gaps:** the agency fills gaps in checked years without marking them. The errata cover the straight lines and copied stretches of about a day or longer that the comparison found. Shorter ones aren't flagged, nor are fills between Paldiski and Dirhami, whose levels are naturally close, or from a source the store doesn't have.
- **Copernicus's relay:** its levels differ from the service's by a constant of 2 to 7 cm for months at some stations. The agency hasn't said which is right.
- **Older levels:** the agency has observations from before 2012, which the service doesn't serve.

## Running ingest

- **Limits:** a query returns at most 20,000 rows, and a longer answer is cut and still sent as a success. The adapter asks for one station and one year at a time, has the service count the rows that match, and fails where the range it says it sent is short of that count. That shows the answer wasn't cut. It can't show that the agency's table is whole. The agency states no rate limit, and requests start at least a second apart. A station's year takes about 11 seconds, 4 or 5 of them for the count.
- **Filters:** the service answers in seconds where the query names station codes. A filter on the station's name over a span of days times out after a minute, so the station list asks for the known codes, and the canary looks for coastal stations it doesn't have. Its search takes nearly half that minute, and counting would double it, so it isn't counted.
- **Empty answers:** where a station has no values in the time asked for, the adapter asks whether any coastal station has one, and fails if none does. It doesn't ask about a span that starts in the last five days, which can be empty because the service is late. An outage then reads as no values, and the next refetch fills it.

### Backfill

```bash
node scripts/ingest.ts backfill keskkonnaagentuur all 2012 2028 --with-inactive
```

That is one request for each station and year, and a second one where the year is empty: about a quarter of an hour.

### Scheduled runs

Monthly refreshes the list, fetches every station's last two months and this one, those silent for over 60 days (`inactive`) included, reads the newest checked year again, and reads each station again from its earliest preliminary value.
