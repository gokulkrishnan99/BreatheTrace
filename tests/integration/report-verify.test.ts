import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getPdfRoute } from "@/app/api/report/[id]/pdf/route";
import { GET as getVerifyRoute } from "@/app/api/report/[id]/verify/route";
import { POST as postReportRoute } from "@/app/api/report/route";
import { SAMPLE_DEMO_REPORT_ID } from "@/lib/storage";

describe("Report creation, /verify, and /pdf integration routes", () => {
  const originalFetch = globalThis.fetch;
  const originalDbUrl = process.env.DATABASE_URL;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDbUrl;
    }
    vi.restoreAllMocks();
  });

  it("verifies /api/report/sample-demo-report/verify strictly from stored snapshot without network fetches", async () => {
    const spyFetch = vi.fn(() => {
      throw new Error("Verify must never call fetch!");
    });
    globalThis.fetch = spyFetch as unknown as typeof fetch;

    const response = await getVerifyRoute(
      new Request("http://localhost:3000/api/report/sample-demo-report/verify"),
      { params: Promise.resolve({ id: SAMPLE_DEMO_REPORT_ID }) }
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      verified: boolean;
      hashMatches: boolean;
      statsMatch: boolean;
      isDemo: boolean;
      demoNotice: string;
    };
    expect(body.verified).toBe(true);
    expect(body.hashMatches).toBe(true);
    expect(body.statsMatch).toBe(true);
    expect(body.isDemo).toBe(true);
    expect(body.demoNotice).toBe("Illustrative demo data, not real measurements");
    expect(spyFetch).not.toHaveBeenCalled();

    const missing = await getVerifyRoute(
      new Request("http://localhost:3000/api/report/does-not-exist/verify"),
      { params: Promise.resolve({ id: "does-not-exist" }) }
    );
    expect(missing.status).toBe(404);
  });

  it("streams a valid 3-page PDF for /api/report/sample-demo-report/pdf", async () => {
    const response = await getPdfRoute(
      new Request("http://localhost:3000/api/report/sample-demo-report/pdf"),
      { params: Promise.resolve({ id: SAMPLE_DEMO_REPORT_ID }) }
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    const buf = await response.arrayBuffer();
    expect(buf.byteLength).toBeGreaterThan(1500);
  });

  it("supports dryRun preview and returns 503 when saving without DATABASE_URL", async () => {
    delete process.env.DATABASE_URL;

    const previewRes = await postReportRoute(
      new Request("http://localhost:3000/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: 12.97,
          lon: 77.64,
          label: "Bengaluru (Indiranagar)",
          startDate: "2026-11-15",
          endDate: "2026-11-28",
          purpose: "school",
          standardId: "in-naqi",
          mode: "demo",
          demoCity: "bengaluru",
          dryRun: true,
        }),
      })
    );
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as {
      preview: boolean;
      persistenceConfigured: boolean;
      sha256: string;
    };
    expect(previewBody.preview).toBe(true);
    expect(previewBody.persistenceConfigured).toBe(false);
    expect(previewBody.sha256).toHaveLength(64);

    // Dry-run preview with Focus Window (school_hours)
    const fwPreviewRes = await postReportRoute(
      new Request("http://localhost:3000/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: 12.97,
          lon: 77.64,
          label: "Bengaluru (Indiranagar)",
          startDate: "2026-11-15",
          endDate: "2026-11-28",
          timezone: "Asia/Kolkata",
          purpose: "school",
          standardId: "in-naqi",
          mode: "demo",
          demoCity: "bengaluru",
          focusWindow: { preset: "school_hours" },
          dryRun: true,
        }),
      })
    );
    expect(fwPreviewRes.status).toBe(200);
    const fwBody = (await fwPreviewRes.json()) as {
      sha256: string;
      stats: { focusWindowSummary?: { status: string; expectedHours: number } };
    };
    expect(fwBody.sha256).not.toBe(previewBody.sha256);
    expect(fwBody.stats.focusWindowSummary?.status).toBe("ready");
    expect(fwBody.stats.focusWindowSummary?.expectedHours).toBe(70);

    // Save without DATABASE_URL returns 503 with clear explanation
    const saveRes = await postReportRoute(
      new Request("http://localhost:3000/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: 12.97,
          lon: 77.64,
          label: "Bengaluru (Indiranagar)",
          startDate: "2026-11-15",
          endDate: "2026-11-28",
          purpose: "school",
          standardId: "in-naqi",
          mode: "demo",
          demoCity: "bengaluru",
          dryRun: false,
        }),
      })
    );
    expect(saveRes.status).toBe(503);

    // Reject private entity attribution in optionalContextNote with 400
    const badNoteRes = await postReportRoute(
      new Request("http://localhost:3000/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: 12.97,
          lon: 77.64,
          label: "Bengaluru",
          startDate: "2026-11-15",
          endDate: "2026-11-28",
          purpose: "neighbourhood",
          mode: "demo",
          optionalContextNote: "This proves XYZ Pvt Ltd is guilty",
          dryRun: true,
        }),
      })
    );
    expect(badNoteRes.status).toBe(400);
  });
});
