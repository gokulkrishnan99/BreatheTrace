import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getAirRoute } from "@/app/api/air/route";
import { GET as getForecastRoute } from "@/app/api/forecast/route";
import { GET as getGeocodeRoute } from "@/app/api/geocode/route";
import { GET as getHistoryStatsRoute } from "@/app/api/history-stats/route";
import { resetDefaultCacheStore } from "@/lib/cache";
import {
  DEMO_NOTICE,
  resetGeocodeCircuitBreaker,
  resetOpenMeteoCircuitBreaker,
} from "@/lib/sources";

describe("Air, forecast, history-stats, and geocode API route handlers", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetDefaultCacheStore();
    resetOpenMeteoCircuitBreaker();
    resetGeocodeCircuitBreaker();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("returns versioned zero-key demo payloads for /api/air, /api/forecast, and /api/history-stats", async () => {
    const spyFetch = vi.fn();
    globalThis.fetch = spyFetch as unknown as typeof fetch;

    const airRes = await getAirRoute(
      new Request("http://localhost:3000/api/air?mode=demo&demoCity=bengaluru&standard=in-naqi")
    );
    expect(airRes.status).toBe(200);
    const airBody = (await airRes.json()) as {
      apiVersion: string;
      isDemo: boolean;
      demoNotice: string;
      confidence: string;
    };
    expect(airBody.apiVersion).toBe("1.0.0");
    expect(airBody.isDemo).toBe(true);
    expect(airBody.demoNotice).toBe(DEMO_NOTICE);
    expect(airBody.confidence).toBe("Low");

    const forecastRes = await getForecastRoute(
      new Request("http://localhost:3000/api/forecast?mode=demo&demoCity=delhi")
    );
    expect(forecastRes.status).toBe(200);
    const forecastBody = (await forecastRes.json()) as {
      isDemo: boolean;
      demoNotice: string;
      points: unknown[];
    };
    expect(forecastBody.isDemo).toBe(true);
    expect(forecastBody.demoNotice).toBe(DEMO_NOTICE);
    expect(forecastBody.points).toHaveLength(48);

    const historyRes = await getHistoryStatsRoute(
      new Request(
        "http://localhost:3000/api/history-stats?mode=demo&demoCity=bengaluru&startDate=2026-11-25&endDate=2026-11-27"
      )
    );
    expect(historyRes.status).toBe(200);
    const historyBody = (await historyRes.json()) as {
      isDemo: boolean;
      overallCompletenessPct: number;
    };
    expect(historyBody.isDemo).toBe(true);
    expect(historyBody.overallCompletenessPct).toBe(100);
    expect(spyFetch).not.toHaveBeenCalled();
  });

  it("validates invalid query parameters with HTTP 400", async () => {
    const missingCoords = await getAirRoute(new Request("http://localhost:3000/api/air?mode=live"));
    expect(missingCoords.status).toBe(400);

    const badForecast = await getForecastRoute(
      new Request("http://localhost:3000/api/forecast?lat=999&lon=77")
    );
    expect(badForecast.status).toBe(400);

    const badHistory = await getHistoryStatsRoute(
      new Request(
        "http://localhost:3000/api/history-stats?mode=demo&startDate=2026-01-01&endDate=2026-06-01"
      )
    );
    expect(badHistory.status).toBe(400);

    const badGeocode = await getGeocodeRoute(new Request("http://localhost:3000/api/geocode?q=a"));
    expect(badGeocode.status).toBe(400);
  });

  it("handles mocked live fetch and live history 503 failure", async () => {
    const freshUtcMinute = new Date().toISOString().slice(0, 16);
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          latitude: 12.97,
          longitude: 77.64,
          current: {
            time: freshUtcMinute,
            pm2_5: 22,
            pm10: 48,
            nitrogen_dioxide: 20,
            ozone: 50,
            sulphur_dioxide: 8,
            carbon_monoxide: 700,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    ) as unknown as typeof fetch;

    const liveAir = await getAirRoute(
      new Request("http://localhost:3000/api/air?lat=12.97&lon=77.64&standard=us-aqi")
    );
    expect(liveAir.status).toBe(200);
    const liveBody = (await liveAir.json()) as { dataOrigin: string; confidence: string };
    expect(liveBody.dataOrigin).toBe("live");
    expect(liveBody.confidence).toBe("Medium");

    // Manual coordinate geocode succeeds even without external network
    const manualGeo = await getGeocodeRoute(
      new Request("http://localhost:3000/api/geocode?q=12.97%2C%2077.64")
    );
    expect(manualGeo.status).toBe(200);

    // Live history returns 503 when upstream fails (HTTP 400 non-retryable from mock)
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: true }), { status: 400 })
    ) as unknown as typeof fetch;

    const failedHistory = await getHistoryStatsRoute(
      new Request(
        "http://localhost:3000/api/history-stats?lat=12.97&lon=77.64&startDate=2026-11-20&endDate=2026-11-21"
      )
    );
    expect(failedHistory.status).toBe(503);
  });
});
