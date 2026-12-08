# Auto-Sprayer SCADA Web Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a serverless, responsive, Bahasa Indonesia SCADA/HMI web dashboard in Next.js 16 (Supabase PostgreSQL + Drizzle ORM + Better Auth + shadcn/ui) for the ESP32 automatic pesticide sprayer, plus a complete `ESP32_SERVER_COMMS_GUIDE.md` firmware contract.

**Architecture:** Unified serverless HTTPS sync (`POST /api/device/sync`) where the ESP32 pushes telemetry/config/events and receives queued remote commands in the same response, paired with 3-second browser polling (`GET /api/hmi/live`) and an isomorphic pure-TypeScript SCADA alarm/simulator engine powering both Postgres alarm evaluation and browser-only in-memory offline simulation.

**Tech Stack:** Next.js 16.5.1 (App Router, `cacheComponents: true`, `proxy.ts`), React 19.3.1, TypeScript 5, Tailwind CSS 4.3.3 (`@tailwindcss/turbopack`), shadcn/ui, Recharts, Drizzle ORM (`postgres` driver, `prepare: false`), Better Auth (`username` + `admin` plugins), Zod, Vitest, `pnpm@10.17.1`.

**Spec:** `docs/superpowers/specs/2026-12-09-auto-sprayer-scada-dashboard-design.md`

---

## Global Constraints

- Package manager is strictly `pnpm` (never `npm` or `yarn` for project dependencies; `npx` only for skills CLI).
- Next.js 16 conventions apply: `proxy.ts` (not `middleware.ts`), `await headers()`/`await cookies()`, and `cacheComponents: true` (wrap dynamic server reads in `<Suspense>` or route handlers).
- All UI text, alarm messages, badges, and CSV headers are in **Bahasa Indonesia** (keeping standard SCADA terms `SCADA`, `Tag`, `LoLo/Lo/Normal/Hi/HiHi`, `ACK`, `CSV`, `Online/Offline`); all code, DB columns, API paths, comments, and conventional Git commits (`feat:`, `fix:`, `chore:`, `docs:`) are in English.
- Color system uses the exact user-specified OKLCH tokens on `:root[data-theme="light"]` and `:root[data-theme="dark"]` with `:root { color-scheme: light dark; }`, no-FOUC inline `<script>`, and `color-mix(in oklab, ...)` for derived surfaces (never `in oklch` with low-chroma neutrals).
- Anti-AI-slop rule: never mimic the labsheet neon-cyan-on-navy CSS; no purple/indigo glows, no dot-grid backgrounds, no decorative emojis, no color-only alarm states (always pair color + icon + text badge per WCAG 1.4.1).
- Auth is strictly `username` + `password` (zero email fields in UI, zero register button/link, `/sign-up*` blocked server-side with `403`).
- Offline Simulator Mode is strictly browser-only in-memory (zero Supabase writes) and automatically pauses when real ESP32 is online (`lastSeenAt <= 30s`).
- Manage all git commits cleanly with concise Conventional Commits after each task.

## Review Focus

1. **Stale remote manual spray after Wi-Fi outage:** An operator clicks `Pompa Manual ON` while the ESP32 is offline or drops Wi-Fi; if the ESP32 reconnects hours later, it must NOT execute the old `START_MANUAL` command. *(Pinned in Task 5 `tests/device-sync.test.ts`: commands older than 2 minutes expire to `EXPIRED` before delivery.)*
2. **Temperature sensor jitter causing alarm spam:** DS18B20 oscillating around `35.0°C` (`34.9°C <-> 35.1°C`) must not create dozens of duplicate `HI` alarm rows. *(Pinned in Task 4 `tests/scada-engine.test.ts`: hysteresis deadband `0.5°C` holds zone until crossing `threshold - hysteresis` and edge-trigger maintains at most one open row per `(deviceId, tagName, alarmType)`.)*
3. **Admin lockout via self-deletion or deleting the last admin:** An admin deleting themselves or removing the final `admin` account would permanently lock user management because public registration is disabled. *(Pinned in Task 6 `tests/csv-and-guards.test.ts`: `validateAdminUserMutation` rejects self-delete, self-demotion, and deleting/demoting the last remaining admin.)*
4. **Public signup bypass via raw HTTP POST:** Hiding the register button in UI is insufficient if `POST /api/auth/sign-up/email` still accepts requests. *(Pinned in Task 3 `tests/auth-rules.test.ts`: `isBlockedAuthPath("/sign-up/email")` returns `true` and Better Auth `hooks.before` throws `403 FORBIDDEN`.)*
5. **Config race between physical 3-button LCD and Web Dashboard:** If a user submits a new schedule from the web UI, the next ESP32 sync (which still carries the old config before applying the command) must NOT overwrite the pending web config in `devices`. *(Pinned in Task 5 `tests/device-sync.test.ts`: `shouldAcceptDeviceConfig` returns `false` while an unacked `UPDATE_CONFIG`/`SET_MODE` command is `PENDING`/`DELIVERED`, and accepts device config once acked or when no config command is pending.)*

