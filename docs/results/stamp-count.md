# Where values sit against the hour

What a fit can read of each source's year files under each rule for the values it takes, counted by [`scripts/stamp-count.ts`](../../scripts/stamp-count.ts) from the `time` and `flag` columns of every year file of levels the store's years files list. A value counts where its flag is good or preliminary, which is more than a fit reads of a source that finalizes its values. Each value belongs to the UTC hour nearest it, and an hour counts as on the hour where its closest value is stamped on it. [The test of which values a fit reads](../fit-sampling-test.md) says what the counts are for.

A year file loses hours where under 97% of its hours with a value have one on the hour.

| Source | Year files | With values | None on the hour | Stations with none in any year | Losing hours | Hours with a value | On the hour | Not on it, within 10 minutes | Not on it, further |
|---|---|---|---|---|---|---|---|---|---|
| `bodc` | 168 | 131 | 0 | 0 of 37 | 131 | 393,648 | 94.7% | 0.00% | 5.27% |
| `bom` | 550 | 546 | 0 | 0 of 31 | 0 | 4,539,774 | 100.0% | 0.00% | 0.00% |
| `cco` | 274 | 271 | 14 | 0 of 15 | 86 | 2,112,839 | 79.4% | 20.0% | 0.55% |
| `cdec` | 661 | 661 | 0 | 0 of 41 | 42 | 5,260,087 | 97.4% | 1.71% | 0.86% |
| `cmems` | 15,789 | 15,765 | 108 | 9 of 771 | 397 | 121,994,819 | 98.7% | 1.20% | 0.11% |
| `coops` | 17,058 | 17,049 | 1 | 0 of 1,714 | 252 | 129,505,947 | 99.8% | 0.16% | 0.06% |
| `crms` | 7,157 | 7,156 | 0 | 0 of 429 | 153 | 53,779,963 | 99.7% | 0.29% | 0.01% |
| `dmi` | 2,558 | 2,557 | 0 | 0 of 99 | 118 | 20,672,687 | 99.3% | 0.53% | 0.18% |
| `dwr` | 1,339 | 1,327 | 51 | 0 of 52 | 103 | 10,561,968 | 93.1% | 6.66% | 0.25% |
| `ea` | 90 | 90 | 0 | 0 of 45 | 6 | 399,374 | 98.8% | 0.00% | 1.16% |
| `gesla` | 130,222 | 129,346 | 6,349 | 206 of 6,366 | 797 | 994,292,879 | 96.0% | 0.26% | 3.74% |
| `ispra` | 274 | 272 | 0 | 0 of 36 | 13 | 1,908,475 | 99.4% | 0.49% | 0.09% |
| `jma` | 4,930 | 4,930 | 0 | 0 of 90 | 0 | 41,016,507 | 100.0% | 0.00% | 0.00% |
| `jodc` | 4,620 | 4,620 | 0 | 0 of 126 | 0 | 38,900,314 | 100.0% | 0.00% | 0.00% |
| `kartverket` | 921 | 921 | 0 | 0 of 33 | 0 | 7,747,671 | 99.9% | 0.05% | 0.02% |
| `linz` | 377 | 374 | 2 | 0 of 21 | 3 | 2,842,674 | 99.8% | 0.12% | 0.04% |
| `marine-institute` | 307 | 306 | 0 | 0 of 23 | 18 | 2,257,142 | 99.3% | 0.52% | 0.16% |
| `pegelonline` | 14,646 | 14,639 | 5 | 0 of 691 | 23 | 123,187,273 | 100.0% | 0.01% | 0.03% |
| `refmar` | 4,010 | 3,998 | 32 | 0 of 173 | 352 | 28,223,829 | 97.6% | 1.68% | 0.74% |
| `rws` | 22,374 | 22,259 | 6,449 | 27 of 639 | 282 | 96,786,703 | 94.9% | 1.06% | 3.99% |
| `sfwmd` | 1,446 | 1,437 | 8 | 0 of 42 | 1,168 | 11,173,272 | 37.7% | 56.6% | 5.75% |
| `smhi` | 2,694 | 2,694 | 0 | 0 of 71 | 0 | 22,642,003 | 100.0% | 0.00% | 0.00% |
| `uhslc` | 20,199 | 20,195 | 0 | 0 of 740 | 0 | 161,583,776 | 100.0% | 0.00% | 0.00% |
| `unam` | 52 | 49 | 0 | 0 of 49 | 9 | 22,927 | 98.8% | 0.51% | 0.70% |
| `usace` | 19,085 | 19,067 | 21 | 1 of 1,351 | 352 | 138,981,649 | 99.7% | 0.03% | 0.29% |
| `usgs` | 188,045 | 187,963 | 305 | 31 of 13,318 | 7,630 | 1,447,158,813 | 99.4% | 0.23% | 0.38% |
| All | 459,846 | 458,623 | 13,345 | 274 | 11,935 | 3,467,947,013 | 98.1% | 0.49% | 1.39% |

## Stations with no value on the hour

- `cmems`: `cmems/CassisTG`, `cmems/EXSH0157`, `cmems/EXSH0167`, `cmems/EndoumeTG`, `cmems/LeBruscTG`, `cmems/PortDeCarroTG`, `cmems/PortDeStElmeTG`, `cmems/SaintLouisMourillonTG`, `cmems/TamarisTG`
- `gesla`: `gesla/altengamme-5930070-deu-wsv`, `gesla/althagen-9650024-deu-wsv`, `gesla/anklam-9660001-deu-wsv`, `gesla/argentia-835-can-meds`, `gesla/arnolds_cove-818-can-meds`, `gesla/astoria_downtown-9439040-usa-da_sat`, `gesla/bakea-9510063-deu-wsv`, `gesla/bakez-9510066-deu-wsv`, `gesla/barhft-9650040-deu-wsv`, `gesla/barth-9650030-deu-wsv`, `gesla/bay_bulls-900-can-meds`, `gesla/belum-5980060-deu-wsv` and 194 more
- `rws`: `rws/borndiep`, `rws/brielle`, `rws/buiksloot`, `rws/goedereede`, `rws/ijsselmeer.midden.meetpaal26`, `rws/katwijkaanzee`, `rws/maasband`, `rws/maastricht.servaasbrug`, `rws/markermeer.midden.meetpaal42`, `rws/markerwaarddijk.ijsselmeer.zuidwest.meetpaal37`, `rws/markerwadden.oost.meetpaal44`, `rws/oudezeug.ijsselmeer.midden.noord.meetpaal47` and 15 more
- `usace`: `usace/LRP.Adolf`
- `usgs`: `usgs/014755595`, `usgs/01476020`, `usgs/01479775`, `usgs/01516020`, `usgs/01548079`, `usgs/01571080`, `usgs/03049635`, `usgs/06349006`, `usgs/06437330`, `usgs/06461300`, `usgs/11424540`, `usgs/11424546` and 19 more
