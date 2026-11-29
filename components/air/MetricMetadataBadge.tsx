import { Clock, Database, ShieldAlert, ShieldCheck } from "lucide-react";
import type { ConfidenceLevel, FreshnessMeta } from "@/lib/sources/qc";
import { cn } from "@/lib/utils";

interface MetricMetadataBadgeProps {
  source: string;
  freshness: FreshnessMeta;
  confidence: ConfidenceLevel;
  confidenceReason?: string | undefined;
  compact?: boolean;
}

const CONFIDENCE_STYLE: Record<ConfidenceLevel, string> = {
  High: "border-emerald-700/40 bg-emerald-50 text-emerald-900 dark:border-emerald-400/40 dark:bg-emerald-950/40 dark:text-emerald-200",
  Medium:
    "border-sky-700/40 bg-sky-50 text-sky-900 dark:border-sky-400/40 dark:bg-sky-950/40 dark:text-sky-200",
  Low: "border-amber-700/40 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-950/40 dark:text-amber-200",
};

/**
 * Displays mandatory source, freshness, and confidence metadata alongside every number.
 * Uses icons and explicit text labels so status is never conveyed by colour alone.
 */
export function MetricMetadataBadge({
  source,
  freshness,
  confidence,
  confidenceReason,
  compact = false,
}: MetricMetadataBadgeProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 text-xs text-muted-foreground",
        compact ? "pt-1" : "pt-2"
      )}
    >
      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 px-2 py-0.5">
        <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="font-medium text-foreground">Source:</span> {source}
      </span>

      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 px-2 py-0.5">
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="font-medium text-foreground">Freshness:</span> {freshness.label}
        {!compact && (
          <span className="hidden sm:inline">
            {" "}
            ({new Date(freshness.dataAsOf).toISOString().slice(0, 16).replace("T", " ")} UTC)
          </span>
        )}
      </span>

      <span
        title={confidenceReason}
        className={cn(
          "inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium",
          CONFIDENCE_STYLE[confidence]
        )}
      >
        {confidence === "Low" ? (
          <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
        ) : (
          <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
        )}
        <span>Confidence: {confidence}</span>
      </span>
    </div>
  );
}
