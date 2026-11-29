import { NextResponse } from "next/server";
import { renderEvidencePackPdf } from "@/lib/pdf";
import { getStoredReportById } from "@/lib/storage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/report/[id]/pdf — renders a deterministic 3-page pure-JS PDF Evidence Pack
 * with embedded verification QR code, diurnal vector chart, exceedance table, and letter.
 */
export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  const { id } = await context.params;
  const report = await getStoredReportById(id);
  if (!report) {
    return NextResponse.json(
      { apiVersion: "1.0.0", error: `Report "${id}" not found.` },
      { status: 404 }
    );
  }

  if (report.derivedStats.status !== "ready") {
    return NextResponse.json(
      {
        apiVersion: "1.0.0",
        error:
          report.derivedStats.refusalReason ??
          "PDF disabled because data completeness is below 70%.",
      },
      { status: 422 }
    );
  }

  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  const pdfBytes = await renderEvidencePackPdf(report, origin);

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="breathetrace-${report.id}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
