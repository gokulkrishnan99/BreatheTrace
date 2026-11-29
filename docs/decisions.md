# BreatheTrace Architectural & Product Decisions

This log records key engineering decisions and assumptions made during Attempt 1 implementation.

## 2026-11-29 — Step 2a Decisions

1. **Attempt 1 Strict Scope**
   - Attempt 1 covers only Section 14 Attempt 1 deliverables plus the user-specified numeric claim verifier and template fallback in Step 2f.
   - Attempt 2/3 features (station IDW fusion, Monitoring Desert Score, Hypothesis Engine, Accountability Loop, Exposure Budget, Clean Windows/Routes, School Flag big-screen mode, Authority Router, Community Sensor ingest, co-signs, multilingual/voice) are explicitly excluded from Attempt 1.

2. **Package Manager & Toolchain**
   - Using `npm` (Node v24 / npm v11 installed locally) with `package-lock.json` committed for reproducible CI builds (`npm ci`).
   - Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), ESLint (`@typescript-eslint/no-explicit-any: "error"`, `no-console: "error"` outside `tests/` and `scripts/`), Prettier, and Vitest with 80%+ coverage thresholds on `lib/`.
   - `package.json` includes `"overrides": { "rollup": "npm:@rollup/wasm-node@^4.69.0" }` so Vitest runs Rollup via WebAssembly rather than unsigned native `.node` addons (ensuring compatibility under Windows Application Control as well as Linux CI).

3. **Hosting & Pure-JS PDF Generation**
   - Target hosting is **Vercel** (Next.js App Router).
   - **PDF decision:** Avoid headless Chromium (`puppeteer`/`playwright-core`/`@sparticuz/chromium`), which is heavy and fragile in serverless bundles. Instead, generate 3-page Evidence Pack PDFs with a pure-JS PDF renderer (`@react-pdf/renderer` or `pdf-lib`) paired with inline SVG charts and the `qrcode` package for the `/v/{id}` verification QR code.

4. **Data-Driven Air Quality Standards**
   - Regulatory and guideline thresholds (`who-2021`, `in-naqi`, `us-aqi`, `eu-aqi`) are never hard-coded in TypeScript.
   - Step 2a establishes the documented Zod schema (`lib/standards/schema.ts`) and empty template JSON files (`data/standards/*.json`) marked `"verificationStatus": "verify before release"`.
   - Before Step 2b, values will be drafted from official primary sources (WHO 2021, CPCB NAQI/NAAQS, US EPA AQI Technical Assistance Document, EEA European AQI) with `source_url`, `version`, and `retrievedAt`, and presented in a verification table for user sign-off.

5. **Demo Mode Data & Sample Report Integrity**
   - Demo Mode defaults to **Bengaluru (Indiranagar)** and includes **Delhi** as a second demo city.
   - Any synthetic or pre-cached demo fixtures are explicitly labelled `"Illustrative demo data, not real measurements"` across UI, PDF, and verification pages and are never presented as live measurements.
   - `/v/sample-demo-report` will not use a hand-written SHA-256 hash; it will be generated through the real `lib/evidence` and `lib/integrity` pipeline with an automated test verifying hash and recomputed statistic parity.

6. **Persistence Strategy (Vercel + Zero-Key Fallback)**
   - When `DATABASE_URL` (Neon Postgres) is configured, newly generated Evidence Packs persist immutably in Postgres.
   - When `DATABASE_URL` is absent (zero-key mode), saving new Evidence Packs is disabled with a clear UI/API explanation, while the bundled `/v/sample-demo-report` remains verifiable end-to-end.

7. **Chat Grounding (3 Tools)**
   - Attempt 1 AI assistant exposes 3 Zod-validated tools: `get_current_air`, `get_forecast`, and `get_history_stats`.
   - Every response passes through a numeric claim verifier (with 1 retry on failure, then deterministic template fallback) and falls back cleanly when no LLM key is configured.

8. **Security Headers & CSP Note**
   - `next.config.ts` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (allowing `geolocation=(self)` for optional user location), HSTS, and a baseline CSP (`'unsafe-inline'` retained only for Next.js inline runtime hydration scripts/styles; tighten with nonces in Attempt 3 hardening if required).
