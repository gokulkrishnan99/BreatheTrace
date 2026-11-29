import { buildSafetyPrefix, shouldAddMaskGuidance } from "./safety";
import type { SafetyFlag } from "./schema";
import type { ExecutedToolBundle } from "./tools";

/**
 * Generates a calm, neutral, 100%-grounded response strictly from executed tool outputs
 * whenever no LLM key is configured, the LLM provider fails, or claim verification fails twice.
 */
export function buildDeterministicTemplateResponse(
  bundle: ExecutedToolBundle,
  safetyFlags: ReadonlyArray<SafetyFlag>,
  message: string
): { answer_markdown: string; followups: string[] } {
  const sections: string[] = [];

  const prefix = buildSafetyPrefix(safetyFlags);
  if (prefix) {
    sections.push(prefix);
  }

  if (bundle.isDemo) {
    sections.push(
      `**${bundle.demoNotice ?? "Illustrative demo data, not real measurements"}**`
    );
  }

  const air = bundle.currentAir;
  if (air) {
    const aqiVal = air.aqi.aqi ?? "N/A";
    const catLabel = air.aqi.category?.label ?? "Unknown";
    const dom = air.aqi.dominantPollutant ? air.aqi.dominantPollutant.toUpperCase() : "N/A";
    const pm25 = air.pollutants.pm2_5.value;
    const pm10 = air.pollutants.pm10.value;

    sections.push(
      `For **${bundle.locationLabel}**, current estimates indicate an ${air.aqi.provenance.shortName} of **${aqiVal}** (${catLabel}, dominant pollutant: ${dom}). PM2.5 is **${pm25 ?? "N/A"} ug/m3** and PM10 is **${pm10 ?? "N/A"} ug/m3** (${air.freshness.label}; Confidence: **${air.confidence}**; Source: ${air.source}).`
    );

    if (air.aqi.category?.healthGuidance) {
      sections.push(air.aqi.category.healthGuidance);
    }

    if (shouldAddMaskGuidance(message, pm25)) {
      sections.push(
        "If spending prolonged time outdoors near elevated PM2.5, a **well-fitted N95 or FFP2 respirator** reduces fine-particle inhalation substantially more than cloth or loose surgical masks."
      );
    }
  }

  if (bundle.forecast && bundle.forecastSummary) {
    const fs = bundle.forecastSummary;
    const bestTime = fs.bestHourUtc ? fs.bestHourUtc.slice(0, 16).replace("T", " ") : "N/A";
    sections.push(
      `**48-hour forecast:** PM2.5 estimates range from **${fs.minPm25 ?? "N/A"} ug/m3** (lowest around ${bestTime} UTC) up to **${fs.maxPm25 ?? "N/A"} ug/m3**, with AQI ranging between **${fs.minAqi ?? "N/A"}** and **${fs.maxAqi ?? "N/A"}**. ${bundle.forecast.uncertaintyNote}`
    );
  }

  if (bundle.historyStats) {
    const h = bundle.historyStats;
    const pm25Hist = h.summaries.pm2_5;
    if (h.insufficientData) {
      sections.push(
        `**Recent 14-day archive (${h.startDate} to ${h.endDate}):** Completeness is **${h.overallCompletenessPct}%**, which is below the 70% threshold required for reliable exposure claims.`
      );
    } else {
      sections.push(
        `**14-day summary (${h.startDate} to ${h.endDate}):** PM2.5 averaged **${pm25Hist.mean ?? "N/A"} ug/m3** (P90: **${pm25Hist.p90 ?? "N/A"} ug/m3**, peak: **${pm25Hist.max ?? "N/A"} ug/m3**) across ${pm25Hist.n} hours (${pm25Hist.completenessPct}% complete), exceeding the WHO 2021 24-hour guideline during **${pm25Hist.exceedanceHoursWho24h} hours**.`
      );
    }
  } else if (bundle.historyError) {
    sections.push(
      `Historical archive note: ${bundle.historyError} No unverified historical estimates were substituted.`
    );
  }

  if (bundle.confidence === "Low") {
    sections.push(
      "**Low-Confidence Caution:** Because confidence is **Low** (model fallback, stale snapshot, or demo fixture), do not treat these values as definitive assurance that outdoor air is safe."
    );
  }

  sections.push(
    "_Informational guidance only — not medical advice. Model estimates support, rather than replace, official regulatory monitoring._"
  );

  const followups = [
    "What does the 48-hour forecast look like?",
    "How do the past 14 days compare against WHO 2021 guidelines?",
    "Should sensitive groups wear an N95/FFP2 mask outdoors right now?",
  ];

  return {
    answer_markdown: sections.join("\n\n"),
    followups,
  };
}
