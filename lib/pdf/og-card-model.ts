import type { EvidenceComputedResult, StoredEvidenceReport } from "@/lib/evidence/types";
import type { IntegrityVerificationResult } from "@/lib/integrity/verify";

export interface OgCardMetric {
  label: string;
  value: string;
  sublabel: string;
}

export interface OgCardModel {
  found: boolean;
  reportId: string;
  title: string;
  subtitle: string;
  badgeText: string;
  badgeTone: "verified" | "tampered" | "demo" | "not_found";
  demoBanner: string | null;
  statusBanner: string | null;
  metrics: OgCardMetric[];
  focusWindowText: string | null;
  footerLeft: string;
  footerRight: string;
}

function formatNumber(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) {
    return "n/a";
  }
  return `${value.toFixed(1)} ${unit}`;
}

function formatConfidenceLabel(stats: EvidenceComputedResult): string {
  if (stats.confidence === "High") {
    return `${stats.confidence} · Station verified`;
  }
  return `${stats.confidence} · Model estimate`;
}

/**
 * Pure presentation model for the dynamic OpenGraph image rendered at `/v/{id}/opengraph-image`.
 */
export function buildOgCardModel(
  report: StoredEvidenceReport | null,
  verification: IntegrityVerificationResult | null
): OgCardModel {
  if (!report) {
    return {
      found: false,
      reportId: "unknown",
      title: "BreatheTrace Evidence Report Not Found",
      subtitle: "No immutable snapshot matched the requested report identifier.",
      badgeText: "NOT FOUND",
      badgeTone: "not_found",
      demoBanner: null,
      statusBanner: "Check the verification URL or report ID.",
      metrics: [],
      focusWindowText: null,
      footerLeft: "BreatheTrace · Civic Air-Quality Evidence",
      footerRight: "Snapshot verification",
    };
  }

  const snap = report.snapshot;
  const stats = verification?.recomputedStats ?? report.derivedStats;
  const verified = verification ? verification.verified : false;
  const shortSha = report.sha256.slice(0, 12);

  let badgeText = "SHA-256 VERIFIED";
  let badgeTone: OgCardModel["badgeTone"] = "verified";
  if (!verified) {
    badgeText = "INTEGRITY MISMATCH";
    badgeTone = "tampered";
  } else if (snap.isDemo) {
    badgeText = "DEMO · VERIFIED";
    badgeTone = "demo";
  }

  const demoBanner = snap.isDemo
    ? (snap.demoNotice ?? "Illustrative demo data, not real measurements")
    : null;

  const subtitle = `${snap.period.startDate} to ${snap.period.endDate} (${snap.period.timezone}) · Purpose: ${snap.purpose} · Cell ${snap.location.cellId}`;

  if (stats.status === "insufficient_data") {
    return {
      found: true,
      reportId: report.id,
      title: snap.location.label,
      subtitle,
      badgeText,
      badgeTone,
      demoBanner,
      statusBanner: `Exposure claims withheld: PM2.5 completeness is ${stats.pm25CompletenessPct.toFixed(1)}% (minimum 70% required).`,
      metrics: [
        {
          label: "PM2.5 Completeness",
          value: `${stats.pm25CompletenessPct.toFixed(1)}%`,
          sublabel: "Below 70% threshold",
        },
        {
          label: "Evidence Status",
          value: "Withheld",
          sublabel: "Additional hours needed",
        },
        {
          label: "Data Basis",
          value: formatConfidenceLabel(stats),
          sublabel: snap.sourceLabels.join(", ") || "Frozen snapshot",
        },
      ],
      focusWindowText: null,
      footerLeft: `ID ${report.id} · SHA-256 ${shortSha}`,
      footerRight: `v${report.version} · algo ${report.algoVersion}`,
    };
  }

  const whoRow = stats.exceedanceTable.find(
    (row) => row.pollutant === "pm2_5" && row.standardId.startsWith("who")
  );
  const { pm25Mean, pm25P90, pm25Max } = stats.summaryMetrics;

  const whoPctStr =
    whoRow && whoRow.percentExceedingHours.value !== null
      ? `${whoRow.percentExceedingHours.value.toFixed(1)}%`
      : "n/a";
  const whoDaysStr =
    whoRow && whoRow.exceedanceDays.value !== null
      ? `${whoRow.exceedanceDays.value} days > ${whoRow.limit} ${whoRow.unit}`
      : "WHO 24h reference";

  let focusWindowText: string | null = null;
  if (stats.focusWindowSummary) {
    const fw = stats.focusWindowSummary;
    if (fw.status === "ready") {
      const fwPct =
        fw.percentExceedingWhoPm25.value !== null
          ? `${fw.percentExceedingWhoPm25.value.toFixed(1)}% above WHO 24h`
          : "WHO n/a";
      focusWindowText = `Focus Window (${fw.config.label}): PM2.5 mean ${formatNumber(fw.pm25Mean.value, fw.pm25Mean.unit)} · ${fwPct}`;
    } else {
      focusWindowText = `Focus Window (${fw.config.label}): Slice withheld (${fw.pm25CompletenessPct.toFixed(1)}% < 70%)`;
    }
  }

  return {
    found: true,
    reportId: report.id,
    title: snap.location.label,
    subtitle,
    badgeText,
    badgeTone,
    demoBanner,
    statusBanner: !verified
      ? "Snapshot hash or recomputed stats failed integrity verification."
      : null,
    metrics: [
      {
        label: "PM2.5 Mean",
        value: formatNumber(pm25Mean.value, pm25Mean.unit),
        sublabel: `P90 ${formatNumber(pm25P90.value, pm25P90.unit)} · Max ${formatNumber(pm25Max.value, pm25Max.unit)}`,
      },
      {
        label: "Above WHO 24h",
        value: whoPctStr,
        sublabel: whoDaysStr,
      },
      {
        label: "Completeness",
        value: `${stats.pm25CompletenessPct.toFixed(1)}%`,
        sublabel: formatConfidenceLabel(stats),
      },
    ],
    focusWindowText,
    footerLeft: `ID ${report.id} · SHA-256 ${shortSha}`,
    footerRight: `v${report.version} · algo ${report.algoVersion}`,
  };
}
