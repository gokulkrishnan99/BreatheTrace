import { beforeEach, describe, expect, it, vi } from "vitest";

const queryMock = vi.fn<(text: string) => Promise<unknown[]>>(async () => []);
const taggedMock = vi.fn<(strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>>(
  async () => []
);

vi.mock("@neondatabase/serverless", () => ({
  neon: () => Object.assign(taggedMock, { query: queryMock }),
}));

import { getBundledSampleReport } from "@/lib/storage/sample-report";
import {
  getStoredReportById,
  NeonPostgresReportRepository,
  persistEvidenceReport,
} from "@/lib/storage/reports";

describe("NeonPostgresReportRepository (mocked Neon client)", () => {
  beforeEach(() => {
    queryMock.mockClear();
    taggedMock.mockReset();
    taggedMock.mockResolvedValue([]);
  });

  it("creates the table once, then returns null for unknown ids", async () => {
    const repo = new NeonPostgresReportRepository("postgres://example");
    expect(await repo.getById("missing")).toBeNull();
    expect(await repo.getById("missing-2")).toBeNull();
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(String(queryMock.mock.calls[0]?.[0])).toContain("CREATE TABLE IF NOT EXISTS evidence_reports");
  });

  it("maps a stored row back into a StoredEvidenceReport", async () => {
    const sample = getBundledSampleReport();
    taggedMock.mockResolvedValueOnce([
      {
        id: sample.id,
        version: "1",
        supersedes_id: null,
        created_at: new Date(sample.createdAt),
        algo_version: sample.algoVersion,
        sha256: sample.sha256,
        snapshot_json: sample.snapshot,
        derived_stats_json: sample.derivedStats,
      },
    ]);
    const repo = new NeonPostgresReportRepository("postgres://example");
    const found = await repo.getById(sample.id);
    expect(found?.id).toBe(sample.id);
    expect(found?.version).toBe(1);
    expect(found?.createdAt).toBe(new Date(sample.createdAt).toISOString());

    taggedMock.mockResolvedValueOnce([
      {
        id: "x",
        version: 2,
        supersedes_id: sample.id,
        created_at: "2026-01-01T00:00:00.000Z",
        algo_version: sample.algoVersion,
        sha256: sample.sha256,
        snapshot_json: sample.snapshot,
        derived_stats_json: sample.derivedStats,
      },
    ]);
    const second = await repo.getById("x");
    expect(second?.supersedesId).toBe(sample.id);
    expect(second?.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("saves reports through persistEvidenceReport and resolves via getStoredReportById", async () => {
    const sample = getBundledSampleReport();
    const env = { DATABASE_URL: "postgres://example" };
    const saved = await persistEvidenceReport(
      { snapshot: sample.snapshot, derivedStats: sample.derivedStats },
      { env, idFn: () => "bt-test-1" }
    );
    expect(saved.id).toBe("bt-test-1");
    expect(saved.version).toBe(1);
    expect(taggedMock).toHaveBeenCalled();

    expect(await getStoredReportById("nope", { env })).toBeNull();
    expect((await getStoredReportById("sample-demo-report", { env }))?.id).toBe("sample-demo-report");
  });
});
