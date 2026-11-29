import {
  getRegionalAqiStandard,
  getStandard,
  type RegionalAqiStandard,
  type RegionalStandardId,
} from "./loader";
import type {
  AveragingPeriod,
  BandAqiStandard,
  BandConcentrationRange,
  ConcentrationUnit,
  GuidelineThreshold,
  LinearAqiCategory,
  LinearAqiStandard,
  LinearBreakpointBand,
  PollutantCode,
  SeverityLevel,
  StandardId,
  VerificationStatus,
} from "./schema";
import { convertConcentration } from "./units";

/**
 * Single pollutant measurement input for AQI calculation.
 */
export interface PollutantReading {
  value: number;
  unit: ConcentrationUnit;
}

/**
 * Map of pollutant concentrations used to compute a composite AQI.
 */
export type PollutantReadingsMap = Partial<Record<PollutantCode, PollutantReading>>;

/**
 * Sub-index calculation output for one pollutant.
 */
export interface PollutantSubIndexResult {
  pollutant: PollutantCode;
  inputValue: number;
  inputUnit: ConcentrationUnit;
  convertedValue: number;
  standardUnit: ConcentrationUnit;
  averagingPeriod: AveragingPeriod;
  subIndex: number;
  categoryLabel: string;
  severity: SeverityLevel;
  colorToken: string;
  exceedsScale: boolean;
}

/**
 * Provenance metadata attached to every standard-derived output.
 */
export interface StandardProvenance {
  standardId: StandardId;
  standardName: string;
  shortName: string;
  authority: string;
  source_url: string | null;
  version: string | null;
  retrievedAt: string | null;
  verificationStatus: VerificationStatus;
}

/**
 * Composite AQI result across all available supported pollutants.
 */
export interface AqiComputationResult {
  aqi: number | null;
  scale: "0-500" | "1-6";
  dominantPollutant: PollutantCode | null;
  category: {
    id: string;
    label: string;
    severity: SeverityLevel;
    healthGuidance: string;
    colorToken: string;
  } | null;
  subIndices: Partial<Record<PollutantCode, PollutantSubIndexResult>>;
  provenance: StandardProvenance;
  warnings: string[];
}

/**
 * Single threshold exceedance evaluation result.
 */
export interface ThresholdExceedanceResult {
  standardId: StandardId;
  standardName: string;
  pollutant: PollutantCode;
  averagingPeriod: AveragingPeriod;
  value: number;
  limit: number;
  unit: ConcentrationUnit;
  exceeded: boolean;
  ratio: number;
  delta: number;
  source_url: string | null;
  version: string | null;
  retrievedAt: string | null;
  verificationStatus: VerificationStatus;
}

function buildProvenance(standard: {
  id: StandardId;
  name: string;
  shortName: string;
  authority: string;
  source_url: string | null;
  version: string | null;
  retrievedAt: string | null;
  verificationStatus: VerificationStatus;
}): StandardProvenance {
  return {
    standardId: standard.id,
    standardName: standard.name,
    shortName: standard.shortName,
    authority: standard.authority,
    source_url: standard.source_url,
    version: standard.version,
    retrievedAt: standard.retrievedAt,
    verificationStatus: standard.verificationStatus,
  };
}

function findLinearCategory(
  categories: ReadonlyArray<LinearAqiCategory>,
  aqiValue: number
): LinearAqiCategory | null {
  for (const cat of categories) {
    if (cat.aqiMin !== null && cat.aqiMax !== null && aqiValue >= cat.aqiMin && aqiValue <= cat.aqiMax) {
      return cat;
    }
  }
  const last = categories[categories.length - 1];
  if (last && last.aqiMax !== null && aqiValue > last.aqiMax) {
    return last;
  }
  return categories[0] ?? null;
}

