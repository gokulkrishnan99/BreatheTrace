import { buildEvidenceSnapshot, computeEvidenceReport } from "@/lib/evidence/stats";
import type { StoredEvidenceReport } from "@/lib/evidence/types";
import { computeSnapshotSha256, EVIDENCE_ALGO_VERSION } from "@/lib/integrity/hash";
import { DEMO_CITIES, DEMO_NOTICE, generateDemoHourlySeries } from "@/lib/sources/demo";

export const SAMPLE_DEMO_REPORT_ID = "sample-demo-report";

/**
 * Generates the canonical sample report through the exact same `lib/evidence` and
 * `lib/integrity` code path used for real reports. Never hand-write its hash or stats.
 */
export function buildSampleDemoReport(): StoredEvidenceReport {
  const city = DEMO_CITIES.bengaluru;
  const startDate = "2026-11-15";
  const endDate = "2026-11-28";
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T23:00:00.000Z`);

  const demoSeries = generateDemoHourlySeries(city.id, startMs, endMs);
  const snapshot = buildEvidenceSnapshot({
    lat: city.lat,
    lon: city.lon,
    locationLabel: city.name,
    startDate,
    endDate,
    timezone: city.timezone,
    purpose: "school",
    standardId: city.defaultStandard,
    optionalContextNote: "Primary school campus corridor (illustrative demo fixture)",
    sourceLabels: [DEMO_NOTICE],
    isDemo: true,
    demoNotice: DEMO_NOTICE,
    capturedAt: "2026-11-29T00:00:00.000Z",
    hourlySeries: demoSeries.map((pt) => ({
      ts: pt.ts,
      pm2_5: pt.values.pm2_5,
      pm10: pt.values.pm10,
      no2: pt.values.no2,
      o3: pt.values.o3,
      so2: pt.values.so2,
      co: pt.values.co,
    })),
  });

  const derivedStats = computeEvidenceReport(snapshot);
  const sha256 = computeSnapshotSha256(snapshot, EVIDENCE_ALGO_VERSION);

  return {
    id: SAMPLE_DEMO_REPORT_ID,
    version: 1,
    supersedesId: null,
    createdAt: "2026-11-29T00:00:00.000Z",
    algoVersion: EVIDENCE_ALGO_VERSION,
    sha256,
    snapshot,
    derivedStats,
  };
}
