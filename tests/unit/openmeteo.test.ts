import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getDefaultCacheStore,
  makeGridCellKey,
  MemoryCacheStore,
  resetDefaultCacheStore,
  roundCoordToGrid,
  UpstashRedisCacheStore,
} from "@/lib/cache";
import {
  assessConfidence,
  assessFreshness,
  CircuitBreaker,
  DEMO_CITIES,
  DEMO_NOTICE,
  fetchJsonWithResilience,
  flagStuckSeries,
  getCurrentAir,
  getForecast48h,
  getHistoryStats,
  parseManualCoordinates,
  qcConcentration,
  resetGeocodeCircuitBreaker,
  resetOpenMeteoCircuitBreaker,
  searchLocations,
  UpstreamError,
} from "@/lib/sources";
import { z } from "zod";

const noSleep = async () => undefined;

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("lib/cache grid and stores", () => {
  beforeEach(() => {
    resetDefaultCacheStore();
  });

  it("rounds coordinates to ~1 km grid and validates bounds", () => {
    const cell = roundCoordToGrid(12.9716, 77.6412);
    expect(cell).toEqual({ lat: 12.97, lon: 77.64, cellId: "12.97:77.64" });
    expect(makeGridCellKey("air", 12.9716, 77.6412, "in-naqi")).toBe("air:12.97:77.64:in-naqi");
    expect(roundCoordToGrid(-0.001, -0.001).cellId).toBe("0.00:0.00");

    expect(() => roundCoordToGrid(95, 77)).toThrow(RangeError);
    expect(() => roundCoordToGrid(12, 190)).toThrow(RangeError);
  });

  it("handles fresh, stale, expired, delete, and LRU eviction in MemoryCacheStore", async () => {
    const cache = new MemoryCacheStore(2);
    await cache.set("k1", { v: 1 }, 1000, 5000, 0);
    await cache.set("k2", { v: 2 }, 1000, 5000, 0);

    // Access k1 so k2 becomes least-recently-used
    const hit1 = await cache.get<{ v: number }>("k1", 500);
    expect(hit1?.state).toBe("fresh");
    expect(hit1?.entry.value.v).toBe(1);

    // Insert k3 -> evicts k2
    await cache.set("k3", { v: 3 }, 1000, 5000, 500);
    expect(await cache.get("k2", 600)).toBeNull();

    // k1 is stale at 2000ms, expired at 6000ms
    expect((await cache.get("k1", 2000))?.state).toBe("stale");
    expect(await cache.get("k1", 6000)).toBeNull();

    await cache.delete("k3");
    expect(await cache.get("k3", 600)).toBeNull();
    await cache.clear();
  });

  it("falls back gracefully in UpstashRedisCacheStore when Redis fails", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch;

    try {
      const store = new UpstashRedisCacheStore("https://redis.example.com/", "token");
      await store.set("x", { ok: true }, 1000, 5000, 100);
      const hit = await store.get<{ ok: boolean }>("x", 200);
      expect(hit?.state).toBe("fresh");
      expect(hit?.entry.value.ok).toBe(true);
      await store.delete("x");
      await store.clear();
      expect(await store.get("x", 200)).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }

    const defaultStore = getDefaultCacheStore({});
    expect(defaultStore).toBeInstanceOf(MemoryCacheStore);
  });
});

