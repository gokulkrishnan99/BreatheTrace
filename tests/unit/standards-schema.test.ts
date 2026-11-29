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

describe("lib/standards/schema and official standards JSON files", () => {
  it.each(STANDARD_FILES)(
    "validates $file against AirQualityStandardSchema with provenance metadata",
    ({ id, file, kind }) => {
      const fullPath = resolve(process.cwd(), "data/standards", file);
      const raw: unknown = JSON.parse(readFileSync(fullPath, "utf8"));
      const parsed = parseAirQualityStandard(raw);

      expect(parsed.id).toBe(id);
      expect(parsed.kind).toBe(kind);
      expect(parsed.verificationStatus).toBe("verify before release");
      expect(parsed.source_url).toMatch(/^https:\/\//);
      expect(parsed.version).toBeTruthy();
      expect(parsed.retrievedAt).toBe("2026-11-29");

      if (parsed.kind === "guideline") {
        expect(parsed.thresholds.length).toBeGreaterThan(0);
      } else if (parsed.kind === "aqi-linear") {
        expect(parsed.categories).toHaveLength(6);
        expect(Object.keys(parsed.breakpoints).length).toBe(6);
      } else {
        expect(parsed.categories).toHaveLength(6);
        expect(Object.keys(parsed.pollutantBands).length).toBe(5);
        expect(parsed.pollutantBands.co).toBeUndefined();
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

  it("rejects negative concentration limits", () => {
    const invalidLimit = {
      id: "who-2021",
      kind: "guideline",
      name: "WHO",
      shortName: "WHO",
      region: "Global",
      authority: "WHO",
      source_url: "https://www.who.int/",
      version: "2021",
      retrievedAt: "2026-11-29",
      verificationStatus: "verify before release",
      thresholds: [
        {
          pollutant: "pm2_5",
          averagingPeriod: "24h",
          unit: "ug/m3",
          limit: -1,
        },
      ],
    };

    expect(AirQualityStandardSchema.safeParse(invalidLimit).success).toBe(false);
  });
});
