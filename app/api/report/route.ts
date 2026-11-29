import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildEvidenceSnapshot,
  computeEvidenceReport,
  ContentPolicyError,
  fetchFrozenHourlySeries,
} from "@/lib/evidence";
import { computeSnapshotSha256, EVIDENCE_ALGO_VERSION } from "@/lib/integrity";
import { UpstreamError } from "@/lib/sources";
import {
  isPersistenceConfigured,
  persistEvidenceReport,
  PersistenceUnavailableError,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

const CreateReportBodySchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  label: z.string().trim().min(1).max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timezone: z.string().trim().min(1).max(64).optional(),
  purpose: z.enum(["school", "neighbourhood", "workplace"]),
  standardId: z.enum(["in-naqi", "us-aqi", "eu-aqi"]).default("in-naqi"),
  mode: z.enum(["live", "demo"]).default("live"),
  demoCity: z.enum(["bengaluru", "delhi"]).optional(),
  optionalContextNote: z.string().max(300).optional(),
  focusWindow: z
    .object({
      preset: z.enum(["all_hours", "school_hours", "morning_commute", "custom"]),
      startHour: z.number().int().min(0).max(23).optional(),
      endHour: z.number().int().min(1).max(24).optional(),
      days: z.enum(["all", "weekdays", "weekends"]).optional(),
    })
    .optional(),
  supersedesId: z.string().trim().min(1).max(64).optional(),
  dryRun: z.boolean().default(false),
});

/**
 * POST /api/report — builds an immutable SHA-256 Evidence Pack snapshot and
 * persists it to Postgres (when DATABASE_URL is set), or returns a dry-run preview.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { apiVersion: "1.0.0", error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = CreateReportBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        apiVersion: "1.0.0",
        error: "Invalid report request parameters.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const body = parsed.data;
  const persistenceConfigured = isPersistenceConfigured();

  try {
    const seriesResult = await fetchFrozenHourlySeries({
      lat: body.lat,
      lon: body.lon,
      startDate: body.startDate,
      endDate: body.endDate,
      mode: body.mode,
      ...(body.demoCity ? { demoCity: body.demoCity } : {}),
    });

    const snapshot = buildEvidenceSnapshot({
      lat: body.lat,
      lon: body.lon,
      locationLabel: body.label,
      startDate: body.startDate,
      endDate: body.endDate,
      timezone: body.timezone ?? "Asia/Kolkata",
      purpose: body.purpose,
      standardId: body.standardId,
      ...(body.focusWindow ? { focusWindow: body.focusWindow } : {}),
      optionalContextNote: body.optionalContextNote ?? null,
      sourceLabels: seriesResult.sourceLabels,
      isDemo: seriesResult.isDemo,
      demoNotice: seriesResult.demoNotice,
      capturedAt: new Date().toISOString(),
      hourlySeries: seriesResult.hourlySeries,
    });

    const derivedStats = computeEvidenceReport(snapshot);
    const sha256 = computeSnapshotSha256(snapshot, EVIDENCE_ALGO_VERSION);

    if (derivedStats.status === "insufficient_data") {
      return NextResponse.json(
        {
          apiVersion: "1.0.0",
          error: derivedStats.refusalReason,
          guidanceToCollectMore: derivedStats.guidanceToCollectMore,
          stats: derivedStats,
        },
        { status: 422 }
      );
    }

    if (body.dryRun) {
      return NextResponse.json(
        {
          apiVersion: "1.0.0",
          preview: true,
          persistenceConfigured,
          sha256,
          algoVersion: EVIDENCE_ALGO_VERSION,
          snapshot,
          stats: derivedStats,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const stored = await persistEvidenceReport({
      snapshot,
      derivedStats,
      supersedesId: body.supersedesId ?? null,
    });

    return NextResponse.json(
      {
        apiVersion: "1.0.0",
        reportId: stored.id,
        version: stored.version,
        supersedesId: stored.supersedesId,
        sha256: stored.sha256,
        algoVersion: stored.algoVersion,
        verifyUrl: `/v/${stored.id}`,
        pdfUrl: `/api/report/${stored.id}/pdf`,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof ContentPolicyError || error instanceof RangeError) {
      return NextResponse.json(
        { apiVersion: "1.0.0", error: error.message },
        { status: 400 }
      );
    }
    if (error instanceof PersistenceUnavailableError) {
      return NextResponse.json(
        {
          apiVersion: "1.0.0",
          code: "PERSISTENCE_NOT_CONFIGURED",
          error: error.message,
        },
        { status: 503 }
      );
    }
    if (error instanceof UpstreamError) {
      return NextResponse.json(
        {
          apiVersion: "1.0.0",
          code: error.code,
          error: `Historical air-quality upstream unavailable (${error.message}).`,
        },
        { status: 503 }
      );
    }
    throw error;
  }
}
