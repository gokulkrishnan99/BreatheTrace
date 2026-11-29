import { NextResponse } from "next/server";
import {
  ChatRequestSchema,
  getClientIpKey,
  getSharedChatRateLimiter,
  runGroundedChat,
} from "@/lib/agent";

export const dynamic = "force-dynamic";

function chunkString(text: string, size = 48): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks.length > 0 ? chunks : [""];
}

/**
 * POST /api/chat — grounded 3-tool assistant endpoint with IP rate limiting (20/hr),
 * numeric claim verification + retry, deterministic template fallback, and optional SSE streaming.
 */
export async function POST(request: Request): Promise<Response> {
  const ipKey = getClientIpKey(request);
  const limiter = getSharedChatRateLimiter();
  const limitStatus = await limiter.check(ipKey);

  if (!limitStatus.allowed) {
    return NextResponse.json(
      {
        apiVersion: "1.0.0",
        error: "Rate limit exceeded (20 chat requests per hour). Please wait before retrying.",
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limitStatus.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { apiVersion: "1.0.0", error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = ChatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        apiVersion: "1.0.0",
        error: "Invalid chat request parameters.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const chatResponse = await runGroundedChat(parsed.data);
  const wantsStream =
    parsed.data.stream || request.headers.get("accept")?.includes("text/event-stream");

  if (!wantsStream) {
    return NextResponse.json(chatResponse, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-RateLimit-Remaining": String(limitStatus.remaining),
      },
    });
  }

  const encoder = new TextEncoder();
  const chunks = chunkString(chatResponse.answer_markdown);

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const delta of chunks) {
        controller.enqueue(
          encoder.encode(`event: delta\ndata: ${JSON.stringify({ delta })}\n\n`)
        );
      }
      controller.enqueue(
        encoder.encode(`event: done\ndata: ${JSON.stringify(chatResponse)}\n\n`)
      );
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-RateLimit-Remaining": String(limitStatus.remaining),
    },
  });
}
