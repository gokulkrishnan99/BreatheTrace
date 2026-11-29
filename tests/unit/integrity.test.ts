import { describe, expect, it } from "vitest";
import { buildEvidenceSnapshot, computeEvidenceReport } from "@/lib/evidence";
import {
  computeSnapshotSha256,
  EVIDENCE_ALGO_VERSION,
  roundFixed,
  shortHash,
  toCanonicalJson,
  verifyStoredReport,
} from "@/lib/integrity";
import {
  getStoredReportById,
  InMemoryReportRepository,
  isPersistenceConfigured,
  persistEvidenceReport,
  PersistenceUnavailableError,
  SAMPLE_DEMO_REPORT_ID,
} from "@/lib/storage";

function makeDeterministicSnapshot(reversed = false) {
  const startMs = Date.parse("2026-11-10T00:00:00.000Z");
  const rows = Array.from({ length: 48 }, (_, idx) => ({
    ts: new Date(startMs + idx * 3_600_000).toISOString(),
    pm2_5: 22.1234 + (idx % 5),
    pm10: 45.678 + (idx % 7),
    no2: 18.4 + (idx % 4),
    o3: 52.1 + (idx % 6),
    so2: 9.3 + (idx % 3),
    co: 680.5 + (idx % 20),
  }));
  if (reversed) {
    rows.reverse();
  }

  return buildEvidenceSnapshot({
    lat: 12.9716,
    lon: 77.6412,
    locationLabel: "Indiranagar",
    startDate: "2026-11-10",
    endDate: "2026-11-11",
    timezone: "Asia/Kolkata",
    purpose: "school",
    standardId: "in-naqi",
    sourceLabels: reversed ? ["Source B", "Source A"] : ["Source A", "Source B"],
    isDemo: false,
    demoNotice: null,
    capturedAt: "2026-11-12T00:00:00.000Z",
    hourlySeries: rows,
  });
}

describe("lib/integrity canonical JSON, hashing, verification, and immutability", () => {
  it("serializes canonical JSON with sorted keys, omits undefined, and rejects non-finite numbers", () => {
    expect(toCanonicalJson({ b: 1, a: { d: 4, c: 3, flag: true, empty: null }, skip: undefined })).toBe(
      '{"a":{"c":3,"d":4,"empty":null,"flag":true},"b":1}'
    );
    expect(roundFixed(-0.0001, 2)).toBe(0);
    expect(() => roundFixed(Number.POSITIVE_INFINITY, 2)).toThrow(RangeError);
    expect(() => toCanonicalJson({ x: Number.NaN })).toThrow(RangeError);
    expect(() => toCanonicalJson({ fn: () => 1 })).toThrow(TypeError);
  });

  it("produces the exact same SHA-256 hash across repeated runs and input permutations", () => {
    const s1 = makeDeterministicSnapshot(false);
    const s2 = makeDeterministicSnapshot(true);

    const h1 = computeSnapshotSha256(s1, EVIDENCE_ALGO_VERSION);
    const h2 = computeSnapshotSha256(s2, EVIDENCE_ALGO_VERSION);
    expect(h1).toBe(h2);
    expect(shortHash(h1)).toHaveLength(12);
  });

  it("passes round-trip store & verify and detects snapshot or stats tampering", async () => {
    const repo = new InMemoryReportRepository();
    const snapshot = makeDeterministicSnapshot(false);
    const derivedStats = computeEvidenceReport(snapshot);

    const stored = await persistEvidenceReport(
      { snapshot, derivedStats },
      {
        repository: repo,
        nowFn: () => new Date("2026-11-12T01:00:00.000Z"),
        idFn: () => "bt-roundtrip-1",
      }
    );

    const loaded = await repo.getById(stored.id);
    expect(loaded).not.toBeNull();
    const verified = verifyStoredReport(loaded!);
    expect(verified.verified).toBe(true);
    expect(verified.hashMatches).toBe(true);
    expect(verified.statsMatch).toBe(true);
    expect(verified.mismatches).toHaveLength(0);

    // Tamper 1 value in stored snapshot
    const tamperedSnapshotReport = structuredClone(loaded!);
    tamperedSnapshotReport.snapshot.hourlySeries[0]!.pm2_5 = 999;
    const tamperedCheck = verifyStoredReport(tamperedSnapshotReport);
    expect(tamperedCheck.verified).toBe(false);
    expect(tamperedCheck.hashMatches).toBe(false);
    expect(tamperedCheck.statsMatch).toBe(false);
    expect(tamperedCheck.mismatches.length).toBeGreaterThanOrEqual(1);

    // Tamper 1 value in derivedStats without changing snapshot
    const tamperedStatsReport = structuredClone(loaded!);
    tamperedStatsReport.derivedStats.summaryMetrics.pm25Mean.value = 1.23;
    const statsTamperCheck = verifyStoredReport(tamperedStatsReport);
    expect(statsTamperCheck.verified).toBe(false);
    expect(statsTamperCheck.hashMatches).toBe(true);
    expect(statsTamperCheck.statsMatch).toBe(false);

    // Immutability & supersedesId versioning
    await expect(repo.save(stored)).rejects.toThrow(/immutable/i);
    const v2 = await persistEvidenceReport(
      { snapshot, derivedStats, supersedesId: stored.id },
      {
        repository: repo,
        nowFn: () => new Date("2026-11-12T02:00:00.000Z"),
        idFn: () => "bt-roundtrip-2",
      }
    );
    expect(v2.version).toBe(2);
    expect(v2.supersedesId).toBe(stored.id);
  });

  it("refuses persistence cleanly when DATABASE_URL is not configured and checks storage helpers", async () => {
    expect(isPersistenceConfigured({})).toBe(false);
    expect(isPersistenceConfigured({ DATABASE_URL: "postgres://example" })).toBe(true);
    expect((await getStoredReportById(SAMPLE_DEMO_REPORT_ID, { env: {} }))?.id).toBe(
      SAMPLE_DEMO_REPORT_ID
    );
    expect(await getStoredReportById("non-existent", { env: {} })).toBeNull();

    const snapshot = makeDeterministicSnapshot(false);
    const derivedStats = computeEvidenceReport(snapshot);
    await expect(
      persistEvidenceReport({ snapshot, derivedStats }, { env: {} })
    ).rejects.toBeInstanceOf(PersistenceUnavailableError);

    const repo = new InMemoryReportRepository();
    expect(await getStoredReportById("missing-id", { repository: repo })).toBeNull();
    await expect(
      persistEvidenceReport({ snapshot, derivedStats, supersedesId: "missing" }, { repository: repo })
    ).rejects.toThrow(RangeError);
  });
});
