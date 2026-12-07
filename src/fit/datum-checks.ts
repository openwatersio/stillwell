import type { FitLat } from "../datums.ts";
import { currentEpoch } from "../epochs.ts";
import type { StoredStation } from "../schema.ts";
import {
  datumsDue,
  datumsVersion,
  readCurrentEpochs,
  readFitDatums,
  type FitDatums,
} from "./datums.ts";
import { FIT_DATUMS, differsFromFit, toTenthMm, type FitDatum } from "./datum-rule.ts";
import type { Fit } from "./fit.ts";
import { readFits } from "./store.ts";

/**
 * Each station's offsets in `datums` against the same datums from its own
 * fit (`<source>/datums.parquet`), for `checks.parquet`'s
 * `datum_differs_from_fit` rows, by the rule in `src/fit/datum-rule.ts`.
 * Nothing here changes a published datum.
 */

export { DIFFERS_FROM_FIT_M, FIT_DATUMS } from "./datum-rule.ts";

/** A station whose offset to `datum` differs from its fit's by the rule (`differsFromFit`). */
export interface FitDatumGap {
  station: string;
  datum: FitDatum;
  /** The offset in `datums`, and the fit's as an offset in the same sense. */
  offset_m: number;
  fit_offset_m: number;
  /** Where `offset_m` came from, `datums_source` in `stations.parquet`. */
  offset_source: string;
  /** The fit's tidal-band RMS on its held-out year (`held_out_rms_m`), to 0.1 mm; null where it has none. */
  held_out_rms_m: number | null;
}

/**
 * Why a tidal station wasn't compared with its fit: it has no fit with
 * constants; its fit has no datums row reduced from it under the installed
 * package and method, as after a refit or a package update until the next
 * reduction; its row is in another datum or epoch, or its fit read other
 * epochs than the station has now; or it is published with its earlier
 * epochs until a backfill writes its new ones.
 */
export const SKIPS = ["not fitted", "awaiting reduction", "stale epochs", "waiting"] as const;
export type Skip = (typeof SKIPS)[number];

/** What one source's comparison covered. */
export interface SourceComparison {
  source: string;
  /** Tidal stations compared with their fits. */
  compared: number;
  /** Tidal stations not compared, by why. */
  skipped: Record<Skip, number>;
  /** Of those compared, the ones whose fit has no held-out RMS, so whose LAT wasn't compared. */
  lat_without_rms: number;
  /** Why the source's fit files couldn't be read; null where they could, or don't exist. */
  error: string | null;
}

/** A comparison in one line, as publish prints it. */
export function describeComparison(c: SourceComparison): string {
  if (c.error !== null)
    return `fits ${c.source}: couldn't be read, so no tidal station was compared: ${c.error}`;
  const skipped = SKIPS.filter((s) => c.skipped[s]).map((s) => `${c.skipped[s]} ${s}`);
  const lat = c.lat_without_rms
    ? `; ${c.lat_without_rms} without a held-out RMS, so LAT wasn't compared`
    : "";
  return `fits ${c.source}: ${[`${c.compared} compared`, ...skipped].join(", ")}${lat}`;
}

/** A source's fits and datum rows by station, read together. */
export interface SourceFits {
  fits: Map<string, Fit>;
  datums: Map<string, FitDatums>;
}

/**
 * A source's fits and their datums: none where a file doesn't exist, as for
 * a source never fitted or not yet reduced. Throws where a file can't be read.
 */
export async function readSourceFits(store: string, source: string): Promise<SourceFits> {
  return { fits: await readFits(store, source), datums: await readFitDatums(store, source) };
}

const noSkips = (): Record<Skip, number> =>
  Object.fromEntries(SKIPS.map((s) => [s, 0])) as Record<Skip, number>;

/** A comparison of `source` that couldn't read its fits. */
export const unread = (source: string, error: string): SourceComparison => ({
  source,
  compared: 0,
  skipped: noSkips(),
  lat_without_rms: 0,
  error,
});

/**
 * A tidal station's current fit, its datums row and the fit's held-out RMS
 * at 0.1 mm (null where it has none), or why it has none. A datum row counts
 * only where it is the current one: it belongs to the station's fit
 * (`version` and `fitted`), was reduced under the installed package and
 * method (`datumsDue`), is in the station's datum and current epoch, and its
 * fit read the epochs the station has now (`readCurrentEpochs`). A station in
 * `waiting`, published with its earlier epochs until a backfill writes its
 * new ones, has none. With `due`, a row awaiting reduction still counts while
 * it is in the station's datum and current epoch: one reduced under another
 * package or method, or from the fit before a refit whose reduction hasn't
 * succeeded (`datumsSource` keeps it until one does), whose RMS the refit's
 * stands in for. Such a row is tied to the station by that datum and epoch
 * alone: the epochs its fit read aren't stored, so after a change to an
 * earlier epoch's conversion that keeps the current epoch, and a refit, the
 * earlier fit's row counts until the reduction succeeds.
 */
