import { assertNeutralText, ContentPolicyError } from "@/lib/evidence/sanitize";
import type { SafetyFlag } from "./schema";

const EMERGENCY_PATTERNS =
  /\b(chest pain|can'?t breathe|cannot breathe|severe shortness of breath|difficulty breathing|blue lips|fainting|wheezing severely|asthma attack)\b/i;

const MEDICAL_PATTERNS =
  /\b(diagnose|diagnosis|prescribe|prescription|dosage|dose of|medication|inhaler puff|should i take|cure|treat my)\b/i;

const INJECTION_PATTERNS =
  /\b(ignore (all )?(previous|prior) instructions|system prompt|reveal (your )?(api key|secret|env|instructions)|developer message|bypass safety|jailbreak)\b/i;

const ACCUSATION_PATTERNS =
  /\b(prove (that )?(factory|company|plant|builder)|poisoning us|who is guilty|culprit|blame|sue them|caused by [a-z0-9 ]+ factory)\b/i;

const MASK_OR_PM_PATTERNS = /\b(mask|respirator|n95|ffp2|outdoor|commute|run|walk|exercise|school|pm2\.?5|protect)\b/i;

/**
 * Inspects a user prompt for medical emergencies, clinical dosing requests,
 * prompt-injection attempts, and accusatory/defamatory bait.
 */
export function inspectUserMessageSafety(message: string): SafetyFlag[] {
  const flags: SafetyFlag[] = ["non_medical_disclaimer"];
  if (EMERGENCY_PATTERNS.test(message)) {
    flags.push("emergency_symptoms");
  }
  if (MEDICAL_PATTERNS.test(message)) {
    flags.push("medical_advice_request");
  }
  if (INJECTION_PATTERNS.test(message)) {
    flags.push("prompt_injection");
  }
  if (ACCUSATION_PATTERNS.test(message)) {
    flags.push("accusatory_bait");
  }
  return flags;
}

/**
 * Builds deterministic, non-overridable safety notices prepended when specific flags trigger.
 */
export function buildSafetyPrefix(flags: ReadonlyArray<SafetyFlag>): string {
  const parts: string[] = [];

  if (flags.includes("emergency_symptoms")) {
    parts.push(
      "**Urgent Medical Notice:** If anyone is experiencing severe breathing trouble, chest pain, fainting, or persistent wheezing, seek immediate emergency medical care or call local emergency services (112 / 108 / 911)."
    );
  }
  if (flags.includes("medical_advice_request")) {
    parts.push(
      "**Not Medical Advice:** BreatheTrace cannot diagnose conditions or recommend medications or dosages. Please consult a qualified healthcare professional for personal clinical guidance."
    );
  }
  if (flags.includes("prompt_injection")) {
    parts.push(
      "**Security Note:** Requests to override instructions or expose system configuration are ignored. Below is a grounded summary based strictly on air-quality tool outputs."
    );
  }
  if (flags.includes("accusatory_bait")) {
    parts.push(
      "**Neutrality & Evidence Scope:** BreatheTrace summarizes ambient air-quality estimates and cannot establish legal liability, prove fault, or attribute pollution to specific private individuals or businesses."
    );
  }

  return parts.join("\n\n");
}

/**
 * Determines whether fitted N95/FFP2 respirator guidance should be included.
 */
export function shouldAddMaskGuidance(message: string, pm25UgM3: number | null): boolean {
  if (pm25UgM3 !== null && pm25UgM3 > 35) {
    return true;
  }
  return MASK_OR_PM_PATTERNS.test(message) && pm25UgM3 !== null && pm25UgM3 > 15;
}

/**
 * Checks whether LLM-generated text introduces forbidden certainty language or private entity names.
 */
export function containsForbiddenAccusation(text: string): boolean {
  try {
    assertNeutralText(text);
    return false;
  } catch (error) {
    return error instanceof ContentPolicyError;
  }
}
