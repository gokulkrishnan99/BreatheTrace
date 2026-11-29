import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { computeSnapshotSha256 } from "@/lib/integrity/hash";
import {
  buildFrozenSnapshotDownload,
  computeSnapshotSha256WebCrypto,
  verifySnapshotInBrowser,
} from "@/lib/integrity/web-crypto";
import { getBundledSampleReport } from "@/lib/storage";

describe("lib/integrity/web-crypto browser SHA-256 parity", () => {
  it("produces the exact same SHA-256 hash as server computeSnapshotSha256 on sample-demo-report", async () => {
    const sample = getBundledSampleReport();
    const serverHash = computeSnapshotSha256(sample.snapshot, sample.algoVersion);
    const browserHash = await computeSnapshotSha256WebCrypto(sample.snapshot, sample.algoVersion);

    expect(browserHash).toBe(serverHash);
    expect(browserHash).toBe(sample.sha256);

    const verification = await verifySnapshotInBrowser({
      snapshot: sample.snapshot,
      algoVersion: sample.algoVersion,
      expectedSha256: sample.sha256,
    });
    expect(verification.matchesStored).toBe(true);
    expect(verification.browserSha256).toBe(sample.sha256);
    expect(verification.canonicalByteLength).toBeGreaterThan(1000);
  });

  it("matches server hash even when snapshot object keys are in different insertion order", async () => {
    const sample = getBundledSampleReport();
    const reorderedSnapshot = {
      hourlySeries: sample.snapshot.hourlySeries,
      purpose: sample.snapshot.purpose,
      period: {
        timezone: sample.snapshot.period.timezone,
        endDate: sample.snapshot.period.endDate,
        startDate: sample.snapshot.period.startDate,
      },
      location: {
        label: sample.snapshot.location.label,
        cellId: sample.snapshot.location.cellId,
        lon: sample.snapshot.location.lon,
        lat: sample.snapshot.location.lat,
      },
      thresholdsUsed: sample.snapshot.thresholdsUsed,
      standardsUsed: sample.snapshot.standardsUsed,
      sourceLabels: sample.snapshot.sourceLabels,
      optionalContextNote: sample.snapshot.optionalContextNote,
      standardId: sample.snapshot.standardId,
      demoNotice: sample.snapshot.demoNotice,
      isDemo: sample.snapshot.isDemo,
      capturedAt: sample.snapshot.capturedAt,
      snapshotVersion: sample.snapshot.snapshotVersion,
    };

    const serverHash = computeSnapshotSha256(reorderedSnapshot, sample.algoVersion);
    const browserHash = await computeSnapshotSha256WebCrypto(
      reorderedSnapshot,
      sample.algoVersion
    );

    expect(browserHash).toBe(serverHash);
    expect(browserHash).toBe(sample.sha256);
  });

  it("detects snapshot tampering in the browser while still matching server hash of tampered snapshot", async () => {
    const sample = getBundledSampleReport();
    const tampered = structuredClone(sample.snapshot);
    tampered.hourlySeries[0]!.pm2_5 = 999.5;

    const browserCheck = await verifySnapshotInBrowser({
      snapshot: tampered,
      algoVersion: sample.algoVersion,
      expectedSha256: sample.sha256,
    });
    const serverTamperedHash = computeSnapshotSha256(tampered, sample.algoVersion);

    expect(browserCheck.matchesStored).toBe(false);
    expect(browserCheck.browserSha256).toBe(serverTamperedHash);
  });

  it("exports frozen snapshot download whose exact UTF-8 bytes hash to report.sha256", () => {
    const sample = getBundledSampleReport();
    const download = buildFrozenSnapshotDownload({
      id: sample.id,
      algoVersion: sample.algoVersion,
      snapshot: sample.snapshot,
    });

    expect(download.filename).toBe("breathetrace-snapshot-sample-demo-report.json");
    const fileSha = createHash("sha256").update(download.content, "utf8").digest("hex");
    expect(fileSha).toBe(sample.sha256);
    expect(download.byteLength).toBe(Buffer.byteLength(download.content, "utf8"));
  });

  it("throws an explicit error if Web Crypto subtle is unavailable", async () => {
    await expect(
      computeSnapshotSha256WebCrypto({ a: 1 }, "evidence-v1.0.0", undefined as unknown as SubtleCrypto)
    ).resolves.toHaveLength(64);

    const fakeNoSubtle = null as unknown as SubtleCrypto;
    const originalCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true });
    try {
      await expect(
        computeSnapshotSha256WebCrypto({ a: 1 }, "evidence-v1.0.0", fakeNoSubtle)
      ).rejects.toThrow(/Web Crypto/i);
    } finally {
      Object.defineProperty(globalThis, "crypto", { value: originalCrypto, configurable: true });
    }
  });
});
