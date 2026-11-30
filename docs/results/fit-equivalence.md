# The check of an engine's fits: results

Written by `scripts/fit-equivalence.ts`, which states the criteria. The reference, `beta16`, is @slackwater/engine@1.0.0-beta.16 (build 1c8862f13615); the candidate, `fit-speed`, is @slackwater/engine@1.0.0-beta.16 (build 34438b674c4d). 121 gauges, the records the [test of the candidate rule](../fit-rule-test.md) fitted, each scored on the years after it. Differences are the largest over a length's fits. Seconds are `fitSamples` alone, one process a gauge, on a machine shared with other work. Rows kept between a fit's passes (`ROW_CACHE_BYTES`): not recorded for the reference, 512 MiB for the candidate.

**Passed.**

| Record | Fits | Same kept | Amplitude (mm) | Phase (°) | Score (mm) | Verdicts changed | SNR (relative) | Interval (mm) | Phase interval (°) | z0 (mm) | RMS (mm) | Yearly scatter | Seconds, median | Seconds, longest |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 19 years | 121 | 121 | 1.5e-10 | 8.7e-11 | 4.7e-11 | 0 | 1.3e-11 | 3.5e-12 | 1.8e-10 | 3.5e-10 | 7.0e-11 | 4.3e-11 | 540.6 → 76.3 | 1210.7 → 167.7 |
| 5 years | 121 | 121 | 1.3e-10 | 1.8e-10 | 2.5e-11 | 0 | 1.3e-11 | 7.1e-12 | 4.8e-10 | 2.3e-10 | 4.5e-11 | 1.8e-10 | 90.1 → 13.6 | 291.7 → 34.1 |
| 2 years | 119 | 119 | 5.9e-11 | 4.8e-11 | 9.3e-12 | 0 | 8.4e-12 | 3.4e-12 | 7.7e-10 | 1.1e-10 | 2.4e-11 | 2.2e-10 | 26.2 → 4.8 | 95.3 → 11.4 |
| 1 year | 118 | 118 | 4.4e-11 | 6.8e-11 | 1.5e-11 | 0 | 2.1e-11 | 1.1e-11 | 1.2e-10 | 6.0e-11 | 4.4e-11 | 0.0 | 11.4 → 2.2 | 40.5 → 4.7 |

Peak memory of a gauge's process: 637 MB for the reference, 1689 MB for the candidate.

## Failures

None.
