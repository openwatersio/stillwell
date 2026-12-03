# Chart datums

Which datum charts use at a station that no agency's own chart datum reaches ([`index.ts`](index.ts)): a table by country, and each country's realization of Baltic Sea Chart Datum 2000 in the seas around the Baltic. A station takes the datum only where it has an offset to it, and has no chart datum otherwise.

## Countries

`CHART_DATUMS` follows the IHO Tides, Water Level and Current Working Group's [list of the vertical datums member states use](https://iho.int/uploads/user/Services%20and%20Standards/TWCWG/MISC/TWCWG_Vertical_Datums_v1.0.pdf) (2021), and LAT, the IHO's recommendation, stands for every country not in it. Entries with another source:

| Country                             | Datum  | Source                                                                                                                                                                                                                                                                              |
| ----------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Japan                               | NLLW   | Not in the IHO's list. The Japan Coast Guard's chart datum is the mean level less the amplitudes of M2, S2, K1 and O1.                                                                                                                                                              |
| China                               | TLT    | GB 12327-2022, _Specifications for hydrographic survey_, §4.2.2.                                                                                                                                                                                                                    |
| Philippines                         | MLLW   | NAMRIA, _Standards for Hydrographic Surveys_, 3rd edition, §4.3.                                                                                                                                                                                                                    |
| Marshall Islands, Palau, Micronesia | MLLW   | NOAA Special Publication NOS CO-OPS 1 (2000), for the former Trust Territory of the Pacific Islands.                                                                                                                                                                                |
| Norway                              | CD     | Kartverket, [_Den norske los_, volume 1](https://www.kartverket.no/dnl/den-norske-los-1.pdf): chart datum is LAT lowered by 20 cm from the Swedish border to Utsira and by 30 cm in the inner Oslofjord, so LAT there is 20 to 30 cm off.                                           |
| Sweden                              | RH2000 | The Swedish Maritime Administration's [new reference level](https://www.sjofartsverket.se/en/services/hydrographic-information/nautical-charts/sjokort/reference-levels/new-reference-level-in-charts-and-products/) for all its charts. The IHO's list still gives mean sea level. |

Countries left to LAT whose own datum is close to it include Germany's North Sea coast (SKN is LAT), Denmark's (LAT by the DKLAT model), France (ZH), Spain, the United Kingdom, the Netherlands, Australia, New Zealand and India. Portugal's ZH lies below LAT. The Bahamas are left to LAT for want of a source.

Chile's entry, `LLWS`, is a datum no set holds: the IHO's list gives lowest low water springs, which SHOA defines as the lowest spring low water at perigee. So a Chilean station has no chart datum, in place of a LAT or MLWS its waters aren't charted to.

A station whose country isn't known takes no country's datum, LAT included.

A datum from this table is the one in the station's set of tidal datums: the fit's MLLW over the years it read, say. It follows the definition the country's charts use, and is not the height an agency surveyed for its charts, which at a US gauge is NOAA's MLLW of its tidal epoch. The two differ by the change in sea level and in the tide's range between the periods: at the 362 CO-OPS gauges whose set is their fit's, the fit's MLLW stands a median of 9.3 cm from NOAA's, 18.6 cm at the 90th percentile and 46.8 cm at most ([the comparison](../../docs/results/datums-from-fits.md#official-chart-datums)). The agency's own offset is beside it, in `official_chart_datum_offset_m`.

## The Baltic

Every hydrographic office around the Baltic charts to Baltic Sea Chart Datum 2000 (BSCD2000) or is converting to it, and each realizes it as its national height system. The datums they are leaving are the mean sea level of a chart's year of production in Sweden, a theoretical mean water of a year in Finland, and BHS-77 on the eastern shore. None is a mean of recent sea level: a mean over a fit's years stands up to 25 cm from BSCD2000 where the land rises, in the Bothnian Bay. So the chart datum there is the height system, and never a fitted mean.

| Country                                            | Realization    | Charts                                                 | The store's name for it |
| -------------------------------------------------- | -------------- | ------------------------------------------------------ | ----------------------- |
| Sweden                                             | RH 2000        | About half converted; all by 2030                      | `RH2000`                |
| Denmark, in the Baltic, the Belts and the Kattegat | DVR90          | Electronic charts converted, paper charts as reprinted | `DVR90`                 |
| Germany, on the Baltic                             | DHHN2016       | Since 2021                                             | `NHN`                   |
| Finland                                            | N2000          | Bothnian Bay to the Archipelago Sea converted          | None                    |
| Estonia                                            | EH2000         | Converting since 2018                                  | None                    |
| Latvia                                             | LAS-2000,5     | All paper charts since 2024                            | None                    |
| Lithuania                                          | LAS07          | Still BHS-77                                           | None                    |
| Poland                                             | PL-EVRF2007-NH | Converted by 2024                                      | None                    |
| Russia                                             | Not known      | Not known                                              | None                    |

From the Baltic Sea Hydrographic Commission's Chart Datum, Water Level and Currents Working Group: its [specification of BSCD2000](https://www.bshc.pro/wp-content/uploads/CDWCWG_Specification-of-the-Baltic-Sea-Chart-Datum-2000.pdf) and its [implementation status of 2026](https://www.bshc.pro/wp-content/uploads/CDWCWG_Implementation_Status_Summary_2026.pdf); and for Denmark, the Danish Geodata Agency's [instructions for bathymetric data](https://admin.gst.dk/Media/638768605859394869/Instruktioner%20for%20indsendelse%20af%20batymetriske%20data.pdf), which name DVR90 or BSCD2000 for the Baltic and the Kattegat and DKLAT for the North Sea.

`BALTIC_DATUMS` holds the three realizations a source in the store gives levels or an offset in. A station of another country around the Baltic has no chart datum. Three things are taken on inference, with no statement from the office found: that Sweden's Skagerrak charts are in the RH 2000 program with the rest, that the Limfjord is charted to DVR90 as the Kattegat is, and what Russia's charts use.

## Sea areas

`baltic-sea.geo.json` holds the outer rings of five of the IHO's sea areas (S-23), from [Marine Regions](https://www.marineregions.org/) (Flanders Marine Institute, CC BY 4.0), simplified, by their gazetteer IDs: the Baltic Sea (2401), the Gulf of Bothnia (2402), the Gulf of Finland (2407), the Gulf of Riga (2409) and the Kattegat (2374). Each ring is simplified to about 1 km. slackwater-database made the file from Marine Regions' WFS (`MarineRegions:iho` at `geo.vliz.be`), and this is a copy of it.

Credit: Flanders Marine Institute (2018). IHO Sea Areas, version 3. Available online at https://www.marineregions.org/. https://doi.org/10.14284/323. The store carries the credit, and that the areas are simplified, in the description of `chart_datum` in `datapackage.json`.
