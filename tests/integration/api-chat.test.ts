import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postChatRoute } from "@/app/api/chat/route";
import { ChatResponseSchema, getSharedChatRateLimiter } from "@/lib/agent";

describe("POST /api/chat integration", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    getSharedChatRateLimiter().reset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("handles JSON and SSE streaming in zero-key Demo Mode with zero external fetches", async () => {
    const spyFetch = vi.fn();
    globalThis.fetch = spyFetch as unknown as typeof fetch;

    const jsonRes = await postChatRoute(
      new Request("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
        body: JSON.stringify({
          message: "What is the current PM2.5 and 48h forecast?",
          lat: 12.97,
          lon: 77.64,
          label: "Bengaluru (Indiranagar)",
          standardId: "in-naqi",
          mode: "demo",
          demoCity: "bengaluru",
          stream: false,
        }),
      })
    );
    expect(jsonRes.status).toBe(200);
    const parsedJson = ChatResponseSchema.parse(await jsonRes.json());
    expect(parsedJson.mode).toBe("template_fallback");
    expect(parsedJson.toolsUsed).toEqual(["get_current_air", "get_forecast"]);

    const sseRes = await postChatRoute(
      new Request("http://localhost:3000/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "x-forwarded-for": "10.0.0.1",
        },
        body: JSON.stringify({
          message: "Is it safe to run outdoors?",
          lat: 12.97,
          lon: 77.64,
          mode: "demo",
          demoCity: "delhi",
          stream: true,
        }),
      })
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("Content-Type")).toContain("text/event-stream");
    const sseBody = await sseRes.text();
    expect(sseBody).toContain("event: delta");
    expect(sseBody).toContain("event: done");
    expect(spyFetch).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid input and 429 after 20 requests per hour", async () => {
    const badRes = await postChatRoute(
      new Request("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "" }),
      })
    );
    expect(badRes.status).toBe(400);

    for (let i = 0; i < 20; i++) {
      const ok = await postChatRoute(
        new Request("http://localhost:3000/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "192.0.2.50" },
          body: JSON.stringify({
            message: "Current AQI?",
            lat: 12.97,
            lon: 77.64,
            mode: "demo",
          }),
        })
      );
      expect(ok.status).toBe(200);
    }

    const throttled = await postChatRoute(
      new Request("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "192.0.2.50" },
        body: JSON.stringify({
          message: "Current AQI?",
          lat: 12.97,
          lon: 77.64,
          mode: "demo",
        }),
      })
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("Retry-After")).toBeTruthy();
  });
});
