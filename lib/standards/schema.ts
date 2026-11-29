import { z } from "zod";

/**
 * Supported regional and international air quality standard identifiers.
 */
export const StandardIdSchema = z.enum(["who-2021", "in-naqi", "us-aqi", "eu-aqi"]);
export type StandardId = z.infer<typeof StandardIdSchema>;

/**
 * Core pollutants tracked by BreatheTrace in Attempt 1.
 */
export const PollutantCodeSchema = z.enum(["pm2_5", "pm10", "no2", "o3", "so2", "co"]);
export type PollutantCode = z.infer<typeof PollutantCodeSchema>;

/**
 * Supported concentration measurement units across standards and APIs.
 */
export const UnitSchema = z.enum(["ug/m3", "mg/m3", "ppb", "ppm"]);
export type ConcentrationUnit = z.infer<typeof UnitSchema>;

/**
 * Averaging window used when evaluating a concentration against a threshold or AQI band.
 */
export const AveragingPeriodSchema = z.enum(["1h", "8h", "24h", "annual", "peak_season"]);
export type AveragingPeriod = z.infer<typeof AveragingPeriodSchema>;

/**
 * Verification gate for data-driven standards files.
 * Must remain "verify before release" until every number is checked against the official document.
 */
export const VerificationStatusSchema = z.enum(["verify before release", "verified"]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

/**
 * Normalized severity level for accessibility-safe badges and guidance.
 */
export const SeverityLevelSchema = z.enum([
  "good",
  "satisfactory",
  "moderate",
  "poor",
  "very_poor",
  "severe",
]);
export type SeverityLevel = z.infer<typeof SeverityLevelSchema>;

/**
 * Provenance and metadata required on every standards data file.
 */
export const StandardMetadataSchema = z.object({
  id: StandardIdSchema,
  name: z.string().min(1),
  shortName: z.string().min(1),
  region: z.string().min(1),
  authority: z.string().min(1),
  source_url: z.string().url().nullable(),
  version: z.string().min(1).nullable(),
  retrievedAt: z.string().min(1).nullable(),
  verificationStatus: VerificationStatusSchema,
  notes: z.string().optional(),
});
export type StandardMetadata = z.infer<typeof StandardMetadataSchema>;

/**
 * Optional interim target associated with a guideline threshold (e.g., WHO IT-1..IT-4).
 */
export const InterimTargetSchema = z.object({
  label: z.string().min(1),
  value: z.number().nonnegative().nullable(),
});
export type InterimTarget = z.infer<typeof InterimTargetSchema>;

/**
 * Single concentration threshold (e.g., WHO 2021 AQG or India NAAQS limit).
 * A null `limit` indicates the value has not yet been populated/verified from official sources.
 */
export const GuidelineThresholdSchema = z.object({
  pollutant: PollutantCodeSchema,
  averagingPeriod: AveragingPeriodSchema,
  unit: UnitSchema,
  limit: z.number().nonnegative().nullable(),
  interimTargets: z.array(InterimTargetSchema).optional(),
  notes: z.string().optional(),
});
export type GuidelineThreshold = z.infer<typeof GuidelineThresholdSchema>;

/**
 * Guideline-only standard (such as WHO 2021 Air Quality Guidelines).
 */
export const GuidelineStandardSchema = StandardMetadataSchema.extend({
  kind: z.literal("guideline"),
  thresholds: z.array(GuidelineThresholdSchema),
});
export type GuidelineStandard = z.infer<typeof GuidelineStandardSchema>;

/**
 * Category definition for piecewise-linear AQI systems (e.g., India NAQI, US EPA AQI).
 */
export const LinearAqiCategorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  aqiMin: z.number().nonnegative().nullable(),
  aqiMax: z.number().nonnegative().nullable(),
  severity: SeverityLevelSchema,
  healthGuidance: z.string(),
  colorToken: z.string().min(1),
});
export type LinearAqiCategory = z.infer<typeof LinearAqiCategorySchema>;

/**
 * Single concentration-to-AQI breakpoint segment for piecewise-linear interpolation.
 */
export const LinearBreakpointBandSchema = z.object({
  cLow: z.number().nonnegative().nullable(),
  cHigh: z.number().nonnegative().nullable(),
  iLow: z.number().nonnegative().nullable(),
  iHigh: z.number().nonnegative().nullable(),
  notes: z.string().optional(),
});
export type LinearBreakpointBand = z.infer<typeof LinearBreakpointBandSchema>;

