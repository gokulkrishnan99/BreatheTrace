import { z } from "zod";
import { getDefaultCacheStore, roundCoordToGrid, type CacheStore } from "@/lib/cache";
import {
  getDefaultRegionalStandardForCountry,
  type RegionalStandardId,
} from "@/lib/standards";
import { DEMO_CITIES } from "./demo";
import { CircuitBreaker, fetchJsonWithResilience, UpstreamError } from "./resilience";

export const OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";

const GEOCODE_FRESH_TTL_MS = 24 * 60 * 60 * 1000;
const GEOCODE_STALE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const OpenMeteoGeocodeResponseSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.number().optional(),
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        country_code: z.string().optional(),
        country: z.string().optional(),
        admin1: z.string().optional(),
      })
    )
    .optional(),
});

export interface GeocodedLocation {
  name: string;
  label: string;
  lat: number;
  lon: number;
  countryCode: string | null;
  defaultStandard: RegionalStandardId;
  source: "manual_coordinates" | "open-meteo-geocoding" | "demo_city";
}

export interface GeocodeSearchResponse {
  apiVersion: "1.0.0";
  generatedAt: string;
  dataAsOf: string;
  query: string;
  degraded: boolean;
  fallbackMessage?: string;
  results: GeocodedLocation[];
}

export interface GeocodeDeps {
  cache?: CacheStore;
  fetchImpl?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  circuitBreaker?: CircuitBreaker;
  nowFn?: () => Date;
}

const sharedGeocodeBreaker = new CircuitBreaker({
  failureThreshold: 3,
  cooldownMs: 30_000,
});

export function resetGeocodeCircuitBreaker(): void {
  sharedGeocodeBreaker.reset();
}

const MANUAL_COORDS_RE = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/;

/**
 * Parses manual `"lat, lon"` input directly without calling any network geocoder.
 */
export function parseManualCoordinates(query: string): GeocodedLocation | null {
  const match = MANUAL_COORDS_RE.exec(query);
  if (!match) {
    return null;
  }
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  const cell = roundCoordToGrid(lat, lon);
  return {
    name: `Coordinates (${cell.lat.toFixed(2)}, ${cell.lon.toFixed(2)})`,
    label: `Manual coordinates · ${cell.lat.toFixed(2)}, ${cell.lon.toFixed(2)}`,
    lat: cell.lat,
    lon: cell.lon,
    countryCode: null,
    defaultStandard: "in-naqi",
    source: "manual_coordinates",
  };
}

/**
 * Resolves a place name or `"lat, lon"` coordinate string with caching and
 * graceful fallback to manual coordinates / built-in demo cities when offline.
 */
export async function searchLocations(
  query: string,
  deps: GeocodeDeps = {}
): Promise<GeocodeSearchResponse> {
  const now = (deps.nowFn ?? (() => new Date()))();
  const trimmed = query.trim();
  const timestamp = now.toISOString();

  const manual = parseManualCoordinates(trimmed);
  if (manual) {
    return {
      apiVersion: "1.0.0",
      generatedAt: timestamp,
      dataAsOf: timestamp,
      query: trimmed,
      degraded: false,
      results: [manual],
    };
  }

  const normalizedKey = `geocode:${trimmed.toLowerCase()}`;
  const cache = deps.cache ?? getDefaultCacheStore();
  const cached = await cache.get<GeocodedLocation[]>(normalizedKey, now.getTime());
  if (cached?.state === "fresh") {
    return {
      apiVersion: "1.0.0",
      generatedAt: timestamp,
      dataAsOf: cached.entry.storedAt,
      query: trimmed,
      degraded: false,
      results: cached.entry.value,
    };
  }

  const url = new URL(OPEN_METEO_GEOCODE_URL);
  url.searchParams.set("name", trimmed);
  url.searchParams.set("count", "6");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");

  try {
    const payload = await fetchJsonWithResilience(url.toString(), {
      upstream: "open-meteo-geocoding",
      schema: OpenMeteoGeocodeResponseSchema,
      circuitBreaker: deps.circuitBreaker ?? sharedGeocodeBreaker,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.sleepFn ? { sleepFn: deps.sleepFn } : {}),
    });

    const results: GeocodedLocation[] = (payload.results ?? []).map((item) => {
      const cell = roundCoordToGrid(item.latitude, item.longitude);
      const parts = [item.name, item.admin1, item.country].filter(Boolean);
      return {
        name: item.name,
        label: parts.join(", "),
        lat: cell.lat,
        lon: cell.lon,
        countryCode: item.country_code ?? null,
        defaultStandard: getDefaultRegionalStandardForCountry(item.country_code),
        source: "open-meteo-geocoding",
      };
    });

    await cache.set(normalizedKey, results, GEOCODE_FRESH_TTL_MS, GEOCODE_STALE_TTL_MS, now.getTime());

    return {
      apiVersion: "1.0.0",
      generatedAt: timestamp,
      dataAsOf: timestamp,
      query: trimmed,
      degraded: false,
      results,
    };
  } catch (error) {
    if (cached?.state === "stale") {
      return {
        apiVersion: "1.0.0",
        generatedAt: timestamp,
        dataAsOf: cached.entry.storedAt,
        query: trimmed,
        degraded: true,
        fallbackMessage: "Geocoder unavailable; returning cached results.",
        results: cached.entry.value,
      };
    }

    const qLower = trimmed.toLowerCase();
    const demoMatches = Object.values(DEMO_CITIES)
      .filter((c) => c.name.toLowerCase().includes(qLower) || c.regionLabel.toLowerCase().includes(qLower))
      .map<GeocodedLocation>((city) => ({
        name: city.name,
        label: `${city.name} · ${city.regionLabel}`,
        lat: city.lat,
        lon: city.lon,
        countryCode: city.countryCode,
        defaultStandard: city.defaultStandard,
        source: "demo_city",
      }));

    const reason = error instanceof UpstreamError ? error.message : "Geocoder unavailable.";
    return {
      apiVersion: "1.0.0",
      generatedAt: timestamp,
      dataAsOf: timestamp,
      query: trimmed,
      degraded: true,
      fallbackMessage: `Location search failed (${reason}). Enter manual "lat, lon" coordinates (e.g., 12.97, 77.64) or pick a preset city.`,
      results: demoMatches,
    };
  }
}
