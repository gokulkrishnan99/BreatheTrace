import { z } from "zod";
import { getDefaultCacheStore, makeGridCellKey, roundCoordToGrid, type CacheStore } from "@/lib/cache";
import {
  compareAgainstBenchmarks,
  computeAqi,
  getStandard,
  type AqiComputationResult,
  type PollutantCode,
  type PollutantReadingsMap,
  type RegionalStandardId,
  type ThresholdExceedanceResult,
} from "@/lib/standards";
import {
  DEMO_NOTICE,
  generateDemoCurrentValues,
  generateDemoHourlySeries,
  nearestDemoCity,
  resolveDemoCity,
  type DemoCityId,
} from "./demo";
import {
  assessConfidence,
  assessFreshness,
  flagStuckSeries,
  qcConcentration,
  type ConfidenceLevel,
  type FreshnessMeta,
  type QcFlag,
} from "./qc";
import { CircuitBreaker, fetchJsonWithResilience, UpstreamError } from "./resilience";

export const OPEN_METEO_AIR_QUALITY_URL =
  "https://air-quality-api.open-meteo.com/v1/air-quality";
export const OPEN_METEO_SOURCE_LABEL = "Open-Meteo Air Quality (CAMS/ECMWF model estimate)";

const CURRENT_FRESH_TTL_MS = 10 * 60 * 1000; // 10 minutes
const FORECAST_FRESH_TTL_MS = 15 * 60 * 1000; // 15 minutes
const HISTORY_FRESH_TTL_MS = 30 * 60 * 1000; // 30 minutes
const STALE_FALLBACK_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const POLLUTANTS: ReadonlyArray<PollutantCode> = [
  "pm2_5",
  "pm10",
  "no2",
  "o3",
  "so2",
  "co",
];

const OPEN_METEO_POLLUTANT_FIELDS = [
  "pm2_5",
  "pm10",
  "nitrogen_dioxide",
  "ozone",
  "sulphur_dioxide",
  "carbon_monoxide",
] as const;

const CurrentPayloadSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  current: z.object({
    time: z.string(),
    pm2_5: z.number().nullable().optional(),
    pm10: z.number().nullable().optional(),
    nitrogen_dioxide: z.number().nullable().optional(),
    ozone: z.number().nullable().optional(),
    sulphur_dioxide: z.number().nullable().optional(),
    carbon_monoxide: z.number().nullable().optional(),
  }),
});

const HourlyPayloadSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  hourly: z.object({
    time: z.array(z.string()),
    pm2_5: z.array(z.number().nullable()).optional(),
    pm10: z.array(z.number().nullable()).optional(),
    nitrogen_dioxide: z.array(z.number().nullable()).optional(),
    ozone: z.array(z.number().nullable()).optional(),
    sulphur_dioxide: z.array(z.number().nullable()).optional(),
    carbon_monoxide: z.array(z.number().nullable()).optional(),
  }),
});

export type DataOrigin = "live" | "cache" | "stale_cache" | "demo" | "demo_fallback";

export interface SourceAdapterDeps {
  cache?: CacheStore;
  fetchImpl?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  circuitBreaker?: CircuitBreaker;
  nowFn?: () => Date;
}

export interface PollutantMetric {
  pollutant: PollutantCode;
  value: number | null;
  unit: "ug/m3";
  qcFlag: QcFlag;
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
  confidenceReason: string;
  benchmarks: ThresholdExceedanceResult[];
}

export interface CurrentAirResponse {
  apiVersion: "1.0.0";
  generatedAt: string;
  dataAsOf: string;
  dataOrigin: DataOrigin;
  isDemo: boolean;
  demoNotice: string | null;
  location: {
    lat: number;
    lon: number;
    cellId: string;
    label?: string;
  };
  standardId: RegionalStandardId;
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
  confidenceReason: string;
  aqi: AqiComputationResult;
  pollutants: Record<PollutantCode, PollutantMetric>;
  fallbackWarning?: string;
}

export interface ForecastPoint {
  ts: string;
  pm2_5: { value: number | null; lo: number | null; hi: number | null; unit: "ug/m3" };
  pm10: { value: number | null; lo: number | null; hi: number | null; unit: "ug/m3" };
  no2: { value: number | null; lo: number | null; hi: number | null; unit: "ug/m3" };
  o3: { value: number | null; lo: number | null; hi: number | null; unit: "ug/m3" };
  so2: { value: number | null; lo: number | null; hi: number | null; unit: "ug/m3" };
  co: { value: number | null; lo: number | null; hi: number | null; unit: "ug/m3" };
  aqi: number | null;
  aqiCategoryLabel: string | null;
  dominantPollutant: PollutantCode | null;
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
}

