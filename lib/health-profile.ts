import { z } from "zod";
import type { ConfidenceLevel } from "@/lib/sources/qc";
import type { SeverityLevel } from "@/lib/standards";

export const HEALTH_PROFILE_STORAGE_KEY = "breathetrace.health_profile.v1";

export const AgeBandSchema = z.enum(["child", "adult", "older_adult"]);
export type AgeBand = z.infer<typeof AgeBandSchema>;

export const HealthConditionSchema = z.enum([
  "none",
  "asthma_respiratory",
  "heart_condition",
  "pregnant",
]);
export type HealthCondition = z.infer<typeof HealthConditionSchema>;

export const ActivityLevelSchema = z.enum([
  "indoor_light",
  "commute_walk",
  "outdoor_exercise",
]);
export type ActivityLevel = z.infer<typeof ActivityLevelSchema>;

/**
 * Local-only personal context stored strictly in browser `localStorage`.
 */
export const HealthProfileSchema = z.object({
  ageBand: AgeBandSchema,
  condition: HealthConditionSchema,
  activity: ActivityLevelSchema,
});
export type HealthProfile = z.infer<typeof HealthProfileSchema>;

export const DEFAULT_HEALTH_PROFILE: HealthProfile = {
  ageBand: "adult",
  condition: "none",
  activity: "commute_walk",
};

export const HEALTH_DISCLAIMER =
  "Informational air-quality guidance only — not medical advice or diagnosis. If you experience chest pain, severe shortness of breath, or wheezing, seek urgent medical care.";

/**
 * Parses an unknown value (for example from `localStorage`) into a valid `HealthProfile`,
 * falling back cleanly to `DEFAULT_HEALTH_PROFILE` when missing or malformed.
 */
export function parseHealthProfile(raw: unknown): HealthProfile {
  const parsed = HealthProfileSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_HEALTH_PROFILE;
}

/**
 * Returns true if the local profile indicates heightened susceptibility to air pollution.
 */
export function isSensitiveProfile(profile: HealthProfile): boolean {
  return (
    profile.ageBand === "child" ||
    profile.ageBand === "older_adult" ||
    profile.condition !== "none"
  );
}

export interface GuidanceInput {
  severity: SeverityLevel | null;
  pm25UgM3: number | null;
  confidence: ConfidenceLevel;
  profile: HealthProfile;
}

export interface PersonalizedGuidance {
  headline: string;
  details: string;
  maskAdvice: string | null;
  lowConfidenceCaution: string | null;
  disclaimer: string;
}

/**
 * Builds calm, factual, non-medical personal action guidance adjusted for local-only
 * sensitivity and activity profile, with explicit Low-confidence caution and fitted N95/FFP2 advice.
 */
export function buildPersonalizedGuidance(input: GuidanceInput): PersonalizedGuidance {
  const sensitive = isSensitiveProfile(input.profile);
  const outdoor = input.profile.activity === "outdoor_exercise";
  const pm25 = input.pm25UgM3;

  const lowConfidenceCaution =
    input.confidence === "Low"
      ? "Confidence is Low (model fallback, stale snapshot, or illustrative demo data). Avoid treating this reading as definitive proof that air is safe for strenuous exertion."
      : null;

  let maskAdvice: string | null = null;
  if (pm25 !== null && ((sensitive && pm25 > 35) || pm25 > 60)) {
    maskAdvice =
      "If spending prolonged time outdoors, a well-fitted N95 or FFP2 respirator can substantially reduce inhaled PM2.5 particles (cloth or loose surgical masks provide minimal fine-particle filtration).";
  }

  let headline: string;
  let details: string;

  switch (input.severity) {
    case "good":
      headline = "Air quality is within the low-risk band for usual activities.";
      details = sensitive
        ? "Routine outdoor activity is generally well tolerated; keep rescue inhalers or regular medication on hand if applicable."
        : "Normal indoor and outdoor activities are appropriate.";
      break;
    case "satisfactory":
      headline = sensitive
        ? "Acceptable overall, though sensitive groups should pace intense outdoor exertion."
        : "Acceptable air quality for routine outdoor activity.";
      details = outdoor
        ? "Consider choosing routes away from heavy traffic corridors during peak hours."
        : "Monitor symptoms if spending extended hours near busy roads.";
      break;
    case "moderate":
      headline = sensitive
        ? "Sensitive groups: reduce prolonged or heavy outdoor exertion."
        : "Consider shifting strenuous outdoor workouts to cleaner hours or indoors.";
      details =
        "Short commutes are typically fine, while prolonged outdoor exertion increases cumulative fine-particle intake.";
      break;
    case "poor":
      headline = sensitive
        ? "Sensitive groups: avoid prolonged outdoor exertion; keep windows closed if indoor air feels smoky."
        : "Limit prolonged outdoor exertion and move intense exercise indoors.";
      details =
        "Reducing exertion intensity lowers breathing rate and reduces inhaled pollutant dose.";
      break;
    case "very_poor":
    case "severe":
      headline = "High exposure risk: stay indoors when possible and avoid strenuous outdoor activity.";
      details = sensitive
        ? "Children, older adults, and people with respiratory or heart conditions should stay indoors with clean filtered air if available and monitor symptoms closely."
        : "Keep outdoor time brief, avoid vigorous outdoor exercise, and use indoor air filtration if available.";
      break;
    default:
      headline = "Current index unavailable; check individual pollutant readings below.";
      details = "Treat missing or incomplete readings cautiously when planning outdoor activity.";
      break;
  }

  return {
    headline,
    details,
    maskAdvice,
    lowConfidenceCaution,
    disclaimer: HEALTH_DISCLAIMER,
  };
}
