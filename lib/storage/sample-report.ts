import bundledSampleRaw from "@/data/demo/sample-report.json";
import type { StoredEvidenceReport } from "@/lib/evidence/types";

export { buildSampleDemoReport, SAMPLE_DEMO_REPORT_ID } from "./sample-builder";

/**
 * Returns the bundled sample report JSON from `data/demo/sample-report.json`.
 */
export function getBundledSampleReport(): StoredEvidenceReport {
  return bundledSampleRaw as unknown as StoredEvidenceReport;
}