---

## File Structure

- `db/schema.ts` — Drizzle PostgreSQL tables (Better Auth + 7 SCADA tables).
- `db/index.ts` — Serverless `postgres` client (`prepare: false`) + Drizzle instance.
- `db/seed.ts` — Idempotent seed for `SPRAYER-01`, default `alarm_configs`, and initial admin user.
- `drizzle.config.ts` — Drizzle Kit config targeting `DIRECT_URL`.
- `lib/auth.ts`, `lib/auth-client.ts`, `lib/auth-guard.ts` — Better Auth server/client config, closed signup hook, server session/admin guards.
- `proxy.ts` — Next.js 16 edge/request redirect proxy for `/login` vs protected routes.
- `lib/scada/types.ts` — Shared SCADA DTOs and enums.
- `lib/scada/validation.ts` — Zod schemas matching ESP32 hardware limits.
- `lib/scada/alarm-engine.ts` — Isomorphic 5-zone hysteresis evaluator, alarm transition calculator, historian throttle predicate.
- `lib/scada/simulator-engine.ts` — Pure waveform & simulated sprayer state machine.
- `lib/scada/sync-service.ts` — Timing-safe device auth, ESP32 sync orchestrator, offline detector.
- `lib/csv.ts` — Safe RFC 4180 CSV serializer with UTF-8 BOM.
- `app/api/auth/[...all]/route.ts`, `app/api/device/sync/route.ts`, `app/api/hmi/**`, `app/api/alarms/**`, `app/api/logs/**`, `app/api/export/csv/route.ts`, `app/api/admin/users/**` — All backend endpoints.
- `components/ui/**` — shadcn/ui primitives themed with exact OKLCH tokens.
- `components/providers/theme-provider.tsx` & `components/providers/simulator-provider.tsx` — Theme toggle & interactive in-memory simulator + live 3s poller.
- `components/layout/scada-shell.tsx` — Responsive desktop rail + mobile bottom nav + top SCADA status strip.
- `components/hmi/**`, `components/alarms/**`, `components/logs/**`, `components/diagnostics/**`, `components/admin/**` — Feature UI modules.
- `app/login/page.tsx`, `app/(dashboard)/layout.tsx`, `app/(dashboard)/page.tsx`, `app/(dashboard)/alarms/page.tsx`, `app/(dashboard)/logs/page.tsx`, `app/(dashboard)/diagnostics/page.tsx`, `app/(dashboard)/admin/users/page.tsx` — App Router pages.
- `ESP32_SERVER_COMMS_GUIDE.md` — Detailed firmware integration specification for the ESP32 agent.

---

### Task 1: Dependencies, OKLCH Theme Tokens, shadcn/ui & Test Tooling

**Files:**
- Modify: `package.json`, `app/globals.css`, `app/layout.tsx`
- Create: `.env.example`, `vitest.config.ts`, `components.json`, `lib/utils.ts`, `components/providers/theme-provider.tsx`, `components/ui/*` (shadcn primitives)

**Interfaces:**
- Produces: `cn(...inputs: ClassValue[]): string` in `lib/utils.ts`; `ThemeProvider` & `useTheme()` in `components/providers/theme-provider.tsx`; shadcn UI components in `components/ui/`.

- [ ] **Step 1: Install runtime and dev packages with `pnpm`**
  Run: `pnpm add drizzle-orm postgres better-auth zod lucide-react recharts clsx tailwind-merge class-variance-authority sonner` and `pnpm add -D drizzle-kit tsx vitest @types/node`.
