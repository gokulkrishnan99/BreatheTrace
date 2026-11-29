import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  assertNeutralText,
  buildEvidenceSnapshot,
  computeEvidenceReport,
  ContentPolicyError,
  fetchFrozenHourlySeries,
  getLocalTimeParts,
  normalizeReportTimezone,
  sanitizeContextNote,
} from "@/lib/evidence";
import { buildDiurnalChartSvg, renderEvidencePackPdf } from "@/lib/pdf";
import { computeSnapshotSha256, EVIDENCE_ALGO_VERSION } from "@/lib/integrity";
import type { FrozenHourlyRecord } from "@/lib/evidence";

function makeHourlySeries(days: number, validHoursCount: number): FrozenHourlyRecord[] {
  const total = days * 24;
  const startMs = Date.parse("2026-11-01T00:00:00.000Z");
  const rows: FrozenHourlyRecord[] = [];
  for (let i = 0; i < total; i++) {
    const isValid = i < validHoursCount;
    rows.push({
      ts: new Date(startMs + i * 3_600_000).toISOString(),
      pm2_5: isValid ? 25 + (i % 15) : null,
      pm10: isValid ? 55 + (i % 20) : null,
      no2: isValid ? 22 + (i % 10) : null,
      o3: isValid ? 48 + (i % 12) : null,
      so2: isValid ? 10 + (i % 4) : null,
      co: isValid ? 750 + (i % 30) : null,
    });
  }
  return rows;
}

