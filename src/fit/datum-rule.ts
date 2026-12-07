/**
 * The rule for `checks.parquet`'s `datum_differs_from_fit` rows: which datums
 * are compared with a station's own fit and when a gap is a finding, which
 * publish (`src/fit/datum-checks.ts`) and the migration's read-back apply
 * alike. `FILES.checks` (`src/store/files.ts`), which imports nothing, states
 * the cutoff in its own words, and a test holds it to `DIFFERS_FROM_FIT_M`.
 */

/**
 * The datums compared, and which of a fit's reductions each is read from:
 * LAT from the 19-year prediction, the only one that has it; MSL and MLLW
 * from the observed reduction, means of measured levels that agree with
 * NOAA's own tabulation of the same months within 1 and 34 mm
 * (docs/fits.md, "Against NOAA on the same months"). The prediction's MSL is
 * the fit window's mean level (`z0_m`), a mean over other years. MLLW is the
 * chart datum of the United States.
 */
export const FIT_DATUMS = { LAT: "predicted", MSL: "observed", MLLW: "observed" } as const;

export type FitDatum = keyof typeof FIT_DATUMS;

/**
 * The gap, in meters, between a station's offset and its fit's that a row
 * needs to exceed. It is a reporting cutoff, not a measured bound on a right
 * datum. docs/fits.md ("What was measured") finds that at 18 of 20 CO-OPS
 * gauges the fit's MSL stands 3 to 156 mm above NOAA's, which is reduced over
 * the National Tidal Datum Epoch, 1983 through 2001, from the change in mean
 * sea level since, and that LAT from the fit's constants is within 70 mm of
 * LAT from NOAA's at all but Anchorage, where it is 176 mm. The cutoff stands
 * above that change in mean level, so a datum reduced over another epoch
 * gives no row on it alone. A right MLLW, which also carries any change in
 * the tide's range between the epochs, or a right LAT, which also carries the
 * difference between two sets of constants, can.
 */
export const DIFFERS_FROM_FIT_M = 0.2;

/** Meters to the precision the store holds offsets at, 0.1 mm. */
export const toTenthMm = (m: number) => Math.round(m * 1e4) / 1e4 + 0;

/**
 * Whether `offset_m` and the fit's `fit_offset_m` differ enough for a row:
 * their gap, at the offsets' precision, is more than `DIFFERS_FROM_FIT_M`,
 * and, for a datum from the prediction (LAT), more than the fit's held-out
 * RMS `rms_m`, at the same precision. The held-out RMS is a tidal-band
 * residual, which says nothing about mean level, so it doesn't gate a datum
 * from the observed reduction.
 */
export function differsFromFit(
  datum: FitDatum,
  offset_m: number,
  fit_offset_m: number,
  rms_m: number | null,
): boolean {
  const gap = toTenthMm(Math.abs(offset_m - fit_offset_m));
  if (gap <= DIFFERS_FROM_FIT_M) return false;
  if (FIT_DATUMS[datum] !== "predicted") return true;
  return rms_m !== null && gap > toTenthMm(rms_m);
}