- [ ] **Step 2: Add scripts to `package.json` and create `vitest.config.ts` & `.env.example`**
  Scripts: `"typecheck": "tsc --noEmit"`, `"test": "vitest run"`, `"db:push": "drizzle-kit push"`, `"db:seed": "tsx db/seed.ts"`.
  `.env.example` lists `DATABASE_URL`, `DIRECT_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `DEVICE_API_KEY`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`.
- [ ] **Step 3: Configure Tailwind v4 OKLCH theme tokens in `app/globals.css`**
  Include exact `:root[data-theme="light"]` and `:root[data-theme="dark"]` tokens from spec, `:root { color-scheme: light dark; }`, `@media (prefers-color-scheme: dark)` default fallback when `data-theme` is unset, `color-mix(in oklab, ...)` surface/border tokens, semantic SCADA alarm tokens (`--alarm-lolo`, `--alarm-lo`, `--alarm-normal`, `--alarm-hi`, `--alarm-hihi`), `@theme inline` mapping for shadcn utilities, and `@container` responsive table rules.
- [ ] **Step 4: Set up `components.json`, `lib/utils.ts`, and core shadcn/ui components**
  Install/create `button`, `card`, `badge`, `dialog`, `input`, `label`, `select`, `slider`, `switch`, `table`, `tabs`, `dropdown-menu`, `separator`, `tooltip`, `sonner` styled to the OKLCH token palette (sharp `rounded-md`/`rounded-lg`, hairline borders).
- [ ] **Step 5: Update `app/layout.tsx` with `Plus Jakarta Sans`, `JetBrains Mono`, no-FOUC theme script, `ThemeProvider`, and `<Toaster />`**
  Include `<meta name="color-scheme" content="light dark" />` and inline synchronous `<script>` reading `localStorage.getItem("theme")` before first paint.
- [ ] **Step 6: Verify build and typecheck**
  Run: `pnpm typecheck; pnpm build`
  Expected: Exit code 0, zero TypeScript or CSS errors.
- [ ] **Step 7: Commit**
  ```bash
  git add -A
  git commit -m "chore: configure OKLCH theme tokens, shadcn/ui, and tooling"
  ```

---

### Task 2: Drizzle PostgreSQL Schema, DB Client & Idempotent Seed Script

**Files:**
- Create: `db/schema.ts`, `db/index.ts`, `drizzle.config.ts`, `db/seed.ts`, `tests/db-schema.test.ts`

**Interfaces:**
- Produces: `db` in `db/index.ts`; Drizzle tables `user`, `session`, `account`, `verification`, `devices`, `alarmConfigs`, `telemetryLogs`, `sprayCycles`, `alarms`, `deviceCommands`, `systemEvents` and `DEFAULT_DEVICE_ID = "SPRAYER-01"` + `DEFAULT_SCHEDULE_SLOTS` in `db/schema.ts`.

- [ ] **Step 1: Write failing schema structure test (`tests/db-schema.test.ts`)**
  Assert all 11 tables are exported from `db/schema.ts`, `DEFAULT_DEVICE_ID === "SPRAYER-01"`, and `DEFAULT_SCHEDULE_SLOTS` has length 4 with valid hours/minutes/durations.
- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/db-schema.test.ts`
  Expected: FAIL (`Cannot find module '../db/schema'`).
- [ ] **Step 3: Implement `db/schema.ts`, `db/index.ts`, `drizzle.config.ts`, and `db/seed.ts`**
  Use exact table and column definitions from Spec Section 5. `db/index.ts` initializes `postgres(connectionString, { prepare: false, max: 1 })` (lazy/singleton safe for Next.js dev HMR and Vercel serverless). `db/seed.ts` idempotently inserts `SPRAYER-01`, default `alarm_configs`, and initial admin user (using `auth.api.createUser` once Task 3 exists, or a standalone helper wired in Task 3).
- [ ] **Step 4: Run test and typecheck**
  Run: `pnpm test tests/db-schema.test.ts; pnpm typecheck`
  Expected: PASS, exit code 0.
- [ ] **Step 5: Commit**
  ```bash
  git add db drizzle.config.ts tests/db-schema.test.ts
  git commit -m "feat: add Drizzle PostgreSQL schema and seed script"
  ```

---

### Task 3: Better Auth (Username + Admin RBAC, Closed Signup), `proxy.ts` & Login Page

**Files:**
- Create: `lib/auth.ts`, `lib/auth-client.ts`, `lib/auth-guard.ts`, `app/api/auth/[...all]/route.ts`, `proxy.ts`, `app/login/page.tsx`, `tests/auth-rules.test.ts`
- Modify: `db/seed.ts` (wire initial admin creation through `auth.api.createUser`)

**Interfaces:**
- Consumes: `db`, Better Auth tables from `db/schema.ts`.
- Produces: `auth`, `synthesizeUserEmail(username: string): string`, `isBlockedAuthPath(path: string): boolean` in `lib/auth.ts`; `authClient` in `lib/auth-client.ts`; `requireSession()`, `requireAdmin()` in `lib/auth-guard.ts`.

- [ ] **Step 1: Write failing tests (`tests/auth-rules.test.ts`)**
  Test `synthesizeUserEmail("Operator_1") === "operator_1@sprayer.local"`, `isBlockedAuthPath("/sign-up/email") === true`, `isBlockedAuthPath("/sign-up") === true`, `isBlockedAuthPath("/sign-in/username") === false`, `isBlockedAuthPath("/admin/create-user") === false`.
- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/auth-rules.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `lib/auth.ts`, `lib/auth-client.ts`, `lib/auth-guard.ts`, `app/api/auth/[...all]/route.ts`, and `proxy.ts`**
  Configure `betterAuth` with `drizzleAdapter(db, { provider: "pg" })`, `emailAndPassword: { enabled: true }`, `plugins: [username(), admin()]`, and `hooks.before` rejecting `isBlockedAuthPath(ctx.path)` with `APIError("FORBIDDEN", { message: "Pendaftaran publik dinonaktifkan." })`. In `proxy.ts`, redirect unauthenticated requests on non-public pages to `/login`, excluding `/api/device/sync`, `/api/auth/*`, `/login`, and Next static assets.
- [ ] **Step 4: Build `app/login/page.tsx`**
  Minimal, sharp industrial login card in Bahasa Indonesia (`Username`, `Kata Sandi`, submit button, inline error alert, theme toggle, zero register button/link) calling `authClient.signIn.username`.
- [ ] **Step 5: Run tests and typecheck**
  Run: `pnpm test tests/auth-rules.test.ts; pnpm typecheck`
  Expected: PASS.
- [ ] **Step 6: Commit**
  ```bash
  git add lib/auth*.ts app/api/auth proxy.ts app/login db/seed.ts tests/auth-rules.test.ts
  git commit -m "feat: add Better Auth username/admin auth and login page"
  ```

---

### Task 4: Isomorphic SCADA Alarm, Validation & Simulator Engines

**Files:**
- Create: `lib/scada/types.ts`, `lib/scada/validation.ts`, `lib/scada/alarm-engine.ts`, `lib/scada/simulator-engine.ts`, `tests/scada-engine.test.ts`

**Interfaces:**
- Produces:
  - `evaluateTempZone(tempC: number | null, tempValid: boolean, prevZone: TempZone, cfg: AlarmThresholds): TempZone`
  - `computeAlarmTransitions(prevActive: OpenAlarmKey[], nextConditions: ActiveAlarmCondition[]): { toActivate: ActiveAlarmCondition[]; toNormalize: OpenAlarmKey[] }`
  - `shouldRecordTelemetry(lastLog: TelemetryLogSummary | null, current: TelemetrySample, nowMs: number): boolean`
  - `deviceSyncRequestSchema`, `commandCreateSchema`, `alarmConfigSchema`, `sprayerConfigSchema` in `lib/scada/validation.ts`
  - `stepSimulatorState(state: SimulatorState, dtMs: number, alarmCfg: AlarmThresholds): SimulatorState` and `applySimulatorCommand(state: SimulatorState, cmd: SimulatorCommand): SimulatorState` in `lib/scada/simulator-engine.ts`

- [ ] **Step 1: Write failing unit tests (`tests/scada-engine.test.ts`)**
  Cover:
  - All 5 temp zones (`LOLO <= 15`, `LO <= 20`, `NORMAL`, `HI >= 35`, `HIHI >= 42`, `FAULT` when `!tempValid`).
  - Hysteresis deadband (`0.5°C`): temp dropping from `35.2` to `34.7` stays `HI`; dropping to `34.4` returns to `NORMAL`.
  - Direct `HI -> HIHI` transition normalizes `HI` and activates `HIHI`.
  - Historian throttle: records on state/zone change, after `>=10s` while pumping, after `>=30s` while idle; skips redundant 5s idle sample.
  - Zod validation rejects `intervalDelaySec: 0`, `intervalActiveSec: 3660`, `scheduleCount: 5`, and inverted alarm thresholds (`lo >= hi`).
  - Simulator `START_MANUAL` is blocked when `waterLow === true`; `EMERGENCY_STOP` turns pump OFF and switches mode to `OFF`.
- [ ] **Step 2: Run tests to verify failure**
  Run: `pnpm test tests/scada-engine.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `lib/scada/types.ts`, `lib/scada/validation.ts`, `lib/scada/alarm-engine.ts`, and `lib/scada/simulator-engine.ts`**
  Keep all 4 files 100% browser-safe (zero Node/DB imports) so both API routes and `SimulatorProvider` import the exact same logic.
- [ ] **Step 4: Run tests and typecheck**
  Run: `pnpm test tests/scada-engine.test.ts; pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add lib/scada tests/scada-engine.test.ts
  git commit -m "feat: add isomorphic SCADA alarm, validation, and simulator engines"
  ```

---

### Task 5: ESP32 Bidirectional Sync Endpoint (`POST /api/device/sync`) & Offline Detection

**Files:**
- Create: `lib/scada/sync-service.ts`, `app/api/device/sync/route.ts`, `tests/device-sync.test.ts`

**Interfaces:**
- Consumes: `db`, schema tables, `deviceSyncRequestSchema`, `evaluateTempZone`, `computeAlarmTransitions`, `shouldRecordTelemetry`.
- Produces: `verifyDeviceApiKey(provided: string | null, expected: string | undefined): boolean`, `shouldAcceptDeviceConfig(hasPendingConfigCmd: boolean): boolean`, `isCommandExpired(type: CommandType, createdAt: Date, now: Date): boolean`, `processDeviceSync(payload: DeviceSyncRequest): Promise<DeviceSyncResponse>`, `checkAndMarkDeviceOffline(deviceId: string): Promise<boolean>`.

- [ ] **Step 1: Write failing unit tests (`tests/device-sync.test.ts`)**
  Test `verifyDeviceApiKey` (exact match true; wrong key, empty, null, different length all false), `shouldAcceptDeviceConfig` (`false` when pending config cmd exists, `true` otherwise), and `isCommandExpired` (`START_MANUAL` > 2m expires; `START_MANUAL` at 90s valid; `UPDATE_CONFIG` at 1h valid; `UPDATE_CONFIG` at 25h expires).
- [ ] **Step 2: Run tests to verify failure**
  Run: `pnpm test tests/device-sync.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `lib/scada/sync-service.ts` and `app/api/device/sync/route.ts`**
  Follow Spec Section 6.1 11-step processing order and Section 6.2 lazy offline detection (`>30s` activates `DEVICE_OFFLINE` alarm; `>60s` closes orphan `ACTIVE` spray cycle as `INTERRUPTED`). Use `crypto.timingSafeEqual` on hashed/padded buffers in `verifyDeviceApiKey`.
- [ ] **Step 4: Run tests and typecheck**
  Run: `pnpm test tests/device-sync.test.ts; pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add lib/scada/sync-service.ts app/api/device/sync tests/device-sync.test.ts
  git commit -m "feat: implement ESP32 bidirectional sync API and offline detection"
  ```

---

### Task 6: Web SCADA APIs, CSV Export & Admin User Management APIs

**Files:**
- Create: `lib/csv.ts`, `lib/admin-guards.ts`, `app/api/hmi/live/route.ts`, `app/api/hmi/commands/route.ts`, `app/api/alarms/route.ts`, `app/api/alarms/ack/route.ts`, `app/api/alarms/config/route.ts`, `app/api/logs/telemetry/route.ts`, `app/api/logs/cycles/route.ts`, `app/api/logs/events/route.ts`, `app/api/export/csv/route.ts`, `app/api/admin/users/route.ts`, `app/api/admin/users/[id]/route.ts`, `tests/csv-and-guards.test.ts`

**Interfaces:**
- Consumes: `requireSession`, `requireAdmin`, `db`, `checkAndMarkDeviceOffline`, `commandCreateSchema`, `alarmConfigSchema`, `synthesizeUserEmail`, `auth`.
- Produces: `toCsvString(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string`; `validateAdminUserMutation(...)`; all authenticated REST endpoints defined in Spec Section 6.3.

- [ ] **Step 1: Write failing unit tests (`tests/csv-and-guards.test.ts`)**
  Test `toCsvString` prefixes UTF-8 BOM `\uFEFF`, escapes commas/quotes/newlines properly, and `validateAdminUserMutation` rejects deleting self, demoting self, and deleting/demoting the last remaining admin while allowing deleting normal users or a second admin.
- [ ] **Step 2: Run tests to verify failure**
  Run: `pnpm test tests/csv-and-guards.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `lib/csv.ts`, `lib/admin-guards.ts`, and all authenticated route handlers**
  Enforce `requireSession()` on every `/api/hmi/*`, `/api/alarms/*`, `/api/logs/*`, `/api/export/*` route, and `requireAdmin()` on `/api/admin/users/*`. Reject `START_MANUAL` with `409 Conflict` when device is offline or `waterLow === true`. Supersede older unacked `UPDATE_CONFIG`/`SET_MODE` commands when a newer one is enqueued.
- [ ] **Step 4: Run all tests and typecheck**
  Run: `pnpm test; pnpm typecheck`
  Expected: All unit tests PASS, zero TS errors.
- [ ] **Step 5: Commit**
  ```bash
  git add lib/csv.ts lib/admin-guards.ts app/api/hmi app/api/alarms app/api/logs app/api/export app/api/admin tests/csv-and-guards.test.ts
  git commit -m "feat: add SCADA HMI, alarm, historian, CSV export, and admin APIs"
  ```

---

### Task 7: Responsive SCADA App Shell, Live 3s Polling & Interactive Simulator Provider

**Files:**
- Create: `components/providers/simulator-provider.tsx`, `components/layout/scada-shell.tsx`, `app/(dashboard)/layout.tsx`

**Interfaces:**
- Consumes: `GET /api/hmi/live`, `stepSimulatorState`, `applySimulatorCommand`, `useTheme`, `authClient`, `requireSession`.
- Produces: `SimulatorProvider` & `useScada()` hook exposing `{ live, effectiveDevice, effectiveAlarms, effectiveTrend, effectiveEvents, isSimulating, hardwareOnline, simConfig, setSimEnabled, updateSimConfig, dispatchCommand, acknowledgeAlarm, acknowledgeAllAlarms, refresh }`.

- [ ] **Step 1: Implement `components/providers/simulator-provider.tsx`**
  Poll `GET /api/hmi/live` every `3000ms` (pausing when `document.hidden`). When `isSimulating && !hardwareOnline`, tick `stepSimulatorState` every `1000ms`, maintain a 120-point rolling trend buffer + in-memory ISA alarm queue, and route `dispatchCommand`/`acknowledgeAlarm` locally without calling DB write endpoints. Auto-pause simulation with a toast notice if real hardware comes online.
- [ ] **Step 2: Implement `components/layout/scada-shell.tsx` and `app/(dashboard)/layout.tsx`**
  Build crisp industrial desktop left rail (`HMI Monitor`, `Alarm & Tren`, `Riwayat & DB`, `Diagnostik & Simulasi`, plus `Pengguna` for `admin`) + compact top SCADA status strip (`SPRAYER-01`, `ONLINE`/`OFFLINE`/`SIMULASI LOKAL` pill, live Active Alarm badge, `tabular-nums` WIB clock, Theme toggle, User menu + Keluar) + mobile sticky header and thumb-friendly fixed bottom navigation bar (`100dvh`-safe, `aria-current="page"`).
- [ ] **Step 3: Verify typecheck**
  Run: `pnpm typecheck`
  Expected: Exit code 0.
- [ ] **Step 4: Commit**
  ```bash
  git add components/providers/simulator-provider.tsx components/layout/scada-shell.tsx "app/(dashboard)/layout.tsx"
  git commit -m "feat: add responsive SCADA app shell, live polling, and simulator context"
  ```

---

### Task 8: HMI Monitor & Kendali (`/`) — SVG Process Mimic & Remote Controls

**Files:**
- Create: `components/hmi/process-mimic.tsx`, `components/hmi/temp-zone-strip.tsx`, `components/hmi/remote-control-panel.tsx`, `components/hmi/hmi-dashboard-client.tsx`, `app/(dashboard)/page.tsx`
- Delete/Replace: default `app/page.tsx` (replaced by `app/(dashboard)/page.tsx`)

**Interfaces:**
- Consumes: `useScada()` from `components/providers/simulator-provider.tsx`.

- [ ] **Step 1: Build `components/hmi/process-mimic.tsx`**
  Custom precision-agriculture SVG P&ID mimic using our OKLCH CSS variables (botanical emerald/sage + semantic warning/critical states): pesticide tank with liquid level graphic (`OK` vs `AIR HABIS` alert state), float switch badge (`GPIO 16`), DS18B20 probe indicator (`GPIO 4`), centrifugal pump symbol (`GPIO 27`) with animated flow & mist droplets when `pumpOn === true`, and live mode/countdown footer bar.
- [ ] **Step 2: Build `components/hmi/temp-zone-strip.tsx` and `components/hmi/remote-control-panel.tsx`**
  - `TempZoneStrip`: Large `tabular-nums` °C value + 5-segment zone indicator (`LoLo | Lo | Normal | Hi | HiHi`) + WCAG icon+text status pill.
  - `RemoteControlPanel`: Mode switcher (`Mati` / `Jeda Waktu` / `Jadwal Harian`), Interval editor (`HHH:MM:SS` + `MM:SS`), Schedule editor (1–4 slots `HH:MM` + `MM:SS`), `Pompa Manual` button with 2-step confirmation modal (disabled with clear reason when `waterLow` or offline), `Emergency Stop` button with 2-step confirmation modal, and pending command status pill.
- [ ] **Step 3: Assemble `components/hmi/hmi-dashboard-client.tsx` and `app/(dashboard)/page.tsx`**
  Asymmetric 7/5 desktop grid (stacked on mobile): conditional status/simulator/alarm banner at top, SVG mimic + live telemetry tags on left, remote control panel on right, compact Active Alarms quick-ACK strip + latest 10 system events below. Remove starter `app/page.tsx`.
- [ ] **Step 4: Verify typecheck**
  Run: `pnpm typecheck`
  Expected: Exit code 0.
- [ ] **Step 5: Commit**
  ```bash
  git add -A
  git commit -m "feat: build HMI monitor with SVG process mimic and remote controls"
  ```

---

### Task 9: Alarms, Historian Logs, Diagnostics & Simulator, and Admin Users Pages

**Files:**
- Create: `components/alarms/alarms-client.tsx`, `app/(dashboard)/alarms/page.tsx`
- Create: `components/logs/logs-client.tsx`, `app/(dashboard)/logs/page.tsx`
- Create: `components/diagnostics/diagnostics-client.tsx`, `app/(dashboard)/diagnostics/page.tsx`
- Create: `components/admin/users-client.tsx`, `app/(dashboard)/admin/users/page.tsx`

**Interfaces:**
- Consumes: `useScada()`, `/api/alarms*`, `/api/logs/*`, `/api/export/csv`, `/api/admin/users*`, `requireAdmin()`.

- [ ] **Step 1: Build `/alarms` (`components/alarms/alarms-client.tsx` + `app/(dashboard)/alarms/page.tsx`)**
  Active alarms queue (per-row `ACK` + `ACK Semua`, dual-sourced from simulator when simulating), 5-Zone Temperature Configurator form (`LoLo`, `Lo`, `Hi`, `HiHi`, `Histeresis`) with visual threshold band bar, Recharts Telemetry Trend Chart with shaded alarm zones + time range selector (`1J / 6J / 24J / 7H`), and filterable Persistent Alarm History table (`Riwayat DB Perangkat Keras`) + `Export CSV`.
- [ ] **Step 2: Build `/logs` (`components/logs/logs-client.tsx` + `app/(dashboard)/logs/page.tsx`)**
  Tabbed historian (`Siklus Penyemprotan`, `Log Telemetri`, `Audit Kejadian`) using `@container` responsive tables, date/category filters, pagination, and one-click `Export CSV`.
- [ ] **Step 3: Build `/diagnostics` (`components/diagnostics/diagnostics-client.tsx` + `app/(dashboard)/diagnostics/page.tsx`)**
  Local Simulator control deck (Enable toggle, hardware-first notice, Waveform `Manual/Sinus/Ramp/Step`, Temp slider `0–60°C`, Dry-Run `AIR HABIS` toggle, Sensor `T:ERR` toggle, quick Pump/Mode switches), Typed SCADA Tag Registry table (`SPRAYER_TEMP_C`, `TANK_FLOAT_LOW`, `PUMP_RELAY_OUT`, `OP_MODE`, `SPRAY_REMAINING_S`, `WIFI_IP`, `NTP_SYNCED`, `UPTIME_S`), and ESP32 Sync Packet Trace Console (`[SYNC]`, `[CMD]`, `[ACK]`, `[ERR]` + hardware metadata).
- [ ] **Step 4: Build `/admin/users` (`components/admin/users-client.tsx` + `app/(dashboard)/admin/users/page.tsx`)**
  Server page redirects non-admins to `/`. User directory table, `Tambah Pengguna` dialog (Username, Nama, Kata Sandi, Peran `user`/`admin` — zero email!), `Ubah Kata Sandi` dialog, and `Hapus` confirmation dialog (disabled on self or last admin).
- [ ] **Step 5: Verify full typecheck, lint, and production build**
  Run: `pnpm typecheck; pnpm lint; pnpm build`
  Expected: Exit code 0 across all three commands.
- [ ] **Step 6: Commit**
  ```bash
  git add components/alarms components/logs components/diagnostics components/admin "app/(dashboard)/alarms" "app/(dashboard)/logs" "app/(dashboard)/diagnostics" "app/(dashboard)/admin"
  git commit -m "feat: add alarms, historian logs, tag diagnostics, simulator, and admin pages"
  ```

---

### Task 10: `ESP32_SERVER_COMMS_GUIDE.md` & End-to-End Verification (Supabase + Chrome DevTools MCP)

**Files:**
- Create: `ESP32_SERVER_COMMS_GUIDE.md`

**Interfaces:**
- Documents exact wire contract implemented in `app/api/device/sync/route.ts` and `lib/scada/validation.ts` for the ESP32 firmware agent.

- [ ] **Step 1: Write `ESP32_SERVER_COMMS_GUIDE.md`**
  Include:
  1. Architecture overview & FreeRTOS Core 0 (`NetworkTask`) / Core 1 (`ControlTask`) isolation rules.
  2. Partition & stack requirements (`min_spiffs.csv`, `NETWORK_TASK_STACK_BYTES = 12288`, `ArduinoJson@^7.2.0`).
  3. Authentication (`x-device-key` header), HTTPS TLS setup + local HTTP dev mode, Captive Portal + `include/secrets.h` configuration.
  4. Exact `POST /api/device/sync` JSON request schema, field ranges, `events[]` enum list, `commandAcks[]` semantics, and exact JSON response schema (`commands[]`, `recommendedIntervalMs`).
  5. Bidirectional Last-Write-Wins config reconciliation rules (`checksum` + `localChanged`) and hardware safety precedence (`WTR:LOW` + physical Emergency Stop).
  6. Adaptive polling (`2000ms` active / `5000ms` idle), timeouts (`3s` connect / `4s` read), exponential backoff on error, and offline queue bounds.
  7. Ready-to-run `curl` / PowerShell test commands against local and Vercel deployments.
- [ ] **Step 2: Push schema & seed Supabase database (once user provides `DATABASE_URL` & `DIRECT_URL`)**
  Run: `pnpm db:push; pnpm db:seed`
  Expected: All 11 tables pushed cleanly, `SPRAYER-01`, default `alarm_configs`, and admin user seeded.
- [ ] **Step 3: End-to-end verification (Unit Tests + Simulated ESP32 Sync + Chrome DevTools MCP)**
  - Run `pnpm test; pnpm typecheck; pnpm lint; pnpm build`.
  - Start dev server, verify `POST /api/auth/sign-up/email` returns `403`, verify `POST /api/device/sync` persists telemetry/alarms and delivers queued commands.
  - Use **Chrome DevTools MCP** to inspect desktop (`1440x900`) and mobile (`390x844`) viewports in both light and dark themes across `/login`, `/`, `/alarms`, `/logs`, `/diagnostics` (including Local Simulator Mode), and `/admin/users`, confirming zero console errors and zero broken layouts.
- [ ] **Step 4: Commit**
  ```bash
  git add ESP32_SERVER_COMMS_GUIDE.md
  git commit -m "docs: add ESP32_SERVER_COMMS_GUIDE.md firmware contract"
  ```
