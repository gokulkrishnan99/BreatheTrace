/**
 * Rounds a finite number to a fixed decimal precision, normalizing `-0` to `0`.
 */
export function roundFixed(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot round non-finite number: ${value}`);
  }
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Recursively transforms a JSON-compatible value into deterministic canonical form:
 * - Object keys sorted strictly in UTF-16 code-unit order (`a < b ? -1 : a > b ? 1 : 0`)
 * - Object properties with `undefined` values omitted
 * - Non-finite numbers (`NaN`, `Infinity`) rejected
 * - `-0` normalized to `0`
 * - Array order preserved (callers must sort domain arrays deterministically beforehand)
 */
export function canonicalizeValue(value: unknown): unknown {
  if (value === null) {
    return null;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Canonical JSON cannot serialize non-finite number: ${value}`);
    }
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const sortedKeys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const result: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const prop = obj[key];
      if (prop !== undefined) {
        result[key] = canonicalizeValue(prop);
      }
    }
    return result;
  }

  throw new TypeError(`Unsupported type in canonical JSON: ${typeof value}`);
}

/**
 * Serializes any JSON-compatible value into compact, byte-deterministic canonical JSON.
 */
export function toCanonicalJson(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}
