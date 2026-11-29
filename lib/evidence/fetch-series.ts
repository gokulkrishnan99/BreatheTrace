import { z } from "zod";
import { roundCoordToGrid } from "@/lib/cache";
import {
  DEMO_NOTICE,
  generateDemoHourlySeries,
  OPEN_METEO_AIR_QUALITY_URL,
  OPEN_METEO_SOURCE_LABEL,
  resolveDemoCity,
} from "@/lib/sources";
import { fetchJsonWithResilience } from "@/lib/sources/resilience";
import type { FrozenHourlyRecord } from "./types";

const OpenMeteoHistorySeriesSchema = z.object({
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

function normalizeUtcIso(rawTime: string): string {
  const candidate = rawTime.endsWith("Z") ? rawTime : `${rawTime}:00Z`.replace(/:00:00Z$/, ":00Z");
  const parsed = Date.parse(candidate);
  return Number.isNaN(parsed) ? new Date(rawTime).toISOString() : new Date(parsed).toISOString();
}

export interface FetchReportSeriesInput {
  lat: number;
  lon: number;
  startDate: string;
  endDate: string;
  mode: "live" | "demo";
  demoCity?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Retrieves hourly pollutant records to freeze inside an Evidence Pack snapshot.
 * In `demo` mode, generates deterministic fixtures labelled with `DEMO_NOTICE`.
 * In `live` mode, fetches directly from Open-Meteo (never falls back silently to demo data).
 */
export async function fetchFrozenHourlySeries(input: FetchReportSeriesInput): Promise<{
  hourlySeries: FrozenHourlyRecord[];
  sourceLabels: string[];
  isDemo: boolean;
  demoNotice: string | null;
}> {
  if (input.mode === "demo") {
    const city = resolveDemoCity(input.demoCity);
    const startMs = Date.parse(`${input.startDate}T00:00:00.000Z`);
    const endMs = Date.parse(`${input.endDate}T23:00:00.000Z`);
    const series = generateDemoHourlySeries(city.id, startMs, endMs);
    return {
      hourlySeries: series.map((pt) => ({
        ts: pt.ts,
        pm2_5: pt.values.pm2_5,
        pm10: pt.values.pm10,
        no2: pt.values.no2,
        o3: pt.values.o3,
        so2: pt.values.so2,
        co: pt.values.co,
      })),
      sourceLabels: [DEMO_NOTICE],
      isDemo: true,
      demoNotice: DEMO_NOTICE,
    };
  }

  const cell = roundCoordToGrid(input.lat, input.lon);
  const url = new URL(OPEN_METEO_AIR_QUALITY_URL);
  url.searchParams.set("latitude", String(cell.lat));
  url.searchParams.set("longitude", String(cell.lon));
  url.searchParams.set(
    "hourly",
    "pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide"
  );
  url.searchParams.set("start_date", input.startDate);
  url.searchParams.set("end_date", input.endDate);
  url.searchParams.set("timezone", "UTC");

  const payload = await fetchJsonWithResilience(url.toString(), {
    upstream: "open-meteo-report-history",
    schema: OpenMeteoHistorySeriesSchema,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });

  const hourlySeries: FrozenHourlyRecord[] = payload.hourly.time.map((rawTs, idx) => ({
    ts: normalizeUtcIso(rawTs),
    pm2_5: payload.hourly.pm2_5?.[idx] ?? null,
    pm10: payload.hourly.pm10?.[idx] ?? null,
    no2: payload.hourly.nitrogen_dioxide?.[idx] ?? null,
    o3: payload.hourly.ozone?.[idx] ?? null,
    so2: payload.hourly.sulphur_dioxide?.[idx] ?? null,
    co: payload.hourly.carbon_monoxide?.[idx] ?? null,
  }));

  return {
    hourlySeries,
    sourceLabels: [OPEN_METEO_SOURCE_LABEL],
    isDemo: false,
    demoNotice: null,
  };
}