export interface ForecastResponse {
  apiVersion: "1.0.0";
  generatedAt: string;
  dataAsOf: string;
  dataOrigin: DataOrigin;
  isDemo: boolean;
  demoNotice: string | null;
  location: {
    lat: number;
    lon: number;
    cellId: string;
    label?: string;
  };
  standardId: RegionalStandardId;
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
  confidenceReason: string;
  uncertaintyNote: string;
  points: ForecastPoint[];
  fallbackWarning?: string;
}

export interface HistoryPollutantSummary {
  pollutant: PollutantCode;
  unit: "ug/m3";
  n: number;
  expectedHours: number;
  completenessPct: number;
  mean: number | null;
  p50: number | null;
  p90: number | null;
  max: number | null;
  qcFlaggedCount: number;
  exceedanceHoursWho24h: number;
  exceedanceHoursRegional24h: number;
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
}

export interface HistoryStatsResponse {
  apiVersion: "1.0.0";
  generatedAt: string;
  dataAsOf: string;
  dataOrigin: DataOrigin;
  isDemo: boolean;
  demoNotice: string | null;
  location: {
    lat: number;
    lon: number;
    cellId: string;
    label?: string;
  };
  startDate: string;
  endDate: string;
  standardId: RegionalStandardId;
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
  confidenceReason: string;
  overallCompletenessPct: number;
  insufficientData: boolean;
  summaries: Record<PollutantCode, HistoryPollutantSummary>;
  fallbackWarning?: string;
}

const sharedOpenMeteoBreaker = new CircuitBreaker({
  failureThreshold: 3,
  cooldownMs: 30_000,
});

/**
 * Resets the shared Open-Meteo circuit breaker (useful in tests).
 */
export function resetOpenMeteoCircuitBreaker(): void {
  sharedOpenMeteoBreaker.reset();
}

function normalizeOpenMeteoUtcIso(rawTime: string): string {
  // Open-Meteo returns ISO strings without trailing 'Z' when timezone=UTC (e.g. 2026-11-29T12:00)
  const candidate = rawTime.endsWith("Z") ? rawTime : `${rawTime}:00Z`.replace(/:00:00Z$/, ":00Z");
  const parsed = Date.parse(candidate);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }
  const fallback = Date.parse(rawTime);
  return Number.isNaN(fallback) ? rawTime : new Date(fallback).toISOString();
}

function extractRawField(
  record: {
    pm2_5?: number | null | undefined;
    pm10?: number | null | undefined;
    nitrogen_dioxide?: number | null | undefined;
    ozone?: number | null | undefined;
    sulphur_dioxide?: number | null | undefined;
    carbon_monoxide?: number | null | undefined;
  },
  pollutant: PollutantCode
): number | null | undefined {
  switch (pollutant) {
    case "pm2_5":
      return record.pm2_5;
    case "pm10":
      return record.pm10;
    case "no2":
      return record.nitrogen_dioxide;
    case "o3":
      return record.ozone;
    case "so2":
      return record.sulphur_dioxide;
    case "co":
      return record.carbon_monoxide;
  }
}

function extractSeriesField(
  hourly: z.infer<typeof HourlyPayloadSchema>["hourly"],
  pollutant: PollutantCode
): Array<number | null> {
  switch (pollutant) {
    case "pm2_5":
      return hourly.pm2_5 ?? [];
    case "pm10":
      return hourly.pm10 ?? [];
    case "no2":
      return hourly.nitrogen_dioxide ?? [];
    case "o3":
      return hourly.ozone ?? [];
    case "so2":
      return hourly.sulphur_dioxide ?? [];
    case "co":
      return hourly.carbon_monoxide ?? [];
  }
}

