import { describe, expect, it } from "vitest";
import {
  buildPersonalizedGuidance,
  DEFAULT_HEALTH_PROFILE,
  HEALTH_DISCLAIMER,
  isSensitiveProfile,
  parseHealthProfile,
} from "@/lib/health-profile";

describe("lib/health-profile", () => {
  it("parses valid profiles and falls back cleanly on malformed inputs", () => {
    expect(parseHealthProfile(null)).toEqual(DEFAULT_HEALTH_PROFILE);
    expect(parseHealthProfile({ ageBand: "unknown" })).toEqual(DEFAULT_HEALTH_PROFILE);

    const custom = {
      ageBand: "older_adult",
      condition: "asthma_respiratory",
      activity: "indoor_light",
    } as const;
    expect(parseHealthProfile(custom)).toEqual(custom);
  });

  it("identifies sensitive profiles accurately", () => {
    expect(isSensitiveProfile(DEFAULT_HEALTH_PROFILE)).toBe(false);
    expect(
      isSensitiveProfile({ ...DEFAULT_HEALTH_PROFILE, ageBand: "child" })
    ).toBe(true);
    expect(
      isSensitiveProfile({ ...DEFAULT_HEALTH_PROFILE, ageBand: "older_adult" })
    ).toBe(true);
    expect(
      isSensitiveProfile({ ...DEFAULT_HEALTH_PROFILE, condition: "pregnant" })
    ).toBe(true);
  });

  it("builds guidance across severities, includes N95/FFP2 advice and Low-confidence caution", () => {
    const good = buildPersonalizedGuidance({
      severity: "good",
      pm25UgM3: 8,
      confidence: "Medium",
      profile: DEFAULT_HEALTH_PROFILE,
    });
    expect(good.maskAdvice).toBeNull();
    expect(good.lowConfidenceCaution).toBeNull();
    expect(good.disclaimer).toBe(HEALTH_DISCLAIMER);

    const sensitiveModerate = buildPersonalizedGuidance({
      severity: "moderate",
      pm25UgM3: 42,
      confidence: "Low",
      profile: { ageBand: "adult", condition: "asthma_respiratory", activity: "commute_walk" },
    });
    expect(sensitiveModerate.maskAdvice).toContain("N95 or FFP2");
    expect(sensitiveModerate.lowConfidenceCaution).toContain("Confidence is Low");

    const generalModerate = buildPersonalizedGuidance({
      severity: "satisfactory",
      pm25UgM3: 42,
      confidence: "Medium",
      profile: { ageBand: "adult", condition: "none", activity: "outdoor_exercise" },
    });
    expect(generalModerate.maskAdvice).toBeNull();

    const severe = buildPersonalizedGuidance({
      severity: "severe",
      pm25UgM3: 260,
      confidence: "Medium",
      profile: { ageBand: "child", condition: "none", activity: "outdoor_exercise" },
    });
    expect(severe.headline).toContain("High exposure risk");
    expect(severe.maskAdvice).toContain("N95 or FFP2");

    const missing = buildPersonalizedGuidance({
      severity: null,
      pm25UgM3: null,
      confidence: "Low",
      profile: DEFAULT_HEALTH_PROFILE,
    });
    expect(missing.headline).toContain("unavailable");
    expect(missing.lowConfidenceCaution).toBeTruthy();

    const poor = buildPersonalizedGuidance({
      severity: "poor",
      pm25UgM3: 95,
      confidence: "Medium",
      profile: DEFAULT_HEALTH_PROFILE,
    });
    expect(poor.headline).toContain("Limit prolonged outdoor exertion");
  });
});
