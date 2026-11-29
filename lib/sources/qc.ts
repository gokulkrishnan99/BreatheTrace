import type { PollutantCode } from "@/lib/standards";

/**
 * Quality control status for an individual concentration measurement.
 */
export type QcFlag = "ok" | "missing" | "negative_rejected" | "spike_suspect" | "stuck_suspect";

/**
 * Confidence tier displayed alongside every BreatheTrace numeric metric.
 */
export type ConfidenceLevel = "High" | "Medium" | "Low";

/**
 * Freshness metadata attached to every displayed metric and API response.
 */
export interface FreshnessMeta {
  dataAsOf: string;
  ageMinutes: number;
  isStale: boolean;
  label: string;
}

const SPIKE_LIMIT_UG_M3: Record<PollutantCode, number> = {
  pm2_5: 1000,
  pm10: 1000,
  no2: 1000,
  o3: 1000,
  so2: 1000,
  co: 50000,
};

/**
 * Runs deterministic range and spike checks on a concentration expressed in `ug/m3`.
 */
export function qcConcentration(
  pollutant: PollutantCode,
  value: number | null | undefined
): { valid: boolean; value: number | null; flag: QcFlag } {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { valid: false, value: null, flag: "missing" };
  }
  if (value < 0) {
    return { valid: false, value: null, flag: "negative_rejected" };
  }
  if (value > SPIKE_LIMIT_UG_M3[pollutant]) {
    return { valid: false, value: null, flag: "spike_suspect" };
  }
  return { valid: true, value, flag: "ok" };
}

/**
 * Flags runs of more than 6 consecutive identical non-zero values as potentially stuck.
 */
export function flagStuckSeries(values: ReadonlyArray<number | null | undefined>): boolean[] {
  const flags = new Array<boolean>(values.length).fill(false);
  let runStart = 0;

  for (let i = 1; i <= values.length; i++) {
    const prev = values[i - 1];
    const curr = i < values.length ? values[i] : undefined;
    const sameNonZero =
      prev !== null &&
      prev !== undefined &&
      curr !== null &&
      curr !== undefined &&
      Number.isFinite(prev) &&
      prev > 0 &&
      curr === prev;

    if (!sameNonZero) {
      const runLength = i - runStart;
      if (runLength > 6) {
        for (let k = runStart; k < i; k++) {
          flags[k] = true;
        }
      }
      runStart = i;
    }
  }

  return flags;
}

/**
 * Computes age and staleness (> 3 hours) relative to the reference clock.
 */
export function assessFreshness(dataAsOfIso: string, now: Date = new Date()): FreshnessMeta {
  const parsed = Date.parse(dataAsOfIso);
  if (Number.isNaN(parsed)) {
    return {
      dataAsOf: dataAsOfIso,
      ageMinutes: 0,
      isStale: true,
      label: "Unknown timestamp (treated as stale)",
    };
  }

  const ageMinutes = Math.max(0, Math.round((now.getTime() - parsed) / 60_000));
  const isStale = ageMinutes > 180;

  let label: string;
  if (ageMinutes < 60) {
    label = ageMinutes <= 1 ? "Just updated" : `${ageMinutes}m ago`;
  } else {
    const hours = Math.round(ageMinutes / 60);
    label = isStale ? `Stale (${hours}h ago)` : `${hours}h ago`;
  }

  return {
    dataAsOf: new Date(parsed).toISOString(),
    ageMinutes,
    isStale,
    label,
  };
}

export interface ConfidenceInput {
  isDemo: boolean;
  isStale: boolean;
  completenessRatio: number;
  hasQcWarnings: boolean;
}

/**
 * Evaluates Attempt 1 confidence for model-only estimates (without station IDW fusion).
 * Caps live fresh model estimates at `Medium` and marks stale, incomplete, QC-flagged,
 * or demo datasets as `Low`.
 */
export function assessConfidence(input: ConfidenceInput): {
  confidence: ConfidenceLevel;
  reason: string;
} {
  if (input.isDemo) {
    return {
      confidence: "Low",
      reason: "Illustrative demo data, not real measurements.",
    };
  }
  if (input.isStale) {
    return {
      confidence: "Low",
      reason: "Showing cached snapshot older than 3 hours because upstream was unavailable.",
    };
  }
  if (input.completenessRatio < 0.7) {
    return {
      confidence: "Low",
      reason: "Data completeness is below the 70% threshold.",
    };
  }
  if (input.hasQcWarnings) {
    return {
      confidence: "Low",
      reason: "One or more readings were flagged by quality-control checks.",
    };
  }
  return {
    confidence: "Medium",
    reason: "Model estimate from Open-Meteo (Attempt 1 baseline without local station fusion).",
  };
}
