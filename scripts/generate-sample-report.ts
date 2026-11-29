import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { buildSampleDemoReport } from "@/lib/storage/sample-builder";

const report = buildSampleDemoReport();
const outPath = resolve(process.cwd(), "data/demo/sample-report.json");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Generated ${outPath} with SHA-256 ${report.sha256}`);
