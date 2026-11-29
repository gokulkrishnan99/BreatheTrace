import { createHash } from "node:crypto";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

const DEFAULT_MAX_REQUESTS = 20;
const DEFAULT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

/**
 * Fixed-window IP rate limiter (default 20 chat requests/hour/IP) with optional Upstash Redis
 * REST backing and bounded in-memory fallback.
 */
export class ChatRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, { count: number; resetAtMs: number }>();

  constructor(maxRequests = DEFAULT_MAX_REQUESTS, windowMs = DEFAULT_WINDOW_MS) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  async check(
    clientKey: string,
    nowMs: number = Date.now(),
    env: Record<string, string | undefined> = process.env
  ): Promise<RateLimitResult> {
    const restUrl = env.UPSTASH_REDIS_REST_URL?.trim();
    const restToken = env.UPSTASH_REDIS_REST_TOKEN?.trim();

    if (restUrl && restToken) {
      const redisRes = await this.checkRedis(clientKey, restUrl, restToken);
      if (redisRes) {
        return redisRes;
      }
    }

    return this.checkMemory(clientKey, nowMs);
  }

  private checkMemory(clientKey: string, nowMs: number): RateLimitResult {
    const current = this.buckets.get(clientKey);
    if (!current || nowMs >= current.resetAtMs) {
      if (this.buckets.size > 2000) {
        this.buckets.clear();
      }
      this.buckets.set(clientKey, { count: 1, resetAtMs: nowMs + this.windowMs });
      return {
        allowed: true,
        limit: this.maxRequests,
        remaining: this.maxRequests - 1,
        retryAfterSeconds: 0,
      };
    }

    if (current.count >= this.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000));
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    current.count += 1;
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - current.count),
      retryAfterSeconds: 0,
    };
  }

  private async checkRedis(
    clientKey: string,
    restUrl: string,
    restToken: string
  ): Promise<RateLimitResult | null> {
    const cleanUrl = restUrl.replace(/\/+$/, "");
    const key = `ratelimit:chat:${clientKey}`;
    const windowSeconds = Math.ceil(this.windowMs / 1000);
    try {
      const incrRes = await fetch(cleanUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(["INCR", key]),
        signal: AbortSignal.timeout(2000),
      });
      if (!incrRes.ok) {
        return null;
      }
      const data = (await incrRes.json()) as { result?: number };
      const count = Number(data.result ?? 1);
      if (count === 1) {
        await fetch(cleanUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${restToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(["EXPIRE", key, String(windowSeconds)]),
          signal: AbortSignal.timeout(2000),
        });
      }
      const allowed = count <= this.maxRequests;
      return {
        allowed,
        limit: this.maxRequests,
        remaining: Math.max(0, this.maxRequests - count),
        retryAfterSeconds: allowed ? 0 : windowSeconds,
      };
    } catch {
      return null;
    }
  }

  reset(): void {
    this.buckets.clear();
  }
}

const sharedChatRateLimiter = new ChatRateLimiter();

export function getSharedChatRateLimiter(): ChatRateLimiter {
  return sharedChatRateLimiter;
}

/**
 * Extracts a privacy-preserving hashed client key from request IP headers.
 */
export function getClientIpKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const firstIp = forwarded?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const raw = firstIp || realIp || "local-anonymous";
  return createHash("sha256").update(raw, "utf8").digest("hex").slice(0, 16);
}
