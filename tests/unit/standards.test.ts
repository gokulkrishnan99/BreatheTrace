import { describe, expect, it } from "vitest";
import {
  compareAgainstBenchmarks,
  computeAqi,
  computePollutantSubIndex,
  convertConcentration,
  evaluateThresholdExceedance,
  getAllStandards,
  getDefaultRegionalStandardForCountry,
  getGuidelineStandard,
  getRegionalAqiStandard,
  getStandard,
  isStandardReady,
} from "@/lib/standards";

describe("lib/standards/loader", () => {
  it("loads all four standards and identifies them as ready", () => {
    const all = getAllStandards();
    expect(all).toHaveLength(4);
    for (const standard of all) {
      expect(isStandardReady(standard)).toBe(true);
    }
    expect(getStandard("who-2021").shortName).toBe("WHO 2021");
    expect(getGuidelineStandard("who-2021").thresholds.length).toBeGreaterThanOrEqual(12);
    expect(getRegionalAqiStandard("in-naqi").kind).toBe("aqi-linear");
    expect(getRegionalAqiStandard("eu-aqi").kind).toBe("aqi-band");
  });

  it("maps country codes to default regional AQI standards", () => {
    expect(getDefaultRegionalStandardForCountry("IN")).toBe("in-naqi");
    expect(getDefaultRegionalStandardForCountry("in")).toBe("in-naqi");
    expect(getDefaultRegionalStandardForCountry("DE")).toBe("eu-aqi");
    expect(getDefaultRegionalStandardForCountry("FR")).toBe("eu-aqi");
    expect(getDefaultRegionalStandardForCountry("US")).toBe("us-aqi");
    expect(getDefaultRegionalStandardForCountry(null)).toBe("in-naqi");
  });

  it("returns false from isStandardReady when provenance or bands are missing", () => {
    const who = getGuidelineStandard("who-2021");
    expect(isStandardReady({ ...who, source_url: null })).toBe(false);
    expect(isStandardReady({ ...who, thresholds: [] })).toBe(false);

    const naqi = getRegionalAqiStandard("in-naqi");
    if (naqi.kind === "aqi-linear") {
      expect(isStandardReady({ ...naqi, breakpoints: {} })).toBe(false);
    }

    const eaqi = getRegionalAqiStandard("eu-aqi");
    if (eaqi.kind === "aqi-band") {
      expect(isStandardReady({ ...eaqi, pollutantBands: {} })).toBe(false);
    }
  });
});

describe("lib/standards/units", () => {
  it("converts SI mass and volume units accurately", () => {
    expect(convertConcentration("pm2_5", 25, "ug/m3", "ug/m3")).toBe(25);
    expect(convertConcentration("co", 2000, "ug/m3", "mg/m3")).toBe(2);
    expect(convertConcentration("co", 1.5, "mg/m3", "ug/m3")).toBe(1500);
    expect(convertConcentration("o3", 70, "ppb", "ppm")).toBeCloseTo(0.07, 6);
    expect(convertConcentration("o3", 0.07, "ppm", "ppb")).toBeCloseTo(70, 6);
  });

  it("converts gaseous mass and volume units using 25 C / 1 atm molar volume", () => {
    // 1 ppm CO at 24.45 L/mol, MW 28.01 => 28.01 / 24.45 = 1.145603 mg/m3
    const coMg = convertConcentration("co", 1, "ppm", "mg/m3");
    expect(coMg).toBeCloseTo(28.01 / 24.45, 4);
    expect(convertConcentration("co", coMg, "mg/m3", "ppm")).toBeCloseTo(1, 4);

    // O3: 100 ug/m3 -> ppb -> ug/m3 round-trip
    const o3Ppb = convertConcentration("o3", 100, "ug/m3", "ppb");
    expect(o3Ppb).toBeCloseTo((100 * 24.45) / 48, 4);
    expect(convertConcentration("o3", o3Ppb, "ppb", "ug/m3")).toBeCloseTo(100, 4);

    // NO2: 53 ppb -> ug/m3 -> ppb
    const no2Ug = convertConcentration("no2", 53, "ppb", "ug/m3");
    expect(no2Ug).toBeCloseTo((53 * 46.0055) / 24.45, 3);
    expect(convertConcentration("no2", no2Ug, "ug/m3", "ppb")).toBeCloseTo(53, 4);
  });

  it("rejects negative, non-finite, or particulate gas-volume conversions", () => {
    expect(() => convertConcentration("pm2_5", -5, "ug/m3", "ug/m3")).toThrow(RangeError);
    expect(() => convertConcentration("pm2_5", Number.NaN, "ug/m3", "ug/m3")).toThrow(RangeError);
    expect(() => convertConcentration("pm2_5", 15, "ug/m3", "ppb")).toThrow(Error);
    expect(() => convertConcentration("pm10", 50, "ppb", "ug/m3")).toThrow(Error);
  });
});

