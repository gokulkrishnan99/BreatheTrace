import { NextResponse } from "next/server";
import { searchLocations } from "@/lib/sources";
import { GeocodeQuerySchema, urlSearchParamsToObject } from "@/lib/sources/query-schemas";

export const dynamic = "force-dynamic";

/**
 * GET /api/geocode?q=...
 */
export async function GET(request: Request): Promise<NextResponse> {
  const parsed = GeocodeQuerySchema.safeParse(urlSearchParamsToObject(request.url));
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

  const data = await searchLocations(parsed.data.q);
  return NextResponse.json(data, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
