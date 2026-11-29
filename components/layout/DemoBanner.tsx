import { AlertTriangle, FlaskConical } from "lucide-react";
import type { DataOrigin } from "@/lib/sources/openmeteo";
import type { FreshnessMeta } from "@/lib/sources/qc";

interface DemoBannerProps {
  isDemo: boolean;
  demoNotice: string | null;
  dataOrigin: DataOrigin;
  freshness: FreshnessMeta;
  fallbackWarning?: string | undefined;
}

/**
 * High-contrast, non-colour-only banner alerting the user whenever illustrative demo data
 * or stale cached data is displayed.
 */
export function DemoBanner({
  isDemo,
  demoNotice,
  dataOrigin,
  freshness,
  fallbackWarning,
}: DemoBannerProps) {
  if (!isDemo && dataOrigin !== "stale_cache" && !freshness.isStale) {
    return null;
  }

  if (isDemo) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-lg border-2 border-amber-600/60 bg-amber-50 p-4 text-amber-950 dark:border-amber-400/60 dark:bg-amber-950/40 dark:text-amber-100"
      >
        <div className="flex items-start gap-3">
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1 text-sm">
            <p className="font-semibold">
              {demoNotice ?? "Illustrative demo data, not real measurements"}
            </p>
            <p className="text-xs opacity-90">
              {dataOrigin === "demo_fallback" && fallbackWarning
                ? fallbackWarning
                : "Zero-key Demo Mode uses deterministic pre-cached fixtures so you can inspect every feature offline or without API keys. Never submit demo figures as live evidence."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-lg border-2 border-amber-600/60 bg-amber-50 p-4 text-amber-950 dark:border-amber-400/60 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="space-y-1 text-sm">
          <p className="font-semibold">
            Stale Cached Snapshot · Data as of {new Date(freshness.dataAsOf).toUTCString()}
          </p>
          <p className="text-xs opacity-90">
            {fallbackWarning ??
              "Showing a cached reading older than 3 hours because the live upstream did not respond."}
          </p>
        </div>
      </div>
    </div>
  );
}
