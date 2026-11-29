"use client";

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildWhatsAppBrief } from "@/lib/evidence/share-brief";
import {
  buildFrozenSnapshotDownload,
  verifySnapshotInBrowser,
  type BrowserVerificationResult,
} from "@/lib/integrity/web-crypto";
import type { IntegrityVerificationResult } from "@/lib/integrity/verify";
import type { StoredEvidenceReport } from "@/lib/evidence/types";

interface VerifyReportClientProps {
  report: StoredEvidenceReport;
  initialVerification: IntegrityVerificationResult;
  diurnalSvg: string;
}

/**
 * Interactive verification view displaying frozen snapshot parameters, SHA-256 digest,
 * live "Recompute & Verify" check against stored snapshot, PDF download, and neutral letter.
 */
export function VerifyReportClient({
  report,
  initialVerification,
  diurnalSvg,
}: VerifyReportClientProps) {
  const [verification, setVerification] = useState(initialVerification);
  const [recomputing, setRecomputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browserVerify, setBrowserVerify] = useState<BrowserVerificationResult | null>(null);
  const [browserVerifyError, setBrowserVerifyError] = useState<string | null>(null);
  const [browserVerifying, setBrowserVerifying] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "fallback">("idle");
  const [briefPreview, setBriefPreview] = useState<string | null>(null);

  const runBrowserVerify = useCallback(async () => {
    setBrowserVerifying(true);
    setBrowserVerifyError(null);
    try {
      const result = await verifySnapshotInBrowser({
        snapshot: report.snapshot,
        algoVersion: report.algoVersion,
        expectedSha256: report.sha256,
      });
      setBrowserVerify(result);
    } catch (err) {
      setBrowserVerifyError(
        err instanceof Error ? err.message : "Browser Web Crypto verification failed."
      );
    } finally {
      setBrowserVerifying(false);
    }
  }, [report.algoVersion, report.sha256, report.snapshot]);

  useEffect(() => {
    void runBrowserVerify();
  }, [runBrowserVerify]);

  const handleDownloadSnapshot = () => {
    const file = buildFrozenSnapshotDownload({
      id: report.id,
      algoVersion: report.algoVersion,
      snapshot: report.snapshot,
    });
    const blob = new Blob([file.content], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyWhatsAppBrief = async () => {
    const verifyUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/v/${encodeURIComponent(report.id)}`
        : `/v/${encodeURIComponent(report.id)}`;
    const brief = buildWhatsAppBrief({
      report,
      verifyUrl,
      statsOverride: verification.recomputedStats,
    });

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(brief);
        setCopyStatus("copied");
        setBriefPreview(null);
        return;
      } catch {
        // Fall back to displaying the brief text below if clipboard access is blocked.
      }
    }

    setCopyStatus("fallback");
    setBriefPreview(brief);
  };

  const handleRecompute = async () => {
    setRecomputing(true);
    setError(null);
    try {
      const res = await fetch(`/api/report/${encodeURIComponent(report.id)}/verify`, {
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Verification endpoint returned ${res.status}`);
      }
      const data = (await res.json()) as IntegrityVerificationResult;
      setVerification(data);
    } catch {
      setError("Failed to recompute verification check from stored snapshot.");
    } finally {
      setRecomputing(false);
    }
  };

  const stats = verification.recomputedStats;
  const snap = report.snapshot;

  return (
    <div className="space-y-6">
      {snap.isDemo && (
        <div
          role="status"
          className="rounded-lg border-2 border-amber-600/60 bg-amber-50 p-4 text-amber-950 dark:border-amber-400/60 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <p className="text-sm font-semibold">
            {snap.demoNotice ?? "Illustrative demo data, not real measurements"}
          </p>
          <p className="mt-1 text-xs opacity-90">
            This report demonstrates BreatheTrace&apos;s cryptographic SHA-256 snapshot and
            recomputation flow using deterministic fixtures.
          </p>
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardDescription>
                Report ID: <code>{report.id}</code> · Version {report.version}
                {report.supersedesId ? ` (supersedes ${report.supersedesId})` : ""}
              </CardDescription>
              <CardTitle className="text-2xl">{snap.location.label}</CardTitle>
              <p className="text-xs text-muted-foreground">
                Grid Cell {snap.location.cellId} ({snap.location.lat.toFixed(2)},{" "}
                {snap.location.lon.toFixed(2)}) · Period {snap.period.startDate} to{" "}
                {snap.period.endDate} ({snap.period.timezone}) · Purpose: {snap.purpose}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => void handleRecompute()} disabled={recomputing}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {recomputing ? "Recomputing..." : "Recompute & Verify"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void runBrowserVerify()}
                disabled={browserVerifying}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {browserVerifying ? "Hashing..." : "Verify in Browser"}
              </Button>
              <Button type="button" variant="outline" onClick={handleDownloadSnapshot}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Download Frozen Snapshot
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleCopyWhatsAppBrief()}
              >
                {copyStatus === "copied" ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                {copyStatus === "copied" ? "Copied WhatsApp Brief" : "Copy WhatsApp Brief"}
              </Button>
              {stats.status === "ready" && (
                <a
                  href={`/api/report/${encodeURIComponent(report.id)}/pdf`}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium hover:bg-accent"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  Download 3-Page PDF
                </a>
              )}
            </div>
          </div>
          {copyStatus === "copied" && (
            <p role="status" aria-live="polite" className="text-xs text-emerald-700 dark:text-emerald-300">
              WhatsApp brief copied to clipboard with verification link and SHA-256 reference.
            </p>
          )}
          {copyStatus === "fallback" && briefPreview && (
            <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <p role="status" aria-live="polite" className="text-xs font-medium">
                  Clipboard access was unavailable. Copy the WhatsApp brief manually below:
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCopyStatus("idle");
                    setBriefPreview(null);
                  }}
                >
                  Dismiss
                </Button>
              </div>
              <textarea
                readOnly
                aria-label="WhatsApp brief text"
                rows={7}
                value={briefPreview}
                className="w-full rounded-md border border-border bg-background p-2 font-mono text-xs"
              />
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          <div
            role="status"
            aria-live="polite"
            className={`rounded-md border p-4 text-xs ${
              verification.verified
                ? "border-emerald-700/40 bg-emerald-50 text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-950/40 dark:text-emerald-100"
                : "border-destructive/60 bg-destructive/10 text-destructive"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {verification.verified ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <p className="text-sm font-semibold">
                  {verification.verified
                    ? "Verified: Stored SHA-256 hash and recomputed statistics match byte-for-byte."
                    : "Verification Mismatch Detected"}
                </p>
                <p className="font-mono break-all">
                  Stored SHA-256: {verification.storedSha256}
                </p>
                <p className="font-mono break-all">
                  Recomputed SHA-256: {verification.recomputedSha256}
                </p>
                <p>
                  Snapshot Captured: {snap.capturedAt} · Algorithm: <code>{report.algoVersion}</code>{" "}
                  · Hash Match: <strong>{String(verification.hashMatches)}</strong> · Stats Match:{" "}
                  <strong>{String(verification.statsMatch)}</strong>
                </p>
                {verification.mismatches.length > 0 && (
                  <ul className="list-disc pl-4">
                    {verification.mismatches.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <div
            role="status"
            aria-live="polite"
            className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-1"
          >
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              {browserVerify?.matchesStored ? (
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              )}
              Zero-Trust Browser Verification (Web Crypto SHA-256)
            </p>
            {browserVerify && (
              <>
                <p className="font-mono break-all text-muted-foreground">
                  Browser SHA-256: {browserVerify.browserSha256}
                </p>
                <p className="text-muted-foreground">
                  Matches Stored Digest:{" "}
                  <strong className="text-foreground">{String(browserVerify.matchesStored)}</strong>{" "}
                  · Canonical Payload: {browserVerify.canonicalByteLength} UTF-8 bytes · Verified
                  locally in your browser (offline check:{" "}
                  <code>sha256sum breathetrace-snapshot-{report.id}.json</code>).
                </p>
              </>
            )}
            {browserVerifyError && <p className="text-destructive">{browserVerifyError}</p>}
          </div>

          <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            <strong className="text-foreground">Model Estimate &amp; Confidence Notice:</strong>{" "}
            {stats.confidencePlainExplanation} Completeness: {stats.overallCompletenessPct}% overall
            ({stats.pm25CompletenessPct}% PM2.5, expected {stats.expectedHours}h).
          </div>
        </CardContent>
      </Card>

      {stats.status === "insufficient_data" ? (
        <Card role="alert">
          <CardHeader>
            <CardTitle>Insufficient Data (&lt; 70% Completeness)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>{stats.refusalReason}</p>
            <p>{stats.guidanceToCollectMore}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Summary Exposure Statistics (Every Stat With Provenance)</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {[
                { label: "PM2.5 Mean", stat: stats.summaryMetrics.pm25Mean },
                { label: "PM2.5 Median (P50)", stat: stats.summaryMetrics.pm25P50 },
                { label: "PM2.5 P90", stat: stats.summaryMetrics.pm25P90 },
                { label: "PM2.5 P95", stat: stats.summaryMetrics.pm25P95 },
                { label: "PM2.5 Peak Hour", stat: stats.summaryMetrics.pm25Max },
                { label: "PM10 Mean", stat: stats.summaryMetrics.pm10Mean },
              ].map((item) => (
                <div key={item.label} className="rounded-md border border-border p-3 space-y-1">
                  <p className="text-muted-foreground">{item.label}</p>
                  <p className="text-lg font-bold">
                    {item.stat.value ?? "N/A"} <span className="text-xs font-normal">{item.stat.unit}</span>
                  </p>
                  <p className="text-muted-foreground">
                    n={item.stat.n} · {item.stat.completeness}% complete · Confidence:{" "}
                    {item.stat.confidence}
                  </p>
                  <p className="truncate text-muted-foreground">
                    Source: {item.stat.sources.join(", ")}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          {stats.focusWindowSummary && (
            <Card>
              <CardHeader>
                <CardTitle>Focus Window Slice: {stats.focusWindowSummary.config.label}</CardTitle>
                <CardDescription>
                  Evaluated in {stats.focusWindowSummary.timezone} ·{" "}
                  {stats.focusWindowSummary.observedHours}/{stats.focusWindowSummary.expectedHours}{" "}
                  slice hours across {stats.focusWindowSummary.activeDaysCount} day(s)
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs">
                {stats.focusWindowSummary.status === "insufficient_data" ? (
                  <div
                    role="alert"
                    className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-destructive space-y-1"
                  >
                    <p className="font-semibold">{stats.focusWindowSummary.refusalReason}</p>
                    <p>{stats.focusWindowSummary.guidanceToCollectMore}</p>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      { label: "Slice PM2.5 Mean", stat: stats.focusWindowSummary.pm25Mean },
                      { label: "Slice PM2.5 P90", stat: stats.focusWindowSummary.pm25P90 },
                      { label: "Slice PM2.5 Max", stat: stats.focusWindowSummary.pm25Max },
                      { label: "Slice PM10 Mean", stat: stats.focusWindowSummary.pm10Mean },
                      { label: "Slice NO₂ Mean", stat: stats.focusWindowSummary.no2Mean },
                      {
                        label: "Slice WHO PM2.5 Exceedance Hours",
                        stat: stats.focusWindowSummary.exceedanceHoursWhoPm25,
                      },
                    ].map((item) => (
                      <div key={item.label} className="rounded-md border border-border p-3 space-y-1">
                        <p className="text-muted-foreground">{item.label}</p>
                        <p className="text-lg font-bold">
                          {item.stat.value ?? "N/A"}{" "}
                          <span className="text-xs font-normal">{item.stat.unit}</span>
                        </p>
                        <p className="text-muted-foreground">
                          n={item.stat.n} · {item.stat.completeness}% slice complete · Confidence:{" "}
                          {item.stat.confidence}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Exceedances vs WHO 2021 &amp; National Standards</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Standard</th>
                    <th className="py-2 pr-3">Pollutant</th>
                    <th className="py-2 pr-3">Window</th>
                    <th className="py-2 pr-3">Limit</th>
                    <th className="py-2 pr-3">Period Mean</th>
                    <th className="py-2 pr-3">Exceedance Hours</th>
                    <th className="py-2">Exceedance Days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {stats.exceedanceTable.map((row) => (
                    <tr key={`${row.standardId}-${row.pollutant}-${row.averagingPeriod}`}>
                      <td className="py-2 pr-3 font-medium">{row.standardName}</td>
                      <td className="py-2 pr-3 uppercase">{row.pollutant}</td>
                      <td className="py-2 pr-3">{row.averagingPeriod}</td>
                      <td className="py-2 pr-3">
                        {row.limit} {row.unit}
                      </td>
                      <td className="py-2 pr-3">
                        {row.periodMean.value ?? "N/A"} {row.periodMean.unit}
                      </td>
                      <td className="py-2 pr-3">
                        {row.exceedanceHours.value ?? 0} ({row.percentExceedingHours.value ?? 0}%)
                      </td>
                      <td className="py-2">{row.exceedanceDays.value ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Diurnal Profile ({snap.period.timezone})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                className="overflow-x-auto rounded-md border border-border bg-white p-2"
                dangerouslySetInnerHTML={{ __html: diurnalSvg }}
              />
              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                {stats.weekdayProfile.map((w) => (
                  <div key={w.group} className="rounded-md border border-border p-3">
                    <p className="font-semibold">{w.label}</p>
                    <p className="text-muted-foreground">
                      PM2.5 mean: <strong>{w.pm2_5Mean.value ?? "N/A"} µg/m³</strong> (n={w.pm2_5Mean.n}h) ·
                      NO₂ mean: <strong>{w.no2Mean.value ?? "N/A"} µg/m³</strong>
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Worst 5 Days &amp; Limitations</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Date ({snap.period.timezone})</th>
                      <th className="py-2 pr-3">PM2.5 Mean</th>
                      <th className="py-2 pr-3">PM2.5 Peak Hour</th>
                      <th className="py-2 pr-3">PM10 Mean</th>
                      <th className="py-2">Hours</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {stats.worstDays.map((day) => (
                      <tr key={day.localDate}>
                        <td className="py-2 pr-3 font-mono">{day.localDate}</td>
                        <td className="py-2 pr-3 font-semibold">{day.pm25Mean.value} µg/m³</td>
                        <td className="py-2 pr-3">{day.pm25Max.value} µg/m³</td>
                        <td className="py-2 pr-3">{day.pm10Mean.value} µg/m³</td>
                        <td className="py-2">{day.hoursObserved}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-md border border-border bg-muted/40 p-3 text-muted-foreground">
                <strong className="text-foreground">Limitations:</strong> {stats.limitations}
              </div>
            </CardContent>
          </Card>

          {stats.letter && (
            <Card>
              <CardHeader>
                <CardTitle>Drafted Neutral Authority Letter</CardTitle>
                <CardDescription>Recipient role: {stats.letter.recipientRole}</CardDescription>
              </CardHeader>
              <CardContent>
                <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-4 font-sans text-xs leading-relaxed">
                  {stats.letter.bodyMarkdown}
                </pre>
              </CardContent>
            </Card>
          )}
        </>
      )}

      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        BreatheTrace Evidence Packs are immutable snapshots supporting—not replacing—official
        regulatory monitoring. They never name private persons or businesses.
      </p>
    </div>
  );
}
