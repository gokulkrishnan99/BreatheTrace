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

## 2026-11-29 — Step 2b Decisions

1. **Official Primary Sources & Verification Gate**
   - `chrome_devtools` MCP could not connect because Chrome remote debugging (`DevToolsActivePort`) was not enabled in the user environment; all four standards files were drafted from official primary documentation retrieved via web search (`who.int`, `cpcb.nic.in`, `document.airnow.gov` / `epa.gov`, `airindex.eea.europa.eu`).
   - All four files retain `"verificationStatus": "verify before release"` until the user signs off on the verification table prior to final deployment.

2. **Standard Reference Gas Conversion Conditions**
   - `lib/standards/units.ts` converts gaseous pollutants (`CO`, `NO2`, `O3`, `SO2`) between mass (`ug/m3`, `mg/m3`) and volume (`ppb`, `ppm`) concentrations at standard ambient temperature and pressure (`25 °C / 298.15 K`, `1 atm`, molar volume `24.45 L/mol`).
   - Particulate pollutants (`pm2_5`, `pm10`) throw an explicit error if volume-unit conversion is requested.

3. **Open-Ended Top Bands & Scale Edge Cases**
   - India CPCB NAQI Severe bands (`>250`, `>430`, `>400`, `>748`, `>1600`, `>34`) are open-ended in the official table and are stored as `cHigh: null`. `lib/standards/aqi.ts` extrapolates linearly using the preceding band's slope and clamps within `[401, 500]`.
   - Discrete decimal rounding gaps between adjacent breakpoints (e.g., US EPA PM2.5 `9.0` to `9.1`) map deterministically to the nearest boundary (`iHigh` or `nextBand.iLow`).
   - Static JSON imports in `lib/standards/loader.ts` ensure Next.js/Vercel serverless functions bundle `data/standards/*.json` reliably without runtime filesystem path issues, while still validating every payload with Zod on startup.

## 2026-11-29 — Step 2c Decisions

1. **Open-Meteo Air Quality & Geocoding (No Keys Required)**
   - Attempt 1 uses Open-Meteo Air Quality (`air-quality-api.open-meteo.com`) for current, 48-hour forecast, and up to 90-day hourly history in UTC (`pm2_5`, `pm10`, `nitrogen_dioxide`, `ozone`, `sulphur_dioxide`, `carbon_monoxide`), and Open-Meteo Geocoding (`geocoding-api.open-meteo.com`) for place search.
   - Coordinates are rounded to 2 decimal places (~1.1 km grid cell) before caching or querying.

2. **Quality Control & Attempt 1 Confidence Cap**
   - `lib/sources/qc.ts` rejects negative concentrations and flags >6 consecutive identical non-zero values as stuck.
   - Because Open-Meteo reports CO in `µg/m³` (where typical urban concentrations are ~500–3000 µg/m³), the spike threshold is `> 1000 µg/m³` for PM2.5, PM10, NO2, O3, and SO2, and `> 50000 µg/m³` (50 mg/m³) for CO.
   - Without Attempt 2 ground-station residual calibration, fresh complete Open-Meteo model estimates are capped at `Medium` confidence; stale (>3 h), incomplete (<70%), QC-flagged, or demo datasets are marked `Low`.

3. **Analytical 48h Forecast Uncertainty Envelope**
   - Because Open-Meteo Air Quality provides deterministic CAMS/ECMWF hourly values without ensemble quantiles, Attempt 1 attaches an explicit analytical uncertainty band widening linearly from ±15% at hour 0 to ±35% at hour 48 (minimum ±2 µg/m³ for PM2.5).

4. **Failure Matrix & Strict Historical Integrity**
   - Resilient fetch wrapper uses a 6.5 s timeout, exponential backoff (up to 2 retries on 429/5xx/network/timeout), and a per-upstream circuit breaker (`3` consecutive failures, `30 s` cooldown).
   - For current air and 48h forecast, failure falls back from `live -> stale cache (labelled stale) -> labelled demo fallback ("Illustrative demo data, not real measurements")`.
   - For live historical queries (`/api/history-stats`), if both Open-Meteo and cached snapshots fail, the API returns HTTP `503` instead of silently substituting synthetic data.

## 2026-11-29 — Step 2d Decisions

1. **Colour-Blind-Safe & Non-Colour-Only Accessibility**
   - Status badges and confidence chips always pair semantic icons and explicit text labels (`Good`..`Severe`, `Confidence: Medium/Low`) so status is never conveyed by colour alone.
   - The 48-hour forecast chart (`components/air/ForecastChart.tsx`) uses Okabe-Ito colour-blind-safe strokes (`#0072B2`, `#56B4E9`, `#D55E00`) with an accessible "Show data table" toggle exposing every hourly point, uncertainty range, source, freshness, and confidence.
   - Reduced motion (`prefers-reduced-motion: reduce`) disables animations and transitions globally in `app/globals.css`.

