import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/route";
import { buildHealthPayload } from "@/lib/health";

describe("lib/health and GET /api/health", () => {
  it("reports zero-key mode when no optional credentials are provided", () => {
    const fixedDate = new Date("2026-11-29T12:00:00.000Z");
    const payload = buildHealthPayload({}, fixedDate);

    expect(payload).toEqual({
      apiVersion: "1.0.0",
      status: "ok",
      generatedAt: "2026-11-29T12:00:00.000Z",
      dataAsOf: "2026-11-29T12:00:00.000Z",
      mode: "zero-key",
      upstreams: {
        openMeteo: "public_no_key",
        database: "not_configured",
        llm: "not_configured",
        cache: "not_configured",
      },
    });
  });

  it("reports partial and full modes without leaking secrets", () => {
    const secretDb = "postgres://user:super-secret-password@host/db";
    const secretKey = "super-secret-gemini-key";

    const partial = buildHealthPayload({ DATABASE_URL: secretDb });
    expect(partial.mode).toBe("partial");
    expect(partial.upstreams.database).toBe("configured");
    expect(partial.upstreams.llm).toBe("not_configured");

    const full = buildHealthPayload({
      DATABASE_URL: secretDb,
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: secretKey,
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "secret-redis-token",
    });

    expect(full.mode).toBe("full");
    expect(full.upstreams.cache).toBe("configured");

    const serialized = JSON.stringify(full);
    expect(serialized).not.toContain(secretDb);
    expect(serialized).not.toContain(secretKey);
    expect(serialized).not.toContain("secret-redis-token");
  });

  it("returns 200 OK JSON with no-store header from GET /api/health", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = (await response.json()) as { status: string; apiVersion: string };
    expect(body.status).toBe("ok");
    expect(body.apiVersion).toBe("1.0.0");
  });
});
