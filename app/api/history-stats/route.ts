import { NextResponse } from "next/server";
import { getHistoryStats, UpstreamError } from "@/lib/sources";
import { HistoryQuerySchema, urlSearchParamsToObject } from "@/lib/sources/query-schemas";

export const dynamic = "force-dynamic";

/**
 * GET /api/history-stats?lat=...&lon=...&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 */
export async function GET(request: Request): Promise<NextResponse> {
  const parsed = HistoryQuerySchema.safeParse(urlSearchParamsToObject(request.url));
  if (!parsed.success) {
    return NextResponse.json(
      {
        apiVersion: "1.0.0",
        error: "Invalid query parameters",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  try {
    const data = await getHistoryStats({
      lat: parsed.data.lat ?? 12.97,
      lon: parsed.data.lon ?? 77.64,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      standardId: parsed.data.standard,
      mode: parsed.data.mode,
      demoCity: parsed.data.demoCity,
    });

    return NextResponse.json(data, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof RangeError) {
      return NextResponse.json(
        {
          apiVersion: "1.0.0",
          error: error.message,
        },
        { status: 400 }
      );
    }
    if (error instanceof UpstreamError) {
      return NextResponse.json(
        {
          apiVersion: "1.0.0",
          error: "Historical air-quality upstream unavailable and no cached snapshot exists.",
          code: error.code,
          detail: error.message,
        },
        { status: 503 }
      );
    }
    throw error;
  }
}