describe("lib/evidence completeness, timezone, neutrality, and PDF", () => {
  it("refuses below 70% completeness (69% fails) and succeeds at 70%", async () => {
    // 10 days = 240 hours; 165 valid = 68.8% (<70%), 168 valid = 70.0%
    const snap69 = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar",
      startDate: "2026-11-01",
      endDate: "2026-11-10",
      purpose: "school",
      standardId: "in-naqi",
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: false,
      demoNotice: null,
      capturedAt: "2026-11-11T00:00:00.000Z",
      hourlySeries: makeHourlySeries(10, 165),
    });

    const stats69 = computeEvidenceReport(snap69);
    expect(stats69.status).toBe("insufficient_data");
    expect(stats69.pm25CompletenessPct).toBeLessThan(70);
    expect(stats69.letter).toBeNull();
    expect(stats69.guidanceToCollectMore).toBeTruthy();

    await expect(
      renderEvidencePackPdf(
        {
          id: "low-comp",
          version: 1,
          supersedesId: null,
          createdAt: "2026-11-11T00:00:00.000Z",
          algoVersion: EVIDENCE_ALGO_VERSION,
          sha256: computeSnapshotSha256(snap69),
          snapshot: snap69,
          derivedStats: stats69,
        },
        "https://breathetrace.example"
      )
    ).rejects.toThrow(/70(\.0)?%/);

    const snap70 = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar",
      startDate: "2026-11-01",
      endDate: "2026-11-10",
      purpose: "school",
      standardId: "in-naqi",
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: false,
      demoNotice: null,
      capturedAt: "2026-11-11T00:00:00.000Z",
      hourlySeries: makeHourlySeries(10, 168),
    });

    const stats70 = computeEvidenceReport(snap70);
    expect(stats70.status).toBe("ready");
    expect(stats70.pm25CompletenessPct).toBe(70);
    expect(stats70.summaryMetrics.pm25Mean).toMatchObject({
      unit: "ug/m3",
      n: 168,
      completeness: 70,
      sources: ["Open-Meteo Air Quality"],
      confidence: "Medium",
    });
    expect(stats70.confidencePlainExplanation).toContain("model estimates");
    expect(stats70.letter?.bodyMarkdown).toContain("indicate");
    expect(stats70.letter?.bodyMarkdown).toContain("Limitations");
  });

  it("computes diurnal and weekday buckets deterministically in the stated timezone", () => {
    expect(normalizeReportTimezone(undefined)).toBe("Asia/Kolkata");
    expect(() => normalizeReportTimezone("Mars/Olympus")).toThrow(RangeError);
    expect(() => getLocalTimeParts("not-a-timestamp", "Asia/Kolkata")).toThrow(RangeError);

    // 2026-11-28T00:30:00Z is 06:00 IST (Sat) in Asia/Kolkata
    const ist = getLocalTimeParts("2026-11-28T00:30:00.000Z", "Asia/Kolkata");
    expect(ist.localDate).toBe("2026-11-28");
    expect(ist.localHour).toBe(6);
    expect(ist.isWeekday).toBe(false);
  });

  it("sanitizes free text and blocks private entity names or accusatory certainty phrases", () => {
    expect(sanitizeContextNote("  <b>Near</b> school gate  ")).toBe("Near school gate");
    expect(sanitizeContextNote("   ")).toBeNull();
    expect(() => sanitizeContextNote("x".repeat(250))).toThrow(ContentPolicyError);
    expect(() => sanitizeContextNote("This proves pollution")).toThrow(ContentPolicyError);
    expect(() => sanitizeContextNote("Smoke caused by plant")).toThrow(ContentPolicyError);
    expect(() => sanitizeContextNote("Acme Pvt Ltd factory")).toThrow(ContentPolicyError);
    expect(() => sanitizeContextNote("Owned by Mr. Sharma")).toThrow(ContentPolicyError);
    expect(() => assertNeutralText("Data proves fault")).toThrow(ContentPolicyError);
  });

  it("renders a 3-page pure-JS PDF with diurnal SVG chart", async () => {
    const snap = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar",
      startDate: "2026-11-01",
      endDate: "2026-11-07",
      timezone: "Asia/Kolkata",
      purpose: "neighbourhood",
      standardId: "in-naqi",
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: true,
      demoNotice: "Illustrative demo data, not real measurements",
      capturedAt: "2026-11-08T00:00:00.000Z",
      hourlySeries: makeHourlySeries(7, 168),
    });

    const stats = computeEvidenceReport(snap);
    const svg = buildDiurnalChartSvg(stats.diurnalProfile, snap.period.timezone);
    expect(svg).toContain("<svg");
    expect(svg).toContain("WHO 2021");

    const pdfBytes = await renderEvidencePackPdf(
      {
        id: "test-pdf-1",
        version: 1,
        supersedesId: null,
        createdAt: "2026-11-08T00:00:00.000Z",
        algoVersion: EVIDENCE_ALGO_VERSION,
        sha256: computeSnapshotSha256(snap),
        snapshot: snap,
        derivedStats: stats,
      },
      "https://breathetrace.example"
    );

    const parsed = await PDFDocument.load(pdfBytes);
    expect(parsed.getPageCount()).toBe(3);

    // Also verify non-demo live PDF + workplace purpose + context note
    const liveSnap = buildEvidenceSnapshot({
      lat: 12.97,
      lon: 77.64,
      locationLabel: "Indiranagar",
      startDate: "2026-11-01",
      endDate: "2026-11-07",
      timezone: "Asia/Kolkata",
      purpose: "workplace",
      standardId: "us-aqi",
      optionalContextNote: "Transit depot perimeter",
      sourceLabels: ["Open-Meteo Air Quality"],
      isDemo: false,
      demoNotice: null,
      capturedAt: "2026-11-08T00:00:00.000Z",
      hourlySeries: makeHourlySeries(7, 168),
    });
    const liveStats = computeEvidenceReport(liveSnap);
    const livePdf = await renderEvidencePackPdf(
      {
        id: "test-pdf-live",
        version: 2,
        supersedesId: "test-pdf-1",
        createdAt: "2026-11-08T00:00:00.000Z",
        algoVersion: EVIDENCE_ALGO_VERSION,
        sha256: computeSnapshotSha256(liveSnap),
        snapshot: liveSnap,
        derivedStats: liveStats,
      },
      "https://breathetrace.example"
    );
    expect((await PDFDocument.load(livePdf)).getPageCount()).toBe(3);
  });

  it("fetches frozen hourly series in both demo and mocked live modes", async () => {
    const demoSeries = await fetchFrozenHourlySeries({
      lat: 12.97,
      lon: 77.64,
      startDate: "2026-11-01",
      endDate: "2026-11-02",
      mode: "demo",
      demoCity: "delhi",
    });
    expect(demoSeries.isDemo).toBe(true);
    expect(demoSeries.hourlySeries).toHaveLength(48);

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          latitude: 12.97,
          longitude: 77.64,
          hourly: {
            time: ["2026-11-01T00:00", "2026-11-01T01:00Z"],
            pm2_5: [21, null],
            pm10: [44, 46],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const liveSeries = await fetchFrozenHourlySeries({
      lat: 12.97,
      lon: 77.64,
      startDate: "2026-11-01",
      endDate: "2026-11-01",
      mode: "live",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(liveSeries.isDemo).toBe(false);
    expect(liveSeries.hourlySeries).toHaveLength(2);
    expect(liveSeries.hourlySeries[1]?.pm2_5).toBeNull();
  });
});
