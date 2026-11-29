export const EVIDENCE_REPORTS_DDL: string;
export function ensureEvidenceReportsTable(sql: {
  query: (text: string) => Promise<unknown>;
}): Promise<void>;