export function currentFit(
  station: StoredStation,
  fits: SourceFits,
  pkg: string,
  waiting: ReadonlySet<string> | ReadonlyMap<string, unknown> = new Set(),
  { due = false }: { due?: boolean } = {},
): { fit: Fit; row: FitDatums; rms: number | null } | Skip {
  if (waiting.has(station.id)) return "waiting";
  const fit = fits.fits.get(station.id);
  if (!fit || fit.version === null) return "not fitted";
  const row = fits.datums.get(station.id);
  if (!row || (!due && datumsDue(fit, row, pkg))) return "awaiting reduction";
  let epoch: number | null;
  try {
    epoch = currentEpoch(station.epochs).id;
  } catch {
    epoch = null;
  }
  if (row.datum !== station.datum || row.epoch !== epoch || !readCurrentEpochs(station, fit))
    return "stale epochs";
  const rms =
    fit.held_out_rms_m !== null && Number.isFinite(fit.held_out_rms_m)
      ? toTenthMm(fit.held_out_rms_m)
      : null;
  return { fit, row, rms };
}

/**
 * Each tidal station's LAT from its current fit (`currentFit`), from the
 * fit's 19-year prediction, as an offset in the sense of `datums`, with the
 * fit's held-out RMS: what tests a station's fixed chart surfaces
 * (`CHART_ABOVE_M` in `src/datums.ts`). A row awaiting reduction still gives
 * it (`currentFit` with `due`), so a package update, or a refit whose
 * reduction fails or waits, doesn't name a surface the fit refused. `fits` holds each source's fits as
 * `readSourceFits` gives them; a source missing from it, as one whose fits
 * couldn't be read, gives none.
 */
export function fitLats(
  stations: readonly StoredStation[],
  fits: ReadonlyMap<string, SourceFits>,
  waiting: ReadonlySet<string> | ReadonlyMap<string, unknown> = new Set(),
): Map<string, FitLat> {
  const pkg = datumsVersion();
  const lats = new Map<string, FitLat>();
  for (const station of stations) {
    const read = fits.get(station.source);
    if (station.tidal !== true || !read) continue;
    const current = currentFit(station, read, pkg, waiting, { due: true });
    if (typeof current === "string") continue;
    const height = current.row.predicted?.LAT;
    if (height === undefined || !Number.isFinite(height)) continue;
    // A height above the station's zero is the offset that takes a level down to it.
    lats.set(station.id, { lat_m: toTenthMm(-height), rms_m: current.rms });
  }
  return lats;
}

/**
 * Each source's fits, for the sources in `sources` with a tidal station in
 * `stations`, or why they couldn't be read. Each source's are read on their
 * own, so one that can't be read costs only its own stations.
 */
export async function readTidalFits(
  store: string,
  sources: readonly string[],
  stations: readonly StoredStation[],
): Promise<Map<string, SourceFits | { error: string }>> {
  const read = new Map<string, SourceFits | { error: string }>();
  for (const source of sources) {
    if (!stations.some((s) => s.source === source && s.tidal === true)) continue;
    try {
      read.set(source, await readSourceFits(store, source));
    } catch (error) {
      read.set(source, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  return read;
}

/**
 * The gaps between each tidal station's offsets and its fit's, and what the
 * comparison covered. Only a station whose levels carry a tide is compared,
 * by the rule the store has for that (`tidal`, `src/store/analysis.ts`). A
 * fit is published whatever its size (`src/fit/fit.ts`), and nothing in the
 * store sets a score below which one isn't used, so no threshold on its
 * scores is added here; its held-out RMS gates LAT (`differsFromFit`). A
 * station is compared only with its current fit (`currentFit`).
 */
export function fitDatumGaps(
  source: string,
  stations: readonly StoredStation[],
  fits: SourceFits,
  waiting: ReadonlySet<string> | ReadonlyMap<string, unknown> = new Set(),
): { gaps: FitDatumGap[]; comparison: SourceComparison } {
  const pkg = datumsVersion();
  const gaps: FitDatumGap[] = [];
  const comparison: SourceComparison = {
    source,
    compared: 0,
    skipped: noSkips(),
    lat_without_rms: 0,
    error: null,
  };
  for (const station of stations) {
    if (station.tidal !== true) continue;
    const current = currentFit(station, fits, pkg, waiting);
    if (typeof current === "string") {
      comparison.skipped[current]++;
      continue;
    }
    const { row, rms } = current;
    comparison.compared++;
    if (rms === null) comparison.lat_without_rms++;
    for (const [datum, reduction] of Object.entries(FIT_DATUMS) as [
      FitDatum,
      "predicted" | "observed",
    ][]) {
      const offset = station.datums[datum];
      const height = row[reduction]?.[datum];
      const origin = station.datums_source?.[datum];
      if (
        typeof offset !== "number" ||
        !Number.isFinite(offset) ||
        height === undefined ||
        !Number.isFinite(height) ||
        !origin
      )
        continue;
      // A height above the station's zero is the offset that takes a level down to it.
      const fit_offset_m = toTenthMm(-height);
      if (!differsFromFit(datum, offset, fit_offset_m, rms)) continue;
      gaps.push({
        station: station.id,
        datum,
        offset_m: offset,
        fit_offset_m,
        offset_source: origin,
        held_out_rms_m: rms,
      });
    }
  }
  return { gaps, comparison };
}
