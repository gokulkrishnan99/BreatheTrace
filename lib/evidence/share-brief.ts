import { assertNeutralText } from "./sanitize";
import type {
  EvidenceComputedResult,
  ExceedanceRow,
  StoredEvidenceReport,
} from "./types";

export interface WhatsAppBriefInput {
  report: StoredEvidenceReport;
  verifyUrl: string;
  statsOverride?: EvidenceComputedResult;
}

function formatMetric(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) {
    return "n/a";
  }
  return `${value.toFixed(1)} ${unit}`;
}

function findPm25Rows(exceedanceTable: ExceedanceRow[]): {
  whoRow: ExceedanceRow | undefined;
  regionalRow: ExceedanceRow | undefined;
} {
  const pm25Rows = exceedanceTable.filter((row) => row.pollutant === "pm2_5");
  const whoRow = pm25Rows.find((row) => row.standardId.startsWith("who"));
  const regionalRow = pm25Rows.find((row) => !row.standardId.startsWith("who"));
  return { whoRow, regionalRow };
}

function formatExceedanceLine(label: string, row: ExceedanceRow): string {
  const pct = row.percentExceedingHours.value;
  const days = row.exceedanceDays.value;
  const hours = row.exceedanceHours.value;
  const pctStr = pct === null ? "n/a" : `${pct.toFixed(1)}%`;
  const daysStr = days === null ? "n/a" : `${days}d`;
  const hoursStr = hours === null ? "n/a" : `${hours}h`;
  return `• *${label} (${row.limit} ${row.unit}):* ${daysStr} / ${hoursStr} above limit (${pctStr} of valid hours)`;
}

function formatConfidenceTag(stats: EvidenceComputedResult, sourceLabels: string[]): string {
  const sources =
    stats.sources.length > 0
      ? stats.sources.join(", ")
      : sourceLabels.length > 0
        ? sourceLabels.join(", ")
        : "Archived snapshot";
  if (stats.confidence === "High") {
    return `${stats.confidence} confidence (${sources})`;
  }
  return `${stats.confidence} confidence — Modelled estimate (${sources}, non-station)`;
}

/**
 * Formats a concise, neutral, WhatsApp-ready brief strictly from the stored snapshot
 * and derived statistics without mentioning private entities or causal claims.
 */
export function buildWhatsAppBrief({
  report,
  verifyUrl,
  statsOverride,
}: WhatsAppBriefInput): string {
  const snap = report.snapshot;
  const stats = statsOverride ?? report.derivedStats;
  const shortSha = report.sha256.slice(0, 12);
  const lines: string[] = [];

  if (snap.isDemo) {
    lines.push(`*[${snap.demoNotice ?? "Illustrative demo data, not real measurements"}]*`);
  }

  lines.push(`*BreatheTrace Evidence Brief — ${snap.location.label}*`);
  lines.push(
    `Period: ${snap.period.startDate} to ${snap.period.endDate} (${snap.period.timezone}) · Purpose: ${snap.purpose}`
  );
  lines.push(`Data basis: ${formatConfidenceTag(stats, snap.sourceLabels)}`);

  if (stats.status === "insufficient_data") {
    lines.push(
      `• *Exposure claims withheld:* PM2.5 completeness is ${stats.pm25CompletenessPct.toFixed(1)}% (minimum 70% required).`
    );
    if (stats.guidanceToCollectMore) {
      lines.push(`• *Next step:* ${stats.guidanceToCollectMore}`);
    }
  } else {
    const { pm25Mean, pm25P90, pm25Max } = stats.summaryMetrics;
    lines.push(
      `• *PM2.5 Summary (${stats.pm25CompletenessPct.toFixed(1)}% complete):* Mean ${formatMetric(pm25Mean.value, pm25Mean.unit)}, P90 ${formatMetric(pm25P90.value, pm25P90.unit)}, Peak ${formatMetric(pm25Max.value, pm25Max.unit)}`
    );

    const { whoRow, regionalRow } = findPm25Rows(stats.exceedanceTable);
    if (whoRow) {
      lines.push(formatExceedanceLine("WHO 24h Guideline", whoRow));
    }
    if (regionalRow) {
      lines.push(formatExceedanceLine(regionalRow.standardName, regionalRow));
    }

    if (stats.focusWindowSummary) {
      const fw = stats.focusWindowSummary;
      if (fw.status === "ready") {
        const fwWhoPct =
          fw.percentExceedingWhoPm25.value === null
            ? "n/a"
            : `${fw.percentExceedingWhoPm25.value.toFixed(1)}%`;
        lines.push(
          `• *Focus Window (${fw.config.label}):* PM2.5 mean ${formatMetric(fw.pm25Mean.value, fw.pm25Mean.unit)}, P90 ${formatMetric(fw.pm25P90.value, fw.pm25P90.unit)}, ${fwWhoPct} above WHO 24h (${fw.pm25CompletenessPct.toFixed(1)}% complete)`
        );
      } else {
        lines.push(
          `• *Focus Window (${fw.config.label}):* Slice withheld (${fw.pm25CompletenessPct.toFixed(1)}% complete, <70% threshold)`
        );
      }
    }

    lines.push(
      "Note: Data indicate ambient concentration patterns for public review; modelled estimates warrant verification with local station monitors."
    );
  }

  lines.push(`Report ID: ${report.id} · SHA-256: ${shortSha}`);
  lines.push(`Verify snapshot & PDF: ${verifyUrl}`);

  const brief = lines.join("\n");
  assertNeutralText(brief);
  return brief;
}