2. **Local-Only Health Profile Privacy**
   - `lib/health-profile.ts` and `HealthProfileDrawer` persist user age band, respiratory/cardiovascular sensitivity, and activity level exclusively in `localStorage` (`breathetrace.health_profile.v1`), never transmitting it to API routes.
   - Personal guidance follows strict safety rules: calm non-alarmist tone, non-medical disclaimer, fitted N95/FFP2 respirator guidance for elevated PM2.5, and explicit caution against false reassurance whenever `confidence === "Low"`.

## 2026-11-29 — Step 2e Decisions

1. **Canonical JSON & Determinism (`lib/integrity/`)**
   - `canonicalizeValue()` sorts object keys in UTF-16 code-unit order, omits `undefined` keys, rejects `NaN`/`Infinity`, and normalizes `-0` to `0`.
   - All numeric snapshot hourly inputs and derived summary statistics are rounded deterministically via `roundFixed()` (`2` decimals for concentrations/means/percentiles, `1` decimal for completeness & exceedance percentages, `0` decimals for integer hour/day counts) before hashing and comparison.
   - Timestamps are stored as UTC ISO strings (`YYYY-MM-DDTHH:mm:ss.sssZ`), while diurnal (0–23h), weekday/weekend, and worst-5-day groupings are computed deterministically in `snapshot.period.timezone` (default `Asia/Kolkata`) via `Intl.DateTimeFormat`.
   - Snapshot hash = `SHA-256(toCanonicalJson({ algoVersion: "evidence-v1.0.0", snapshot }))`. Verification recomputes strictly from the stored snapshot and never fetches live upstream data.