function buildCurrentAirFromValues(input: {
  rawValues: Record<PollutantCode, number | null | undefined>;
  dataAsOf: string;
  now: Date;
  lat: number;
  lon: number;
  cellId: string;
  label?: string;
  standardId: RegionalStandardId;
  dataOrigin: DataOrigin;
  isDemo: boolean;
  demoNotice: string | null;
  source: string;
  fallbackWarning?: string;
}): CurrentAirResponse {
  const freshness = assessFreshness(input.dataAsOf, input.now);

  const qcResults = {} as Record<PollutantCode, { valid: boolean; value: number | null; flag: QcFlag }>;
  const readings: PollutantReadingsMap = {};
  let validCount = 0;
  let hasQcWarnings = false;

  for (const pollutant of POLLUTANTS) {
    const qc = qcConcentration(pollutant, input.rawValues[pollutant]);
    qcResults[pollutant] = qc;
    if (qc.valid && qc.value !== null) {
      validCount += 1;
      readings[pollutant] = { value: qc.value, unit: "ug/m3" };
    } else if (qc.flag !== "missing") {
      hasQcWarnings = true;
    }
  }

  const completenessRatio = validCount / POLLUTANTS.length;
  const conf = assessConfidence({
    isDemo: input.isDemo,
    isStale: freshness.isStale || input.dataOrigin === "stale_cache",
    completenessRatio,
    hasQcWarnings,
  });

  const aqi = computeAqi(readings, input.standardId);
  const pollutants = {} as Record<PollutantCode, PollutantMetric>;

  for (const pollutant of POLLUTANTS) {
    const qc = qcResults[pollutant];
    const benchmarks =
      qc.valid && qc.value !== null
        ? compareAgainstBenchmarks(
            pollutant,
            qc.value,
            "ug/m3",
            pollutant === "o3" || pollutant === "co" ? "8h" : "24h",
            input.standardId
          )
        : [];

    pollutants[pollutant] = {
      pollutant,
      value: qc.value,
      unit: "ug/m3",
      qcFlag: qc.flag,
      source: input.source,
      freshness,
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      benchmarks,
    };
  }

  return {
    apiVersion: "1.0.0",
    generatedAt: input.now.toISOString(),
    dataAsOf: freshness.dataAsOf,
    dataOrigin: input.dataOrigin,
    isDemo: input.isDemo,
    demoNotice: input.demoNotice,
    location: {
      lat: input.lat,
      lon: input.lon,
      cellId: input.cellId,
      ...(input.label ? { label: input.label } : {}),
    },
    standardId: input.standardId,
    source: input.source,
    freshness,
    confidence: conf.confidence,
    confidenceReason: conf.reason,
    aqi,
    pollutants,
    ...(input.fallbackWarning ? { fallbackWarning: input.fallbackWarning } : {}),
  };
}

export interface GetCurrentAirParams {
  lat: number;
  lon: number;
  standardId?: RegionalStandardId;
  mode?: "live" | "demo";
  demoCity?: DemoCityId | string;
}

/**
 * Fetches current air quality metrics for a location with ~1 km caching and
 * `live -> stale cache -> labelled demo fallback` resilience.
 */
