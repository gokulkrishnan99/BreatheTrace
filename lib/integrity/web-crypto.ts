import { toCanonicalJson } from "./canonical-json";

export interface BrowserVerificationResult {
  browserSha256: string;
  matchesStored: boolean;
  canonicalByteLength: number;
  verifiedAt: string;
}

export interface FrozenSnapshotDownload {
  filename: string;
  content: string;
  byteLength: number;
}

/**
 * Produces the exact UTF-8 canonical JSON string hashed on the server:
 * `canonical({ algoVersion, snapshot })`. Zero Node dependencies.
 */
export function serializeCanonicalSnapshotPayload(
  snapshot: unknown,
  algoVersion: string
): string {
  return toCanonicalJson({ algoVersion, snapshot });
}

/**
 * Computes the SHA-256 hex digest using the browser Web Crypto API (`crypto.subtle`)
 * over the exact same canonical JSON payload hashed on the server.
 */
export async function computeSnapshotSha256WebCrypto(
  snapshot: unknown,
  algoVersion: string,
  subtle?: SubtleCrypto
): Promise<string> {
  const cryptoSubtle = subtle ?? globalThis.crypto?.subtle;
  if (!cryptoSubtle) {
    throw new Error("Web Crypto API (crypto.subtle) is unavailable in this environment.");
  }

  const canonical = serializeCanonicalSnapshotPayload(snapshot, algoVersion);
  const bytes = new TextEncoder().encode(canonical);
  const digestBuffer = await cryptoSubtle.digest("SHA-256", bytes);
  const digestArray = new Uint8Array(digestBuffer);

  return Array.from(digestArray, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verifies a report's SHA-256 digest directly in the browser without trusting the server response.
 */
export async function verifySnapshotInBrowser(
  input: {
    snapshot: unknown;
    algoVersion: string;
    expectedSha256: string;
  },
  subtle?: SubtleCrypto
): Promise<BrowserVerificationResult> {
  const canonical = serializeCanonicalSnapshotPayload(input.snapshot, input.algoVersion);
  const canonicalByteLength = new TextEncoder().encode(canonical).byteLength;
  const browserSha256 = await computeSnapshotSha256WebCrypto(
    input.snapshot,
    input.algoVersion,
    subtle
  );

  return {
    browserSha256,
    matchesStored: browserSha256 === input.expectedSha256,
    canonicalByteLength,
    verifiedAt: new Date().toISOString(),
  };
}

/**
 * Builds the downloadable canonical JSON snapshot file whose exact UTF-8 bytes
 * hash to `report.sha256` with standard CLI tools (`sha256sum` / `shasum -a 256`).
 */
export function buildFrozenSnapshotDownload(report: {
  id: string;
  algoVersion: string;
  snapshot: unknown;
}): FrozenSnapshotDownload {
  const content = serializeCanonicalSnapshotPayload(report.snapshot, report.algoVersion);
  const byteLength = new TextEncoder().encode(content).byteLength;
  return {
    filename: `breathetrace-snapshot-${report.id}.json`,
    content,
    byteLength,
  };
}