describe("lib/sources/qc and resilience", () => {
  it("flags missing, negative, spike, and stuck >6h values", () => {
    expect(qcConcentration("pm2_5", 22)).toEqual({ valid: true, value: 22, flag: "ok" });
    expect(qcConcentration("pm2_5", null).flag).toBe("missing");
    expect(qcConcentration("pm2_5", -2).flag).toBe("negative_rejected");
    expect(qcConcentration("pm2_5", 1500).flag).toBe("spike_suspect");
    expect(qcConcentration("co", 1500).valid).toBe(true);
    expect(qcConcentration("co", 60000).flag).toBe("spike_suspect");

    const mask = flagStuckSeries([10, 42, 42, 42, 42, 42, 42, 42, 15, 0, 0, 0, 0, 0, 0, 0]);
    expect(mask.slice(1, 8).every(Boolean)).toBe(true);
    expect(mask[0]).toBe(false);
    expect(mask[8]).toBe(false);
    // Zeros are not flagged as stuck sensor values
    expect(mask.slice(9).some(Boolean)).toBe(false);
  });

  it("evaluates freshness and confidence rules", () => {
    const now = new Date("2026-11-29T12:00:00.000Z");
    const fresh = assessFreshness("2026-11-29T11:45:00.000Z", now);
    expect(fresh.isStale).toBe(false);
    expect(fresh.label).toBe("15m ago");

    const stale = assessFreshness("2026-11-29T07:00:00.000Z", now);
    expect(stale.isStale).toBe(true);
    expect(stale.label).toContain("Stale");

    expect(assessFreshness("not-a-date", now).isStale).toBe(true);

    expect(
      assessConfidence({
        isDemo: false,
        isStale: false,
        completenessRatio: 1,
        hasQcWarnings: false,
      }).confidence
    ).toBe("Medium");
    expect(
      assessConfidence({
        isDemo: true,
        isStale: false,
        completenessRatio: 1,
        hasQcWarnings: false,
      }).confidence
    ).toBe("Low");
    expect(
      assessConfidence({
        isDemo: false,
        isStale: true,
        completenessRatio: 1,
        hasQcWarnings: false,
      }).confidence
    ).toBe("Low");
    expect(
      assessConfidence({
        isDemo: false,
        isStale: false,
        completenessRatio: 0.5,
        hasQcWarnings: false,
      }).confidence
    ).toBe("Low");
    expect(
      assessConfidence({
        isDemo: false,
        isStale: false,
        completenessRatio: 1,
        hasQcWarnings: true,
      }).confidence
    ).toBe("Low");
  });

  it("handles circuit breaker opening, cooldown half-open recovery, and retry logic", async () => {
    let clock = 1000;
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      cooldownMs: 5000,
      nowFn: () => clock,
    });

    const schema = z.object({ ok: z.boolean() });
    const fetch500 = vi.fn().mockImplementation(async () => mockJsonResponse({ err: 1 }, 500));

    await expect(
      fetchJsonWithResilience("https://example.test/a", {
        upstream: "test",
        schema,
        maxRetries: 1,
        baseDelayMs: 1,
        circuitBreaker: breaker,
        fetchImpl: fetch500 as unknown as typeof fetch,
        sleepFn: noSleep,
      })
    ).rejects.toBeInstanceOf(UpstreamError);
    expect(fetch500).toHaveBeenCalledTimes(2);
    expect(breaker.getState()).toBe("closed");

    // Second failure trips circuit open
    await expect(
      fetchJsonWithResilience("https://example.test/a", {
        upstream: "test",
        schema,
        maxRetries: 0,
        circuitBreaker: breaker,
        fetchImpl: fetch500 as unknown as typeof fetch,
        sleepFn: noSleep,
      })
    ).rejects.toBeInstanceOf(UpstreamError);
    expect(breaker.getState()).toBe("open");

    // Open circuit rejects immediately without calling fetch
    const callCountBefore = fetch500.mock.calls.length;
    await expect(
      fetchJsonWithResilience("https://example.test/a", {
        upstream: "test",
        schema,
        circuitBreaker: breaker,
        fetchImpl: fetch500 as unknown as typeof fetch,
        sleepFn: noSleep,
      })
    ).rejects.toMatchObject({ code: "CIRCUIT_OPEN" });
    expect(fetch500.mock.calls.length).toBe(callCountBefore);

    // Advance past cooldown -> half_open -> succeeds -> closed
    clock += 6000;
    const fetch200 = vi.fn().mockResolvedValue(mockJsonResponse({ ok: true }));
    const ok = await fetchJsonWithResilience("https://example.test/a", {
      upstream: "test",
      schema,
      circuitBreaker: breaker,
      fetchImpl: fetch200 as unknown as typeof fetch,
      sleepFn: noSleep,
    });
    expect(ok).toEqual({ ok: true });
    expect(breaker.getState()).toBe("closed");

    // 400 error does not retry
    const fetch400 = vi.fn().mockResolvedValue(mockJsonResponse({ bad: true }, 400));
    await expect(
      fetchJsonWithResilience("https://example.test/a", {
        upstream: "test",
        schema,
        maxRetries: 2,
        fetchImpl: fetch400 as unknown as typeof fetch,
        sleepFn: noSleep,
      })
    ).rejects.toMatchObject({ code: "HTTP_ERROR", status: 400 });
    expect(fetch400).toHaveBeenCalledTimes(1);
  });
});