function interpolateLinearBand(
  concentration: number,
  bands: ReadonlyArray<LinearBreakpointBand>
): { subIndex: number; exceedsScale: boolean } | null {
  const validBands = bands.filter(
    (b): b is { cLow: number; cHigh: number | null; iLow: number; iHigh: number } =>
      b.cLow !== null && b.iLow !== null && b.iHigh !== null
  );

  if (validBands.length === 0) {
    return null;
  }

  for (let idx = 0; idx < validBands.length; idx++) {
    const band = validBands[idx]!;
    if (band.cHigh !== null && concentration >= band.cLow && concentration <= band.cHigh) {
      const span = band.cHigh - band.cLow;
      const raw =
        span <= 0
          ? band.iLow
          : ((band.iHigh - band.iLow) / span) * (concentration - band.cLow) + band.iLow;
      return { subIndex: Math.round(raw), exceedsScale: false };
    }

    // Handle discrete decimal rounding gaps between adjacent breakpoints (e.g., 9.0 -> 9.1).
    const nextBand = validBands[idx + 1];
    if (
      band.cHigh !== null &&
      nextBand !== undefined &&
      concentration > band.cHigh &&
      concentration < nextBand.cLow
    ) {
      const midpoint = (band.cHigh + nextBand.cLow) / 2;
      if (concentration < midpoint) {
        return { subIndex: band.iHigh, exceedsScale: false };
      }
      return { subIndex: nextBand.iLow, exceedsScale: false };
    }

    // Handle open-ended top bands (e.g., CPCB Severe >250 ug/m3 where cHigh is null).
    if (band.cHigh === null && concentration >= band.cLow) {
      const prevBand = idx > 0 ? validBands[idx - 1] : undefined;
      const prevSlope =
        prevBand && prevBand.cHigh !== null && prevBand.cHigh > prevBand.cLow
          ? (prevBand.iHigh - prevBand.iLow) / (prevBand.cHigh - prevBand.cLow)
          : 1;
      const extrapolated = band.iLow + (concentration - band.cLow) * prevSlope;
      const clamped = Math.min(band.iHigh, Math.max(band.iLow, Math.round(extrapolated)));
      return { subIndex: clamped, exceedsScale: concentration > band.cLow && extrapolated > band.iHigh };
    }
  }

  // Above the highest finite ceiling (e.g., US EPA PM2.5 > 325.4 ug/m3)
  const lastBand = validBands[validBands.length - 1]!;
  if (lastBand.cHigh !== null && concentration > lastBand.cHigh) {
    return { subIndex: lastBand.iHigh, exceedsScale: true };
  }

  return null;
}

function matchBandIndex(
  concentration: number,
  bands: ReadonlyArray<BandConcentrationRange>
): { index: number; exceedsScale: boolean } | null {
  for (const band of bands) {
    if (band.cLow === null) {
      continue;
    }
    if (band.cHigh === null && concentration >= band.cLow) {
      return { index: band.index, exceedsScale: false };
    }
    if (band.cHigh !== null && concentration <= band.cHigh) {
      return { index: band.index, exceedsScale: false };
    }
  }
  const last = bands[bands.length - 1];
  return last ? { index: last.index, exceedsScale: true } : null;
}

function computeLinearSubIndex(
  pollutant: PollutantCode,
  value: number,
  unit: ConcentrationUnit,
  standard: LinearAqiStandard
): PollutantSubIndexResult | null {
  const table = standard.breakpoints[pollutant];
  if (!table || table.bands.length === 0) {
    return null;
  }

  const converted = convertConcentration(pollutant, value, unit, table.unit);
  const interpolated = interpolateLinearBand(converted, table.bands);
  if (!interpolated) {
    return null;
  }

  const category = findLinearCategory(standard.categories, interpolated.subIndex);
  return {
    pollutant,
    inputValue: value,
    inputUnit: unit,
    convertedValue: Number(converted.toFixed(4)),
    standardUnit: table.unit,
    averagingPeriod: table.averagingPeriod,
    subIndex: interpolated.subIndex,
    categoryLabel: category?.label ?? "Unknown",
    severity: category?.severity ?? "moderate",
    colorToken: category?.colorToken ?? "aqi-moderate",
    exceedsScale: interpolated.exceedsScale,
  };
}

function computeBandSubIndex(
  pollutant: PollutantCode,
  value: number,
  unit: ConcentrationUnit,
  standard: BandAqiStandard
): PollutantSubIndexResult | null {
  const table = standard.pollutantBands[pollutant];
  if (!table || table.bands.length === 0) {
    return null;
  }

  const converted = convertConcentration(pollutant, value, unit, table.unit);
  const matched = matchBandIndex(converted, table.bands);
  if (!matched) {
    return null;
  }

  const category = standard.categories.find((c) => c.index === matched.index);
  return {
    pollutant,
    inputValue: value,
    inputUnit: unit,
    convertedValue: Number(converted.toFixed(4)),
    standardUnit: table.unit,
    averagingPeriod: table.averagingPeriod,
    subIndex: matched.index,
    categoryLabel: category?.label ?? `Band ${matched.index}`,
    severity: category?.severity ?? "moderate",
    colorToken: category?.colorToken ?? "aqi-moderate",
    exceedsScale: matched.exceedsScale,
  };
}

/**
 * Computes an individual pollutant's AQI sub-index under a regional standard.
 * Returns `null` if the pollutant is not part of the chosen standard (for example, CO in EU AQI).
 */
export function computePollutantSubIndex(
  pollutant: PollutantCode,
  value: number,
  unit: ConcentrationUnit,
  standard: RegionalAqiStandard
): PollutantSubIndexResult | null {
  if (standard.kind === "aqi-linear") {
    return computeLinearSubIndex(pollutant, value, unit, standard);
  }
  return computeBandSubIndex(pollutant, value, unit, standard);
}