export async function getCurrentAir(
  params: GetCurrentAirParams,
  deps: SourceAdapterDeps = {}
): Promise<CurrentAirResponse> {
  const now = (deps.nowFn ?? (() => new Date()))();
  const standardId = params.standardId ?? "in-naqi";

  if (params.mode === "demo") {
    const city = resolveDemoCity(params.demoCity);
    const demo = generateDemoCurrentValues(city.id, now);
    const cell = roundCoordToGrid(city.lat, city.lon);
    return buildCurrentAirFromValues({
      rawValues: demo.values,
      dataAsOf: demo.dataAsOf,
      now,
      lat: cell.lat,
      lon: cell.lon,
      cellId: cell.cellId,
      label: city.name,
      standardId,
      dataOrigin: "demo",
      isDemo: true,
      demoNotice: DEMO_NOTICE,
      source: DEMO_NOTICE,
    });
  }

  const cell = roundCoordToGrid(params.lat, params.lon);
  const cache = deps.cache ?? getDefaultCacheStore();
  const cacheKey = makeGridCellKey("air-current", cell.lat, cell.lon, standardId);

  const cached = await cache.get<CurrentAirResponse>(cacheKey, now.getTime());
  if (cached?.state === "fresh") {
    const refreshedFreshness = assessFreshness(cached.entry.value.dataAsOf, now);
    return {
      ...cached.entry.value,
      generatedAt: now.toISOString(),
      dataOrigin: "cache",
      freshness: refreshedFreshness,
    };
  }

  const url = new URL(OPEN_METEO_AIR_QUALITY_URL);
  url.searchParams.set("latitude", String(cell.lat));
  url.searchParams.set("longitude", String(cell.lon));
  url.searchParams.set("current", OPEN_METEO_POLLUTANT_FIELDS.join(","));
  url.searchParams.set("timezone", "UTC");

  try {
    const payload = await fetchJsonWithResilience(url.toString(), {
      upstream: "open-meteo-air-quality",
      schema: CurrentPayloadSchema,
      circuitBreaker: deps.circuitBreaker ?? sharedOpenMeteoBreaker,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.sleepFn ? { sleepFn: deps.sleepFn } : {}),
    });

    const dataAsOf = normalizeOpenMeteoUtcIso(payload.current.time);
    const rawValues = {} as Record<PollutantCode, number | null | undefined>;
    for (const pollutant of POLLUTANTS) {
      rawValues[pollutant] = extractRawField(payload.current, pollutant);
    }

    const result = buildCurrentAirFromValues({
      rawValues,
      dataAsOf,
      now,
      lat: cell.lat,
      lon: cell.lon,
      cellId: cell.cellId,
      standardId,
      dataOrigin: "live",
      isDemo: false,
      demoNotice: null,
      source: OPEN_METEO_SOURCE_LABEL,
    });

    await cache.set(cacheKey, result, CURRENT_FRESH_TTL_MS, STALE_FALLBACK_TTL_MS, now.getTime());
    return result;
  } catch (error) {
    const reason = error instanceof UpstreamError ? error.message : "Open-Meteo upstream unavailable.";
    if (cached?.state === "stale") {
      const staleFreshness = assessFreshness(cached.entry.value.dataAsOf, now);
      const staleConf = assessConfidence({
        isDemo: false,
        isStale: true,
        completenessRatio: 1,
        hasQcWarnings: false,
      });
      const updatedPollutants = { ...cached.entry.value.pollutants };
      for (const p of POLLUTANTS) {
        updatedPollutants[p] = {
          ...updatedPollutants[p],
          freshness: staleFreshness,
          confidence: staleConf.confidence,
          confidenceReason: staleConf.reason,
        };
      }
      return {
        ...cached.entry.value,
        generatedAt: now.toISOString(),
        dataOrigin: "stale_cache",
        freshness: staleFreshness,
        confidence: staleConf.confidence,
        confidenceReason: staleConf.reason,
        pollutants: updatedPollutants,
        fallbackWarning: `Live Open-Meteo fetch failed (${reason}); showing cached snapshot labelled stale.`,
      };
    }

    const fallbackCity = nearestDemoCity(cell.lat, cell.lon);
    const demo = generateDemoCurrentValues(fallbackCity.id, now);
    return buildCurrentAirFromValues({
      rawValues: demo.values,
      dataAsOf: demo.dataAsOf,
      now,
      lat: cell.lat,
      lon: cell.lon,
      cellId: cell.cellId,
      label: `${fallbackCity.name} fallback`,
      standardId,
      dataOrigin: "demo_fallback",
      isDemo: true,
      demoNotice: DEMO_NOTICE,
      source: DEMO_NOTICE,
      fallbackWarning: `Live Open-Meteo fetch failed (${reason}) and no cached snapshot was available; showing labelled illustrative demo fallback.`,
    });
  }
}

function buildForecastPoint(input: {
  ts: string;
  hourOffset: number;
  rawValues: Record<PollutantCode, number | null | undefined>;
  standardId: RegionalStandardId;
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
}): ForecastPoint {
  // Analytical uncertainty band widens linearly from ±15% at hour 0 to ±35% at hour 48.
  const relSpread = 0.15 + Math.min(48, Math.max(0, input.hourOffset)) * (0.2 / 48);

  const readings: PollutantReadingsMap = {};
  const bandFor = (pollutant: PollutantCode) => {
    const qc = qcConcentration(pollutant, input.rawValues[pollutant]);
    if (!qc.valid || qc.value === null) {
      return { value: null, lo: null, hi: null, unit: "ug/m3" as const };
    }
    readings[pollutant] = { value: qc.value, unit: "ug/m3" };
    const halfWidth = Math.max(pollutant === "pm2_5" ? 2 : 0.5, qc.value * relSpread);
    return {
      value: Number(qc.value.toFixed(1)),
      lo: Number(Math.max(0, qc.value - halfWidth).toFixed(1)),
      hi: Number((qc.value + halfWidth).toFixed(1)),
      unit: "ug/m3" as const,
    };
  };

  const pm2_5 = bandFor("pm2_5");
  const pm10 = bandFor("pm10");
  const no2 = bandFor("no2");
  const o3 = bandFor("o3");
  const so2 = bandFor("so2");
  const co = bandFor("co");
  const aqi = computeAqi(readings, input.standardId);

  return {
    ts: input.ts,
    pm2_5,
    pm10,
    no2,
    o3,
    so2,
    co,
    aqi: aqi.aqi,
    aqiCategoryLabel: aqi.category?.label ?? null,
    dominantPollutant: aqi.dominantPollutant,
    source: input.source,
    freshness: input.freshness,
    confidence: input.confidence,
  };
}