describe("lib/standards/aqi", () => {
  it("computes India NAQI across bands, dominant pollutant, and open-ended Severe range", () => {
    const satisfactory = computeAqi(
      {
        pm2_5: { value: 45, unit: "ug/m3" },
        pm10: { value: 75, unit: "ug/m3" },
        co: { value: 1500, unit: "ug/m3" }, // 1.5 mg/m3
      },
      "in-naqi"
    );

    expect(satisfactory.scale).toBe("0-500");
    expect(satisfactory.dominantPollutant).toBe("pm2_5");
    // PM2.5 = 45 in [31..60] -> [51..100]: 51 + (49/29)*14 = 74.66 -> 75
    expect(satisfactory.aqi).toBe(75);
    expect(satisfactory.category?.label).toBe("Satisfactory");
    expect(satisfactory.subIndices.co?.standardUnit).toBe("mg/m3");
    expect(satisfactory.provenance.verificationStatus).toBe("verify before release");

    const severe = computeAqi({ pm2_5: { value: 320, unit: "ug/m3" } }, "in-naqi");
    expect(severe.aqi).toBeGreaterThanOrEqual(401);
    expect(severe.aqi).toBeLessThanOrEqual(500);
    expect(severe.category?.label).toBe("Severe");
  });

  it("computes US EPA May 2024 AQI including PM2.5 revised breakpoints, rounding gaps, and above-scale values", () => {
    const goodEdge = computeAqi({ pm2_5: { value: 9.0, unit: "ug/m3" } }, "us-aqi");
    expect(goodEdge.aqi).toBe(50);
    expect(goodEdge.category?.label).toBe("Good");

    // 9.04 falls in the discrete gap between 9.0 and 9.1
    const gapLow = computeAqi({ pm2_5: { value: 9.04, unit: "ug/m3" } }, "us-aqi");
    expect(gapLow.aqi).toBe(50);

    // 9.08 falls closer to 9.1 (Moderate)
    const gapHigh = computeAqi({ pm2_5: { value: 9.08, unit: "ug/m3" } }, "us-aqi");
    expect(gapHigh.aqi).toBe(51);

    // 2024 Very Unhealthy ceiling at 225.4
    const veryUnhealthy = computeAqi({ pm2_5: { value: 225.4, unit: "ug/m3" } }, "us-aqi");
    expect(veryUnhealthy.aqi).toBe(300);
    expect(veryUnhealthy.category?.label).toBe("Very Unhealthy");

    // 2024 Hazardous ceiling at 325.4 and above-scale clamping
    const hazardous = computeAqi({ pm2_5: { value: 325.4, unit: "ug/m3" } }, "us-aqi");
    expect(hazardous.aqi).toBe(500);
    expect(hazardous.category?.label).toBe("Hazardous");

    const aboveScale = computeAqi({ pm2_5: { value: 450, unit: "ug/m3" } }, "us-aqi");
    expect(aboveScale.aqi).toBe(500);
    expect(aboveScale.subIndices.pm2_5?.exceedsScale).toBe(true);

    // O3 in ug/m3 converted to ppm: 0.070 ppm ~= 137.42 ug/m3 => AQI 100
    const o3ug = convertConcentration("o3", 0.07, "ppm", "ug/m3");
    const o3Result = computeAqi({ o3: { value: o3ug, unit: "ug/m3" } }, "us-aqi");
    expect(o3Result.aqi).toBe(100);
  });

  it("computes EU EAQI 1-6 bands and warns on unsupported pollutants like CO", () => {
    const result = computeAqi(
      {
        pm2_5: { value: 12, unit: "ug/m3" }, // Band 2 (Fair: 5-15)
        no2: { value: 75, unit: "ug/m3" }, // Band 4 (Poor: 60-100)
        co: { value: 1.2, unit: "mg/m3" }, // Unsupported in EU EAQI
      },
      "eu-aqi"
    );

    expect(result.scale).toBe("1-6");
    expect(result.aqi).toBe(4);
    expect(result.dominantPollutant).toBe("no2");
    expect(result.category?.label).toBe("Poor");
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("co");

    const euStandard = getRegionalAqiStandard("eu-aqi");
    const extreme = computePollutantSubIndex("pm10", 300, "ug/m3", euStandard);
    expect(extreme?.subIndex).toBe(6);
    expect(extreme?.categoryLabel).toBe("Extremely poor");
  });

  it("returns null AQI with warning when no supported pollutants are provided", () => {
    const empty = computeAqi({ co: { value: 1, unit: "mg/m3" } }, "eu-aqi");
    expect(empty.aqi).toBeNull();
    expect(empty.dominantPollutant).toBeNull();
    expect(empty.category).toBeNull();
    expect(empty.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it("evaluates exceedances against WHO 2021 and India NAAQS thresholds", () => {
    const comparison = compareAgainstBenchmarks("pm2_5", 45, "ug/m3", "24h", "in-naqi");
    expect(comparison).toHaveLength(2);

    const who = comparison.find((r) => r.standardId === "who-2021");
    expect(who?.limit).toBe(15);
    expect(who?.exceeded).toBe(true);
    expect(who?.ratio).toBe(3);

    const naaqs = comparison.find((r) => r.standardId === "in-naqi");
    expect(naaqs?.limit).toBe(60);
    expect(naaqs?.exceeded).toBe(false);
    expect(naaqs?.ratio).toBe(0.75);

    // US AQI has no regulatory thresholds in us-aqi.json
    expect(evaluateThresholdExceedance("pm2_5", 20, "ug/m3", "24h", "us-aqi")).toBeNull();
  });
});
