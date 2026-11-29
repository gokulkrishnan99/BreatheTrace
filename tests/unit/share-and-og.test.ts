import { describe, expect, it } from "vitest";
import OpenGraphImage from "@/app/v/[id]/opengraph-image";
import { generateMetadata } from "@/app/v/[id]/page";
import {
  buildEvidenceSnapshot,
  buildWhatsAppBrief,
  computeEvidenceReport,
  type FrozenHourlyRecord,
  type StoredEvidenceReport,
} from "@/lib/evidence";
import { computeSnapshotSha256, EVIDENCE_ALGO_VERSION, verifyStoredReport } from "@/lib/integrity";
import { buildOgCardModel } from "@/lib/pdf";
import { getBundledSampleReport, SAMPLE_DEMO_REPORT_ID } from "@/lib/storage";

function makeHourlySeries(startDate: string, days: number, keepRatio = 1): FrozenHourlyRecord[] {
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const total = days * 24;
  const keepCount = Math.floor(total * keepRatio);
  const rows: FrozenHourlyRecord[] = [];
  for (let i = 0; i < total; i++) {
    const valid = i < keepCount;
    rows.push({
      ts: new Date(startMs + i * 3_600_000).toISOString(),
      pm2_5: valid ? 32 + (i % 14) : null,
      pm10: valid ? 64 + (i % 16) : null,
      no2: valid ? 25 + (i % 10) : null,
      o3: valid ? 48 + (i % 12) : null,
      so2: valid ? 10 + (i % 4) : null,
      co: valid ? 720 + (i % 40) : null,
    });
  }
  return rows;
}

function buildReportFromSeries(options: {
  id: string;
  locationLabel: string;
  keepRatio?: number;
  focusWindow?: { preset: "school_hours" | "morning_commute" | "all_hours" };
}): StoredEvidenceReport {
  const snapshot = buildEvidenceSnapshot({
    lat: 12.97,
    lon: 77.64,
    locationLabel: options.locationLabel,
    startDate: "2026-11-16",
    endDate: "2026-11-22",
    timezone: "Asia/Kolkata",
    purpose: "school",
    standardId: "in-naqi",
    focusWindow: options.focusWindow ?? { preset: "all_hours" },
    sourceLabels: ["Open-Meteo Air Quality"],
    isDemo: false,
    demoNotice: null,
    capturedAt: "2026-11-23T00:00:00.000Z",
    hourlySeries: makeHourlySeries("2026-11-16", 7, options.keepRatio ?? 1),
  });
  const derivedStats = computeEvidenceReport(snapshot);
  const sha256 = computeSnapshotSha256(snapshot, EVIDENCE_ALGO_VERSION);
  return {
    id: options.id,
    version: 1,
    supersedesId: null,
    createdAt: "2026-11-23T00:00:00.000Z",
    algoVersion: EVIDENCE_ALGO_VERSION,
    sha256,
    snapshot,
    derivedStats,
  };
}

