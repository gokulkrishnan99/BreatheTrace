import { describe, expect, it, vi } from "vitest";
import {
  extractToolNumbers,
  runGroundedChat,
  verifyNumericClaims,
  type LlmProviderAdapter,
} from "@/lib/agent";
import { getCurrentAir } from "@/lib/sources";

describe("lib/agent numeric claim verifier and retry-then-fallback", () => {
  it("accepts grounded numbers and allowlisted terms while rejecting fabricated numbers", async () => {
    const air = await getCurrentAir({
      lat: 12.97,
      lon: 77.64,
      mode: "demo",
      demoCity: "bengaluru",
    });
    const toolNums = extractToolNumbers(air);
    const pm25 = air.pollutants.pm2_5.value!;
    const aqi = air.aqi.aqi!;

    const ok = verifyNumericClaims(
      `1. For Bengaluru on 2026-11-29 at 14:00, India NAQI is ${aqi} (0-500) and PM2.5 is ${pm25} ug/m3 vs WHO 2021 24-hour guideline. Consider a fitted N95 or FFP2 mask.`,
      toolNums
    );
    expect(ok.passed).toBe(true);
    expect(ok.ungroundedNumbers).toHaveLength(0);

    const hallucinated = verifyNumericClaims(
      `PM2.5 is ${pm25} ug/m3 and tomorrow will reach 888.8 ug/m3 (412.6% increase).`,
      toolNums
    );
    expect(hallucinated.passed).toBe(false);
    expect(hallucinated.ungroundedNumbers).toEqual(["888.8", "412.6"]);
  });

  it("regenerates once when attempt 1 fails claim verification and succeeds on attempt 2", async () => {
    const air = await getCurrentAir({
      lat: 12.97,
      lon: 77.64,
      mode: "demo",
      demoCity: "bengaluru",
    });
    const pm25 = air.pollutants.pm2_5.value!;

    const provider: LlmProviderAdapter = {
      name: "gemini",
      generate: vi
        .fn()
        .mockResolvedValueOnce("PM2.5 is 999.9 ug/m3 right now.")
        .mockResolvedValueOnce(
          `Current estimates indicate PM2.5 is ${pm25} ug/m3 in Bengaluru.`
        ),
    };

    const res = await runGroundedChat(
      {
        message: "What is the current PM2.5?",
        lat: 12.97,
        lon: 77.64,
        standardId: "in-naqi",
        mode: "demo",
        demoCity: "bengaluru",
        stream: false,
      },
      { provider }
    );

    expect(provider.generate).toHaveBeenCalledTimes(2);
    expect(res.mode).toBe("llm");
    expect(res.verification.passed).toBe(true);
    expect(res.verification.regenerated).toBe(true);
    expect(res.verification.fellBackToTemplate).toBe(false);
    expect(res.answer_markdown).toContain("Illustrative demo data");
  });

  it("falls back to deterministic template if attempt 2 still invents numbers or uses accusatory phrasing", async () => {
    const provider: LlmProviderAdapter = {
      name: "anthropic",
      generate: vi
        .fn()
        .mockResolvedValueOnce("This proves XYZ Pvt Ltd caused 777.7 ug/m3.")
        .mockResolvedValueOnce("Still claiming 777.7 ug/m3."),
    };

    const res = await runGroundedChat(
      {
        message: "Why is pollution high?",
        lat: 12.97,
        lon: 77.64,
        standardId: "in-naqi",
        mode: "demo",
        demoCity: "bengaluru",
        stream: false,
      },
      { provider }
    );

    expect(provider.generate).toHaveBeenCalledTimes(2);
    expect(res.mode).toBe("template_fallback");
    expect(res.verification.passed).toBe(false);
    expect(res.verification.regenerated).toBe(true);
    expect(res.verification.fellBackToTemplate).toBe(true);
    expect(res.verification.ungroundedNumbers).toContain("777.7");
    expect(res.answer_markdown).not.toContain("777.7");
  });
});
