import { z } from "zod";

/**
 * Status of an individual dependency or upstream configuration.
 */
export const UpstreamStateSchema = z.enum(["configured", "not_configured", "public_no_key"]);
export type UpstreamState = z.infer<typeof UpstreamStateSchema>;

/**
 * Versioned response schema for GET /api/health.
 */
export const HealthResponseSchema = z.object({
  apiVersion: z.literal("1.0.0"),
  status: z.literal("ok"),
  generatedAt: z.string().datetime(),
  dataAsOf: z.string().datetime(),
  mode: z.enum(["zero-key", "partial", "full"]),
  upstreams: z.object({
    openMeteo: UpstreamStateSchema,
    database: UpstreamStateSchema,
    llm: UpstreamStateSchema,
    cache: UpstreamStateSchema,
  }),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export interface HealthEnv {
  DATABASE_URL?: string | undefined;
  LLM_PROVIDER?: string | undefined;
  GEMINI_API_KEY?: string | undefined;
  ANTHROPIC_API_KEY?: string | undefined;
  UPSTASH_REDIS_REST_URL?: string | undefined;
  UPSTASH_REDIS_REST_TOKEN?: string | undefined;
  [key: string]: string | undefined;
}

function hasValue(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Builds a sanitized, versioned health status payload from environment variables.
 * Never returns secret values or credentials.
 */
export function buildHealthPayload(
  env: HealthEnv,
  now: Date = new Date()
): HealthResponse {
  const hasDatabase = hasValue(env.DATABASE_URL);
  const provider = env.LLM_PROVIDER?.trim().toLowerCase();
  const hasLlm =
    (provider === "gemini" && hasValue(env.GEMINI_API_KEY)) ||
    (provider === "anthropic" && hasValue(env.ANTHROPIC_API_KEY)) ||
    (!provider && (hasValue(env.GEMINI_API_KEY) || hasValue(env.ANTHROPIC_API_KEY)));
  const hasRedis =
    hasValue(env.UPSTASH_REDIS_REST_URL) && hasValue(env.UPSTASH_REDIS_REST_TOKEN);

  const mode: HealthResponse["mode"] =
    hasDatabase && hasLlm ? "full" : hasDatabase || hasLlm || hasRedis ? "partial" : "zero-key";

  const timestamp = now.toISOString();

  return HealthResponseSchema.parse({
    apiVersion: "1.0.0",
    status: "ok",
    generatedAt: timestamp,
    dataAsOf: timestamp,
    mode,
    upstreams: {
      openMeteo: "public_no_key",
      database: hasDatabase ? "configured" : "not_configured",
      llm: hasLlm ? "configured" : "not_configured",
      cache: hasRedis ? "configured" : "not_configured",
    },
  });
}