describe("lib/evidence/share-brief", () => {
  it("formats a neutral WhatsApp brief with demo disclosure for the bundled sample report", () => {
    const sample = getBundledSampleReport();
    const brief = buildWhatsAppBrief({
      report: sample,
      verifyUrl: `https://breathetrace.example/v/${sample.id}`,
    });

    expect(brief).toContain("*[Illustrative demo data, not real measurements]*");
    expect(brief).toContain(`*BreatheTrace Evidence Brief — ${sample.snapshot.location.label}*`);
    expect(brief).toContain("PM2.5 Summary");
    expect(brief).toContain("WHO 24h Guideline");
    expect(brief).toContain("Modelled estimate");
    expect(brief).toContain(sample.sha256.slice(0, 12));
    expect(brief).toContain(`https://breathetrace.example/v/${sample.id}`);
    expect(brief.toLowerCase()).not.toContain("proves");
    expect(brief.toLowerCase()).not.toContain("caused by");
  });

  it("includes Focus Window metrics for ready reports and omits demo warning for live reports", () => {
    const report = buildReportFromSeries({
      id: "live-school-001",
      locationLabel: "Indiranagar School Block",
      focusWindow: { preset: "school_hours" },
    });

    const brief = buildWhatsAppBrief({
      report,
      verifyUrl: "https://breathetrace.example/v/live-school-001",
    });

    expect(brief).not.toContain("Illustrative demo data");
    expect(brief).toContain("Focus Window (School Hours");
    expect(brief).toContain("above WHO 24h");
    expect(brief).toContain(report.sha256.slice(0, 12));
  });

  it("withholds exposure claims in WhatsApp briefs when completeness is below 70%", () => {
    const report = buildReportFromSeries({
      id: "incomplete-001",
      locationLabel: "Incomplete Site",
      keepRatio: 0.65,
    });

    const brief = buildWhatsAppBrief({
      report,
      verifyUrl: "https://breathetrace.example/v/incomplete-001",
    });

    expect(brief).toContain("Exposure claims withheld");
    expect(brief).not.toContain("PM2.5 Summary");
    expect(brief).not.toContain("WHO 24h Guideline");
  });
});

describe("lib/pdf/og-card-model and /v/{id} OpenGraph image", () => {
  it("builds structured OG card models for verified, focus-window, tampered, insufficient, and missing reports", () => {
    const schoolReport = buildReportFromSeries({
      id: "og-school-001",
      locationLabel: "Koramangala Campus",
      focusWindow: { preset: "school_hours" },
    });
    const verified = verifyStoredReport(schoolReport);
    const readyModel = buildOgCardModel(schoolReport, verified);

    expect(readyModel.found).toBe(true);
    expect(readyModel.badgeText).toBe("SHA-256 VERIFIED");
    expect(readyModel.badgeTone).toBe("verified");
    expect(readyModel.demoBanner).toBeNull();
    expect(readyModel.metrics).toHaveLength(3);
    expect(readyModel.focusWindowText).toContain("Focus Window (School Hours");

    const tamperedModel = buildOgCardModel(
      { ...schoolReport, sha256: "0".repeat(64) },
      { ...verified, verified: false, hashMatches: false }
    );
    expect(tamperedModel.badgeText).toBe("INTEGRITY MISMATCH");
    expect(tamperedModel.badgeTone).toBe("tampered");
    expect(tamperedModel.statusBanner).toContain("failed integrity verification");

    const incompleteReport = buildReportFromSeries({
      id: "og-incomplete-001",
      locationLabel: "Sparse Sensor Zone",
      keepRatio: 0.5,
    });
    const incompleteModel = buildOgCardModel(
      incompleteReport,
      verifyStoredReport(incompleteReport)
    );
    expect(incompleteModel.statusBanner).toContain("Exposure claims withheld");
    expect(incompleteModel.metrics[1]?.value).toBe("Withheld");

    const missingModel = buildOgCardModel(null, null);
    expect(missingModel.found).toBe(false);
    expect(missingModel.badgeTone).toBe("not_found");
  });

  it("renders a valid PNG OpenGraph image and metadata for the bundled sample report", async () => {
    const response = await OpenGraphImage({
      params: Promise.resolve({ id: SAMPLE_DEMO_REPORT_ID }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/png");

    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1000);
    // PNG magic header: 89 50 4E 47
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50);
    expect(bytes[2]).toBe(0x4e);
    expect(bytes[3]).toBe(0x47);

    const metadata = await generateMetadata({
      params: Promise.resolve({ id: SAMPLE_DEMO_REPORT_ID }),
    });
    expect(String(metadata.title)).toContain("BreatheTrace Verification");
    expect(metadata.openGraph?.title).toBe(metadata.title);

    const missingResponse = await OpenGraphImage({
      params: Promise.resolve({ id: "missing-report-id" }),
    });
    expect(missingResponse.status).toBe(200);
    const missingMeta = await generateMetadata({
      params: Promise.resolve({ id: "missing-report-id" }),
    });
    expect(missingMeta.title).toBe("Report Not Found | BreatheTrace");
  });
});
