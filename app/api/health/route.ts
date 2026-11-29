import { NextResponse } from "next/server";
import { buildHealthPayload } from "@/lib/health";

export const dynamic = "force-dynamic";

/**
 * Returns service readiness and upstream configuration state without exposing secrets.
 */
export async function GET(): Promise<NextResponse> {
  const payload = buildHealthPayload(process.env);
  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
