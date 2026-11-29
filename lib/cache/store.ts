/**
 * Stored cache entry with both fresh TTL and stale-while-revalidate / fallback window.
 */
export interface CacheEntry<T> {
  value: T;
  storedAt: string;
  freshUntil: number;
  staleUntil: number;
}

/**
 * Result of a cache lookup distinguishing fresh hits from stale-usable fallbacks.
 */
export interface CacheLookupResult<T> {
  state: "fresh" | "stale";
  entry: CacheEntry<T>;
}

/**
 * Abstract cache interface implemented by MemoryCacheStore and UpstashRedisCacheStore.
 */
export interface CacheStore {
  get<T>(key: string, nowMs?: number): Promise<CacheLookupResult<T> | null>;
  set<T>(key: string, value: T, freshTtlMs: number, staleTtlMs: number, nowMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Bounded in-memory LRU cache store for zero-key operation and local/single-instance caching.
 */
export class MemoryCacheStore implements CacheStore {
  private readonly maxEntries: number;
  private readonly store = new Map<string, CacheEntry<unknown>>();

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  async get<T>(key: string, nowMs: number = Date.now()): Promise<CacheLookupResult<T> | null> {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }

    // Refresh LRU order
    this.store.delete(key);

    if (nowMs > entry.staleUntil) {
      return null;
    }

    this.store.set(key, entry);
    return {
      state: nowMs <= entry.freshUntil ? "fresh" : "stale",
      entry: entry as CacheEntry<T>,
    };
  }

  async set<T>(
    key: string,
    value: T,
    freshTtlMs: number,
    staleTtlMs: number,
    nowMs: number = Date.now()
  ): Promise<void> {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    const effectiveStaleTtl = Math.max(freshTtlMs, staleTtlMs);
    this.store.set(key, {
      value,
      storedAt: new Date(nowMs).toISOString(),
      freshUntil: nowMs + freshTtlMs,
      staleUntil: nowMs + effectiveStaleTtl,
    });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}

/**
 * Upstash Redis REST cache store with transparent in-memory fallback on transport errors.
 */
export class UpstashRedisCacheStore implements CacheStore {
  private readonly restUrl: string;
  private readonly restToken: string;
  private readonly fallback = new MemoryCacheStore();

  constructor(restUrl: string, restToken: string) {
    this.restUrl = restUrl.replace(/\/+$/, "");
    this.restToken = restToken;
  }

  private async runCommand<R>(command: unknown[]): Promise<R | null> {
    try {
      const response = await fetch(this.restUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) {
        return null;
      }
      const data = (await response.json()) as { result?: R };
      return data.result ?? null;
    } catch {
      return null;
    }
  }

  async get<T>(key: string, nowMs: number = Date.now()): Promise<CacheLookupResult<T> | null> {
    const raw = await this.runCommand<string | null>(["GET", key]);
    if (raw) {
      try {
        const entry = JSON.parse(raw) as CacheEntry<T>;
        if (nowMs <= entry.staleUntil) {
          return {
            state: nowMs <= entry.freshUntil ? "fresh" : "stale",
            entry,
          };
        }
      } catch {
        // Fall through to memory fallback
      }
    }
    return this.fallback.get<T>(key, nowMs);
  }

  async set<T>(
    key: string,
    value: T,
    freshTtlMs: number,
    staleTtlMs: number,
    nowMs: number = Date.now()
  ): Promise<void> {
    const effectiveStaleTtl = Math.max(freshTtlMs, staleTtlMs);
    const entry: CacheEntry<T> = {
      value,
      storedAt: new Date(nowMs).toISOString(),
      freshUntil: nowMs + freshTtlMs,
      staleUntil: nowMs + effectiveStaleTtl,
    };

    await this.fallback.set(key, value, freshTtlMs, effectiveStaleTtl, nowMs);
    const ttlSeconds = Math.max(1, Math.ceil(effectiveStaleTtl / 1000));
    await this.runCommand(["SET", key, JSON.stringify(entry), "EX", String(ttlSeconds)]);
  }

  async delete(key: string): Promise<void> {
    await this.fallback.delete(key);
    await this.runCommand(["DEL", key]);
  }

  async clear(): Promise<void> {
    await this.fallback.clear();
  }
}

let defaultCacheStore: CacheStore | null = null;

/**
 * Returns the configured shared cache store (Upstash Redis when credentials are set,
 * otherwise bounded in-memory LRU cache).
 */
export function getDefaultCacheStore(
  env: Record<string, string | undefined> = process.env
): CacheStore {
  if (defaultCacheStore) {
    return defaultCacheStore;
  }

  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();

  defaultCacheStore =
    url && token ? new UpstashRedisCacheStore(url, token) : new MemoryCacheStore();
  return defaultCacheStore;
}

/**
 * Resets the singleton cache store (primarily for isolated tests).
 */
export function resetDefaultCacheStore(): void {
  defaultCacheStore = null;
}
