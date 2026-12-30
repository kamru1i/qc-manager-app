<div align="center">

# QC Manager

**Enterprise-grade, offline-first Leave Tracker & Quotation Quality-Control workspace shipping across Web (PWA), Desktop (Windows & macOS), and Android from a single TypeScript + Rust codebase.**

Showcases full-stack Next.js App Router engineering, PostgreSQL Row-Level Security & transactional RPC design, granular RBAC with time-boxed feature overrides, IndexedDB offline synchronization, and automated multi-platform release engineering.

![Version](https://img.shields.io/badge/Version-8.0.1-0f172a?style=flat-square)
![Next.js](https://img.shields.io/badge/Next.js-16.5.3-000000?style=flat-square&logo=next.js&logoColor=white)
![React](https://img.shields.io/badge/React-19.3.1-149eca?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0.3-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3.5-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-2.121.0-3ecf8e?style=flat-square&logo=supabase&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri-2.13.1-ffc131?style=flat-square&logo=tauri&logoColor=black)
![Capacitor](https://img.shields.io/badge/Capacitor-8.7.2-119eff?style=flat-square&logo=capacitor&logoColor=white)
![Vercel](https://img.shields.io/badge/Hosted_on-Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![Prod Audit](https://img.shields.io/badge/npm_audit_(prod)-0_vulnerabilities-16a34a?style=flat-square)

[**Live App (Vercel)**](https://qc-manager-app.vercel.app) &nbsp;·&nbsp; [**Production Portal**](https://chuti.bnfcorporate.com) &nbsp;·&nbsp; [**Desktop & Android Downloads**](https://qc-manager-app.vercel.app/downloads) &nbsp;·&nbsp; [**Release Binaries**](https://github.com/bnfcorporate/qc-manager-releases/releases)

</div>

<p align="center">
  <img src="docs/preview.png" alt="QC Manager Desktop Preview" width="100%" />
</p>

> **30-Second Reviewer Tour:**
> 1. Open the [**Live App**](https://qc-manager-app.vercel.app) to inspect the responsive dark-mode authentication screen, codename login flow, forgot-password workflow, and smart OS-detected native installer widget.
> 2. Visit [**`/downloads`**](https://qc-manager-app.vercel.app/downloads) (public route) to view the multi-platform release portal covering signed Windows x64 (`.exe`), macOS Apple Silicon (`.dmg`), and Android (`.apk`) builds with SHA-256 verification metadata.
> 3. Because QC Manager is an active internal corporate system protected by strict RBAC and PostgreSQL Row-Level Security (no public demo accounts are exposed), technical reviewers can inspect the core engineering layers directly in [`src/app/api/`](src/app/api), [`supabase/schema.sql`](supabase/schema.sql), [`src-tauri/src/lib.rs`](src-tauri/src/lib.rs), and [`.github/workflows/tauri-build.yml`](.github/workflows/tauri-build.yml).

---

## Table of Contents

- [Project Overview & System Architecture](#project-overview--system-architecture)
- [Frontend Features & Application Routes](#frontend-features--application-routes)
- [Backend API & Database Architecture](#backend-api--database-architecture)
- [Performance & Security Highlights](#performance--security-highlights)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Local Development Setup](#local-development-setup)
- [CI/CD & Multi-Platform Deployment](#cicd--multi-platform-deployment)
- [Author](#author)

---

## Project Overview & System Architecture

Corporate operations teams often juggle disconnected spreadsheets for daily quotation QA, employee attendance/leave approvals, overtime/holiday reserve adjustments, KPI reviews, and internal tasks. **QC Manager** unifies these workflows inside one cross-platform monorepo with **Asia/Dhaka (`UTC+06:00`) canonical business-time handling**, dual-timezone (BD/UK) live clocks, offline-first persistence, and database-enforced multi-tier governance (`Superadmin`, `Admin`, `Supervisor`, `User`).

Key engineering practices demonstrated across the repository:
- **Single-Codebase Multi-Target Architecture:** Next.js 16 powers both the server-rendered Vercel web app (with Route Handlers) and static `output: 'export'` bundles embedded inside Tauri v2 (Rust desktop with system tray & OTA updater) and Capacitor v8 (Android APK).
- **Defense-in-Depth Data Access:** 16 PostgreSQL tables guarded by **51 RLS policies** and **63 server-side SQL functions/RPCs**, combined with role-scoped Realtime subscriptions and caller-authenticated API routes.
- **Resilient Client State:** IndexedDB offline mutation queues (`offlineSync.ts`, `quotesOfflineSync.ts`), local-first draft recovery across all data-entry forms, `AbortController`-backed query cancellation, and context-aware Global Search across 13 entity types.

```mermaid
flowchart LR
  subgraph Clients["Multi-Platform Clients"]
    Web["Web App / PWA (Next.js 16 + SW)"]
    Desktop["Desktop App (Tauri v2 + Rust Tray)"]
    Mobile["Android App (Capacitor v8 APK)"]
  end

  subgraph Local["Offline & Client State Layer"]
    IDB["IndexedDB Sync Queue & Local Drafts"]
    Bus["AppEventBus & Role-Scoped Realtime"]
  end

  subgraph Backend["Server & Data Layer"]
    API["Next.js API Route Handlers (Vercel)"]
    Auth["Supabase Auth (Multi-Device JWT)"]
    DB["PostgreSQL (16 Tables, 63 RPCs, 51 RLS Policies)"]
  end

  subgraph Release["CI/CD & Distribution"]
    Vercel["Vercel Auto-Deploy (main)"]
    GHA["GitHub Actions (v* Tags)"]
    Bins["Signed Win/macOS Installers, Android APK & OTA Manifests"]
  end

  Web --> Local
  Desktop --> Local
  Mobile --> Local
  Local --> API
  Local --> Auth
  Local --> DB
  API --> Auth
  API --> DB
  Vercel --> Web
  GHA --> Bins
  Bins -. "OTA Updates" .-> Desktop
  Bins -. "OTA Updates" .-> Mobile
```

---

## Frontend Features & Application Routes

### Key Features

| Area | Capabilities | Engineering Highlights |
| :--- | :--- | :--- |
| **Leave Tracker (`Chuti`)** | Daily sign-in/sign-out, live BD/UK clocks, Full/Short/Early/Late/Overtime leaves, bulk multi-date requests (up to 10 dates grouped as one approval row), Govt Holiday Paid/Reserve choices, and deficit adjustments. | Canonical `Asia/Dhaka (+06:00)` business-date engine ([`businessDateTime.ts`](src/utils/businessDateTime.ts)), compensatory early/late shift offsets, atomic SQL adjustment RPCs, and supervisor/delegated-supervisor approval routing. |
| **Quotes Manager & QA** | Daily quotation entry, inline table editing, Quick Import batch parser, Sale Summary, Quotation Mistakes tracker, Compliance Rules engine, Supplier Login Codes, Copy Helper, and Outlook rich-text Save File helper. | Server-side deduplicated Admin Sales Summary RPC, `AbortController` + monotonic sequence IDs to eliminate race conditions, DOMPurify HTML sanitization, and formula-safe Excel/CSV/PDF exporters. |
| **Governance, RBAC & Feature Flags** | 4-tier hierarchy (`Superadmin`, `Admin`, `Supervisor`, `User`), granular 6-category Tab Access Matrix, time-boxed Temporary Access overrides with countdowns, global + per-user Feature Flags, and dual-phase Supervisor User Creation workflow. | Centralized [`permissionService.ts`](src/utils/permissionService.ts) with delegation support (`delegated_supervisor_id`, `delegated_leave_supervisor_id`, `delegated_kpi_supervisor_id`), optimistic concurrency versioning, and tamper-evident audit logs. |
| **Global Search, Context & Draft Recovery** | Command-palette search across 13 entity types (users, branches, quotations, mistakes, leaves, rules, login codes, todos), recent items history, "Continue Where You Left Off" restoration, and Entity Drawer deep inspection. | Sanitized PostgREST queries with module gating & `AbortSignal`, bounded LRU drawer caching, and local-first unsaved draft recovery (`useFormDraft.ts`) protecting forms against reloads or navigation loss. |
| **Analytics, KPI & Todos** | Monthly & Yearly Dense-Ranked Leaderboards (with yearly tie-breakers), My Report / All Report analytics, KPI Performance appraisals, and Daily/Archive Personal Todos with granted read-only Todo sharing. | Paginated production-record aggregation (eliminating 1,000-row PostgREST truncation), live Navbar rank synchronization, and print-safe CSS layouts (`@media print`). |
| **Offline-First & Native UX** | PWA caching, offline queue auto-sync on reconnection, Tauri system tray minimize/reopen, and in-app OTA updater for Desktop & Android. | Custom Service Worker ([`public/sw.js`](public/sw.js)), IndexedDB factory with abort/error recovery ([`idbStoreFactory.ts`](src/utils/idbStoreFactory.ts)), and panic-free Rust tray management ([`src-tauri/src/lib.rs`](src-tauri/src/lib.rs)). |

### Application Routes

| Route | Layout | Access | Description |
| :--- | :--- | :--- | :--- |
| `/` | Unified Shell (`AppLayout` + `UnifiedSidebar` + `Navbar`) | **Protected** | Main multi-workspace dashboard switching between Leave Tracker, Quotes Manager, Todos, KPI, Leaderboard & Reports, User Management, and Profile/Access Settings based on RBAC permissions. |
| `/login` | Auth View (`RootLayout`) | **Public** | Codename/email sign-in, Forgot Password request modal, and OS-aware native installer card (web only). |
| `/downloads` | Downloads Portal (`RootLayout`) | **Public** | Self-service download hub listing Windows x64, macOS Apple Silicon, and Android APK packages with version tags, release notes, and SHA-256 hashes. |
| `/chuti` | Redirect (`RootLayout`) | **Protected** | Client-side redirect to `/` maintaining backward compatibility for bookmarked leave URLs. |
| `/quotes` | Redirect (`RootLayout`) | **Protected** | Client-side redirect to `/` maintaining backward compatibility for bookmarked quotes URLs. |

---

## Backend API & Database Architecture

QC Manager combines **Next.js App Router API Route Handlers** (for rate-limited auth helpers and validated batch writes) with **Supabase PostgreSQL** (`16` tables, `63` SQL functions/RPCs, `51` RLS policies, and `33` SQL migrations in [`supabase/`](supabase)).

### API Endpoints

| Method | Endpoint | Description | Status Codes |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/resolve-email` | Resolves an employee codename to their login email via a `service_role` RPC after verifying the password on an isolated stateless anon client. Rate-limited to **10 req/min/IP** with anti-enumeration fallback (`{ email: null }`). | `200`, `400`, `429`, `500` |
| `POST` | `/api/forgot-password` | Flags an account for admin password-reset review via the atomic `request_password_reset` RPC. Rate-limited to **5 req/min/IP** and intentionally returns `{ success: true }` for non-matching codenames to prevent user enumeration. | `200`, `400`, `429`, `500` |
| `POST` | `/api/supervisor/add-leave` | Authenticated batch leave creation (`1–100` rows) for `supervisor`, `admin`, and `superadmin` callers. Validates JWT via `Authorization: Bearer <token>`, whitelists fields, enforces server-controlled status (`approved` / `approved_by_supervisor`), and inserts through the caller-scoped Supabase client so Postgres RLS & triggers remain active. | `200`, `400`, `401`, `403`, `500` |
| `OPTIONS` | `/api/*` | CORS preflight responder returning allowlisted `Access-Control-Allow-Origin` and `Vary: Origin`. | `204` |

### Request Payload Parameters

| Endpoint | Parameter | Type / Constraints | Required | Description |
| :--- | :--- | :--- | :--- | :--- |
| `/api/resolve-email` | `username` | `string` (non-empty) | Yes | Employee codename (e.g., `"AB1234"`). |
| `/api/resolve-email` | `password` | `string` (non-empty) | Yes | Verified server-side before returning the resolved email. |
| `/api/forgot-password` | `username` | `string` (`/^[A-Z0-9._-]{2,50}$/` after trim/uppercase) | Yes | Employee codename requesting a password reset. |
| `/api/supervisor/add-leave` | `Authorization` (header) | `Bearer <supabase_jwt>` | Yes | Valid Supabase access token for a Supervisor, Admin, or Superadmin with Leave workspace access. |
| `/api/supervisor/add-leave` | `insertData` | `Array<LeaveRecordInput>` (`1–100` items) | Yes | Batch of leave records; each item requires valid UUID `user_id`, ISO `YYYY-MM-DD` `date`, and `leave_type` in `Short Leave \| Early Leave \| Late Join \| Full Leave \| Overtime`. Optional `comment` capped at 2,000 chars. |

### Example JSON Responses

**`POST /api/resolve-email` — `200 OK` (verified credentials vs. anti-enumeration miss):**
```json
{
  "email": "employee@example.com"
}
```
```json
{
  "email": null
}
```

**`POST /api/supervisor/add-leave` — `200 OK` (batch insert succeeded):**
```json
{
  "success": true,
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "user_id": "11111111-2222-3333-4444-555555555555",
      "date": "2026-12-30",
      "leave_type": "Full Leave",
      "status": "approved_by_supervisor",
      "adjustment": false,
      "comment": "Scheduled annual leave"
    }
  ]
}
```

**Error Payloads (`400 Bad Request`, `401 Unauthorized`, `429 Too Many Requests`):**
```json
{ "error": "Bad Request: insertData must contain between 1 and 100 records" }
```
```json
{ "error": "Unauthorized: Missing or malformed Authorization header" }
```
```json
{ "error": "Too many login attempts. Please wait a minute and try again." }
```

---

## Performance & Security Highlights

### Verified Build & Audit Metrics
- **TypeScript (`npx tsc --noEmit`):** `0` errors on TypeScript `6.0.3`.
- **Linting (`npm run lint`):** `0` ESLint errors across the full codebase (`eslint-config-next@16.5.3`).
- **Next.js Production Build (`npm run build` — Turbopack):** Compiled in **10.6s**, typechecked in **28.3s**, generated 11 static/dynamic routes in **663ms**.
- **Tauri Static Export (`npm run build:tauri` — Webpack):** 42 JS chunks (`3,058.7 kB` raw JS) and 1 CSS bundle (`234.1 kB` raw CSS); automated script safely moves and restores `src/app/api` during static export.
- **Dependency Security (`npm audit --omit=dev`):** **0 production vulnerabilities** (down from 20 prior to dependency upgrades; 2 moderate dev-only advisories remain strictly inside `@capacitor/cli`'s transitive `rimraf`/`glob` tooling).
- **Version Lockstep (`npm run version:check`):** Automated check guarantees `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` remain synchronized at `8.0.1`.

### Security Architecture
- **HTTP & Desktop Hardening:** `next.config.ts` sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`; Tauri enforces a strict CSP (`script-src 'self'`, externalized [`public/theme-init.js`](public/theme-init.js)).
- **Strict CORS & Bounded Rate Limiting:** [`src/utils/apiHelpers.ts`](src/utils/apiHelpers.ts) enforces an explicit origin allowlist (`chuti.bnfcorporate.com`, `*.bnfcorporate.com`, `qc-manager-app*.vercel.app`, Tauri/Capacitor protocols) with `Vary: Origin`, trusted proxy IP extraction, and a memory-bounded FIFO `RateLimiter`.
- **Auth & Credential Hygiene:** Zero plaintext password persistence in `localStorage` (legacy keys are actively scrubbed on mount), stateless server-side auth verification, multi-device scoped logout (`signOut({ scope: 'local' })`), and forced default-password rotation.
- **Injection & Export Safety:** DOMPurify HTML sanitization ([`htmlSanitizer.ts`](src/utils/htmlSanitizer.ts)), CSV/Excel spreadsheet formula neutralization (`sanitizeSpreadsheetCell`), HTML escaping on printable reports, PostgREST `.or()` filter sanitization, and cross-platform path-traversal validation ([`pathSecurity.ts`](src/utils/pathSecurity.ts)).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend & UI** | Next.js `16.5.3` (App Router), React `19.3.1`, TypeScript `6.0.3`, Tailwind CSS `4.3.5`, Radix UI primitives, Lucide React `1.97.0`, Sonner `2.0.8` |
| **Client State & Offline** | React Context + Custom Event Bus, IndexedDB (`idbStoreFactory`), Service Worker PWA, DOMPurify `3.5.2`, `html-docx-ts` |
| **Backend & Database** | Next.js Route Handlers, Supabase (`@supabase/supabase-js` `2.121.0`), PostgreSQL (16 tables, 63 functions/RPCs, 51 RLS policies, Realtime) |
| **Desktop & Mobile Shells** | Tauri v2 (`2.13.1` Rust core, system tray, updater, fs/dialog/process plugins), Capacitor v8 (`8.7.2` Android runtime, filesystem, share, keyboard, status-bar, file-opener) |
| **Observability & CI/CD** | Vercel Hosting, Vercel Analytics & Speed Insights, GitHub Actions (Windows/macOS/Android signed release pipeline), ESLint `9.39.5` |

---

## Project Structure

```text
qc-manager-app/
├── .github/workflows/
│   └── tauri-build.yml            # Multi-platform release CI (Windows, macOS, Android APK, OTA)
├── android/                       # Capacitor v8 native Android Gradle project
├── docs/
│   └── preview.png                # Live desktop preview screenshot (1280x900)
├── public/
│   ├── manifest.json              # PWA web app manifest & icons
│   ├── sw.js                      # Same-origin static asset Service Worker
│   └── theme-init.js              # Externalized pre-hydration theme script (Tauri CSP safe)
├── scripts/
│   ├── build-tauri.js             # Static export wrapper (moves/restores src/app/api)
│   ├── generate-release-manifests.js  # OTA zip, SHA-256 checksum & manifest publisher
│   ├── sync-version.js            # Version lockstep validator across npm, Tauri & Cargo
│   └── verify-*.mjs               # Database & workflow verification scripts
├── src/
│   ├── app/
│   │   ├── api/                   # REST endpoints (resolve-email, forgot-password, supervisor/add-leave)
│   │   ├── chuti/ & quotes/       # Legacy compatibility redirects to /
│   │   ├── downloads/             # Public cross-platform installer download portal
│   │   ├── login/                 # Authentication & password reset page
│   │   ├── globals.css            # Tailwind CSS v4 theme tokens & print styles
│   │   ├── layout.tsx             # Root layout, PWA registration, Updater & Analytics
│   │   └── page.tsx               # Unified workspace router & auth shell
│   ├── components/                # 149 modular UI components
│   │   ├── common/                # Layout, Navbar, Sidebar, GlobalSearch, EntityDrawer, TodoPanel, UserManagement
│   │   ├── leaderboard-and-reports/ # Dense-ranked Leaderboard & operational insights
│   │   ├── leave-tracker/         # Leave forms, approval modals, settlements & stats
│   │   ├── quotes-tracker/        # Inline-editable RecordsTable, Mistakes, Rules, Copy/Save helpers
│   │   ├── settings/              # Access matrix, Feature flags & Sanitizer panels
│   │   └── ui/                    # Reusable Radix-based primitives
│   ├── config/downloads.ts        # Release repository & platform download definitions
│   ├── contexts/                  # AppEventBus, Dashboard, EntityDrawer, GlobalSearch, Profiles, Realtime
│   ├── hooks/                     # 31 domain hooks (leave-tracker/, quotes-tracker/, drafts, settings)
│   ├── providers/                 # Network status & native safe-area providers
│   ├── services/                  # 16 Supabase data & search service modules
│   ├── types/                     # Shared TypeScript interfaces & workflow types
│   └── utils/                     # 44 helpers (RBAC, Dhaka DateTime, IDB sync, PDF/Excel export, security)
├── src-tauri/                     # Rust Tauri v2 desktop wrapper, capabilities & signing config
├── supabase/
│   ├── schema.sql                 # Full PostgreSQL schema (16 tables, 63 RPCs, 51 RLS policies)
│   └── migrations/                # 33 incremental SQL migrations
├── .env.local.example             # Environment variable template
├── capacitor.config.ts            # Capacitor Android configuration
├── next.config.ts                 # Dual-mode (SSR + static export) Next.js config & security headers
└── package.json                   # Scripts & dependencies (v8.0.1)
```

---

## Local Development Setup

### Prerequisites
- **Node.js** `>= 22.x` & **npm**
- **Supabase Project** (PostgreSQL + Auth + Realtime)
- **Rust** `>= 1.92` *(only required for Tauri desktop builds)*
- **JDK 21** & **Android SDK** *(only required for Capacitor Android builds)*

### Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/kamru1i/qc-manager-app.git
cd qc-manager-app

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.local.example .env.local
# Fill in your Supabase project credentials in .env.local

# 4. Initialize the database
# Run supabase/schema.sql in your Supabase SQL Editor to create tables, RPCs, triggers, and RLS policies.

# 5. Start the web development server (http://localhost:3000)
npm run dev
```

### Useful Commands

```bash
npm run dev            # Start Next.js web dev server
npm run build          # Production Next.js web build (Turbopack)
npm run build:tauri    # Static export build for Tauri desktop (webpack)
npm run tauri dev      # Launch Tauri desktop app in dev mode
npm run tauri build    # Build signed desktop installers (NSIS/MSI/DMG)
npx tsc --noEmit       # Strict TypeScript type-check
npm run lint           # Run ESLint across the codebase
npm run version:check  # Verify version sync across package.json, tauri.conf.json, and Cargo.toml
```

### Environment Variables

| Variable | Description | Example / Default |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project REST/Realtime URL (required for web, desktop & mobile). | `your_supabase_project_url` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public anonymous key scoped by PostgreSQL RLS policies. | `your_supabase_anon_public_key` |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service key used strictly inside `/api/resolve-email` and `/api/forgot-password` (never exposed to client bundles). | `your_supabase_service_role_key` |
| `NEXT_PUBLIC_API_BASE_URL` | Optional API origin override for packaged Tauri/Capacitor clients calling Next.js API routes. | `https://chuti.bnfcorporate.com` *(default)* |
| `IS_TAURI_BUILD` | Enables static `output: 'export'` mode during `npm run build:tauri`. | `true` *(set automatically by script)* |
| `IS_CAPACITOR_BUILD` | Enables static `output: 'export'` mode for Android builds before `npx cap sync android`. | `true` *(set in CI/Android build)* |

---

## CI/CD & Multi-Platform Deployment

- **Web Production (Vercel):** Pushing or merging to `main` builds and deploys the Next.js 16 application (SSR + Route Handlers + PWA assets) automatically to Vercel with Vercel Analytics and Speed Insights enabled.
- **Desktop & Android Release Pipeline ([`.github/workflows/tauri-build.yml`](.github/workflows/tauri-build.yml)):** Triggered exclusively on version tags (`v*`) or manual `workflow_dispatch`:
  1. **`build-tauri`:** Compiles static assets (`npm run build:tauri`), prepares and verifies Minisign updater keys with CI secret masking (`prepare_key.py`, `verify_key.py`), and builds signed **Windows x64** (`.exe` / `.msi`) and **macOS Apple Silicon** (`.dmg` / `.app`) bundles via `tauri-apps/tauri-action`.
  2. **`build-android`:** Builds static assets (`IS_CAPACITOR_BUILD=true npm run build`), syncs Capacitor (`npx cap sync android`), compiles the release APK with Gradle (JDK 21), and runs `zipalign` + `apksigner` signing and verification.
  3. **`combine-release-json`:** Executes [`scripts/generate-release-manifests.js`](scripts/generate-release-manifests.js) to compute SHA-256 checksums, publish release assets, and update OTA updater metadata.

<details>
<summary><strong>Recent Release Highlights (v7.5 – v8.0.1)</strong></summary>

- **v8.0.1 (Current):** Upgraded core stack (Next.js `16.5.3`, React `19.3.1`, TypeScript `6.0.3`, Tailwind `4.3.5`, Supabase `2.121.0`, Tauri `2.13.1`, Capacitor `8.7.2`), eliminated all production `npm audit` vulnerabilities, hardened API CORS/rate-limiting/auth flows, fixed Asia/Dhaka inline edits & Tailwind v4 custom shades, and migrated desktop OTA endpoints to `chuti.bnfcorporate.com`.
- **v8.0.0:** Introduced context-aware Global Search across 13 entity types, Recent Items history, "Continue Where You Left Off" navigation restoration, and local-first Draft Recovery with DOMPurify-protected Outlook rich-text handling.
- **v7.7.0:** Added `AbortController` request cancellation + sequence guards in Quotes Dashboard, background IndexedDB cache pruning, memoized Dhaka timezone parsing, and per-user leave overrides.
- **v7.6.x:** Shipped dual-phase Supervisor Account Creation workflow with optimistic concurrency, atomic SQL short-leave adjustment RPCs, requote normalization triggers, and compensatory Late Join / Early Leave shift offsets.
- **v7.5.x:** Added dynamic Mistakes filters RPC, yearly tie-breaker dense ranking across Leaderboard & Navbar, default `Working` Todo creation flow, and hierarchical leave re-approval routing.

</details>

---

## Author

**Kamrul Islam** — IT Officer & Full-Stack Developer  
- **GitHub:** [@kamru1i](https://github.com/kamru1i)  
- **Live App:** [qc-manager-app.vercel.app](https://qc-manager-app.vercel.app)  
- **Production Portal:** [chuti.bnfcorporate.com](https://chuti.bnfcorporate.com)
