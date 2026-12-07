/** Great-circle distance in km. */
export function distanceKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * `distanceKm` for a guard or a report: NaN where either end's position isn't a number, as a list read
 * from the store gives a missing one as null, which `distanceKm` would measure from 0°N 0°E.
 */
export function reportedKm(
  a: { lat: number | null; lon: number | null },
  b: { lat: number | null; lon: number | null },
): number {
  const placed = (p: typeof a): p is { lat: number; lon: number } =>
    Number.isFinite(p.lat) && Number.isFinite(p.lon);
  return placed(a) && placed(b) ? distanceKm(a, b) : NaN;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
