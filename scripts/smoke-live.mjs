/* eslint-disable no-console -- CLI script */
// Usage: npm run smoke:live -- https://your-app.vercel.app
import { PDFDocument } from "pdf-lib";

const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("Usage: npm run smoke:live -- <base URL, e.g. https://breathetrace.vercel.app>");
  process.exit(2);
}

const results = [];
const SAMPLE = "sample-demo-report";

async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail ?? "" });
  } catch (error) {
    results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function get(path, init) {
  return fetch(`${base}${path}`, { redirect: "manual", ...init });
}

async function page(path) {
  const res = await get(path);
  expect(res.status === 200, `HTTP ${res.status}`);
  const finalUrl = res.url;
  expect(!/vercel\.com\/login|\/sso-api|_vercel\/sso/.test(finalUrl), "login wall detected");
  const text = await res.text();
  expect(!/Vercel Authentication|Log in to Vercel/i.test(text), "Vercel login wall detected");
  return "200";
}

const pad = (s, n) => String(s).padEnd(n);
let createdId = null;

await check("GET /", () => page("/"));
await check("GET /demo", () => page("/demo"));
await check("GET /method", () => page("/method"));

await check("GET /api/health", async () => {
  const res = await get("/api/health");
  expect(res.status === 200, `HTTP ${res.status}`);
  const j = await res.json();
  const u = j.upstreams ?? {};
  return `200 mode=${j.mode} db=${u.database} llm=${u.llm} cache=${u.cache}`;
});

await check(`GET /v/${SAMPLE}`, () => page(`/v/${SAMPLE}`));

await check("sample verify (hashMatches, statsMatch)", async () => {
  const res = await get(`/api/report/${SAMPLE}/verify`);
  expect(res.status === 200, `HTTP ${res.status}`);
  const j = await res.json();
  expect(j.hashMatches === true, `hashMatches=${j.hashMatches}`);
  expect(j.statsMatch === true, `statsMatch=${j.statsMatch}`);
  return "200 hashMatches=true statsMatch=true";
});

await check("sample opengraph-image is PNG", async () => {
  const res = await get(`/v/${SAMPLE}/opengraph-image`);
  expect(res.status === 200, `HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(png, `not a PNG (content-type ${res.headers.get("content-type")})`);
  return `200 PNG ${buf.length} bytes`;
});

async function pdfPages(path) {
  const res = await get(path);
  expect(res.status === 200, `HTTP ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  expect(Buffer.from(buf.subarray(0, 5)).toString() === "%PDF-", "not a PDF");
  const doc = await PDFDocument.load(buf);
  return doc.getPageCount();
}

await check("sample PDF is 3 pages", async () => {
  const n = await pdfPages(`/api/report/${SAMPLE}/pdf`);
  expect(n === 3, `${n} pages`);
  return "200 3 pages";
});

await check("POST /api/report creates new report", async () => {
  const end = new Date(Date.now() - 6 * 86400000);
  const start = new Date(end.getTime() - 13 * 86400000);
  const iso = (d) => d.toISOString().slice(0, 10);
  const res = await get("/api/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      lat: 12.9716,
      lon: 77.5946,
      label: "Smoke test, Bengaluru",
      startDate: iso(start),
      endDate: iso(end),
      timezone: "Asia/Kolkata",
      purpose: "neighbourhood",
      standardId: "in-naqi",
      mode: "live",
    }),
  });
  const j = await res.json().catch(() => ({}));
  expect(res.status === 201, `HTTP ${res.status} ${j.code ?? ""} ${String(j.error ?? "").slice(0, 120)}`);
  createdId = j.reportId;
  expect(createdId, "no reportId returned");
  return `201 ${createdId}`;
});

if (createdId) {
  await check("GET /v/{new id}", () => page(`/v/${createdId}`));
  await check("new report verify", async () => {
    const res = await get(`/api/report/${createdId}/verify`);
    expect(res.status === 200, `HTTP ${res.status}`);
    const j = await res.json();
    expect(j.hashMatches === true && j.statsMatch === true, `hashMatches=${j.hashMatches} statsMatch=${j.statsMatch}`);
    return "200 hashMatches=true statsMatch=true";
  });
  await check("new report PDF is valid", async () => {
    const n = await pdfPages(`/api/report/${createdId}/pdf`);
    expect(n >= 1, "0 pages");
    return `200 ${n} pages`;
  });
} else {
  for (const n of ["GET /v/{new id}", "new report verify", "new report PDF is valid"]) {
    results.push({ name: n, ok: false, detail: "skipped: report creation failed" });
  }
}

await check("POST /api/chat", async () => {
  const res = await get("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: "What is the air quality right now?",
      lat: 12.9716,
      lon: 77.5946,
      label: "Bengaluru",
    }),
  });
  expect(res.status === 200, `HTTP ${res.status}`);
  const j = await res.json();
  expect(typeof j.answer_markdown === "string" && j.answer_markdown.length > 0, "empty answer");
  const mode = j.mode === "llm" ? "LLM mode" : "template mode";
  return `200 ${mode} (${j.mode}), tools=${(j.toolsUsed ?? []).join(",") || "none"}`;
});

console.log(`\nSmoke test: ${base}\n`);
console.log(`${pad("Result", 7)}${pad("Check", 42)}Detail`);
console.log("-".repeat(100));
for (const r of results) {
  console.log(`${pad(r.ok ? "PASS" : "FAIL", 7)}${pad(r.name, 42)}${r.detail}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
