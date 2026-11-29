import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { toCanonicalJson, verifyStoredReport } from "@/lib/integrity";
import { renderEvidencePackPdf } from "@/lib/pdf";
import {
  buildSampleDemoReport,
  getBundledSampleReport,
  SAMPLE_DEMO_REPORT_ID,
} from "@/lib/storage";

describe("data/demo/sample-report.json integrity and drift detection", () => {
  it("verifies cleanly and matches freshly computed hash and stats (no drift)", async () => {
    const bundled = getBundledSampleReport();
    const fresh = buildSampleDemoReport();

    expect(bundled.id).toBe(SAMPLE_DEMO_REPORT_ID);
    expect(bundled.snapshot.isDemo).toBe(true);
    expect(bundled.snapshot.demoNotice).toBe("Illustrative demo data, not real measurements");

    // Fails immediately if bundled sample report drifts from lib/evidence + lib/integrity
    expect(bundled.sha256).toBe(fresh.sha256);
    expect(toCanonicalJson(bundled.derivedStats)).toBe(toCanonicalJson(fresh.derivedStats));

    const check = verifyStoredReport(bundled);
    expect(check.verified).toBe(true);
    expect(check.hashMatches).toBe(true);
    expect(check.statsMatch).toBe(true);

    const pdfBytes = await renderEvidencePackPdf(bundled, "https://breathetrace.example");
    const pdf = await PDFDocument.load(pdfBytes);
    expect(pdf.getPageCount()).toBe(3);
  });
});
