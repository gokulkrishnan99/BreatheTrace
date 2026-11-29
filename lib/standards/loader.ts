import euAqiRaw from "@/data/standards/eu-aqi.json";
import inNaqiRaw from "@/data/standards/in-naqi.json";
import usAqiRaw from "@/data/standards/us-aqi.json";
import who2021Raw from "@/data/standards/who-2021.json";
import {
  parseAirQualityStandard,
  type AirQualityStandard,
  type BandAqiStandard,
  type GuidelineStandard,
  type LinearAqiStandard,
  type StandardId,
} from "./schema";

/**
 * Regional AQI standard identifiers (excludes guideline-only standards like WHO 2021).
 */
export type RegionalStandardId = "in-naqi" | "us-aqi" | "eu-aqi";

/**
 * Union of regional AQI standard definitions.
 */
export type RegionalAqiStandard = LinearAqiStandard | BandAqiStandard;

const STANDARDS_CACHE: Readonly<Record<StandardId, AirQualityStandard>> = {
  "who-2021": parseAirQualityStandard(who2021Raw),
  "in-naqi": parseAirQualityStandard(inNaqiRaw),
  "us-aqi": parseAirQualityStandard(usAqiRaw),
  "eu-aqi": parseAirQualityStandard(euAqiRaw),
};

const EU_COUNTRY_CODES = new Set([
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
  "NO",
  "CH",
  "IS",
  "GB",
  "UK",
]);

/**
 * Returns the Zod-validated standard definition for the given standard ID.
 */
export function getStandard(id: StandardId): AirQualityStandard {
  return STANDARDS_CACHE[id];
}

/**
 * Returns all Zod-validated air quality standard definitions loaded from `data/standards/*.json`.
 */
export function getAllStandards(): ReadonlyArray<AirQualityStandard> {
  return [
    STANDARDS_CACHE["who-2021"],
    STANDARDS_CACHE["in-naqi"],
    STANDARDS_CACHE["us-aqi"],
    STANDARDS_CACHE["eu-aqi"],
  ];
}

/**
 * Returns a guideline-only standard (such as WHO 2021).
 */
export function getGuidelineStandard(id: "who-2021"): GuidelineStandard {
  const standard = STANDARDS_CACHE[id];
  if (standard.kind !== "guideline") {
    throw new Error(`Standard "${id}" is not a guideline standard.`);
  }
  return standard;
}

/**
 * Returns a regional AQI standard (`in-naqi`, `us-aqi`, or `eu-aqi`).
 */
export function getRegionalAqiStandard(id: RegionalStandardId): RegionalAqiStandard {
  const standard = STANDARDS_CACHE[id];
  if (standard.kind === "guideline") {
    throw new Error(`Standard "${id}" is a guideline standard, not a regional AQI index.`);
  }
  return standard;
}

/**
 * Maps an ISO 3166-1 alpha-2 country code to the most appropriate regional AQI standard.
 * Defaults to `in-naqi` for India, `eu-aqi` for European countries, and `us-aqi` otherwise.
 */
export function getDefaultRegionalStandardForCountry(
  countryCode?: string | null
): RegionalStandardId {
  const code = countryCode?.trim().toUpperCase();
  if (!code) {
    return "in-naqi";
  }
  if (code === "IN") {
    return "in-naqi";
  }
  if (EU_COUNTRY_CODES.has(code)) {
    return "eu-aqi";
  }
  return "us-aqi";
}

/**
 * Returns true if a standard carries verified or populated threshold/breakpoint data
 * along with primary source provenance metadata.
 */
export function isStandardReady(standard: AirQualityStandard): boolean {
  if (!standard.source_url || !standard.version || !standard.retrievedAt) {
    return false;
  }
  if (standard.kind === "guideline") {
    return standard.thresholds.some((t) => t.limit !== null);
  }
  if (standard.kind === "aqi-linear") {
    return standard.categories.length > 0 && Object.keys(standard.breakpoints).length > 0;
  }
  return standard.categories.length > 0 && Object.keys(standard.pollutantBands).length > 0;
}
