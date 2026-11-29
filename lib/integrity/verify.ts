import { computeEvidenceReport } from "@/lib/evidence/stats";
import type { EvidenceComputedResult, StoredEvidenceReport } from "@/lib/evidence/types";
import { toCanonicalJson } from "./canonical-json";
import { computeSnapshotSha256 } from "./hash";

export interface IntegrityVerificationResult {
  reportId: string;
  verified: boolean;
  hashMatches: boolean;
  statsMatch: boolean;
  storedSha256: string;
  recomputedSha256: string;
  algoVersion: string;
  mismatches: string[];
  recomputedStats: EvidenceComputedResult;
}

/**
 * Verifies an immutable stored Evidence Pack strictly from its frozen `snapshot`.
 * Never fetches external APIs. Checks both SHA-256 hash parity and byte-canonical
 * equality of all recomputed statistics against stored `derivedStats`.
 */
export function verifyStoredReport(report: StoredEvidenceReport): IntegrityVerificationResult {
  const recomputedSha256 = computeSnapshotSha256(report.snapshot, report.algoVersion);
  const hashMatches = recomputedSha256 === report.sha256;
  const recomputedStats = computeEvidenceReport(report.snapshot);

  const mismatches: string[] = [];
  if (!hashMatches) {
    mismatches.push(
      `SHA-256 mismatch: stored=${report.sha256}, recomputed=${recomputedSha256}.`
    );
  }

  const canonicalStoredStats = toCanonicalJson(report.derivedStats);
  const canonicalRecomputedStats = toCanonicalJson(recomputedStats);
  const statsMatch = canonicalStoredStats === canonicalRecomputedStats;
  if (!statsMatch) {
    mismatches.push("Recomputed derived statistics differ from stored report statistics.");
  }

  return {
    reportId: report.id,
    verified: hashMatches && statsMatch,
    hashMatches,
    statsMatch,
    storedSha256: report.sha256,
    recomputedSha256,
    algoVersion: report.algoVersion,
    mismatches,
    recomputedStats,
  };
}
