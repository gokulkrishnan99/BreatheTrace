import { createHash } from "node:crypto";
import { toCanonicalJson } from "./canonical-json";

/**
 * Version identifier included in the canonical snapshot hash input.
 * Any change to evidence statistical formulas must bump this version.
 */
export const EVIDENCE_ALGO_VERSION = "evidence-v1.0.0";

/**
 * Computes the deterministic SHA-256 hex digest of `canonical({ algoVersion, snapshot })`.
 */
export function computeSnapshotSha256(
  snapshot: unknown,
  algoVersion: string = EVIDENCE_ALGO_VERSION
): string {
  const canonical = toCanonicalJson({ algoVersion, snapshot });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Returns the leading 12 hex characters of a SHA-256 digest for compact page footers.
 */
export function shortHash(sha256: string): string {
  return sha256.slice(0, 12);
}