/**
 * Fetches a 48-hour hourly forecast with analytical uncertainty bands and fallback chain.
 */
export async function getForecast48h(
  params: GetCurrentAirParams,
  deps: SourceAdapterDeps = {}
): Promise<ForecastResponse> {
  const now = (deps.nowFn ?? (() => new Date()))();
  const standardId = params.standardId ?? "in-naqi";
  const uncertaintyNote =
    "Model uncertainty envelope (±15% at hour 0 widening to ±35% at hour 48; uncalibrated Attempt 1 baseline).";

  if (params.mode === "demo") {
    const city = resolveDemoCity(params.demoCity);
    const cell = roundCoordToGrid(city.lat, city.lon);
    const startMs = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
    const series = generateDemoHourlySeries(city.id, startMs, startMs + 47 * 3_600_000);
    const freshness = assessFreshness(new Date(startMs).toISOString(), now);
    const conf = assessConfidence({
      isDemo: true,
      isStale: false,
      completenessRatio: 1,
      hasQcWarnings: false,
    });
    return {
      apiVersion: "1.0.0",
      generatedAt: now.toISOString(),
      dataAsOf: freshness.dataAsOf,
      dataOrigin: "demo",
      isDemo: true,
      demoNotice: DEMO_NOTICE,
      location: { lat: cell.lat, lon: cell.lon, cellId: cell.cellId, label: city.name },
      standardId,
      source: DEMO_NOTICE,
      freshness,
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      uncertaintyNote,
      points: series.map((pt, idx) =>
        buildForecastPoint({
          ts: pt.ts,
          hourOffset: idx,
          rawValues: pt.values,
          standardId,
          source: DEMO_NOTICE,
          freshness,
          confidence: conf.confidence,
        })
      ),
    };
  }

  const cell = roundCoordToGrid(params.lat, params.lon);
  const cache = deps.cache ?? getDefaultCacheStore();
  const cacheKey = makeGridCellKey("air-forecast-48h", cell.lat, cell.lon, standardId);
  const cached = await cache.get<ForecastResponse>(cacheKey, now.getTime());

  if (cached?.state === "fresh") {
    const freshness = assessFreshness(cached.entry.value.dataAsOf, now);
    return {
      ...cached.entry.value,
      generatedAt: now.toISOString(),
      dataOrigin: "cache",
      freshness,
    };
  }

  const url = new URL(OPEN_METEO_AIR_QUALITY_URL);
  url.searchParams.set("latitude", String(cell.lat));
  url.searchParams.set("longitude", String(cell.lon));
  url.searchParams.set("hourly", OPEN_METEO_POLLUTANT_FIELDS.join(","));
  url.searchParams.set("forecast_days", "2");
  url.searchParams.set("timezone", "UTC");

  try {
    const payload = await fetchJsonWithResilience(url.toString(), {
      upstream: "open-meteo-forecast",
      schema: HourlyPayloadSchema,
      circuitBreaker: deps.circuitBreaker ?? sharedOpenMeteoBreaker,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.sleepFn ? { sleepFn: deps.sleepFn } : {}),
    });

    const times = payload.hourly.time.slice(0, 48);
    const dataAsOf = now.toISOString();
    const freshness = assessFreshness(dataAsOf, now);
    const conf = assessConfidence({
      isDemo: false,
      isStale: false,
      completenessRatio: times.length / 48,
      hasQcWarnings: false,
    });

    const points: ForecastPoint[] = times.map((rawTs, idx) => {
      const rawValues = {} as Record<PollutantCode, number | null | undefined>;
      for (const pollutant of POLLUTANTS) {
        rawValues[pollutant] = extractSeriesField(payload.hourly, pollutant)[idx];
      }
      return buildForecastPoint({
        ts: normalizeOpenMeteoUtcIso(rawTs),
        hourOffset: idx,
        rawValues,
        standardId,
        source: OPEN_METEO_SOURCE_LABEL,
        freshness,
        confidence: conf.confidence,
      });
    });

    const response: ForecastResponse = {
      apiVersion: "1.0.0",
      generatedAt: now.toISOString(),
      dataAsOf: freshness.dataAsOf,
      dataOrigin: "live",
      isDemo: false,
      demoNotice: null,
      location: { lat: cell.lat, lon: cell.lon, cellId: cell.cellId },
      standardId,
      source: OPEN_METEO_SOURCE_LABEL,
      freshness,
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      uncertaintyNote,
      points,
    };

    await cache.set(cacheKey, response, FORECAST_FRESH_TTL_MS, STALE_FALLBACK_TTL_MS, now.getTime());
    return response;
  } catch (error) {
    const reason = error instanceof UpstreamError ? error.message : "Open-Meteo forecast unavailable.";
    if (cached?.state === "stale") {
      const staleFreshness = assessFreshness(cached.entry.value.dataAsOf, now);
      const staleConf = assessConfidence({
        isDemo: false,
        isStale: true,
        completenessRatio: 1,
        hasQcWarnings: false,
      });
      return {
        ...cached.entry.value,
        generatedAt: now.toISOString(),
        dataOrigin: "stale_cache",
        freshness: staleFreshness,
        confidence: staleConf.confidence,
        confidenceReason: staleConf.reason,
        fallbackWarning: `Live forecast fetch failed (${reason}); showing cached forecast labelled stale.`,
      };
    }

    const fallbackCity = nearestDemoCity(cell.lat, cell.lon);
    const startMs = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
    const series = generateDemoHourlySeries(fallbackCity.id, startMs, startMs + 47 * 3_600_000);
    const freshness = assessFreshness(new Date(startMs).toISOString(), now);
    const conf = assessConfidence({
      isDemo: true,
      isStale: false,
      completenessRatio: 1,
      hasQcWarnings: false,
    });
    return {
      apiVersion: "1.0.0",
      generatedAt: now.toISOString(),
      dataAsOf: freshness.dataAsOf,
      dataOrigin: "demo_fallback",
      isDemo: true,
      demoNotice: DEMO_NOTICE,
      location: {
        lat: cell.lat,
        lon: cell.lon,
        cellId: cell.cellId,
        label: `${fallbackCity.name} fallback`,
      },
      standardId,
      source: DEMO_NOTICE,
      freshness,
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      uncertaintyNote,
      points: series.map((pt, idx) =>
        buildForecastPoint({
          ts: pt.ts,
          hourOffset: idx,
          rawValues: pt.values,
          standardId,
          source: DEMO_NOTICE,
          freshness,
          confidence: conf.confidence,
        })
      ),
      fallbackWarning: `Live forecast fetch failed (${reason}) and no cached forecast was available; showing labelled illustrative demo fallback.`,
    };
  }
}

