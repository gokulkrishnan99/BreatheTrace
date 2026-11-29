/**
 * Single source of truth for the evidence_reports schema. Plain ESM so both the
 * Next.js repository (lib/storage/reports.ts) and scripts/init-db.mjs share it.
 */
export const EVIDENCE_REPORTS_DDL = `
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

/**
 * Creates the table if needed.
 * @param {{ query: (text: string) => Promise<unknown> }} sql A Neon `neon(url)` client.
 */
export async function ensureEvidenceReportsTable(sql) {
  await sql.query(EVIDENCE_REPORTS_DDL);
}
