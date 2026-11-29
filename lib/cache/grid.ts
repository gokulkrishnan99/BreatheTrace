/**
 * Rounded 1 km-scale grid coordinates for privacy-preserving caching.
 */
export interface GridCell {
  lat: number;
  lon: number;
  cellId: string;
}

/**
 * Validates latitude and longitude and rounds both to 2 decimal places (~1.1 km grid)
 * so exact user coordinates are neither stored nor leaked in cache keys.
 */
export function roundCoordToGrid(lat: number, lon: number): GridCell {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new RangeError(`Latitude must be between -90 and 90; received ${lat}.`);
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new RangeError(`Longitude must be between -180 and 180; received ${lon}.`);
  }

  const roundedLat = Number(lat.toFixed(2));
  const roundedLon = Number(lon.toFixed(2));
  const normalizedLat = Object.is(roundedLat, -0) ? 0 : roundedLat;
  const normalizedLon = Object.is(roundedLon, -0) ? 0 : roundedLon;

  return {
    lat: normalizedLat,
    lon: normalizedLon,
    cellId: `${normalizedLat.toFixed(2)}:${normalizedLon.toFixed(2)}`,
  };
}

/**
 * Builds a deterministic grid-cell cache key for a given namespace and optional suffix.
 */
export function makeGridCellKey(
  namespace: string,
  lat: number,
  lon: number,
  suffix?: string
): string {
  const { cellId } = roundCoordToGrid(lat, lon);
  return suffix ? `${namespace}:${cellId}:${suffix}` : `${namespace}:${cellId}`;
}
