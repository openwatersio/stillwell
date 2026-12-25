# Stillwell

Observed and predicted water levels from tide, river and lake gauges around the world. [Open Waters](https://openwaters.io) builds it for reducing crowdsourced soundings to chart datum, for showing in [Slackwater](https://slackwater.xyz) how far the water is from the prediction, and for anyone else who needs gauge data without writing an adapter for each agency.

Data from each agency is fetched, quality checked, and written with:

- **One schema.** Times are UTC and levels are meters. Quality flags run from 0, good, to 4, bad.
- **Datums.** Each station's levels stay in the datum the source measures them from, with offsets to the height systems the source publishes, to one set of tidal datums from the station's own harmonic fit, its source or a linked series of the gauge, and to the datum charts use there.
- **Licenses.** Every station carries its license, attribution and whether its terms allow commercial use.
- **Errata.** Errors, such as UHSLC's Hong Kong heights stamped an hour early, are listed in [`errata.json`](https://stillwell.openwaters.io/errata.json).
- **Cross references.** When two sources cover the same gauge, such as BSH's predictions and PEGELONLINE's observations at Cuxhaven, their stations link to each other.

## Sources

The public store aims to hold any source that publishes water level data and allows republishing. See [open issues for new sources](https://github.com/openwatersio/stillwell/issues?q=is%3Aissue+state%3Aopen+label%3Asource).

- [BODC](src/sources/bodc/README.md): quality-controlled 15-minute levels from the UK National Tide Gauge Network.
- [BOM](src/sources/bom/README.md): hourly sea levels at 31 gauges of the Bureau of Meteorology's National Tidal Centre in Australia and the Pacific, back to 1996, from its FTP archives.
- [BSH](src/sources/bsh/README.md): predicted high and low waters and tide curves at German gauges.
- [CCO](src/sources/cco/README.md): 10-minute levels at the Channel Coastal Observatory's tide gauges around England and Wales.
- [CDEC](src/sources/cdec/README.md): 15-minute river stage at tidal gauges in the Sacramento–San Joaquin Delta and San Francisco Bay.
- [CO-OPS](src/sources/coops/README.md): NOAA's observed levels and verified high and low waters, nearly all in the US and the Great Lakes.
- [Copernicus Marine](src/sources/cmems/README.md): sea level at about 790 tide gauges relayed from European national networks and SHOM's worldwide network, from the In Situ TAC's near-real-time product.
- [CRMS](src/sources/crms/README.md): hourly levels in Louisiana's coastal marshes and swamps.
- [DMI](src/sources/dmi/README.md): 10-minute sea level at DMI's and the Danish Coastal Authority's gauges in Denmark, back to 1889.
- [California DWR](src/sources/dwr/README.md): 15-minute stage at tidal gauges in the Sacramento–San Joaquin Delta.
- [Environment Agency](src/sources/ea/README.md): real-time 15-minute tidal levels around England and the UK network.
- [Estonian Environment Agency](src/sources/keskkonnaagentuur/README.md): hourly mean sea levels at Estonia's coastal stations, from 2012.
- [GESLA](src/sources/gesla/README.md): GESLA 4.1's static release of sea level records from more than 40 agencies.
- [IMGW-PIB](src/sources/imgw/README.md): 10-minute levels at Poland's gauges on the Baltic coast and the Szczecin and Vistula lagoons, from 2008.
- [ISPRA](src/sources/ispra/README.md): 10-minute levels from Italy's national tide gauge network, 2010 to 2023, from the open monthly files.
- [IWLS](src/sources/iwls/README.md): hourly levels from the Canadian Hydrographic Service's live water level service, for non-commercial research.
- [JMA](src/sources/jma/README.md): hourly tide levels at Japanese gauges.
- [JODC](src/sources/jodc/README.md): hourly tide levels back to 1910 at Japanese gauges of the Japan Coast Guard, GSI and port authorities.
- [Kartverket](src/sources/kartverket/README.md): 10-minute levels at Norway's and Svalbard's permanent tide gauges.
- [LINZ](src/sources/linz/README.md): 1-minute levels at 19 of Land Information New Zealand's tsunami gauges, and 5-minute and 1-minute levels at its two Antarctic gauges, from 2007.
- [Marine Institute](src/sources/marine-institute/README.md): 5-minute levels from the Irish National Tide Gauge Network.
- [MEDS](src/sources/meds/README.md): the Canadian Hydrographic Service's historical hourly levels at Canadian gauges, back to 1895, for non-commercial use.
- [PEGELONLINE](src/sources/pegelonline/README.md): observed levels at German federal gauges on the coast and the rivers.
- [Queensland Government](src/sources/qld/README.md): 10-minute levels at Maritime Safety Queensland's port gauges and the Coastal Data System's storm-tide sites, with MSQ's yearly archives.
- [REFMAR](src/sources/refmar/README.md): SHOM's and its partners' tide gauges in France and its overseas territories.
- [Rijkswaterstaat](src/sources/rws/README.md): observed levels, high and low waters and astronomical tide in the Netherlands and the Caribbean Netherlands.
- [SEPA](src/sources/sepa/README.md): 15-minute levels at the Scottish Environment Protection Agency's own tide gauges around Scotland.
- [SFWMD](src/sources/sfwmd/README.md): stage at tidal structures, estuaries and bays in South Florida.
- [SMHI](src/sources/smhi/README.md): hourly sea level at Swedish gauges.
- [SMN, UNAM](src/sources/unam/README.md): one-minute sea levels from each sensor at 26 Mexican tide gauges, from the last 5 days SMN serves.
- [SOCIB](src/sources/socib/README.md): one-minute sea levels at six tide gauges in the Balearic Islands, from 2011.
- [UHSLC](src/sources/uhslc/README.md): hourly sea level at tide gauges worldwide, research-quality and fast-delivery.
- [USACE](src/sources/usace/README.md): stage at Corps gauges, pools and tailwaters on the Mississippi, Ohio, Missouri and their tributaries.
- [USGS](src/sources/usgs/README.md): gage height and water-surface elevations at river, lake, estuary and coastal gauges across the US.

## Getting the data

Everything is Parquet at `https://stillwell.openwaters.io/`, readable without an account by DuckDB, Polars, pandas or anything else that reads Parquet over HTTPS. For example, with the [DuckDB CLI](https://duckdb.org/docs/installation/):

```sql
SET TimeZone = 'UTC';
-- Your project, its version, and a URL or email address.
CREATE SECRET (TYPE http, EXTRA_HTTP_HEADERS MAP {'User-Agent': 'my-project/1.0 (you@example.org)'});
SELECT time, level_m, flag, datum
FROM 'https://stillwell.openwaters.io/rws/hoekvanholland/levels/1/2024.parquet'
WHERE flag <= 2
ORDER BY time LIMIT 5;
```

The [docs site](https://stillwell.openwaters.io/docs/) has the file layout, every column, and more example queries: finding stations by name or by distance from a point, converting between datums, comparing observed levels with the prediction, reading many files at once, and reading from Python.

[An API is planned](docs/plans/api.md).

## Docs

- [Using the data](https://stillwell.openwaters.io/docs/): the store's files, columns and example queries.
- [Station lists](docs/stations.md), for contributors: how the store keeps and refreshes each source's stations, opens datum epochs and links stations across sources. The [Stations](https://stillwell.openwaters.io/docs/guides/stations/) and [Datums](https://stillwell.openwaters.io/docs/guides/datums/) guides cover the same for readers.
- [Quality control notes](docs/qc/README.md): an evaluation of the checks against published practice. The [Quality control](https://stillwell.openwaters.io/docs/guides/quality-control/) guide describes the checks for readers.
- [TICON inventory](https://stillwell.openwaters.io/reports/ticon-inventory/): the store series for each TICON record's originator, where there is one. The Reports workflow writes it, and the [GESLA coverage](https://stillwell.openwaters.io/reports/gesla-coverage/) report, each night.
- [Plans](docs/plans/plan.md): the roadmap and the API design.

## Contributing

The [contributing guide](CONTRIBUTING.md) covers running ingest, the checks, and adding a source.

## License

**Code**: [AGPL-3.0](LICENSE) © Open Water Software, LLC (https://openwaters.io) and contributors with [CLA](CLA.md).

**Data**: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) © Open Water Software, LLC (https://openwaters.io), and:

- Stations with `commercial_use` false keep their source's terms.
- Show each station's `attribution` from [`stations.parquet`](https://stillwell.openwaters.io/stations.parquet) wherever its data is used, and its `datums_attribution` wherever you use its datum offsets.

For example, this query reads yesterday's REFMAR levels that allow commercial use, with each station's attribution:

```sql
SELECT r.time, r.station, r.level_m, s.attribution
FROM read_parquet('https://stillwell.openwaters.io/refmar/recent/' || strftime(current_date - 1, '%Y-%m-%d') || '.parquet') r
JOIN 'https://stillwell.openwaters.io/stations.parquet' s ON s.id = r.station
WHERE s.commercial_use;
```