export interface GetHistoryStatsParams {
  lat: number;
  lon: number;
  startDate: string;
  endDate: string;
  standardId?: RegionalStandardId;
  mode?: "live" | "demo";
  demoCity?: DemoCityId | string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateHistoryDateRange(startDate: string, endDate: string): {
  startMs: number;
  endMs: number;
  expectedHours: number;
} {
  if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
    throw new RangeError("startDate and endDate must be formatted as YYYY-MM-DD.");
  }
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T23:00:00.000Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) {
    throw new RangeError("Invalid date range: startDate must be on or before endDate.");
  }
  const totalDays = Math.floor((endMs - startMs) / 86_400_000) + 1;
  if (totalDays > 90) {
    throw new RangeError("Historical query window cannot exceed 90 days in Attempt 1.");
  }
  return {
    startMs,
    endMs,
    expectedHours: totalDays * 24,
  };
}

function percentile(sortedAsc: ReadonlyArray<number>, p: number): number | null {
  if (sortedAsc.length === 0) {
    return null;
  }
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1)
  );
  return sortedAsc[idx] ?? null;
}

function find24hLimitUgM3(
  standardId: "who-2021" | RegionalStandardId,
  pollutant: PollutantCode
): number | null {
  const std = getStandard(standardId);
  const thresholds =
    std.kind === "guideline" ? std.thresholds : std.kind === "aqi-linear" ? std.thresholds ?? [] : [];
  const match = thresholds.find(
    (t) => t.pollutant === pollutant && (t.averagingPeriod === "24h" || t.averagingPeriod === "8h") && t.limit !== null
  );
  if (!match || match.limit === null) {
    return null;
  }
  return match.unit === "mg/m3" ? match.limit * 1000 : match.limit;
}

