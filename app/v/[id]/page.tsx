import { notFound } from "next/navigation";
import { VerifyReportClient } from "@/components/report/VerifyReportClient";
import { verifyStoredReport } from "@/lib/integrity";
import { buildDiurnalChartSvg } from "@/lib/pdf";
import { getStoredReportById } from "@/lib/storage";

export const dynamic = "force-dynamic";

interface VerifyPageProps {
  params: Promise<{ id: string }>;
}

/**
 * Public report verification page (`/v/{id}`) recomputing integrity and statistics
 * strictly from the stored immutable snapshot.
 */
export default async function VerifyReportPage({ params }: VerifyPageProps) {
  const { id } = await params;
  const report = await getStoredReportById(id);
  if (!report) {
    notFound();
  }

  const verification = verifyStoredReport(report);
  const diurnalSvg =
    verification.recomputedStats.status === "ready"
      ? buildDiurnalChartSvg(
          verification.recomputedStats.diurnalProfile,
          report.snapshot.period.timezone
        )
      : "";

  return (
    <VerifyReportClient
      report={report}
      initialVerification={verification}
      diurnalSvg={diurnalSvg}
    />
  );
}
