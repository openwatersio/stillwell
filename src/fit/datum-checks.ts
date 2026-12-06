import { currentEpoch } from "../epochs.ts";
import type { StoredStation } from "../schema.ts";
import { exists } from "../store/parquet.ts";
import { fitDatumsPath, fitsPath } from "../store/paths.ts";
import {
  datumsDue,
  datumsVersion,
  readCurrentEpochs,
  readFitDatums,
  type FitDatums,
} from "./datums.ts";
import type { Fit } from "./fit.ts";
import { readFits } from "./store.ts";

/**
 * Each station's offsets in `datums` against the same datums from its own
 * fit (`<source>/datums.parquet`), for `checks.parquet`'s
 * `datum_differs_from_fit` rows. Nothing here changes a published datum.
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

/**
 * How far, in meters, a station's offset may stand from its fit's before
 * the gap is a finding. At the 20 CO-OPS gauges whose fits docs/fits.md
 * checks against NOAA ("What was measured"), the datums the store holds
 * from NOAA stand up to 0.18 m (LAT), 0.19 m (MLLW) and 0.20 m (MSL) from
 * the fit's, where both are right: NOAA's are reduced over the National
 * Tidal Datum Epoch, 1983 through 2001, and the fit's over the gauge's
 * latest years, so they differ by the rise in mean sea level between the
 * two, which docs/fits.md measures at 3 to 156 mm on those gauges, and LAT
 * also by the constants, up to 70 mm at all but Anchorage. A row is a gap
 * larger than any those gauges show, not a measured error. Over the store's
 * stations on 6 December 2026, the gaps of MSL fall from 111 between 0.15
 * and 0.2 m to 18 between 0.2 and 0.25 m, of 5,201 compared. Those of LAT
 * tail off with no break (217, then 87, of 5,489), as do MLLW's (98, then
 * 31, of 2,082), so some LAT and MLLW gaps just over 0.2 m are as right as
 * those gauges' and some under it are wrong.
 */
export const DIFFERS_FROM_FIT_M = 0.2;

/** A station whose offset to `datum` stands more than `DIFFERS_FROM_FIT_M` from its fit's. */
export interface FitDatumGap {
  station: string;
  datum: keyof typeof FIT_DATUMS;
  /** The offset in `datums`, and the fit's as an offset in the same sense. */
  offset_m: number;
  fit_offset_m: number;
  /** Where `offset_m` came from, `datums_source` in `stations.parquet`. */
  datums_source: string;
  /** The fit's tidal-band RMS on its held-out year (`held_out_rms_m`). */
  held_out_rms_m: number;
}

/** A source's fits and datum rows by station, read together. */
export interface SourceFits {
  fits: Map<string, Fit>;
  datums: Map<string, FitDatums>;
}

/**
 * A source's fits and their datums. Throws where either file is missing or
 * can't be read, so a caller says which source it has no rows for.
 */
export async function readSourceFits(store: string, source: string): Promise<SourceFits> {
  for (const path of [fitsPath(store, source), fitDatumsPath(store, source)])
    if (!(await exists(path))) throw new Error(`${path} doesn't exist`);
  return { fits: await readFits(store, source), datums: await readFitDatums(store, source) };
}

const round = (m: number) => Math.round(m * 1e4) / 1e4 + 0;

/**
 * The gaps between each station's offsets and its fit's. A fit counts by the
 * rule the store already has for whether a station's levels carry a tide:
 * `tidal` (`src/store/analysis.ts`). A fit is published whatever its size
 * (`src/fit/fit.ts`), and nothing in the store sets a score below which one
 * isn't used, so no threshold on its scores is added here. The fit's own
 * held-out RMS stands instead: a gap no larger than the fit misses a
 * measured hour by isn't counted. A datum row counts only where it is the
 * current one: it belongs to the station's fit (`version` and `fitted`),
 * was reduced under the installed package and method (`datumsDue`), is in
 * the station's datum and current epoch, and its fit read the epochs the
 * station has now (`readCurrentEpochs`). A station in `waiting`, published
 * with its earlier epochs until a backfill writes its new ones, is left out.
 */
export function fitDatumGaps(
  stations: readonly StoredStation[],
  fits: SourceFits,
  waiting: ReadonlySet<string> | ReadonlyMap<string, unknown> = new Set(),
): FitDatumGap[] {
  const pkg = datumsVersion();
  const gaps: FitDatumGap[] = [];
  for (const station of stations) {
    if (station.tidal !== true || waiting.has(station.id)) continue;
    const fit = fits.fits.get(station.id);
    const row = fits.datums.get(station.id);
    if (!fit || !row || datumsDue(fit, row, pkg)) continue;
    const rms = fit.held_out_rms_m;
    if (rms === null || !Number.isFinite(rms)) continue;
    let epoch: number;
    try {
      epoch = currentEpoch(station.epochs).id;
    } catch {
      continue;
    }
    if (row.datum !== station.datum || row.epoch !== epoch || !readCurrentEpochs(station, fit))
      continue;
    for (const [datum, reduction] of Object.entries(FIT_DATUMS) as [
      keyof typeof FIT_DATUMS,
      "predicted" | "observed",
    ][]) {
      const offset = station.datums[datum];
      const height = row[reduction]?.[datum];
      const source = station.datums_source?.[datum];
      if (offset === undefined || height === undefined || !Number.isFinite(height) || !source)
        continue;
      // A height above the station's zero is the offset that takes a level down to it.
      const fit_offset_m = round(-height);
      if (Math.abs(offset - fit_offset_m) <= Math.max(DIFFERS_FROM_FIT_M, rms)) continue;
      gaps.push({
        station: station.id,
        datum,
        offset_m: offset,
        fit_offset_m,
        datums_source: source,
        held_out_rms_m: round(rms),
      });
    }
  }
  return gaps;
}