function summarizeHistorySeries(input: {
  seriesByPollutant: Record<PollutantCode, Array<number | null>>;
  expectedHours: number;
  startDate: string;
  endDate: string;
  standardId: RegionalStandardId;
  lat: number;
  lon: number;
  cellId: string;
  label?: string;
  dataAsOf: string;
  now: Date;
  dataOrigin: DataOrigin;
  isDemo: boolean;
  demoNotice: string | null;
  source: string;
  fallbackWarning?: string;
}): HistoryStatsResponse {
  const freshness = assessFreshness(input.dataAsOf, input.now);
  const summaries = {} as Record<PollutantCode, HistoryPollutantSummary>;
  let completenessSum = 0;
  let anyQcWarnings = false;

  for (const pollutant of POLLUTANTS) {
    const rawArr = input.seriesByPollutant[pollutant];
    const stuckMask = flagStuckSeries(rawArr);
    const validValues: number[] = [];
    let qcFlaggedCount = 0;

    for (let i = 0; i < rawArr.length; i++) {
      if (stuckMask[i]) {
        qcFlaggedCount += 1;
        continue;
      }
      const qc = qcConcentration(pollutant, rawArr[i]);
      if (qc.valid && qc.value !== null) {
        validValues.push(qc.value);
      } else if (qc.flag !== "missing") {
        qcFlaggedCount += 1;
      }
    }

    if (qcFlaggedCount > 0) {
      anyQcWarnings = true;
    }

    const sorted = [...validValues].sort((a, b) => a - b);
    const n = validValues.length;
    const completenessPct = Number(
      Math.min(100, (n / Math.max(1, input.expectedHours)) * 100).toFixed(1)
    );
    completenessSum += completenessPct;

    const whoLimit = find24hLimitUgM3("who-2021", pollutant);
    const regionalLimit = find24hLimitUgM3(input.standardId, pollutant);

    const mean =
      n > 0 ? Number((validValues.reduce((acc, v) => acc + v, 0) / n).toFixed(2)) : null;
    const p50 = percentile(sorted, 50);
    const p90 = percentile(sorted, 90);
    const max = sorted.length > 0 ? sorted[sorted.length - 1]! : null;

    const conf = assessConfidence({
      isDemo: input.isDemo,
      isStale: freshness.isStale || input.dataOrigin === "stale_cache",
      completenessRatio: n / Math.max(1, input.expectedHours),
      hasQcWarnings: qcFlaggedCount > 0,
    });

    summaries[pollutant] = {
      pollutant,
      unit: "ug/m3",
      n,
      expectedHours: input.expectedHours,
      completenessPct,
      mean,
      p50: p50 !== null ? Number(p50.toFixed(2)) : null,
      p90: p90 !== null ? Number(p90.toFixed(2)) : null,
      max: max !== null ? Number(max.toFixed(2)) : null,
      qcFlaggedCount,
      exceedanceHoursWho24h:
        whoLimit !== null ? validValues.filter((v) => v > whoLimit).length : 0,
      exceedanceHoursRegional24h:
        regionalLimit !== null ? validValues.filter((v) => v > regionalLimit).length : 0,
      source: input.source,
      freshness,
      confidence: conf.confidence,
    };
  }

  const overallCompletenessPct = Number((completenessSum / POLLUTANTS.length).toFixed(1));
  const overallConf = assessConfidence({
    isDemo: input.isDemo,
    isStale: freshness.isStale || input.dataOrigin === "stale_cache",
    completenessRatio: overallCompletenessPct / 100,
    hasQcWarnings: anyQcWarnings,
  });

  return {
    apiVersion: "1.0.0",
    generatedAt: input.now.toISOString(),
    dataAsOf: freshness.dataAsOf,
    dataOrigin: input.dataOrigin,
    isDemo: input.isDemo,
    demoNotice: input.demoNotice,
    location: {
      lat: input.lat,
      lon: input.lon,
      cellId: input.cellId,
      ...(input.label ? { label: input.label } : {}),
    },
    startDate: input.startDate,
    endDate: input.endDate,
    standardId: input.standardId,
    source: input.source,
    freshness,
    confidence: overallConf.confidence,
    confidenceReason: overallConf.reason,
    overallCompletenessPct,
    insufficientData: overallCompletenessPct < 70,
    summaries,
    ...(input.fallbackWarning ? { fallbackWarning: input.fallbackWarning } : {}),
  };
}

/**
 * Fetches hourly historical statistics up to 90 days.
 * In live mode, uses cache -> Open-Meteo -> stale cache, and raises an explicit
 * `UpstreamError` if both upstream and cache fail (never fabricates live history).
 */
