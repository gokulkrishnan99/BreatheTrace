import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildEvidenceSnapshot,
  computeEvidenceReport,
  countExpectedFocusWindowHours,
  normalizeFocusWindow,
  type FrozenHourlyRecord,
} from "@/lib/evidence";
import { computeSnapshotSha256, EVIDENCE_ALGO_VERSION, verifyStoredReport } from "@/lib/integrity";
import { renderEvidencePackPdf } from "@/lib/pdf";

function makeFullWeekSeries(
  startDate: string,
  days: number,
  filterFn?: (utcIso: string, index: number) => boolean
): FrozenHourlyRecord[] {
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const rows: FrozenHourlyRecord[] = [];
  for (let i = 0; i < days * 24; i++) {
    const ts = new Date(startMs + i * 3_600_000).toISOString();
    const keep = filterFn ? filterFn(ts, i) : true;
    rows.push({
      ts,
      pm2_5: keep ? 35 + (i % 12) : null,
      pm10: keep ? 70 + (i % 15) : null,
      no2: keep ? 28 + (i % 8) : null,
      o3: keep ? 52 + (i % 10) : null,
      so2: keep ? 11 + (i % 4) : null,
      co: keep ? 800 + (i % 40) : null,
    });
  }
  return rows;
}

describe("lib/evidence/focus-window", () => {
  it("normalizes school_hours, morning_commute, custom, and rejects invalid hour ranges", () => {
    expect(normalizeFocusWindow(null)).toBeUndefined();
    expect(normalizeFocusWindow({ preset: "all_hours" })).toBeUndefined();

    const school = normalizeFocusWindow({ preset: "school_hours" })!;
    expect(school).toMatchObject({ startHour: 8, endHour: 15, days: "weekdays" });

    const commute = normalizeFocusWindow({ preset: "morning_commute" })!;
    expect(commute).toMatchObject({ startHour: 7, endHour: 10, days: "all" });

    const custom = normalizeFocusWindow({
      preset: "custom",
      startHour: 17,
      endHour: 21,
      days: "weekends",
    })!;
    expect(custom.label).toContain("17:00-21:00 Weekends");

    expect(() =>
      normalizeFocusWindow({ preset: "custom", startHour: 15, endHour: 15, days: "all" })
    ).toThrow(RangeError);
    expect(() =>
      normalizeFocusWindow({ preset: "custom", startHour: 0, endHour: 25, days: "all" })
    ).toThrow(RangeError);
  });

  it("evaluates school hours deterministically in the report stored timezone (Asia/Kolkata)", () => {
    // 2026-11-16 (Mon) to 2026-11-22 (Sun): 5 weekdays * 7 hours (08..14) = 35 expected slice hours
    const fw = normalizeFocusWindow({ preset: "school_hours" })!;
    expect(countExpectedFocusWindowHours("2026-11-16", "2026-11-22", "Asia/Kolkata", fw)).toBe(35);

    // 2026-11-21 (Sat) to 2026-11-22 (Sun): 0 school-hour weekday slots
    expect(countExpectedFocusWindowHours("2026-11-21", "2026-11-22", "Asia/Kolkata", fw)).toBe(0);

    const series = makeFullWeekSeries("2026-11-16", 7);
    const snapshot = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar School",
      startDate: "2026-11-16",
      endDate: "2026-11-22",
      timezone: "Asia/Kolkata",
      purpose: "school",
      standardId: "in-naqi",
      focusWindow: { preset: "school_hours" },
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: false,
      demoNotice: null,
      capturedAt: "2026-11-23T00:00:00.000Z",
      hourlySeries: series,
    });

    const stats = computeEvidenceReport(snapshot);
    expect(stats.status).toBe("ready");
    expect(stats.focusWindowSummary?.status).toBe("ready");
    expect(stats.focusWindowSummary?.expectedHours).toBe(35);
    expect(stats.focusWindowSummary?.observedHours).toBe(35);
    expect(stats.focusWindowSummary?.activeDaysCount).toBe(5);
    expect(stats.focusWindowSummary?.pm25CompletenessPct).toBe(100);
    expect(stats.focusWindowSummary?.pm25Mean).toMatchObject({
      unit: "ug/m3",
      n: 35,
      completeness: 100,
      sources: ["Open-Meteo Air Quality"],
      confidence: "Medium",
    });
    expect(stats.letter?.bodyMarkdown).toContain("School Hours (08:00-15:00 Weekdays)");
  });

  it("enforces an independent 70% completeness gate per slice even when overall 24h completeness passes", () => {
    // Drop only IST school hours (UTC 02:30..09:29 -> UTC hours 3..8 on Mon-Fri -> Asia/Kolkata 08:30..14:30)
    // across 3 weekdays so overall 24h stays > 85% while school-hours slice drops below 70%.
    let droppedSchoolHours = 0;
    const series = makeFullWeekSeries("2026-11-16", 7, (utcIso) => {
      const d = new Date(utcIso);
      const istHour = (d.getUTCHours() + 5 + (d.getUTCMinutes() >= 30 ? 1 : 0)) % 24;
      const day = d.getUTCDay(); // 1..5 Mon..Fri
      const isSchoolHour = day >= 1 && day <= 5 && istHour >= 8 && istHour < 15;
      if (isSchoolHour && droppedSchoolHours < 14) {
        droppedSchoolHours += 1;
        return false; // 21/35 = 60% (< 70%)
      }
      return true;
    });

    const snapshot = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar School",
      startDate: "2026-11-16",
      endDate: "2026-11-22",
      timezone: "Asia/Kolkata",
      purpose: "school",
      standardId: "in-naqi",
      focusWindow: { preset: "school_hours" },
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: false,
      demoNotice: null,
      capturedAt: "2026-11-23T00:00:00.000Z",
      hourlySeries: series,
    });

    const stats = computeEvidenceReport(snapshot);
    expect(stats.status).toBe("ready");
    expect(stats.overallCompletenessPct).toBeGreaterThan(85);
    expect(stats.focusWindowSummary?.status).toBe("insufficient_data");
    expect(stats.focusWindowSummary?.pm25CompletenessPct).toBeLessThan(70);
    expect(stats.focusWindowSummary?.pm25Mean.value).toBeNull();
    expect(stats.focusWindowSummary?.refusalReason).toContain("70.0%");
  });

  it("hashes focusWindow deterministically, passes verifyStoredReport, and renders 3-page PDF", async () => {
    const series = makeFullWeekSeries("2026-11-16", 7);
    const snapA = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar",
      startDate: "2026-11-16",
      endDate: "2026-11-22",
      timezone: "Asia/Kolkata",
      purpose: "neighbourhood",
      standardId: "in-naqi",
      focusWindow: { preset: "morning_commute" },
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: false,
      demoNotice: null,
      capturedAt: "2026-11-23T00:00:00.000Z",
      hourlySeries: series,
    });

    const snapAll = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar",
      startDate: "2026-11-16",
      endDate: "2026-11-22",
      timezone: "Asia/Kolkata",
      purpose: "neighbourhood",
      standardId: "in-naqi",
      focusWindow: { preset: "all_hours" },
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: false,
      demoNotice: null,
      capturedAt: "2026-11-23T00:00:00.000Z",
      hourlySeries: series,
    });

    const hashA = computeSnapshotSha256(snapA, EVIDENCE_ALGO_VERSION);
    const hashAll = computeSnapshotSha256(snapAll, EVIDENCE_ALGO_VERSION);
    expect(hashA).not.toBe(hashAll);

    const statsA = computeEvidenceReport(snapA);
    const report = {
      id: "fw-verify-test",
      version: 1,
      supersedesId: null,
      createdAt: "2026-11-23T00:00:00.000Z",
      algoVersion: EVIDENCE_ALGO_VERSION,
      sha256: hashA,
      snapshot: snapA,
      derivedStats: statsA,
    };

    const verify = verifyStoredReport(report);
    expect(verify.verified).toBe(true);
    expect(verify.hashMatches).toBe(true);
    expect(verify.statsMatch).toBe(true);

    const pdfBytes = await renderEvidencePackPdf(report, "https://breathetrace.example");
    expect((await PDFDocument.load(pdfBytes)).getPageCount()).toBe(3);
  });
});
