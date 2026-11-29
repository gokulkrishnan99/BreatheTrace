import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VerifyReportClient } from "@/components/report/VerifyReportClient";
import { verifyStoredReport } from "@/lib/integrity";
import { buildDiurnalChartSvg, buildOgCardModel } from "@/lib/pdf";
import { getStoredReportById } from "@/lib/storage";

export const dynamic = "force-dynamic";

interface VerifyPageProps {
  params: Promise<{ id: string }>;
}

/**
 * Generates report-specific OpenGraph and Twitter card metadata from the stored snapshot.
 */
export async function generateMetadata({ params }: VerifyPageProps): Promise<Metadata> {
  const { id } = await params;
  const report = await getStoredReportById(id);
  if (!report) {
    return {
      title: "Report Not Found | BreatheTrace",
      description: "No stored Evidence Pack matched the requested verification identifier.",
    };
  }

  const verification = verifyStoredReport(report);
  const model = buildOgCardModel(report, verification);
  const title = `${model.title} | BreatheTrace Verification`;
  const metricLine =
    model.metrics.length > 0
      ? model.metrics.map((metric) => `${metric.label}: ${metric.value}`).join(" · ")
      : (model.statusBanner ?? "Cryptographically verifiable Evidence Pack.");
  const description = `${model.badgeText} · ${model.subtitle}. ${metricLine}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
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
