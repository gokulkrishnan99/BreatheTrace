import type { PollutantCode, RegionalStandardId } from "@/lib/standards";

/**
 * Mandatory disclosure label attached to all synthetic / pre-cached demo datasets.
 */
export const DEMO_NOTICE = "Illustrative demo data, not real measurements";

export type DemoCityId = "bengaluru" | "delhi";

export interface DemoCityProfile {
  id: DemoCityId;
  name: string;
  regionLabel: string;
  lat: number;
  lon: number;
  countryCode: string;
  defaultStandard: RegionalStandardId;
  timezone: string;
}

/**
 * Built-in demo cities for zero-key Demo Mode: Bengaluru (default) and Delhi.
 */
export const DEMO_CITIES: Readonly<Record<DemoCityId, DemoCityProfile>> = {
  bengaluru: {
    id: "bengaluru",
    name: "Bengaluru (Indiranagar)",
    regionLabel: "Karnataka, India",
    lat: 12.97,
    lon: 77.64,
    countryCode: "IN",
    defaultStandard: "in-naqi",
    timezone: "Asia/Kolkata",
  },
  delhi: {
    id: "delhi",
    name: "Delhi (RK Puram)",
    regionLabel: "NCT Delhi, India",
    lat: 28.56,
    lon: 77.18,
    countryCode: "IN",
    defaultStandard: "in-naqi",
    timezone: "Asia/Kolkata",
  },
};

interface PollutantBaseline {
  mean: number;
  diurnalAmp: number;
  episodeBoost: number;
  phaseShiftHours: number;
}

const CITY_BASELINES: Record<DemoCityId, Record<PollutantCode, PollutantBaseline>> = {
  bengaluru: {
    pm2_5: { mean: 34, diurnalAmp: 12, episodeBoost: 24, phaseShiftHours: 8 },
    pm10: { mean: 68, diurnalAmp: 22, episodeBoost: 42, phaseShiftHours: 9 },
    no2: { mean: 32, diurnalAmp: 14, episodeBoost: 18, phaseShiftHours: 9 },
    o3: { mean: 56, diurnalAmp: 24, episodeBoost: 20, phaseShiftHours: 14 },
    so2: { mean: 11, diurnalAmp: 4, episodeBoost: 7, phaseShiftHours: 10 },
    co: { mean: 880, diurnalAmp: 260, episodeBoost: 350, phaseShiftHours: 9 },
  },
  delhi: {
    pm2_5: { mean: 112, diurnalAmp: 36, episodeBoost: 78, phaseShiftHours: 7 },
    pm10: { mean: 215, diurnalAmp: 58, episodeBoost: 120, phaseShiftHours: 8 },
    no2: { mean: 64, diurnalAmp: 22, episodeBoost: 30, phaseShiftHours: 9 },
    o3: { mean: 72, diurnalAmp: 32, episodeBoost: 28, phaseShiftHours: 14 },
    so2: { mean: 21, diurnalAmp: 7, episodeBoost: 12, phaseShiftHours: 11 },
    co: { mean: 1650, diurnalAmp: 480, episodeBoost: 620, phaseShiftHours: 8 },
  },
};

const POLLUTANT_LIST: ReadonlyArray<PollutantCode> = [
  "pm2_5",
  "pm10",
  "no2",
  "o3",
  "so2",
  "co",
];

/**
 * Resolves a demo city ID safely, defaulting to `bengaluru`.
 */
export function resolveDemoCity(cityId?: string | null): DemoCityProfile {
  if (cityId && cityId.toLowerCase() === "delhi") {
    return DEMO_CITIES.delhi;
  }
  return DEMO_CITIES.bengaluru;
}

/**
 * Picks the nearest demo city to arbitrary coordinates when falling back to demo data.
 */
export function nearestDemoCity(lat: number, lon: number): DemoCityProfile {
  const distSq = (city: DemoCityProfile): number =>
    (city.lat - lat) ** 2 + (city.lon - lon) ** 2;
  return distSq(DEMO_CITIES.delhi) < distSq(DEMO_CITIES.bengaluru)
    ? DEMO_CITIES.delhi
    : DEMO_CITIES.bengaluru;
}

function deterministicHourlyConcentration(
  cityId: DemoCityId,
  pollutant: PollutantCode,
  timestampMs: number
): number {
  const profile = CITY_BASELINES[cityId][pollutant];
  const hourIndex = Math.floor(timestampMs / 3_600_000);
  const utcHour = new Date(timestampMs).getUTCHours();

  // Diurnal rush-hour / photochemical wave + multi-day meteorological stagnation cycle
  const diurnal = Math.sin(((utcHour - profile.phaseShiftHours) / 24) * 2 * Math.PI);
  const secondHarmonic = 0.35 * Math.cos(((utcHour - 18) / 12) * 2 * Math.PI);
  const synopticWave = Math.sin((hourIndex / (24 * 6)) * 2 * Math.PI);
  const episodeFactor = synopticWave > 0.55 ? (synopticWave - 0.55) / 0.45 : 0;

  const raw =
    profile.mean +
    profile.diurnalAmp * (diurnal + secondHarmonic) +
    profile.episodeBoost * episodeFactor;

  return Math.max(1, Number(raw.toFixed(1)));
}

export interface DemoHourlyPoint {
  ts: string;
  values: Record<PollutantCode, number>;
}

/**
 * Generates deterministic hourly concentrations in `ug/m3` over `[startMs, endMs]` inclusive.
 */
export function generateDemoHourlySeries(
  cityId: DemoCityId,
  startMs: number,
  endMs: number
): DemoHourlyPoint[] {
  const alignedStart = Math.floor(startMs / 3_600_000) * 3_600_000;
  const alignedEnd = Math.floor(endMs / 3_600_000) * 3_600_000;
  const points: DemoHourlyPoint[] = [];

  for (let tsMs = alignedStart; tsMs <= alignedEnd; tsMs += 3_600_000) {
    const values = {} as Record<PollutantCode, number>;
    for (const pollutant of POLLUTANT_LIST) {
      values[pollutant] = deterministicHourlyConcentration(cityId, pollutant, tsMs);
    }
    points.push({
      ts: new Date(tsMs).toISOString(),
      values,
    });
  }

  return points;
}

/**
 * Generates deterministic current-hour pollutant readings in `ug/m3` for Demo Mode.
 */
export function generateDemoCurrentValues(
  cityId: DemoCityId,
  now: Date = new Date()
): { dataAsOf: string; values: Record<PollutantCode, number> } {
  const alignedHourMs = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
  const values = {} as Record<PollutantCode, number>;
  for (const pollutant of POLLUTANT_LIST) {
    values[pollutant] = deterministicHourlyConcentration(cityId, pollutant, alignedHourMs);
  }
  return {
    dataAsOf: new Date(alignedHourMs).toISOString(),
    values,
  };
}
