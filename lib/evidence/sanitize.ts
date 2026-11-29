const MAX_CONTEXT_NOTE_LENGTH = 240;

const FORBIDDEN_CERTAINTY_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\bproves?\b/i, label: "certainty claim ('proves')" },
  { pattern: /\bcaused\s+by\b/i, label: "causal attribution ('caused by')" },
  { pattern: /\bguilty\b/i, label: "accusatory term ('guilty')" },
  { pattern: /\bculprit\b/i, label: "accusatory term ('culprit')" },
  { pattern: /\billegal\b/i, label: "legal conclusion ('illegal')" },
  { pattern: /\bnegligent\b/i, label: "legal conclusion ('negligent')" },
];

const PRIVATE_ENTITY_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(pvt\.?\s*ltd\.?|limited|llp|llc|inc\.?|corp\.?)\b/i, label: "private company suffix" },
  { pattern: /\b(mr\.|mrs\.|ms\.|dr\.)\s+[a-z]{2,}/i, label: "named individual" },
  { pattern: /\b(owned\s+by|operated\s+by)\b/i, label: "private operator attribution" },
];

export class ContentPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentPolicyError";
  }
}

/**
 * Strips HTML tags and control characters and validates optional free-text context notes
 * so reports never name private individuals/businesses or make accusatory causal claims.
 */
export function sanitizeContextNote(raw?: string | null): string | null {
  if (!raw) {
    return null;
  }

  const stripped = raw
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!stripped) {
    return null;
  }

  if (stripped.length > MAX_CONTEXT_NOTE_LENGTH) {
    throw new ContentPolicyError(
      `Optional context note must be ${MAX_CONTEXT_NOTE_LENGTH} characters or fewer.`
    );
  }

  for (const rule of [...FORBIDDEN_CERTAINTY_PATTERNS, ...PRIVATE_ENTITY_PATTERNS]) {
    if (rule.pattern.test(stripped)) {
      throw new ContentPolicyError(
        `Optional context note cannot include ${rule.label}. Keep notes focused on public location context (e.g., school playground or residential street).`
      );
    }
  }

  return stripped;
}

/**
 * Verifies generated report/letter text adheres to the neutrality policy
 * (no certainty claims like "proves" or "caused by", no private business/person names).
 */
export function assertNeutralText(text: string): void {
  for (const rule of [...FORBIDDEN_CERTAINTY_PATTERNS, ...PRIVATE_ENTITY_PATTERNS]) {
    if (rule.pattern.test(text)) {
      throw new ContentPolicyError(`Generated text violated neutrality rule: ${rule.label}`);
    }
  }
}
