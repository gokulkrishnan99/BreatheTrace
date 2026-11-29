import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { EvidenceComputedResult, EvidenceSnapshot, StoredEvidenceReport } from "@/lib/evidence/types";
import { computeSnapshotSha256, EVIDENCE_ALGO_VERSION } from "@/lib/integrity/hash";
import { getBundledSampleReport, SAMPLE_DEMO_REPORT_ID } from "./sample-report";

export class PersistenceUnavailableError extends Error {
  constructor(
    message = "Saving new Evidence Packs requires DATABASE_URL (Neon Postgres). Configure DATABASE_URL to persist reports, or inspect the bundled sample report at /v/sample-demo-report."
  ) {
    super(message);
    this.name = "PersistenceUnavailableError";
  }
}

export class ReportConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportConflictError";
  }
}

export interface ReportRepository {
  getById(id: string): Promise<StoredEvidenceReport | null>;
  save(report: StoredEvidenceReport): Promise<StoredEvidenceReport>;
}

/**
 * In-memory immutable repository for unit and integration tests.
 */
export class InMemoryReportRepository implements ReportRepository {
  private readonly records = new Map<string, StoredEvidenceReport>();

  async getById(id: string): Promise<StoredEvidenceReport | null> {
    return this.records.get(id) ?? null;
  }

  async save(report: StoredEvidenceReport): Promise<StoredEvidenceReport> {
    if (this.records.has(report.id)) {
      throw new ReportConflictError(`Report "${report.id}" already exists and is immutable.`);
    }
    const clone = structuredClone(report);
    this.records.set(report.id, clone);
    return structuredClone(clone);
  }
}

interface PostgresRow {
  id: string;
  version: number;
  supersedes_id: string | null;
  created_at: string | Date;
  algo_version: string;
  sha256: string;
  snapshot_json: EvidenceSnapshot;
  derived_stats_json: EvidenceComputedResult;
}

/**
 * Immutable Neon Postgres repository for production Evidence Pack persistence.
 */
export class NeonPostgresReportRepository implements ReportRepository {
  private readonly databaseUrl: string;
  private tableEnsured = false;

  constructor(databaseUrl: string) {
    this.databaseUrl = databaseUrl;
  }

  private async ensureTable(): Promise<void> {
    if (this.tableEnsured) {
      return;
    }
    const sql = neon(this.databaseUrl);
    await sql`
      CREATE TABLE IF NOT EXISTS evidence_reports (
        id TEXT PRIMARY KEY,
        version INTEGER NOT NULL,
        supersedes_id TEXT NULL REFERENCES evidence_reports(id),
        created_at TIMESTAMPTZ NOT NULL,
        algo_version TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        params_json JSONB NOT NULL,
        snapshot_json JSONB NOT NULL,
        derived_stats_json JSONB NOT NULL
      )
    `;
    this.tableEnsured = true;
  }

  async getById(id: string): Promise<StoredEvidenceReport | null> {
    await this.ensureTable();
    const sql = neon(this.databaseUrl);
    const rows = (await sql`
      SELECT id, version, supersedes_id, created_at, algo_version, sha256, snapshot_json, derived_stats_json
      FROM evidence_reports
      WHERE id = ${id}
      LIMIT 1
    `) as PostgresRow[];

    const row = rows[0];
    if (!row) {
      return null;
    }

    return {
      id: row.id,
      version: Number(row.version),
      supersedesId: row.supersedes_id,
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      algoVersion: row.algo_version,
      sha256: row.sha256,
      snapshot: row.snapshot_json,
      derivedStats: row.derived_stats_json,
    };
  }

  async save(report: StoredEvidenceReport): Promise<StoredEvidenceReport> {
    await this.ensureTable();
    const sql = neon(this.databaseUrl);
    const paramsJson = {
      location: report.snapshot.location,
      period: report.snapshot.period,
      purpose: report.snapshot.purpose,
      standardId: report.snapshot.standardId,
    };

    await sql`
      INSERT INTO evidence_reports (
        id, version, supersedes_id, created_at, algo_version, sha256,
        params_json, snapshot_json, derived_stats_json
      )
      VALUES (
        ${report.id},
        ${report.version},
        ${report.supersedesId},
        ${report.createdAt},
        ${report.algoVersion},
        ${report.sha256},
        ${JSON.stringify(paramsJson)}::jsonb,
        ${JSON.stringify(report.snapshot)}::jsonb,
        ${JSON.stringify(report.derivedStats)}::jsonb
      )
    `;

    return report;
  }
}

export function isPersistenceConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const url = env.DATABASE_URL?.trim();
  return Boolean(url && url.length > 0);
}

export interface StorageDeps {
  repository?: ReportRepository;
  env?: Record<string, string | undefined>;
  nowFn?: () => Date;
  idFn?: () => string;
}

function resolveRepository(deps: StorageDeps): ReportRepository | null {
  if (deps.repository) {
    return deps.repository;
  }
  const env = deps.env ?? process.env;
  const dbUrl = env.DATABASE_URL?.trim();
  return dbUrl ? new NeonPostgresReportRepository(dbUrl) : null;
}

/**
 * Retrieves a stored Evidence Pack by ID. Always resolves `sample-demo-report` from
 * the bundled fixture even when `DATABASE_URL` is unset.
 */
export async function getStoredReportById(
  id: string,
  deps: StorageDeps = {}
): Promise<StoredEvidenceReport | null> {
  if (id === SAMPLE_DEMO_REPORT_ID) {
    return getBundledSampleReport();
  }
  const repo = resolveRepository(deps);
  if (!repo) {
    return null;
  }
  return repo.getById(id);
}

/**
 * Persists an immutable Evidence Pack (creating a versioned correction if `supersedesId` is provided).
 * Throws `PersistenceUnavailableError` when `DATABASE_URL` is not configured.
 */
export async function persistEvidenceReport(
  input: {
    snapshot: EvidenceSnapshot;
    derivedStats: EvidenceComputedResult;
    supersedesId?: string | null;
  },
  deps: StorageDeps = {}
): Promise<StoredEvidenceReport> {
  const repo = resolveRepository(deps);
  if (!repo) {
    throw new PersistenceUnavailableError();
  }

  let version = 1;
  let supersedesId: string | null = null;
  if (input.supersedesId) {
    const prior = await repo.getById(input.supersedesId);
    if (!prior) {
      throw new RangeError(`Cannot supersede unknown report "${input.supersedesId}".`);
    }
    version = prior.version + 1;
    supersedesId = prior.id;
  }

  const now = (deps.nowFn ?? (() => new Date()))();
  const id = (deps.idFn ?? (() => `bt-${randomUUID().slice(0, 12)}`))();
  const sha256 = computeSnapshotSha256(input.snapshot, EVIDENCE_ALGO_VERSION);

  const report: StoredEvidenceReport = {
    id,
    version,
    supersedesId,
    createdAt: now.toISOString(),
    algoVersion: EVIDENCE_ALGO_VERSION,
    sha256,
    snapshot: input.snapshot,
    derivedStats: input.derivedStats,
  };

  return repo.save(report);
}
