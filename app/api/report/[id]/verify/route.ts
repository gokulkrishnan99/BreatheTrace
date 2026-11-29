import { NextResponse } from "next/server";
import { verifyStoredReport } from "@/lib/integrity";
import { getStoredReportById } from "@/lib/storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/report/[id]/verify — recomputes SHA-256 and all statistics strictly
 * from the stored immutable snapshot (never refetches external APIs).
 */
export async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
  const { id } = await context.params;
  const report = await getStoredReportById(id);
  if (!report) {
    return NextResponse.json(
      { apiVersion: "1.0.0", error: `Report "${id}" not found.` },
      { status: 404 }
    );
  }

  const verification = verifyStoredReport(report);
  const nowIso = new Date().toISOString();

  return NextResponse.json(
    {
      apiVersion: "1.0.0",
      generatedAt: nowIso,
      dataAsOf: report.snapshot.capturedAt,
      reportId: report.id,
      version: report.version,
      supersedesId: report.supersedesId,
      createdAt: report.createdAt,
      isDemo: report.snapshot.isDemo,
      demoNotice: report.snapshot.demoNotice,
      params: {
        location: report.snapshot.location,
        period: report.snapshot.period,
        purpose: report.snapshot.purpose,
        standardId: report.snapshot.standardId,
      },
      verified: verification.verified,
      hashMatches: verification.hashMatches,
      statsMatch: verification.statsMatch,
      storedSha256: verification.storedSha256,
      recomputedSha256: verification.recomputedSha256,
      algoVersion: verification.algoVersion,
      mismatches: verification.mismatches,
      recomputedStats: verification.recomputedStats,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