/**
 * Pollutant-specific breakpoint table for a piecewise-linear AQI standard.
 */
export const LinearPollutantBreakpointsSchema = z.object({
  unit: UnitSchema,
  averagingPeriod: AveragingPeriodSchema,
  bands: z.array(LinearBreakpointBandSchema),
  notes: z.string().optional(),
});
export type LinearPollutantBreakpoints = z.infer<typeof LinearPollutantBreakpointsSchema>;

/**
 * Partial map of pollutant codes to piecewise-linear breakpoint tables.
 */
export const LinearBreakpointsMapSchema = z
  .object({
    pm2_5: LinearPollutantBreakpointsSchema,
    pm10: LinearPollutantBreakpointsSchema,
    no2: LinearPollutantBreakpointsSchema,
    o3: LinearPollutantBreakpointsSchema,
    so2: LinearPollutantBreakpointsSchema,
    co: LinearPollutantBreakpointsSchema,
  })
  .partial();
export type LinearBreakpointsMap = z.infer<typeof LinearBreakpointsMapSchema>;

/**
 * Piecewise-linear AQI standard (India NAQI, US EPA AQI), optionally carrying
 * regulatory concentration thresholds (e.g., India NAAQS).
 */
export const LinearAqiStandardSchema = StandardMetadataSchema.extend({
  kind: z.literal("aqi-linear"),
  categories: z.array(LinearAqiCategorySchema),
  breakpoints: LinearBreakpointsMapSchema,
  thresholds: z.array(GuidelineThresholdSchema).optional(),
});
export type LinearAqiStandard = z.infer<typeof LinearAqiStandardSchema>;

/**
 * Category definition for discrete band-based AQI systems (e.g., EEA European AQI).
 */
export const BandAqiCategorySchema = z.object({
  index: z.number().int().min(1).max(6),
  id: z.string().min(1),
  label: z.string().min(1),
  severity: SeverityLevelSchema,
  healthGuidance: z.string(),
  colorToken: z.string().min(1),
});
export type BandAqiCategory = z.infer<typeof BandAqiCategorySchema>;

/**
 * Concentration range mapped to a discrete band index.
 */
export const BandConcentrationRangeSchema = z.object({
  index: z.number().int().min(1).max(6),
  cLow: z.number().nonnegative().nullable(),
  cHigh: z.number().nonnegative().nullable(),
});
export type BandConcentrationRange = z.infer<typeof BandConcentrationRangeSchema>;

/**
 * Pollutant-specific threshold bands for a discrete band-based AQI standard.
 */
export const BandPollutantSchema = z.object({
  unit: UnitSchema,
  averagingPeriod: AveragingPeriodSchema,
  bands: z.array(BandConcentrationRangeSchema),
  notes: z.string().optional(),
});
export type BandPollutant = z.infer<typeof BandPollutantSchema>;

/**
 * Partial map of pollutant codes to discrete band tables.
 */
export const BandPollutantMapSchema = z
  .object({
    pm2_5: BandPollutantSchema,
    pm10: BandPollutantSchema,
    no2: BandPollutantSchema,
    o3: BandPollutantSchema,
    so2: BandPollutantSchema,
    co: BandPollutantSchema,
  })
  .partial();
export type BandPollutantMap = z.infer<typeof BandPollutantMapSchema>;

/**
 * Discrete band-based AQI standard (such as the EEA European Air Quality Index).
 */
export const BandAqiStandardSchema = StandardMetadataSchema.extend({
  kind: z.literal("aqi-band"),
  categories: z.array(BandAqiCategorySchema),
  pollutantBands: BandPollutantMapSchema,
});
export type BandAqiStandard = z.infer<typeof BandAqiStandardSchema>;

/**
 * Discriminated union of all air quality standard schemas supported by BreatheTrace.
 */
export const AirQualityStandardSchema = z.discriminatedUnion("kind", [
  GuidelineStandardSchema,
  LinearAqiStandardSchema,
  BandAqiStandardSchema,
]);
export type AirQualityStandard = z.infer<typeof AirQualityStandardSchema>;

/**
 * Validates and parses an unknown JSON payload against `AirQualityStandardSchema`.
 */
export function parseAirQualityStandard(data: unknown): AirQualityStandard {
  return AirQualityStandardSchema.parse(data);
}
