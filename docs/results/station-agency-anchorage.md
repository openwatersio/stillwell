# NOAA's names fitted in the lab: `coops/9455920`

Written by `scripts/station-agency.ts`. NOAA publishes 120 constituents, on 120 lines of the catalog. Fits are plain least squares of those lines with no selection; 0 lines were dependent over 2012 to 2016 and 0 over the longer window. Errors are the RMS of the tidal-band residual on 2021 to 2025, in millimeters.

| Constants | Years after | Diurnal | Semidiurnal |
| --- | --- | --- | --- |
| NOAA's constants as published | 179.3 | 63.2 | 122.3 |
| NOAA's names fitted here over 2012 to 2016 | 176.5 | 59.5 | 120.5 |
| NOAA's names fitted here over 2002 to 2020 | 171.5 | 51.0 | 116.3 |

Of NOAA's constants of 5 mm or more, 21 differ from the fit over NOAA's own years by more than 5° or 5%:

| NOAA's name | Catalog line | NOAA's amplitude | Fitted | Phase, fitted less NOAA's (°) | Apart (mm) |
| --- | --- | --- | --- | --- | --- |
| 4MSL12 | 6MSN12 | 8.0 | 8.0 | −180.0 | 16.0 |
| M1 | M1 | 30.0 | 31.9 | −28.0 | 15.1 |
| SA | Sa | 96.0 | 85.9 | −6.9 | 14.9 |
| SIGMA1 | sigma1 | 47.0 | 39.9 | +6.1 | 8.4 |
| MM | Mm | 51.0 | 43.8 | −3.9 | 7.9 |
| SSA | Ssa | 24.0 | 20.1 | +16.6 | 7.4 |
| MF | Mf | 25.0 | 22.8 | −15.4 | 6.8 |
| 2MS2K2 | 2MS2K2 | 5.0 | 3.0 | +79.8 | 5.3 |
| RP1 | psi1 | 8.0 | 5.2 | −36.6 | 4.9 |
| MKS2 | MKS2 | 16.0 | 12.5 | +8.7 | 4.1 |
| CHI1 | chi1 | 7.0 | 8.7 | +24.4 | 3.7 |
| R2 | R2 | 11.0 | 10.8 | −18.0 | 3.4 |
| TK1 | TK1 | 9.0 | 12.0 | −5.5 | 3.2 |
| M2KS2 | M2(KS)2 | 7.0 | 4.0 | +0.7 | 3.0 |
| OP2 | OP2 | 7.0 | 8.7 | −18.4 | 3.0 |
| OO1 | OO1 | 18.0 | 16.2 | +1.6 | 1.9 |
| 2NS2 | 2NS2 | 9.0 | 8.4 | −2.2 | 0.7 |
| THETA1 | theta1 | 12.0 | 11.4 | +1.4 | 0.7 |
| 2MN8 | 2(MN)8 | 11.0 | 11.6 | +0.7 | 0.6 |
| 4MSK11 | 4MSK11 | 9.0 | 9.6 | −0.1 | 0.6 |
| KJ2 | KJ2 | 5.0 | 4.6 | −2.5 | 0.4 |
