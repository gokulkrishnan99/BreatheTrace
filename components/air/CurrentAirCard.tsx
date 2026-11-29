import Link from "next/link";
import {
  AlertCircle,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Info,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildPersonalizedGuidance, type HealthProfile } from "@/lib/health-profile";
import type { CurrentAirResponse } from "@/lib/sources/openmeteo";
import type { PollutantCode, SeverityLevel } from "@/lib/standards";
import { cn } from "@/lib/utils";
import { MetricMetadataBadge } from "./MetricMetadataBadge";

interface CurrentAirCardProps {
  data: CurrentAirResponse;
  locationLabel: string;
  profile: HealthProfile;
}

const POLLUTANT_LABELS: Record<PollutantCode, string> = {
  pm2_5: "PM2.5",
  pm10: "PM10",
  no2: "NO₂",
  o3: "O₃",
  so2: "SO₂",
  co: "CO",
};

const SEVERITY_BADGE_CLASS: Record<SeverityLevel, string> = {
  good: "border-emerald-700/40 bg-emerald-50 text-emerald-950 dark:border-emerald-400/50 dark:bg-emerald-950/50 dark:text-emerald-100",
  satisfactory:
    "border-sky-700/40 bg-sky-50 text-sky-950 dark:border-sky-400/50 dark:bg-sky-950/50 dark:text-sky-100",
  moderate:
    "border-amber-700/50 bg-amber-50 text-amber-950 dark:border-amber-400/50 dark:bg-amber-950/50 dark:text-amber-100",
  poor: "border-orange-700/50 bg-orange-50 text-orange-950 dark:border-orange-400/50 dark:bg-orange-950/50 dark:text-orange-100",
  very_poor:
    "border-red-700/50 bg-red-50 text-red-950 dark:border-red-400/50 dark:bg-red-950/50 dark:text-red-100",
  severe:
    "border-rose-900/60 bg-rose-100 text-rose-950 dark:border-rose-400/60 dark:bg-rose-950/70 dark:text-rose-100",
};

function SeverityIcon({ severity }: { severity: SeverityLevel | null }) {
  switch (severity) {
    case "good":
    case "satisfactory":
      return <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "moderate":
      return <Info className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "poor":
      return <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "very_poor":
      return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "severe":
      return <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />;
    default:
      return <Info className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

/**
 * Displays the headline AQI status, personalized guidance, Evidence Pack CTA,
 * and all 6 pollutant concentrations with explicit source, freshness, and confidence.
 */
export function CurrentAirCard({ data, locationLabel, profile }: CurrentAirCardProps) {
  const severity = data.aqi.category?.severity ?? null;
  const pm25Value = data.pollutants.pm2_5.value;
  const guidance = buildPersonalizedGuidance({
    severity,
    pm25UgM3: pm25Value,
    confidence: data.confidence,
    profile,
  });

  const reportHref = data.isDemo
    ? `/report/new?mode=demo&lat=${data.location.lat}&lon=${data.location.lon}&standard=${data.standardId}&label=${encodeURIComponent(locationLabel)}`
    : `/report/new?lat=${data.location.lat}&lon=${data.location.lon}&standard=${data.standardId}&label=${encodeURIComponent(locationLabel)}`;

  const pollutantOrder: PollutantCode[] = ["pm2_5", "pm10", "no2", "o3", "so2", "co"];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <CardDescription>
                {locationLabel} · Cell {data.location.cellId} · {data.aqi.provenance.shortName}
              </CardDescription>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-4xl font-bold tracking-tight sm:text-5xl">
                  {data.aqi.aqi !== null ? data.aqi.aqi : "N/A"}
                </span>
                <span className="text-sm text-muted-foreground">({data.aqi.scale} scale)</span>
                {data.aqi.category && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold",
                      SEVERITY_BADGE_CLASS[data.aqi.category.severity]
                    )}
                  >
                    <SeverityIcon severity={data.aqi.category.severity} />
                    {data.aqi.category.label}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                Dominant pollutant:{" "}
                <strong className="text-foreground">
                  {data.aqi.dominantPollutant ? POLLUTANT_LABELS[data.aqi.dominantPollutant] : "Unavailable"}
                </strong>
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:items-end">
              <Link
                href={reportHref}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                Build Evidence Pack
              </Link>
              <Link
                href="/v/sample-demo-report"
                className="text-xs font-medium text-primary underline underline-offset-4"
              >
                View sample verified report
              </Link>
            </div>
          </div>

          <MetricMetadataBadge
            source={data.source}
            freshness={data.freshness}
            confidence={data.confidence}
            confidenceReason={data.confidenceReason}
          />
        </CardHeader>

        <CardContent className="space-y-3 border-t border-border pt-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold">{guidance.headline}</p>
            <p className="text-sm text-muted-foreground">{guidance.details}</p>
          </div>

          {guidance.maskAdvice && (
            <p className="rounded-md border border-border bg-muted/50 p-3 text-xs text-foreground">
              <strong>Respirator guidance:</strong> {guidance.maskAdvice}
            </p>
          )}

          {guidance.lowConfidenceCaution && (
            <p className="rounded-md border border-amber-600/40 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-400/40 dark:bg-amber-950/40 dark:text-amber-100">
              <strong>Low-confidence caution:</strong> {guidance.lowConfidenceCaution}
            </p>
          )}

          <p className="text-xs text-muted-foreground">{guidance.disclaimer}</p>
        </CardContent>
      </Card>

      <section aria-label="Individual pollutant concentrations">
        <h2 className="mb-3 text-lg font-semibold tracking-tight">
          Pollutant Breakdown (All Concentrations in µg/m³)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pollutantOrder.map((code) => {
            const metric = data.pollutants[code];
            const sub = data.aqi.subIndices[code];
            const whoBenchmark = metric.benchmarks.find((b) => b.standardId === "who-2021");
            const natBenchmark = metric.benchmarks.find((b) => b.standardId !== "who-2021");

            return (
              <Card key={code}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">{POLLUTANT_LABELS[code]}</CardTitle>
                    {sub && (
                      <span className="rounded border border-border px-2 py-0.5 text-xs font-medium">
                        Sub-index: {sub.subIndex}
                      </span>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold">
                      {metric.value !== null ? metric.value.toFixed(1) : "N/A"}
                    </span>
                    <span className="text-xs text-muted-foreground">{metric.unit}</span>
                    {metric.qcFlag !== "ok" && (
                      <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                        QC: {metric.qcFlag}
                      </span>
                    )}
                  </div>

                  {whoBenchmark && (
                    <p className="text-xs text-muted-foreground">
                      WHO 2021 ({whoBenchmark.averagingPeriod}):{" "}
                      <strong className="text-foreground">
                        {whoBenchmark.exceeded ? `${whoBenchmark.ratio}× limit` : "Within limit"}
                      </strong>{" "}
                      ({whoBenchmark.limit} {whoBenchmark.unit})
                    </p>
                  )}

                  {natBenchmark && (
                    <p className="text-xs text-muted-foreground">
                      {natBenchmark.standardName} ({natBenchmark.averagingPeriod}):{" "}
                      <strong className="text-foreground">
                        {natBenchmark.exceeded ? `${natBenchmark.ratio}× limit` : "Within limit"}
                      </strong>{" "}
                      ({natBenchmark.limit} {natBenchmark.unit})
                    </p>
                  )}

                  <MetricMetadataBadge
                    source={metric.source}
                    freshness={metric.freshness}
                    confidence={metric.confidence}
                    confidenceReason={metric.confidenceReason}
                    compact
                  />
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