/**
 * Computes the overall AQI, dominant pollutant, category, and per-pollutant sub-indices
 * using the max-operator rule defined by CPCB NAQI, US EPA AQI, and EEA EAQI.
 */
export function computeAqi(
  readings: PollutantReadingsMap,
  standardId: RegionalStandardId
): AqiComputationResult {
  const standard = getRegionalAqiStandard(standardId);
  const provenance = buildProvenance(standard);
  const subIndices: Partial<Record<PollutantCode, PollutantSubIndexResult>> = {};
  const warnings: string[] = [];

  let maxSubIndex = -1;
  let dominantPollutant: PollutantCode | null = null;

  const entries = Object.entries(readings) as Array<[PollutantCode, PollutantReading | undefined]>;
  for (const [pollutant, reading] of entries) {
    if (!reading) {
      continue;
    }
    const result = computePollutantSubIndex(pollutant, reading.value, reading.unit, standard);
    if (!result) {
      warnings.push(`Pollutant "${pollutant}" is not covered by ${standard.shortName}.`);
      continue;
    }
    subIndices[pollutant] = result;
    if (result.subIndex > maxSubIndex) {
      maxSubIndex = result.subIndex;
      dominantPollutant = pollutant;
    }
  }

  if (dominantPollutant === null) {
    warnings.push(`No supported pollutant readings were available for ${standard.shortName}.`);
    return {
      aqi: null,
      scale: standard.kind === "aqi-band" ? "1-6" : "0-500",
      dominantPollutant: null,
      category: null,
      subIndices,
      provenance,
      warnings,
    };
  }

  const category =
    standard.kind === "aqi-linear"
      ? findLinearCategory(standard.categories, maxSubIndex)
      : (standard.categories.find((c) => c.index === maxSubIndex) ?? null);

  return {
    aqi: maxSubIndex,
    scale: standard.kind === "aqi-band" ? "1-6" : "0-500",
    dominantPollutant,
    category: category
      ? {
          id: category.id,
          label: category.label,
          severity: category.severity,
          healthGuidance: category.healthGuidance,
          colorToken: category.colorToken,
        }
      : null,
    subIndices,
    provenance,
    warnings,
  };
}

function getThresholdsForStandard(standardId: StandardId): ReadonlyArray<GuidelineThreshold> {
  const standard = getStandard(standardId);
  if (standard.kind === "guideline") {
    return standard.thresholds;
  }
  if (standard.kind === "aqi-linear") {
    return standard.thresholds ?? [];
  }
  return [];
}

/**
 * Evaluates a single concentration against a matching threshold in the specified standard.
 * Returns `null` if the standard has no populated limit for that pollutant and averaging period.
 */
export function evaluateThresholdExceedance(
  pollutant: PollutantCode,
  value: number,
  unit: ConcentrationUnit,
  averagingPeriod: AveragingPeriod,
  standardId: StandardId
): ThresholdExceedanceResult | null {
  const standard = getStandard(standardId);
  const threshold = getThresholdsForStandard(standardId).find(
    (t) => t.pollutant === pollutant && t.averagingPeriod === averagingPeriod && t.limit !== null
  );

  if (!threshold || threshold.limit === null) {
    return null;
  }

  const converted = convertConcentration(pollutant, value, unit, threshold.unit);
  const ratio = threshold.limit > 0 ? converted / threshold.limit : 0;
  const delta = converted - threshold.limit;

  return {
    standardId: standard.id,
    standardName: standard.shortName,
    pollutant,
    averagingPeriod,
    value: Number(converted.toFixed(4)),
    limit: threshold.limit,
    unit: threshold.unit,
    exceeded: converted > threshold.limit,
    ratio: Number(ratio.toFixed(3)),
    delta: Number(delta.toFixed(4)),
    source_url: standard.source_url,
    version: standard.version,
    retrievedAt: standard.retrievedAt,
    verificationStatus: standard.verificationStatus,
  };
}

/**
 * Compares a concentration against WHO 2021 guidelines and, when available, the selected
 * regional standard's regulatory thresholds (e.g., India CPCB NAAQS).
 */
export function compareAgainstBenchmarks(
  pollutant: PollutantCode,
  value: number,
  unit: ConcentrationUnit,
  averagingPeriod: AveragingPeriod,
  regionalStandardId: RegionalStandardId
): ThresholdExceedanceResult[] {
  const results: ThresholdExceedanceResult[] = [];
  const whoResult = evaluateThresholdExceedance(
    pollutant,
    value,
    unit,
    averagingPeriod,
    "who-2021"
  );
  if (whoResult) {
    results.push(whoResult);
  }
  const regionalResult = evaluateThresholdExceedance(
    pollutant,
    value,
    unit,
    averagingPeriod,
    regionalStandardId
  );
  if (regionalResult) {
    results.push(regionalResult);
  }
  return results;
}