describe("lib/sources/openmeteo and geocode", () => {
  beforeEach(() => {
    resetDefaultCacheStore();
    resetOpenMeteoCircuitBreaker();
    resetGeocodeCircuitBreaker();
  });

  it("returns zero-network labelled demo data for Bengaluru and Delhi", async () => {
    const spyFetch = vi.fn();
    const blr = await getCurrentAir(
      { lat: 0, lon: 0, mode: "demo", demoCity: "bengaluru" },
      { fetchImpl: spyFetch as unknown as typeof fetch }
    );
    const del = await getCurrentAir(
      { lat: 0, lon: 0, mode: "demo", demoCity: "delhi" },
      { fetchImpl: spyFetch as unknown as typeof fetch }
    );

    expect(spyFetch).not.toHaveBeenCalled();
    expect(blr.isDemo).toBe(true);
    expect(blr.demoNotice).toBe(DEMO_NOTICE);
    expect(blr.source).toBe(DEMO_NOTICE);
    expect(blr.confidence).toBe("Low");
    expect(blr.location.label).toBe(DEMO_CITIES.bengaluru.name);
    expect(del.location.label).toBe(DEMO_CITIES.delhi.name);
    expect(del.pollutants.pm2_5.value!).toBeGreaterThan(blr.pollutants.pm2_5.value!);
    expect(blr.pollutants.pm2_5.benchmarks.length).toBe(2);
  });

  it("caches live current air and falls back to stale cache then labelled demo fallback", async () => {
    let nowMs = Date.parse("2026-11-29T10:00:00.000Z");
    const cache = new MemoryCacheStore();
    const breaker = new CircuitBreaker({ failureThreshold: 5 });

    const liveFetch = vi.fn().mockResolvedValue(
      mockJsonResponse({
        latitude: 12.97,
        longitude: 77.64,
        current: {
          time: "2026-11-29T10:00",
          pm2_5: 38,
          pm10: 74,
          nitrogen_dioxide: 28,
          ozone: 62,
          sulphur_dioxide: 12,
          carbon_monoxide: 950,
        },
      })
    );

    const liveRes = await getCurrentAir(
      { lat: 12.9716, lon: 77.6412, standardId: "in-naqi" },
      { cache, fetchImpl: liveFetch as unknown as typeof fetch, sleepFn: noSleep, circuitBreaker: breaker, nowFn: () => new Date(nowMs) }
    );
    expect(liveRes.dataOrigin).toBe("live");
    expect(liveRes.isDemo).toBe(false);
    expect(liveRes.confidence).toBe("Medium");
    expect(liveRes.aqi.aqi).toBeGreaterThan(0);

    // Within 10 min -> fresh cache hit (no fetch)
    nowMs += 5 * 60 * 1000;
    const cachedRes = await getCurrentAir(
      { lat: 12.9716, lon: 77.6412, standardId: "in-naqi" },
      { cache, fetchImpl: liveFetch as unknown as typeof fetch, sleepFn: noSleep, circuitBreaker: breaker, nowFn: () => new Date(nowMs) }
    );
    expect(cachedRes.dataOrigin).toBe("cache");
    expect(liveFetch).toHaveBeenCalledTimes(1);

    // After 4 hours -> stale cache window, upstream fails -> returns stale_cache
    nowMs += 4 * 60 * 60 * 1000;
    const failingFetch = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    const staleRes = await getCurrentAir(
      { lat: 12.9716, lon: 77.6412, standardId: "in-naqi" },
      { cache, fetchImpl: failingFetch as unknown as typeof fetch, sleepFn: noSleep, circuitBreaker: breaker, nowFn: () => new Date(nowMs) }
    );
    expect(staleRes.dataOrigin).toBe("stale_cache");
    expect(staleRes.freshness.isStale).toBe(true);
    expect(staleRes.confidence).toBe("Low");
    expect(staleRes.fallbackWarning).toContain("stale");

    // Different uncached cell + upstream fails -> demo_fallback explicitly labelled
    const fallbackRes = await getCurrentAir(
      { lat: 28.61, lon: 77.21, standardId: "in-naqi" },
      { cache, fetchImpl: failingFetch as unknown as typeof fetch, sleepFn: noSleep, circuitBreaker: breaker, nowFn: () => new Date(nowMs) }
    );
    expect(fallbackRes.dataOrigin).toBe("demo_fallback");
    expect(fallbackRes.isDemo).toBe(true);
    expect(fallbackRes.demoNotice).toBe(DEMO_NOTICE);
    expect(fallbackRes.confidence).toBe("Low");
  });

  it("builds 48h forecast with widening uncertainty envelope and demo fallback", async () => {
    const now = new Date("2026-11-29T10:00:00.000Z");
    const times = Array.from({ length: 48 }, (_, h) =>
      new Date(now.getTime() + h * 3_600_000).toISOString().slice(0, 16)
    );
    const liveFetch = vi.fn().mockResolvedValue(
      mockJsonResponse({
        latitude: 12.97,
        longitude: 77.64,
        hourly: {
          time: times,
          pm2_5: times.map((_, i) => 30 + (i % 10)),
          pm10: times.map(() => 60),
          nitrogen_dioxide: times.map(() => 25),
          ozone: times.map(() => 55),
          sulphur_dioxide: times.map(() => 10),
          carbon_monoxide: times.map(() => 800),
        },
      })
    );

    const forecast = await getForecast48h(
      { lat: 12.97, lon: 77.64, standardId: "in-naqi" },
      {
        cache: new MemoryCacheStore(),
        fetchImpl: liveFetch as unknown as typeof fetch,
        sleepFn: noSleep,
        circuitBreaker: new CircuitBreaker(),
        nowFn: () => now,
      }
    );

    expect(forecast.points).toHaveLength(48);
    const first = forecast.points[0]!;
    const last = forecast.points[47]!;
    expect(first.pm2_5.lo!).toBeLessThan(first.pm2_5.value!);
    expect(first.pm2_5.hi!).toBeGreaterThan(first.pm2_5.value!);
    // Relative uncertainty grows from hour 0 (±15%) to hour 47 (~±35%)
    const firstRel = (first.pm2_5.hi! - first.pm2_5.value!) / first.pm2_5.value!;
    const lastRel = (last.pm2_5.hi! - last.pm2_5.value!) / last.pm2_5.value!;
    expect(lastRel).toBeGreaterThan(firstRel);

    const demoForecast = await getForecast48h({ lat: 0, lon: 0, mode: "demo", demoCity: "delhi" });
    expect(demoForecast.isDemo).toBe(true);
    expect(demoForecast.demoNotice).toBe(DEMO_NOTICE);
    expect(demoForecast.points).toHaveLength(48);
  });

  it("computes historical stats, enforces 90-day & 70% completeness rules, and never fabricates live history", async () => {
    const demoHistory = await getHistoryStats({
      lat: 12.97,
      lon: 77.64,
      startDate: "2026-11-20",
      endDate: "2026-11-22",
      mode: "demo",
      demoCity: "bengaluru",
    });
    expect(demoHistory.isDemo).toBe(true);
    expect(demoHistory.overallCompletenessPct).toBe(100);
    expect(demoHistory.insufficientData).toBe(false);
    expect(demoHistory.summaries.pm2_5.n).toBe(72);

    // >90 days rejected
    await expect(
      getHistoryStats({
        lat: 12.97,
        lon: 77.64,
        startDate: "2026-01-01",
        endDate: "2026-06-01",
        mode: "demo",
      })
    ).rejects.toThrow(RangeError);

    // Live history with incomplete series (<70%) marks insufficientData=true
    const partialHours = Array.from({ length: 24 }, (_, i) => `2026-11-28T${String(i).padStart(2, "0")}:00`);
    const partialFetch = vi.fn().mockResolvedValue(
      mockJsonResponse({
        latitude: 12.97,
        longitude: 77.64,
        hourly: {
          time: partialHours,
          pm2_5: partialHours.map((_, i) => (i < 10 ? 25 : null)),
          pm10: partialHours.map(() => null),
        },
      })
    );
    const partialStats = await getHistoryStats(
      {
        lat: 12.97,
        lon: 77.64,
        startDate: "2026-11-28",
        endDate: "2026-11-28",
      },
      {
        cache: new MemoryCacheStore(),
        fetchImpl: partialFetch as unknown as typeof fetch,
        sleepFn: noSleep,
        circuitBreaker: new CircuitBreaker(),
      }
    );
    expect(partialStats.insufficientData).toBe(true);
    expect(partialStats.confidence).toBe("Low");

    // Live history upstream failure with no cache must throw UpstreamError (never fake demo data)
    const failingFetch = vi.fn().mockRejectedValue(new Error("timeout"));
    await expect(
      getHistoryStats(
        {
          lat: 12.97,
          lon: 77.64,
          startDate: "2026-11-27",
          endDate: "2026-11-28",
        },
        {
          cache: new MemoryCacheStore(),
          fetchImpl: failingFetch as unknown as typeof fetch,
          sleepFn: noSleep,
          circuitBreaker: new CircuitBreaker(),
        }
      )
    ).rejects.toBeInstanceOf(UpstreamError);
  });

  it("supports manual coordinates and degraded geocoder fallback", async () => {
    const manual = parseManualCoordinates("12.9716, 77.6412");
    expect(manual?.lat).toBe(12.97);
    expect(manual?.lon).toBe(77.64);
    expect(parseManualCoordinates("999, 77")).toBeNull();

    const manualSearch = await searchLocations("12.9716, 77.6412");
    expect(manualSearch.degraded).toBe(false);
    expect(manualSearch.results[0]?.source).toBe("manual_coordinates");

    const liveGeo = vi.fn().mockResolvedValue(
      mockJsonResponse({
        results: [
          {
            name: "Bengaluru",
            admin1: "Karnataka",
            country: "India",
            country_code: "IN",
            latitude: 12.97194,
            longitude: 77.59369,
          },
        ],
      })
    );
    const geoOk = await searchLocations("Bengaluru", {
      cache: new MemoryCacheStore(),
      fetchImpl: liveGeo as unknown as typeof fetch,
      sleepFn: noSleep,
      circuitBreaker: new CircuitBreaker(),
    });
    expect(geoOk.degraded).toBe(false);
    expect(geoOk.results[0]?.defaultStandard).toBe("in-naqi");

    const geoDown = await searchLocations("Delhi", {
      cache: new MemoryCacheStore(),
      fetchImpl: vi.fn().mockRejectedValue(new Error("down")) as unknown as typeof fetch,
      sleepFn: noSleep,
      circuitBreaker: new CircuitBreaker(),
    });
    expect(geoDown.degraded).toBe(true);
    expect(geoDown.results.some((r) => r.name.includes("Delhi"))).toBe(true);
    expect(geoDown.fallbackMessage).toContain("lat, lon");
  });
});
