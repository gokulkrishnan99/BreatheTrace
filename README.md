# BreatheTrace — Civic Air Evidence Engine

[![CI](https://github.com/gokulkrishnan99/BreatheTrace/actions/workflows/ci.yml/badge.svg)](https://github.com/gokulkrishnan99/BreatheTrace/actions/workflows/ci.yml)

**BreatheTrace** is a public, zero-login web app that turns open air-quality data into **cryptographically verifiable, neutral, authority-ready evidence** for schools, residents' associations (RWAs), NGOs, journalists, and individuals.

> Priorities: **correctness > verifiability > reliability > clarity > polish > feature count**

Every concentration, index, chart point, and report statistic displays its **source**, **freshness**, and **confidence**. No LLM or heuristic ever fabricates or computes numbers.

---

## Attempt 1 Capabilities

- **Public Live Air & 48h Forecast (`/`)**: Location search, browser geolocation (with denial fallback), manual `lat, lon` entry, regional standard switcher (`India NAQI`, `US EPA AQI`, `EU EAQI`), 6-pollutant breakdown (`PM2.5`, `PM10`, `NO2`, `O3`, `SO2`, `CO`), and a 48-hour forecast chart with uncertainty envelope and accessible data-table toggle.
- **Zero-Key Demo Mode (`/demo`)**: Works with **zero API keys and zero external network calls** using deterministic pre-cached fixtures for **Bengaluru (Indiranagar)** and **Delhi (RK Puram)**, visibly labelled *"Illustrative demo data, not real measurements"*.
- **Civic Evidence Pack Wizard (`/report/new`)**: 4-step wizard (`Where -> Who -> Period up to 90 days -> Review`) computing exceedance tables vs WHO 2021 and local national standards, diurnal/weekday profiles in the report timezone (default `Asia/Kolkata`), worst 5 days, limitations, and a neutral hedged letter. Enforces a **70% minimum completeness gate**.
- **Cryptographic Verification & Pure-JS 3-Page PDF (`/v/{id}`)**: Freezes the exact snapshot as canonical JSON (`SHA-256`), supports one-click recomputation strictly from the stored snapshot (`/v/sample-demo-report` bundled out-of-the-box), and renders a 3-page PDF (`pdf-lib` + `qrcode`) with no headless Chromium dependency.
- **Grounded 3-Tool Assistant (`/api/chat`)**: Uses `get_current_air`, `get_forecast`, and `get_history_stats` with a post-generation **numeric claim verifier** (1 regeneration retry on failure, then deterministic template fallback), injection/neutrality/medical safety guards, and 20 req/hr/IP rate limiting.
- **Local-Only Health Profile & Method Page (`/method`)**: Stores personal sensitivity purely in browser `localStorage` and documents all standards, formulas, QC rules, and limitations.

---

## Architecture (Attempt 1)

```mermaid
flowchart LR
  User["Browser (No Login, Local Health Profile)"] --> UI["Next.js App Router UI (/ , /demo , /report/new , /v/id , /method)"]
  UI --> AirAPI["/api/air, /api/forecast, /api/history-stats, /api/geocode"]
  UI --> ReportAPI["/api/report, /api/report/id/verify, /api/report/id/pdf"]
  UI --> ChatAPI["/api/chat (SSE Streaming + 20/hr IP Rate Limit)"]

  AirAPI --> Cache["~1km Grid Cache (Upstash Redis or Memory LRU)"]
  AirAPI --> Resilience["Timeout 6.5s + Backoff + Circuit Breaker + QC"]
  Resilience --> OpenMeteo["Open-Meteo Air Quality & Geocoding APIs"]
  Resilience --> DemoFixtures["Zero-Key Demo Fixtures (Bengaluru / Delhi)"]

  AirAPI --> Standards["lib/standards (data/standards/*.json)"]
  ReportAPI --> Evidence["lib/evidence (Stats, 70% Gate, Neutral Letter)"]
  Evidence --> Integrity["lib/integrity (Canonical JSON + SHA-256)"]
  ReportAPI --> Pdf["lib/pdf (pdf-lib 3-Page PDF + QR)"]
  ReportAPI --> Storage["lib/storage (Neon Postgres + Bundled Sample Report)"]

  ChatAPI --> Tools["3 Core Tools: get_current_air, get_forecast, get_history_stats"]
  ChatAPI --> LLM["Gemini / Anthropic REST Adapter"]
  LLM --> Verifier["Numeric Claim Verifier (1 Retry -> Template Fallback)"]
```

---

## How Evidence Integrity Works (`/v/{id}`)

1. **Freeze Snapshot**: Inputs (rounded ~1.1 km location, UTC ISO hourly concentrations rounded to fixed precision, timezone, purpose, frozen standards versions/thresholds, and source labels) are captured in an immutable `EvidenceSnapshot`.
2. **Canonical JSON + SHA-256**: Keys are sorted in UTF-16 code-unit order with `undefined` stripped and `-0` normalized (`lib/integrity/canonical-json.ts`), then hashed via `SHA-256(canonical({ algoVersion, snapshot }))`.
3. **Zero-Network Recomputation**: `/v/{id}` and `GET /api/report/{id}/verify` re-hash the stored snapshot and re-run `computeEvidenceReport(snapshot)` strictly from the stored record—never refetching external APIs—flagging any hash or statistical mismatch immediately.
4. **Immutability**: When `DATABASE_URL` (Neon Postgres) is configured, reports are immutable rows (`evidence_reports`); corrections create a new version linked via `supersedes_id`. Without `DATABASE_URL`, saving new reports is disabled while dry-run previews and `/v/sample-demo-report` continue working.

---

## How the Grounded Assistant Works

1. **Tool Selection & Execution**: Each question runs relevant Attempt 1 tools (`get_current_air`, `get_forecast`, `get_history_stats`) with Zod-validated schemas.
2. **Safety & Injection Defence**: User input is treated strictly as untrusted data and screened for emergency symptoms, medical dosing requests, prompt injection, and accusatory bait (`lib/agent/safety.ts`).
3. **Post-Generation Numeric Claim Verifier**: `verifyNumericClaims` audits every numeric token in LLM prose against executed tool outputs (allowing only explicitly allowlisted labels like `PM2.5`, `N95`, `FFP2`, `WHO 2021`, `24-hour`, and ISO dates). On any ungrounded number or neutrality breach, the orchestrator regenerates once with error feedback, then falls back cleanly to `buildDeterministicTemplateResponse`.

---

## Quickstart (< 5 Commands)

```bash
git clone https://github.com/gokulkrishnan99/BreatheTrace.git
cd BreatheTrace
npm install
npm run dev
```

Open `http://localhost:3000/demo` and `http://localhost:3000/v/sample-demo-report` — both work immediately with **zero `.env` keys**.

To verify locally:

```bash
npm run lint && npm run typecheck && npm run test:coverage && npm run build
```

---

## Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env*` files):

| Variable | Required? | Purpose | Fallback When Unset |
| --- | --- | --- | --- |
| `LLM_PROVIDER` | Optional | `gemini` or `anthropic` | Deterministic template fallback |
| `GEMINI_API_KEY` | Optional | Gemini REST key for `/api/chat` | Deterministic template fallback |
| `ANTHROPIC_API_KEY` | Optional | Anthropic REST key for `/api/chat` | Deterministic template fallback |
| `DATABASE_URL` | Optional | Neon Postgres connection string for saving new reports | Saving disabled (`503`); `/v/sample-demo-report` works |
| `UPSTASH_REDIS_REST_URL` | Optional | Shared cache & rate limiting | In-memory LRU cache & window |
| `UPSTASH_REDIS_REST_TOKEN` | Optional | Upstash REST auth token | In-memory fallback |
| `NEXT_PUBLIC_APP_URL` | Optional | Public URL used in PDF verification QR codes | Derived from request origin |

---

## Data Sources & Standards Files

| Source / Standard | File / Endpoint | Status | Notes |
| --- | --- | --- | --- |
| Open-Meteo Air Quality & Geocoding | `air-quality-api.open-meteo.com`, `geocoding-api.open-meteo.com` | Live (no key) | CAMS/ECMWF model estimates; Attempt 1 confidence capped at `Medium` |
| WHO 2021 Air Quality Guidelines | `data/standards/who-2021.json` | `verify before release` | Official WHO 2021 AQG levels + retained short-term limits |
| India CPCB NAQI & NAAQS 2009 | `data/standards/in-naqi.json` | `verify before release` | 0–500 breakpoints + 2009 NAAQS regulatory limits |
| US EPA AQI (May 2024 update) | `data/standards/us-aqi.json` | `verify before release` | EPA-454/B-24-002 revised PM2.5 breakpoints |
| EEA European AQI | `data/standards/eu-aqi.json` | `verify before release` | 1–6 index bands (PM2.5, PM10, NO2, O3, SO2; CO excluded) |

---

## Deploy to Vercel

1. Push this repository to GitHub (`main`).
2. Import `gokulkrishnan99/BreatheTrace` in [Vercel](https://vercel.com/new) (Framework Preset: **Next.js**).
3. *(Optional)* Add `DATABASE_URL`, `LLM_PROVIDER`, and `GEMINI_API_KEY` in Vercel Project Settings → Environment Variables.
4. Deploy — `/` , `/demo`, `/v/sample-demo-report`, `/method`, and `/api/health` work with zero login walls.

---

## Limitations, Privacy & Ethics

- **Model Estimates (Attempt 1)**: Open-Meteo provides atmospheric model estimates (~1.1 km grid), not local reference-grade station measurements. Street-level hotspots can differ.
- **No PII, No Login**: Health sensitivity profiles stay strictly in browser `localStorage`; coordinates are rounded to ~1.1 km before caching.
- **Neutrality & Non-Medical Scope**: Evidence Packs never name private individuals or businesses, never make legal conclusions, and do not provide medical diagnosis or dosing.

---

## Roadmap

- **Attempt 1 (Complete)**: Next.js scaffold, Open-Meteo adapters, data-driven standards, live & `/demo` UI, 48h forecast uncertainty chart, deterministic Evidence Pack v1 + SHA-256 `/v/{id}` verification + pure-JS 3-page PDF, 3-tool grounded chat with numeric claim verifier & template fallback, CI, README v1.
- **Attempt 2 (Planned)**: Ground-station IDW bias correction & backtest, Monitoring Desert Score, Hypothesis Engine, 30/60/90-day Accountability Loop, Exposure Budget, Clean Windows/Routes, 40+ question adversarial eval suite.
- **Attempt 3 (Planned)**: School Air Flag big-screen mode, Authority Router, community sensor QC ingest, anonymous co-sign counters, multilingual + voice, offline service worker.
