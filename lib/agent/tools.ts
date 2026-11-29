import { z } from "zod";
import {
  getCurrentAir,
  getForecast48h,
  getHistoryStats,
  type CurrentAirResponse,
  type ForecastResponse,
  type HistoryStatsResponse,
  type SourceAdapterDeps,
} from "@/lib/sources";
import type { ConfidenceLevel } from "@/lib/sources/qc";
import type { AgentToolName, ChatRequest, KeyNumber } from "./schema";

export const GetCurrentAirToolInputSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  standardId: z.enum(["in-naqi", "us-aqi", "eu-aqi"]),
  mode: z.enum(["live", "demo"]),
  demoCity: z.enum(["bengaluru", "delhi"]).optional(),
});

export const GetForecastToolInputSchema = GetCurrentAirToolInputSchema;

export const GetHistoryStatsToolInputSchema = GetCurrentAirToolInputSchema.extend({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export interface ForecastWindowSummary {
  minPm25: number | null;
  maxPm25: number | null;
  minAqi: number | null;
  maxAqi: number | null;
  bestHourUtc: string | null;
  peakHourUtc: string | null;
}

export interface ExecutedToolBundle {
  toolsUsed: AgentToolName[];
  locationLabel: string;
  isDemo: boolean;
  demoNotice: string | null;
  dataAsOf: string;
  confidence: ConfidenceLevel;
  sources: string[];
  currentAir: CurrentAirResponse | null;
  forecast: ForecastResponse | null;
  forecastSummary: ForecastWindowSummary | null;
  historyStats: HistoryStatsResponse | null;
  historyError: string | null;
  keyNumbers: KeyNumber[];
}

const FORECAST_INTENT_RE =
  /\b(forecast|tomorrow|tonight|next|later|48|hour|hours|window|cleaner|improve|morning|evening|afternoon|outdoor|run|exercise)\b/i;

const HISTORY_INTENT_RE =
  /\b(history|historical|past|week|month|trend|exceed|exceedance|who|days|worst|average|mean|evidence|report|recent)\b/i;

/**
 * Selects which of the 3 Attempt 1 core tools (`get_current_air`, `get_forecast`, `get_history_stats`)
 * should run for a given user question.
 */
export function selectToolsForMessage(message: string): AgentToolName[] {
  const selected: AgentToolName[] = ["get_current_air"];
  if (FORECAST_INTENT_RE.test(message)) {
    selected.push("get_forecast");
  }
  if (HISTORY_INTENT_RE.test(message)) {
    selected.push("get_history_stats");
  }
  return selected;
}

function defaultRecent14DayRange(now: Date): { startDate: string; endDate: string } {
  const end = new Date(now);
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 13);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

function summarizeForecast(forecast: ForecastResponse): ForecastWindowSummary {
  let minPm25: number | null = null;
  let maxPm25: number | null = null;
  let minAqi: number | null = null;
  let maxAqi: number | null = null;
  let bestHourUtc: string | null = null;
  let peakHourUtc: string | null = null;

  for (const pt of forecast.points) {
    const val = pt.pm2_5.value;
    if (val !== null) {
      if (minPm25 === null || val < minPm25) {
        minPm25 = val;
        bestHourUtc = pt.ts;
      }
      if (maxPm25 === null || val > maxPm25) {
        maxPm25 = val;
        peakHourUtc = pt.ts;
      }
    }
    if (pt.aqi !== null) {
      minAqi = minAqi === null ? pt.aqi : Math.min(minAqi, pt.aqi);
      maxAqi = maxAqi === null ? pt.aqi : Math.max(maxAqi, pt.aqi);
    }
  }

  return { minPm25, maxPm25, minAqi, maxAqi, bestHourUtc, peakHourUtc };
}

/**
 * Executes the selected Attempt 1 tools (`get_current_air`, `get_forecast`, `get_history_stats`)
 * with Zod input validation and constructs normalized `keyNumbers` with source, freshness, and confidence.
 */
export async function executeSelectedTools(
  request: ChatRequest,
  deps: SourceAdapterDeps = {}
): Promise<ExecutedToolBundle> {
  const now = (deps.nowFn ?? (() => new Date()))();
  const toolsUsed = selectToolsForMessage(request.message);

  const baseInput = GetCurrentAirToolInputSchema.parse({
    lat: request.lat,
    lon: request.lon,
    standardId: request.standardId,
    mode: request.mode,
    ...(request.demoCity ? { demoCity: request.demoCity } : {}),
  });

  const currentAir = await getCurrentAir(baseInput, deps);

  let forecast: ForecastResponse | null = null;
  let forecastSummary: ForecastWindowSummary | null = null;
  if (toolsUsed.includes("get_forecast")) {
    const fInput = GetForecastToolInputSchema.parse(baseInput);
    forecast = await getForecast48h(fInput, deps);
    forecastSummary = summarizeForecast(forecast);
  }

  let historyStats: HistoryStatsResponse | null = null;
  let historyError: string | null = null;
  if (toolsUsed.includes("get_history_stats")) {
    const range = defaultRecent14DayRange(now);
    const hInput = GetHistoryStatsToolInputSchema.parse({
      ...baseInput,
      startDate: range.startDate,
      endDate: range.endDate,
    });
    try {
      historyStats = await getHistoryStats(hInput, deps);
    } catch (err) {
      historyError = err instanceof Error ? err.message : "Historical data unavailable.";
    }
  }

  const sources = Array.from(
    new Set(
      [
        currentAir.source,
        forecast?.source,
        historyStats?.source,
      ].filter((s): s is string => Boolean(s))
    )
  );

  const confidence: ConfidenceLevel =
    currentAir.confidence === "Low" ||
    forecast?.confidence === "Low" ||
    historyStats?.confidence === "Low"
      ? "Low"
      : currentAir.confidence;

  const keyNumbers: KeyNumber[] = [
    {
      label: `Current ${currentAir.aqi.provenance.shortName}`,
      value: currentAir.aqi.aqi,
      unit: currentAir.aqi.scale,
      source: currentAir.source,
      freshness: currentAir.freshness.label,
      confidence: currentAir.confidence,
    },
    {
      label: "Current PM2.5",
      value: currentAir.pollutants.pm2_5.value,
      unit: "ug/m3",
      source: currentAir.pollutants.pm2_5.source,
      freshness: currentAir.pollutants.pm2_5.freshness.label,
      confidence: currentAir.pollutants.pm2_5.confidence,
    },
    {
      label: "Current PM10",
      value: currentAir.pollutants.pm10.value,
      unit: "ug/m3",
      source: currentAir.pollutants.pm10.source,
      freshness: currentAir.pollutants.pm10.freshness.label,
      confidence: currentAir.pollutants.pm10.confidence,
    },
  ];

  if (forecast && forecastSummary) {
    keyNumbers.push({
      label: "48h PM2.5 Range",
      value: forecastSummary.maxPm25,
      unit: "ug/m3 peak",
      source: forecast.source,
      freshness: forecast.freshness.label,
      confidence: forecast.confidence,
    });
  }

  if (historyStats) {
    keyNumbers.push({
      label: "14-Day PM2.5 Mean",
      value: historyStats.summaries.pm2_5.mean,
      unit: "ug/m3",
      source: historyStats.source,
      freshness: historyStats.freshness.label,
      confidence: historyStats.confidence,
    });
    keyNumbers.push({
      label: "14-Day WHO Exceedance Hours",
      value: historyStats.summaries.pm2_5.exceedanceHoursWho24h,
      unit: "hours",
      source: historyStats.source,
      freshness: historyStats.freshness.label,
      confidence: historyStats.confidence,
    });
  }

  return {
    toolsUsed,
    locationLabel:
      request.label?.trim() || currentAir.location.label || `${currentAir.location.lat}, ${currentAir.location.lon}`,
    isDemo: currentAir.isDemo || Boolean(forecast?.isDemo) || Boolean(historyStats?.isDemo),
    demoNotice: currentAir.demoNotice ?? forecast?.demoNotice ?? historyStats?.demoNotice ?? null,
    dataAsOf: currentAir.dataAsOf,
    confidence,
    sources,
    currentAir,
    forecast,
    forecastSummary,
    historyStats,
    historyError,
    keyNumbers,
  };
}
