/* eslint-disable no-console -- CLI script */
// Usage: DATABASE_URL=... npm run db:init   (never prints the connection string)
import { neon } from "@neondatabase/serverless";
import { ensureEvidenceReportsTable } from "../lib/storage/evidence-reports-ddl.mjs";

const url = process.env.DATABASE_URL?.trim();
if (!url) {
  console.error("DATABASE_URL is not set in the environment. Nothing to do.");
  process.exit(1);
}

try {
  const sql = neon(url);
  await ensureEvidenceReportsTable(sql);
  const rows = await sql.query(
    "SELECT to_regclass('public.evidence_reports') AS t, (SELECT count(*) FROM evidence_reports) AS n"
  );
  if (!rows[0]?.t) {
    console.error("FAIL: evidence_reports table not found after creation.");
    process.exit(1);
  }
  console.log(`OK: evidence_reports exists (${rows[0].n} rows).`);
} catch (error) {
  // Report only the error class/message; Neon messages do not include the URL.
  console.error(`FAIL: ${error instanceof Error ? error.message.replaceAll(url, "[redacted]") : "unknown error"}`);
  process.exit(1);
}
