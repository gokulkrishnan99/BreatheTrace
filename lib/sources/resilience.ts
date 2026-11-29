import type { ZodType } from "zod";

/**
 * Failure categories surfaced by resilient upstream fetch wrappers.
 */
export type UpstreamErrorCode =
  | "CIRCUIT_OPEN"
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "NETWORK_ERROR"
  | "INVALID_RESPONSE";

/**
 * Structured error representing an upstream API failure after retries or circuit tripping.
 */
export class UpstreamError extends Error {
  readonly code: UpstreamErrorCode;
  readonly upstream: string;
  readonly status?: number;

  constructor(code: UpstreamErrorCode, upstream: string, message: string, status?: number) {
    super(message);
    this.name = "UpstreamError";
    this.code = code;
    this.upstream = upstream;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

export type CircuitState = "closed" | "open" | "half_open";

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  cooldownMs?: number;
  nowFn?: () => number;
}

/**
 * Lightweight per-upstream circuit breaker to fail fast when an external API is degraded.
 */
export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly nowFn: () => number;
  private state: CircuitState = "closed";
  private consecutiveFailures = 0;
  private openedAt = 0;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  getState(): CircuitState {
    if (this.state === "open" && this.nowFn() - this.openedAt >= this.cooldownMs) {
      return "half_open";
    }
    return this.state;
  }

  canExecute(): boolean {
    const current = this.getState();
    if (current === "half_open") {
      this.state = "half_open";
      return true;
    }
    return current === "closed";
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.state = "closed";
    this.openedAt = 0;
  }

  recordFailure(): void {
    this.consecutiveFailures += 1;
    if (this.state === "half_open" || this.consecutiveFailures >= this.failureThreshold) {
      this.state = "open";
      this.openedAt = this.nowFn();
    }
  }

  reset(): void {
    this.consecutiveFailures = 0;
    this.state = "closed";
    this.openedAt = 0;
  }
}

export interface ResilientFetchOptions<T> {
  upstream: string;
  schema: ZodType<T>;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  circuitBreaker?: CircuitBreaker;
  fetchImpl?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

const DEFAULT_SLEEP = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Fetches JSON from an upstream endpoint with bounded timeout (default 6.5 s),
 * exponential backoff retries, circuit breaking, and Zod schema validation.
 */
export async function fetchJsonWithResilience<T>(
  url: string,
  options: ResilientFetchOptions<T>
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 6500;
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 250;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepFn = options.sleepFn ?? DEFAULT_SLEEP;
  const breaker = options.circuitBreaker;

  if (breaker && !breaker.canExecute()) {
    throw new UpstreamError(
      "CIRCUIT_OPEN",
      options.upstream,
      `${options.upstream} circuit breaker is open; skipping upstream call.`
    );
  }

  let lastError: UpstreamError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      if (!response.ok) {
        const err = new UpstreamError(
          "HTTP_ERROR",
          options.upstream,
          `${options.upstream} responded with HTTP ${response.status}.`,
          response.status
        );
        if (!isRetryableStatus(response.status)) {
          breaker?.recordFailure();
          throw err;
        }
        lastError = err;
      } else {
        const raw: unknown = await response.json();
        const parsed = options.schema.safeParse(raw);
        if (!parsed.success) {
          const err = new UpstreamError(
            "INVALID_RESPONSE",
            options.upstream,
            `${options.upstream} returned an unexpected JSON shape.`
          );
          breaker?.recordFailure();
          throw err;
        }
        breaker?.recordSuccess();
        return parsed.data;
      }
    } catch (error) {
      if (error instanceof UpstreamError) {
        if (
          error.code === "INVALID_RESPONSE" ||
          (error.code === "HTTP_ERROR" && error.status !== undefined && !isRetryableStatus(error.status))
        ) {
          throw error;
        }
        lastError = error;
      } else if (error instanceof Error && error.name === "AbortError") {
        lastError = new UpstreamError(
          "TIMEOUT",
          options.upstream,
          `${options.upstream} request timed out after ${timeoutMs} ms.`
        );
      } else {
        const detail = error instanceof Error ? error.message : String(error);
        lastError = new UpstreamError(
          "NETWORK_ERROR",
          options.upstream,
          `${options.upstream} request failed: ${detail}`
        );
      }
    } finally {
      clearTimeout(timer);
    }

    if (attempt < maxRetries) {
      await sleepFn(baseDelayMs * Math.pow(2, attempt));
    }
  }

  breaker?.recordFailure();
  throw (
    lastError ??
    new UpstreamError("NETWORK_ERROR", options.upstream, `${options.upstream} request failed.`)
  );
}
