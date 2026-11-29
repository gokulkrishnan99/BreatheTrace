"use client";

import Link from "next/link";
import { AlertTriangle, CheckCircle2, FileText } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { FocusWindowDayFilter, FocusWindowPreset } from "@/lib/evidence/focus-window";
import type { EvidenceComputedResult, EvidenceSnapshot, ReportPurpose } from "@/lib/evidence/types";
import type { RegionalStandardId } from "@/lib/standards";

interface EvidenceWizardProps {
  persistenceConfigured: boolean;
  initialLat: number;
  initialLon: number;
  initialLabel: string;
  initialStandard: RegionalStandardId;
  initialMode: "live" | "demo";
}

interface PreviewPayload {
  preview: true;
  persistenceConfigured: boolean;
  sha256: string;
  algoVersion: string;
  snapshot: EvidenceSnapshot;
  stats: EvidenceComputedResult;
}

function defaultDateRange(): { startDate: string; endDate: string } {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 13);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

/**
 * 4-step Evidence Pack wizard: Where -> Who is affected -> Period -> Review & Preview.
 * Disables saving when DATABASE_URL is not configured while preserving live preview and sample link.
 */
export function EvidenceWizard({
  persistenceConfigured,
  initialLat,
  initialLon,
  initialLabel,
  initialStandard,
  initialMode,
}: EvidenceWizardProps) {
  const defaults = defaultDateRange();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [lat, setLat] = useState(String(initialLat));
  const [lon, setLon] = useState(String(initialLon));
  const [label, setLabel] = useState(initialLabel);
  const [standardId, setStandardId] = useState<RegionalStandardId>(initialStandard);
  const [mode, setMode] = useState<"live" | "demo">(initialMode);
  const [demoCity, setDemoCity] = useState<"bengaluru" | "delhi">("bengaluru");
  const [purpose, setPurpose] = useState<ReportPurpose>("school");
  const [optionalContextNote, setOptionalContextNote] = useState("");
  const [startDate, setStartDate] = useState(defaults.startDate);
  const [endDate, setEndDate] = useState(defaults.endDate);
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [focusPreset, setFocusPreset] = useState<"all_hours" | FocusWindowPreset>("all_hours");
  const [customStartHour, setCustomStartHour] = useState(8);
  const [customEndHour, setCustomEndHour] = useState(15);
  const [customDays, setCustomDays] = useState<FocusWindowDayFilter>("weekdays");

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [savedReport, setSavedReport] = useState<{
    reportId: string;
    verifyUrl: string;
    pdfUrl: string;
    sha256: string;
  } | null>(null);

  const buildReportPayload = (dryRun: boolean) => ({
    lat: Number(lat),
    lon: Number(lon),
    label,
    startDate,
    endDate,
    timezone,
    purpose,
    standardId,
    mode,
    demoCity,
    optionalContextNote: optionalContextNote.trim() || undefined,
    ...(focusPreset !== "all_hours"
      ? {
          focusWindow:
            focusPreset === "custom"
              ? {
                  preset: "custom" as const,
                  startHour: customStartHour,
                  endHour: customEndHour,
                  days: customDays,
                }
              : { preset: focusPreset },
        }
      : {}),
    dryRun,
  });

  const runPreview = async () => {
    setLoading(true);
    setErrorMsg(null);
    setPreview(null);
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildReportPayload(true)),
      });
      const body = (await res.json()) as PreviewPayload & {
        error?: string;
        guidanceToCollectMore?: string;
      };
      if (!res.ok) {
        setErrorMsg(
          body.guidanceToCollectMore
            ? `${body.error ?? "Unable to build preview."} ${body.guidanceToCollectMore}`
            : (body.error ?? "Unable to build Evidence Pack preview.")
        );
        return;
      }
      setPreview(body);
    } catch {
      setErrorMsg("Network error while computing Evidence Pack preview.");
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildReportPayload(false)),
      });
      const body = (await res.json()) as {
        reportId?: string;
        verifyUrl?: string;
        pdfUrl?: string;
        sha256?: string;
        error?: string;
      };
      if (!res.ok || !body.reportId || !body.verifyUrl || !body.pdfUrl || !body.sha256) {
        setErrorMsg(body.error ?? "Failed to save Evidence Pack.");
        return;
      }
      setSavedReport({
        reportId: body.reportId,
        verifyUrl: body.verifyUrl,
        pdfUrl: body.pdfUrl,
        sha256: body.sha256,
      });
    } catch {
      setErrorMsg("Network error while saving Evidence Pack.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {!persistenceConfigured && (
        <div
          role="status"
          className="rounded-lg border border-amber-600/50 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-400/50 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <p className="font-semibold">
            Report saving is disabled in zero-key mode (DATABASE_URL not configured)
          </p>
          <p className="mt-1 text-xs opacity-90">
            You can preview statistics and SHA-256 snapshot hashes across all 4 steps below, or
            inspect and download the pre-generated verified sample report at{" "}
            <Link href="/v/sample-demo-report" className="font-semibold underline">
              /v/sample-demo-report
            </Link>
            .
          </p>
        </div>
      )}

      <nav aria-label="Wizard steps" className="grid grid-cols-4 gap-2 text-xs">
        {[
          { num: 1, title: "1. Where" },
          { num: 2, title: "2. Who" },
          { num: 3, title: "3. Period" },
          { num: 4, title: "4. Review" },
        ].map((item) => (
          <button
            key={item.num}
            type="button"
            onClick={() => setStep(item.num as 1 | 2 | 3 | 4)}
            className={`rounded-md border px-3 py-2 text-left font-medium transition-colors ${
              step === item.num
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-accent"
            }`}
          >
            {item.title}
          </button>
        ))}
      </nav>

      <Card>
        <CardHeader>
          <CardTitle>
            {step === 1 && "Step 1: Where is the exposure occurring?"}
            {step === 2 && "Step 2: Who is affected?"}
            {step === 3 && "Step 3: Select analysis period (up to 90 days)"}
            {step === 4 && "Step 4: Review snapshot, completeness & integrity hash"}
          </CardTitle>
          <CardDescription>
            Coordinates are rounded to ~1.1 km. Optional context notes must stay neutral and never
            name private individuals or businesses.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {step === 1 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="wiz-label" className="text-xs font-medium text-muted-foreground">
                  Area / Community Label
                </label>
                <input
                  id="wiz-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="wiz-lat" className="text-xs font-medium text-muted-foreground">
                  Latitude
                </label>
                <input
                  id="wiz-lat"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="wiz-lon" className="text-xs font-medium text-muted-foreground">
                  Longitude
                </label>
                <input
                  id="wiz-lon"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="wiz-mode" className="text-xs font-medium text-muted-foreground">
                  Data Source Mode
                </label>
                <select
                  id="wiz-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as "live" | "demo")}
                  className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                >
                  <option value="live">Live Open-Meteo Archive</option>
                  <option value="demo">Illustrative Demo Fixtures</option>
                </select>
              </div>

              {mode === "demo" && (
                <div className="space-y-1">
                  <label htmlFor="wiz-demo-city" className="text-xs font-medium text-muted-foreground">
                    Demo City
                  </label>
                  <select
                    id="wiz-demo-city"
                    value={demoCity}
                    onChange={(e) => setDemoCity(e.target.value as "bengaluru" | "delhi")}
                    className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                  >
                    <option value="bengaluru">Bengaluru (Indiranagar)</option>
                    <option value="delhi">Delhi (RK Puram)</option>
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="wiz-std" className="text-xs font-medium text-muted-foreground">
                  National Standard Comparison
                </label>
                <select
                  id="wiz-std"
                  value={standardId}
                  onChange={(e) => setStandardId(e.target.value as RegionalStandardId)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                >
                  <option value="in-naqi">India NAQI / NAAQS</option>
                  <option value="us-aqi">US EPA AQI</option>
                  <option value="eu-aqi">EU EAQI</option>
                </select>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="wiz-purpose" className="text-xs font-medium text-muted-foreground">
                  Report Purpose
                </label>
                <select
                  id="wiz-purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value as ReportPurpose)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                >
                  <option value="school">School / Campus Air Review</option>
                  <option value="neighbourhood">Neighbourhood / RWA Petition</option>
                  <option value="workplace">Workplace / Outdoor Shift Review</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="wiz-note" className="text-xs font-medium text-muted-foreground">
                  Optional Neutral Location Context (max 240 chars, no private entities)
                </label>
                <textarea
                  id="wiz-note"
                  rows={3}
                  maxLength={240}
                  value={optionalContextNote}
                  onChange={(e) => setOptionalContextNote(e.target.value)}
                  placeholder="e.g., Primary school courtyard next to main arterial intersection"
                  className="w-full rounded-md border border-border bg-background p-2.5 text-sm"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="wiz-start" className="text-xs font-medium text-muted-foreground">
                    Start Date (UTC)
                  </label>
                  <input
                    id="wiz-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="wiz-end" className="text-xs font-medium text-muted-foreground">
                    End Date (UTC, max 90 days)
                  </label>
                  <input
                    id="wiz-end"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="wiz-tz" className="text-xs font-medium text-muted-foreground">
                    Profile Timezone (IANA)
                  </label>
                  <input
                    id="wiz-tz"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-md border border-border bg-muted/30 p-3">
                <div className="space-y-1">
                  <label htmlFor="wiz-focus" className="text-xs font-medium text-muted-foreground">
                    Focus Window Slice (evaluated in {timezone})
                  </label>
                  <select
                    id="wiz-focus"
                    value={focusPreset}
                    onChange={(e) =>
                      setFocusPreset(e.target.value as "all_hours" | FocusWindowPreset)
                    }
                    className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                  >
                    <option value="all_hours">All Hours (Full 24h Period Only)</option>
                    <option value="school_hours">School Hours (08:00–15:00 Weekdays)</option>
                    <option value="morning_commute">Morning Commute (07:00–10:00 All Days)</option>
                    <option value="custom">Custom Window</option>
                  </select>
                </div>

                {focusPreset === "custom" && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label htmlFor="wiz-fw-start" className="text-xs text-muted-foreground">
                        Start Hour (0–23)
                      </label>
                      <input
                        id="wiz-fw-start"
                        type="number"
                        min={0}
                        max={23}
                        value={customStartHour}
                        onChange={(e) => setCustomStartHour(Number(e.target.value))}
                        className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="wiz-fw-end" className="text-xs text-muted-foreground">
                        End Hour (1–24, exclusive)
                      </label>
                      <input
                        id="wiz-fw-end"
                        type="number"
                        min={1}
                        max={24}
                        value={customEndHour}
                        onChange={(e) => setCustomEndHour(Number(e.target.value))}
                        className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="wiz-fw-days" className="text-xs text-muted-foreground">
                        Day Filter
                      </label>
                      <select
                        id="wiz-fw-days"
                        value={customDays}
                        onChange={(e) => setCustomDays(e.target.value as FocusWindowDayFilter)}
                        className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                      >
                        <option value="all">All Days</option>
                        <option value="weekdays">Weekdays (Mon–Fri)</option>
                        <option value="weekends">Weekends (Sat–Sun)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void runPreview()} disabled={loading}>
                  {loading ? "Computing..." : "Compute Snapshot Preview"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={loading || !persistenceConfigured || !preview}
                  onClick={() => void handleSave()}
                  title={
                    persistenceConfigured
                      ? "Persist immutable report to Postgres"
                      : "Disabled: DATABASE_URL is not configured"
                  }
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Save Immutable Evidence Pack
                </Button>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {preview && (
                <div className="space-y-3 rounded-md border border-border bg-muted/40 p-4 text-xs">
                  <p className="font-semibold text-foreground">
                    Snapshot Preview Ready · Completeness: {preview.stats.overallCompletenessPct}% ·
                    Confidence: {preview.stats.confidence}
                  </p>
                  <p className="font-mono break-all text-muted-foreground">
                    SHA-256 ({preview.algoVersion}): {preview.sha256}
                  </p>
                  <p className="text-muted-foreground">
                    PM2.5 Mean: <strong>{preview.stats.summaryMetrics.pm25Mean.value} µg/m³</strong>{" "}
                    (n={preview.stats.summaryMetrics.pm25Mean.n}h) · P90:{" "}
                    <strong>{preview.stats.summaryMetrics.pm25P90.value} µg/m³</strong> · Max:{" "}
                    <strong>{preview.stats.summaryMetrics.pm25Max.value} µg/m³</strong>
                  </p>
                  {preview.stats.focusWindowSummary && (
                    <div className="rounded border border-border bg-background p-2.5">
                      <p className="font-semibold text-foreground">
                        {preview.stats.focusWindowSummary.config.label} (
                        {preview.stats.focusWindowSummary.timezone})
                      </p>
                      {preview.stats.focusWindowSummary.status === "ready" ? (
                        <p className="text-muted-foreground">
                          Slice PM2.5 Mean:{" "}
                          <strong>{preview.stats.focusWindowSummary.pm25Mean.value} µg/m³</strong> ·
                          P90:{" "}
                          <strong>{preview.stats.focusWindowSummary.pm25P90.value} µg/m³</strong> ·
                          WHO Exceedances:{" "}
                          <strong>
                            {preview.stats.focusWindowSummary.exceedanceHoursWhoPm25.value}h
                          </strong>{" "}
                          ({preview.stats.focusWindowSummary.pm25CompletenessPct}% slice complete)
                        </p>
                      ) : (
                        <p className="text-destructive">
                          {preview.stats.focusWindowSummary.refusalReason}
                        </p>
                      )}
                    </div>
                  )}
                  <p className="text-muted-foreground">{preview.stats.confidencePlainExplanation}</p>
                </div>
              )}

              {savedReport && (
                <div
                  role="status"
                  className="space-y-2 rounded-md border border-emerald-700/40 bg-emerald-50 p-4 text-xs text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100"
                >
                  <p className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Evidence Pack Saved ({savedReport.reportId})
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Link href={savedReport.verifyUrl} className="font-semibold underline">
                      Open Verification Page
                    </Link>
                    <a href={savedReport.pdfUrl} className="font-semibold underline">
                      Download 3-Page PDF
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-between border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
            >
              Previous
            </Button>
            {step < 4 && (
              <Button
                type="button"
                onClick={() => {
                  const next = Math.min(4, step + 1) as 1 | 2 | 3 | 4;
                  setStep(next);
                  if (next === 4 && !preview) {
                    void runPreview();
                  }
                }}
              >
                Next
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