export async function getHistoryStats(
  params: GetHistoryStatsParams,
  deps: SourceAdapterDeps = {}
): Promise<HistoryStatsResponse> {
  const now = (deps.nowFn ?? (() => new Date()))();
  const standardId = params.standardId ?? "in-naqi";
  const range = validateHistoryDateRange(params.startDate, params.endDate);

  if (params.mode === "demo") {
    const city = resolveDemoCity(params.demoCity);
    const cell = roundCoordToGrid(city.lat, city.lon);
    const series = generateDemoHourlySeries(city.id, range.startMs, range.endMs);
    const seriesByPollutant = {} as Record<PollutantCode, Array<number | null>>;
    for (const pollutant of POLLUTANTS) {
      seriesByPollutant[pollutant] = series.map((pt) => pt.values[pollutant]);
    }
    const dataAsOf = series[series.length - 1]?.ts ?? now.toISOString();
    return summarizeHistorySeries({
      seriesByPollutant,
      expectedHours: range.expectedHours,
      startDate: params.startDate,
      endDate: params.endDate,
      standardId,
      lat: cell.lat,
      lon: cell.lon,
      cellId: cell.cellId,
      label: city.name,
      dataAsOf,
      now,
      dataOrigin: "demo",
      isDemo: true,
      demoNotice: DEMO_NOTICE,
      source: DEMO_NOTICE,
    });
  }

  const cell = roundCoordToGrid(params.lat, params.lon);
  const cache = deps.cache ?? getDefaultCacheStore();
  const cacheKey = makeGridCellKey(
    "air-history",
    cell.lat,
    cell.lon,
    `${params.startDate}_${params.endDate}_${standardId}`
  );
  const cached = await cache.get<HistoryStatsResponse>(cacheKey, now.getTime());

  if (cached?.state === "fresh") {
    const freshness = assessFreshness(cached.entry.value.dataAsOf, now);
    return {
      ...cached.entry.value,
      generatedAt: now.toISOString(),
      dataOrigin: "cache",
      freshness,
    };
  }

  const url = new URL(OPEN_METEO_AIR_QUALITY_URL);
  url.searchParams.set("latitude", String(cell.lat));
  url.searchParams.set("longitude", String(cell.lon));
  url.searchParams.set("hourly", OPEN_METEO_POLLUTANT_FIELDS.join(","));
  url.searchParams.set("start_date", params.startDate);
  url.searchParams.set("end_date", params.endDate);
  url.searchParams.set("timezone", "UTC");

  try {
    const payload = await fetchJsonWithResilience(url.toString(), {
      upstream: "open-meteo-history",
      schema: HourlyPayloadSchema,
      circuitBreaker: deps.circuitBreaker ?? sharedOpenMeteoBreaker,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.sleepFn ? { sleepFn: deps.sleepFn } : {}),
    });

    const seriesByPollutant = {} as Record<PollutantCode, Array<number | null>>;
    for (const pollutant of POLLUTANTS) {
      seriesByPollutant[pollutant] = extractSeriesField(payload.hourly, pollutant);
    }

    const lastTime = payload.hourly.time[payload.hourly.time.length - 1];
    const dataAsOf = lastTime ? normalizeOpenMeteoUtcIso(lastTime) : now.toISOString();

    const result = summarizeHistorySeries({
      seriesByPollutant,
      expectedHours: range.expectedHours,
      startDate: params.startDate,
      endDate: params.endDate,
      standardId,
      lat: cell.lat,
      lon: cell.lon,
      cellId: cell.cellId,
      dataAsOf,
      now,
      dataOrigin: "live",
      isDemo: false,
      demoNotice: null,
      source: OPEN_METEO_SOURCE_LABEL,
    });

    await cache.set(cacheKey, result, HISTORY_FRESH_TTL_MS, STALE_FALLBACK_TTL_MS, now.getTime());
    return result;
  } catch (error) {
    if (cached?.state === "stale") {
      const staleFreshness = assessFreshness(cached.entry.value.dataAsOf, now);
      const staleConf = assessConfidence({
        isDemo: false,
        isStale: true,
        completenessRatio: cached.entry.value.overallCompletenessPct / 100,
        hasQcWarnings: false,
      });
      const reason = error instanceof UpstreamError ? error.message : "Open-Meteo history unavailable.";
      return {
        ...cached.entry.value,
        generatedAt: now.toISOString(),
        dataOrigin: "stale_cache",
        freshness: staleFreshness,
        confidence: staleConf.confidence,
        confidenceReason: staleConf.reason,
        fallbackWarning: `Live history fetch failed (${reason}); showing cached historical snapshot labelled stale.`,
      };
    }

    throw error instanceof UpstreamError
      ? error
      : new UpstreamError(
          "NETWORK_ERROR",
          "open-meteo-history",
          "Unable to fetch historical air quality data from Open-Meteo."
        );
  }
}
