# Timing errors in global sea level observations (Pan et al. 2025)

## Citation

Pan, H., Wang, D., Li, B., Xu, T., and Wei, Z., 2025, Timing errors in global sea level observations, Ocean Dynamics, 75, article 5 (published January 2025).

- DOI: https://doi.org/10.1007/s10236-024-01652-5

## License and local copy

Subscription article, not open access (OpenAlex lists it as closed). No PDF; link only. Read in full; section numbers below are the article's.

## What it is (abstract)

The authors examined 595 tide gauges in the UHSLC research quality (hourly) dataset with "a newly developed detection algorithm" and report "significant timing errors in 35 tide gauges," errors that could change "tidal amplitude estimates of main constituents by more than 10 mm." At Tanjong Pagar and Manila, "abnormal tidal amplitude changes caused by timing errors can be larger than 50 mm." They also report "datum shifts and other exceptions." They conclude that "when analyzing 'science-ready' sea level observations, caution is warranted. Anomalous variations in sea levels and tidal parameters may not reflect physical phenomena but rather artifacts stemming from multifarious observation errors."

## Method (sections 2.1 to 2.3)

For each of 595 UHSLC gauges with more than a year of data, each year that is at least 80% complete is fitted twice: by ordinary least squares and by iteratively reweighted least squares (Leffler and Jay 2009), which gives outliers weights near zero. A block of shifted hours pulls the ordinary fit and not the robust one. The absolute difference between the two fits' amplitudes is taken for M2, S2, K1 and O1, and if it "exceeds 10 mm, this tide gauge may be flagged for significant timing errors."

## Results and limits (sections 2.3, 3 and 4)

- The criterion is a screen. "This criterion identifies 60 tide gauges with potential issues," and because "storm surges and river flow can also elicit abnormal sea level fluctuations," the 60 "undergo further manual inspection." "Through manual identification" 35 are confirmed, so 25 of the 60 flagged gauges were not timing errors. Cuxhaven is the worked false flag: differences up to 26 mm in M2 from Elbe river flow (section 4.1).
- The confirmed errors are large and long, such as 681 hours advanced by 3 or 4 hours at Puerto Williams in June 1997. "The influences of minute-scale timing errors on tidal estimates are relatively minor," minor errors "escape detection," and a lower threshold "would necessitate substantial manual verification."
- No injected-error test, detection rate or smallest detectable shift is given.

The effect the method rests on (timing errors lowering fitted amplitudes) is the mechanism in [vilibic-2006-timing-errors-split.md](vilibic-2006-timing-errors-split.md).

## Response

UHSLC, PSMSL, GESLA, and Copernicus authors published a reply arguing that most of the flagged cases were already documented in the station metadata. See [thompson-2025-timing-errors-reply.md](thompson-2025-timing-errors-reply.md).