2. **70% Completeness Gate & Model-Estimate Transparency**
   - `computeEvidenceReport` requires both PM2.5 completeness and overall 6-pollutant completeness to be at least `70.0%` (`69.0%` refuses; `70.0%` passes). Below 70%, claims, neutral letter, and PDF download (HTTP 422) are refused with clear guidance on collecting sufficient coverage.
   - Daily 24h exceedance days count calendar days (in the report's stated timezone) with at least 16 valid hourly observations whose daily mean exceeds the threshold.
   - Every statistic returns `{ value, unit, n, completeness, sources, confidence }` and explicitly states that Attempt 1 uses Open-Meteo/CAMS model estimates (`Medium` confidence when ≥70% complete, `Low` for demo/insufficient datasets), not ground-station measurements.

3. **Pure-JS 3-Page PDF (`pdf-lib` + `qrcode`)**
   - Chosen over headless Chromium to ensure zero-binary, reliable execution on Vercel serverless functions.
   - Outputs 3 A4 pages with Report ID + short SHA-256 hash on every page, QR code pointing to `/v/{id}`, vector diurnal chart on Page 2, worst 5 days + provenance + neutral letter on Page 3, and a diagonal `"ILLUSTRATIVE DEMO DATA"` watermark on every page of demo/sample reports.

4. **Immutable Postgres Persistence & Generated Sample Report**
   - When `DATABASE_URL` (Neon Postgres) is configured, reports are stored immutably in `evidence_reports` and revisions link to prior reports via `supersedes_id` with incremented `version`.
   - Without `DATABASE_URL`, saving new reports is disabled (`503 PERSISTENCE_NOT_CONFIGURED`) with a clear UI notice, while `data/demo/sample-report.json` (generated via `scripts/generate-sample-report.ts` using `lib/evidence` + `lib/integrity`) remains fully verifiable at `/v/sample-demo-report`.

## 2026-11-29 — Step 2f Decisions

1. **3-Tool Grounded Assistant & Zero-SDK REST Adapters**
   - Attempt 1 exposes strictly 3 Zod-validated tools (`get_current_air`, `get_forecast`, `get_history_stats`), defaulting history queries to the last 14 completed UTC days.
   - `lib/agent/provider.ts` calls Gemini or Anthropic REST endpoints directly with 8 s timeouts and runtime env keys (`LLM_PROVIDER`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`), avoiding extra provider SDK dependencies and falling back automatically to deterministic templates in zero-key mode.

2. **Post-Generation Numeric Claim Verifier & 1-Retry Fallback**
   - `verifyNumericClaims` strips allowlisted structural/chemical/standard tokens (`PM2.5`, `PM10`, `NO2`, `O3`, `SO2`, `CO`, `N95`, `FFP2`, `WHO 2021`, `NAAQS 2009`, `0-500`, `1-6`, `70%`, ISO dates, `HH:MM`, `24-hour`/`48-hour`/`14-day`, `112`/`911`/`108`, ordered list prefixes) and checks every remaining numeric token against executed tool outputs within tolerance `max(0.15, 1.5%)`.
   - On verification or neutrality failure, the orchestrator regenerates once with explicit violation feedback; if attempt 2 fails or the LLM errors, it returns `buildDeterministicTemplateResponse`.

3. **Rate Limiting & Safety**
   - `POST /api/chat` enforces 20 requests/hour per hashed client IP (`ChatRateLimiter`, using Upstash Redis REST when configured and bounded in-memory storage otherwise).
   - User prompts are screened for emergency symptoms, medical dosing requests, prompt-injection strings, and accusatory/defamatory bait, injecting deterministic non-overridable safety prefixes.

## 2026-11-29 — Post-Attempt 1 Upgrade Step 1 Decisions

1. **Zero-Trust Browser Web Crypto Verification (`lib/integrity/web-crypto.ts`)**
   - `lib/integrity/web-crypto.ts` shares `toCanonicalJson` (`lib/integrity/canonical-json.ts`) with zero Node built-ins so client components on `/v/{id}` compute SHA-256 directly via `crypto.subtle.digest("SHA-256", ...)` over `canonical({ algoVersion, snapshot })`.
   - The **"Download Frozen Snapshot"** button exports the exact UTF-8 canonical `{ algoVersion, snapshot }` JSON bytes (`breathetrace-snapshot-{id}.json`), enabling independent offline verification via `sha256sum` with byte-for-byte parity against the server digest.

## 2026-11-29 — Post-Attempt 1 Upgrade Step 2 Decisions

1. **Focus Window Slicing (`lib/evidence/focus-window.ts`)**
   - Supports presets `school_hours` (`08:00–15:00` weekdays), `morning_commute` (`07:00–10:00` all days), `custom` (validated integer `0 <= startHour < endHour <= 24`, day filter `all | weekdays | weekends`), and `all_hours` (no slice).
   - Uses half-open `[startHour, endHour)` hour buckets evaluated deterministically in `snapshot.period.timezone` (e.g., `08:00–15:00` covers local hours `08` through `14` inclusive).
   - Enforces an independent **70% per-slice completeness gate** across the exact expected slice hours in `[startDate..endDate]` for the stored timezone, refusing slice claims if slice completeness is `< 70%` even when 24-hour overall completeness passes.
   - When `all_hours` is selected (or omitted), `focusWindow` and `focusWindowSummary` are omitted from canonical payloads so existing Attempt 1 snapshot hashes (`sample-demo-report`) remain unchanged.

## 2026-11-29 — Deployment Preparation Decisions

1. **`scripts/smoke-live.mjs` (`npm run smoke:live -- <url>`)**: runs every live Gate 4 check (static pages, health, sample verify/OG PNG/3-page PDF, a fresh `POST /api/report` with its page, verify and PDF, one chat message reporting LLM vs template mode), prints a pass/fail table, and exits non-zero on any failure. It never reads or prints secrets.
2. **`scripts/init-db.mjs` (`npm run db:init`)**: reads `DATABASE_URL` from the environment, creates `evidence_reports`, and confirms it via `to_regclass`. The DDL now lives once in `lib/storage/evidence-reports-ddl.mjs` and is imported by both `NeonPostgresReportRepository.ensureTable` and the script (behaviour of the table is unchanged). The connection string is never printed.
3. **Readiness audit (no code change needed)**: no production code reads/writes the filesystem (only the dev-only `scripts/generate-sample-report.ts` does; the sample report and standards are static JSON imports); all external calls (Open-Meteo, Gemini, Anthropic) are server-side so the CSP `connect-src 'self'` is correct; `NEXT_PUBLIC_APP_URL` falls back to the request origin in the PDF route; `/api/health` exposes only `configured`/`not_configured` states.

## 2026-11-29 — Post-Attempt 1 Upgrade Step 3 Decisions

1. **Neutral WhatsApp Brief Formatter (`lib/evidence/share-brief.ts`)**
   - Implemented as a zero-Node, browser-safe module (`buildWhatsAppBrief`) so `/v/{id}` generates copyable summaries strictly from the verified frozen snapshot without network calls or `node:crypto` imports.
   - Runs `assertNeutralText` on every generated brief, prefixes `*[Illustrative demo data, not real measurements]*` on demo snapshots, includes Focus Window statistics when available, and withholds exposure/exceedance claims whenever PM2.5 completeness is `< 70%`.
   - Includes a fallback preview panel in `VerifyReportClient` if `navigator.clipboard.writeText` is unavailable or blocked.

2. **Dynamic OpenGraph Card (`lib/pdf/og-card-model.ts`, `app/v/[id]/opengraph-image.tsx`, `app/v/[id]/page.tsx`)**
   - Extracted pure view-model construction into `buildOgCardModel` for deterministic unit testing separate from `next/og` `ImageResponse` Satori rendering.
   - `app/v/[id]/opengraph-image.tsx` runs on `runtime = "nodejs"` with `force-dynamic`, reading strictly from `getStoredReportById` and `verifyStoredReport` (zero live API fetches), using system fonts so PNG generation works completely offline.
   - `app/v/[id]/page.tsx` exports `generateMetadata` populated from the stored report's OpenGraph model so social/messaging link previews show verification state, period, demo disclosures, or completeness refusals.






