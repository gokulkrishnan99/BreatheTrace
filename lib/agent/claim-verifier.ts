export interface ClaimVerificationResult {
  passed: boolean;
  ungroundedNumbers: string[];
  checkedCount: number;
}

/**
 * Recursively collects all finite numeric values present inside executed tool outputs,
 * along with rounded integer / 1-decimal / 2-decimal variants for rounding tolerance.
 */
export function extractToolNumbers(payload: unknown): number[] {
  const collected = new Set<number>();

  const walk = (val: unknown): void => {
    if (typeof val === "number") {
      if (Number.isFinite(val)) {
        collected.add(val);
        collected.add(Math.round(val));
        collected.add(Number(val.toFixed(1)));
        collected.add(Number(val.toFixed(2)));
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        walk(item);
      }
      return;
    }
    if (val && typeof val === "object") {
      for (const prop of Object.values(val as Record<string, unknown>)) {
        walk(prop);
      }
    }
  };

  walk(payload);
  return Array.from(collected);
}

/**
 * Strips non-claim structural numbers (chemical formulas, mask ratings, standard years,
 * averaging-window nouns, ISO dates/times, emergency phone numbers, and markdown list markers)
 * before auditing numeric claims.
 */
function stripAllowlistedNumericTokens(markdown: string): string {
  return (
    markdown
      // Chemical formulas & units
      .replace(/\bPM\s?2\.5\b/gi, "PM_FINE")
      .replace(/\bPM\s?10\b/gi, "PM_COARSE")
      .replace(/\b(NO2|NO_2|O3|O_3|SO2|SO_2|CO2|CO_2)\b/gi, "GAS_LABEL")
      .replace(/\b(ug\/m3|mg\/m3|µg\/m³)\b/gi, "UNIT")
      // Mask / respirator designations
      .replace(/\b(N95|FFP2|FFP3|N99)\b/gi, "RESPIRATOR")
      // Regulatory / guideline standard names & scales
      .replace(/\bWHO\s+2021\b/gi, "WHO_STD")
      .replace(/\bNAAQS\s+2009\b/gi, "NAAQS_STD")
      .replace(/\bNAQI\s+2014\b/gi, "NAQI_STD")
      .replace(/\bEPA\s+2024\b/gi, "EPA_STD")
      .replace(/\b(0[-–]500|1[-–]6)\b/g, "SCALE")
      // ISO dates and HH:MM timestamps
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, "DATE")
      .replace(/\b\d{1,2}:\d{2}\b/g, "TIME")
      // Standard averaging windows, completeness gate, and grid size
      .replace(/\b(1|8|24|48)[-\s]?(hour|hours|hr|hrs|h)\b/gi, "WINDOW")
      .replace(/\b(14|30|60|90)[-\s]?(day|days|d)\b/gi, "PERIOD")
      .replace(/\b(3\s+hours?|70(\.0)?%|1(\.1)?\s?km)\b/gi, "POLICY_CONST")
      // Emergency contact numbers
      .replace(/\b(112|108|911)\b/g, "EMERGENCY_NUM")
      // Markdown ordered list markers (e.g. "1. ")
      .replace(/(^|\n)\s*\d+\.\s+/g, "$1 ")
  );
}

/**
 * Verifies that every numeric claim appearing in generated assistant markdown
 * traces to at least one number observed in `toolNumbers` within rounding tolerance.
 */
export function verifyNumericClaims(
  markdown: string,
  toolNumbers: ReadonlyArray<number>
): ClaimVerificationResult {
  const sanitized = stripAllowlistedNumericTokens(markdown);
  const matches = sanitized.match(/-?\d+(?:\.\d+)?/g) ?? [];
  const ungrounded: string[] = [];

  for (const token of matches) {
    const parsed = Number(token);
    if (!Number.isFinite(parsed)) {
      continue;
    }

    const grounded = toolNumbers.some((expected) => {
      const tolerance = Math.max(0.15, Math.abs(expected) * 0.015);
      return Math.abs(parsed - expected) <= tolerance;
    });

    if (!grounded) {
      ungrounded.push(token);
    }
  }

  return {
    passed: ungrounded.length === 0,
    ungroundedNumbers: ungrounded,
    checkedCount: matches.length,
  };
}
