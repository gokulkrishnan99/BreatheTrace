import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AirQualityStandardSchema,
  parseAirQualityStandard,
  type StandardId,
} from "@/lib/standards/schema";

const STANDARD_FILES: ReadonlyArray<{ id: StandardId; file: string; kind: string }> = [
  { id: "who-2021", file: "who-2021.json", kind: "guideline" },
  { id: "in-naqi", file: "in-naqi.json", kind: "aqi-linear" },
  { id: "us-aqi", file: "us-aqi.json", kind: "aqi-linear" },
  { id: "eu-aqi", file: "eu-aqi.json", kind: "aqi-band" },
];

describe("lib/standards/schema and template files", () => {
  it.each(STANDARD_FILES)(
    "validates $file as an empty unverified template",
    ({ id, file, kind }) => {
      const fullPath = resolve(process.cwd(), "data/standards", file);
      const raw: unknown = JSON.parse(readFileSync(fullPath, "utf8"));
      const parsed = parseAirQualityStandard(raw);

      expect(parsed.id).toBe(id);
      expect(parsed.kind).toBe(kind);
      expect(parsed.verificationStatus).toBe("verify before release");
      expect(parsed.source_url).toBeNull();
      expect(parsed.version).toBeNull();
      expect(parsed.retrievedAt).toBeNull();

      if (parsed.kind === "guideline") {
        expect(parsed.thresholds).toHaveLength(0);
      } else if (parsed.kind === "aqi-linear") {
        expect(parsed.categories).toHaveLength(0);
        expect(Object.keys(parsed.breakpoints)).toHaveLength(0);
      } else {
        expect(parsed.categories).toHaveLength(0);
        expect(Object.keys(parsed.pollutantBands)).toHaveLength(0);
      }
    }
  );

  it("rejects unknown standard ids and invalid source_url values", () => {
    const invalid = {
      id: "unknown-std",
      kind: "guideline",
      name: "Invalid",
      shortName: "INV",
      region: "Nowhere",
      authority: "None",
      source_url: "not-a-url",
      version: null,
      retrievedAt: null,
      verificationStatus: "verify before release",
      thresholds: [],
    };

    const result = AirQualityStandardSchema.safeParse(invalid);
    expect(result.success).toBe(false);
  });

  it("accepts a populated linear AQI standard when properly structured", () => {
    const validLinear = {
      id: "in-naqi",
      kind: "aqi-linear",
      name: "India NAQI",
      shortName: "NAQI",
      region: "India",
      authority: "CPCB",
      source_url: "https://cpcb.nic.in/",
      version: "2014",
      retrievedAt: "2026-11-29",
      verificationStatus: "verify before release",
      categories: [
        {
          id: "good",
          label: "Good",
          aqiMin: 0,
          aqiMax: 50,
          severity: "good",
          healthGuidance: "Minimal impact.",
          colorToken: "aqi-good",
        },
      ],
      breakpoints: {
        pm2_5: {
          unit: "ug/m3",
          averagingPeriod: "24h",
          bands: [{ cLow: 0, cHigh: 30, iLow: 0, iHigh: 50 }],
        },
      },
    };

    const parsed = parseAirQualityStandard(validLinear);
    expect(parsed.kind).toBe("aqi-linear");
  });
});
