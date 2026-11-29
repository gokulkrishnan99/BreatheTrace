import { NextResponse } from "next/server";
import { getForecast48h } from "@/lib/sources";
import { AirLocationQuerySchema, urlSearchParamsToObject } from "@/lib/sources/query-schemas";

export const dynamic = "force-dynamic";

/**
 * GET /api/forecast?lat=...&lon=...&standard=in-naqi&mode=live|demo&demoCity=bengaluru|delhi
 */
export async function GET(request: Request): Promise<NextResponse> {
  const parsed = AirLocationQuerySchema.safeParse(urlSearchParamsToObject(request.url));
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

  const data = await getForecast48h({
    lat: parsed.data.lat ?? 12.97,
    lon: parsed.data.lon ?? 77.64,
    standardId: parsed.data.standard,
    mode: parsed.data.mode,
    demoCity: parsed.data.demoCity,
  });

  return NextResponse.json(data, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
