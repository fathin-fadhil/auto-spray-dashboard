# EMQX Cloud Serverless MQTT + Supabase Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework the Next.js dashboard and Supabase PostgreSQL schema so live status/control runs directly over EMQX Cloud Serverless MQTT (WSS `8084` via `mqtt.js`), historical `telemetry_logs` (2-min averaged) and `spray_cycles` are written directly by EMQX Serverless HTTP Webhooks to Supabase PostgREST RPCs, and the dashboard reads history from Supabase via Drizzle.

**Architecture:** Drop `devices` and `device_commands` from `db/schema.ts`, add `tempMinC`/`tempMaxC`/`sampleCount` to `telemetry_logs` and `triggeredByName` to `spray_cycles`, install 3 `service_role`-only Supabase Postgres RPC functions (`ingest_telemetry`, `record_spray_event`, `handle_device_disconnect`), expose authenticated `GET /api/mqtt/config`, replace 3-second polling in `DeviceProvider` with a real-time `mqtt.js` client subscribing to retained `status`/`state`/`config`/`config/desired` and publishing `cmd`/`config/desired`, and remove legacy HTTP device sync routes (`/api/device/*`).

**Tech Stack:** Next.js 16.5.1, React 19.3.1, TypeScript 5, Tailwind CSS v4, `mqtt` (MQTT.js v5), Drizzle ORM + `postgres` driver, Supabase PostgreSQL (PostgREST RPCs), Better Auth 1.7, Zod 4, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-13-emqx-mqtt-architecture-design.md`  
**ESP32 Contract:** `ESP32_MQTT_COMMS_GUIDE.md`

## Global Constraints

- UI copy in Bahasa Indonesia; code, DB identifiers, API routes, comments, and commits in English.
- Zero SCADA/assignment terminology and zero RTC UI mentions (preserve restored `SprayerVisual` SVG + original header metadata).
- EMQX browser credentials (`EMQX_WSS_URL`, `EMQX_WEB_USERNAME`, `EMQX_WEB_PASSWORD`) MUST remain server-only and delivered exclusively through authenticated `GET /api/mqtt/config` (never `NEXT_PUBLIC_*`).
- All 3 Supabase Postgres RPCs (`ingest_telemetry`, `record_spray_event`, `handle_device_disconnect`) MUST revoke execute from `PUBLIC, anon, authenticated` and grant execute ONLY to `service_role` (when `service_role` exists on Supabase).
- Swap `.env.local` from `.env.local.backup` (actual Supabase PostgreSQL connection), drop old tables cleanly, push new Drizzle schema, install RPC functions, and seed admin user before end-to-end verification at `http://10.106.7.90:3000/`.

## Review Focus

- **Malformed or partial MQTT JSON messages:** Browser `mqtt.js` message handlers MUST safely ignore invalid JSON or missing fields on `status`/`state`/`config`/`config/desired` without throwing uncaught React errors. Pinned in Task 2 tests.
- **`config` vs `config/desired` LWW reconciliation:** Browser MUST display `desired` (with `"Menunggu sinkronisasi ESP32"` indicator) when `desired.updatedAt > reported.updatedAt`, and immediately clear the pending indicator and adopt `reported` once ESP32 publishes `reported.updatedAt >= desired.updatedAt`. Pinned in Task 2 tests.
- **Null temperature in 2-min averaged `telemetry` RPC:** `ingest_telemetry` SQL function MUST accept `{"tempC": null, "tempMinC": null, "tempMaxC": null, "sampleCount": 0, "tempValid": false, ...}` and store SQL `NULL` without cast error. Pinned in Task 1 & Task 6 verification.
- **Unconfigured EMQX env vars graceful degradation:** If `EMQX_WSS_URL` / `EMQX_WEB_USERNAME` / `EMQX_WEB_PASSWORD` are not yet set in `.env.local`, `GET /api/mqtt/config` returns `503` with a clear Indonesian message and the dashboard still renders history/UI cleanly without infinite retry spam or console crashes. Pinned in Task 3 tests.
- **Offline safety guards on `cmd` vs `config/desired`:** `START_MANUAL`/`STOP_MANUAL`/`EMERGENCY_STOP` are blocked when ESP32 is offline or `waterLow=true`, while `UPDATE_CONFIG` remains allowed when MQTT broker is connected even if ESP32 is offline (publishing retained `config/desired` with UTC `updatedAt`). Pinned in Task 4 tests.

---

### Task 1: Slim Drizzle Schema to 2 History Tables & Add Supabase RPC SQL Installer

**Files:**
- Modify: `db/schema.ts`
- Modify: `db/seed.ts`
- Create: `db/mqtt-rpc.sql`
- Create: `db/init-mqtt-rpc.ts`
- Modify: `package.json` (add `"db:init-rpc": "tsx db/init-mqtt-rpc.ts"` and install `mqtt`)
- Modify: `tests/db-schema.test.ts`

**Interfaces:**
- Produces in `db/schema.ts`:
  - `DEFAULT_DEVICE_ID = "SPRAYER-01"`, `DEFAULT_SCHEDULE_SLOTS`
  - Better Auth tables: `user`, `session`, `account`, `verification`
  - IoT History tables:
    - `telemetryLogs`: adds `tempMinC: real("temp_min_c")`, `tempMaxC: real("temp_max_c")`, `sampleCount: integer("sample_count").notNull().default(1)`; removes FK to dropped `devices`
    - `sprayCycles`: replaces `triggeredByUserId` FK with `triggeredByName: text("triggered_by_name")`; removes FK to dropped `devices`
  - Removed exports: `devices`, `deviceCommands`
- Produces in `db/mqtt-rpc.sql`:
  - `public.ingest_telemetry(p_device_id text, p_payload jsonb)`
  - `public.record_spray_event(p_device_id text, p_payload jsonb)`
  - `public.handle_device_disconnect(p_device_id text, p_reason text DEFAULT NULL)`
  - Idempotent `REVOKE ALL` from `PUBLIC` (and `anon`/`authenticated` if roles exist) + `GRANT EXECUTE` to `service_role` (if role exists), plus RLS enabled on `telemetry_logs` and `spray_cycles`.

- [ ] **Step 1: Update `tests/db-schema.test.ts` to assert the 2-table history schema and removal of `devices`/`deviceCommands`**

Assert:
- `user`, `session`, `account`, `verification`, `telemetryLogs`, `sprayCycles` are defined.
- `"devices" in schema === false` and `"deviceCommands" in schema === false`.
- `telemetryLogs` has `tempMinC`, `tempMaxC`, `sampleCount`.
- `sprayCycles` has `triggeredByName` and omits `triggeredByUserId`.

- [ ] **Step 2: Run schema test to verify RED**

Run: `pnpm test -- tests/db-schema.test.ts`
Expected: FAIL (`devices` & `deviceCommands` still exported, new columns missing).

- [ ] **Step 3: Install `mqtt`, update `db/schema.ts`, `db/seed.ts`, `package.json`, and create `db/mqtt-rpc.sql` + `db/init-mqtt-rpc.ts`**

- Run `pnpm add mqtt`.
- Update `db/schema.ts` and remove `devices` seeding from `db/seed.ts` (keeps admin seeding only).
- Write `db/mqtt-rpc.sql` with all 3 `CREATE OR REPLACE FUNCTION` definitions and safe `DO $$ ... END $$;` block that grants/revokes `anon`/`authenticated`/`service_role` only when those Supabase roles exist (so the script works on both Supabase Cloud and local Postgres!).
- Write `db/init-mqtt-rpc.ts` that loads `.env.local`, reads `db/mqtt-rpc.sql`, and executes it against `DIRECT_URL ?? DATABASE_URL`.
- Add `"db:init-rpc": "tsx db/init-mqtt-rpc.ts"` to `package.json`.

- [ ] **Step 4: Run schema test to verify GREEN**

Run: `pnpm test -- tests/db-schema.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 1**

```powershell
git add package.json pnpm-lock.yaml db/schema.ts db/seed.ts db/mqtt-rpc.sql db/init-mqtt-rpc.ts tests/db-schema.test.ts
git commit -m "refactor(db): slim schema to history tables and add EMQX Supabase RPC SQL"
```

---

### Task 2: Replace HTTP Sync Helpers with Pure MQTT Protocol & LWW Reconciliation Module

**Files:**
- Create: `lib/sprayer/mqtt-protocol.ts`
- Modify: `lib/sprayer/types.ts`
- Modify: `lib/sprayer/validation.ts`
- Modify: `lib/sprayer/format.ts` (remove unused `formatDeviceClock`)
- Delete: `lib/sprayer/sync-helpers.ts`
- Delete: `lib/sprayer/sync-service.ts`
- Modify: `tests/device-sync.test.ts` (rename/replace with MQTT protocol & LWW tests in `tests/mqtt-protocol.test.ts`)

**Interfaces:**
- Produces in `lib/sprayer/types.ts`:
  - `MqttConnectionState = "connecting" | "connected" | "reconnecting" | "unconfigured" | "error"`
  - `DeviceStatusPayload`, `DeviceStatePayload`, `DeviceConfigPayload` (`SprayerConfigDTO & { updatedAt: number }`)
  - `DeviceSnapshotDTO` (computed in browser from `status` + `state` + reconciled `config`; omits `deviceEpochTime` & `configChecksum`)
  - `TelemetryPointDTO` (adds optional `tempMinC?: number | null`, `tempMaxC?: number | null`, `sampleCount?: number`)
  - `SprayCycleDTO`
- Produces in `lib/sprayer/mqtt-protocol.ts`:
  - `mqttTopics(deviceId: string)` -> `{ status, state, config, configDesired, cmd, telemetry, events }`
  - `parseStatusPayload(raw: string): DeviceStatusPayload | null`
  - `parseStatePayload(raw: string): DeviceStatePayload | null`
  - `parseConfigPayload(raw: string): DeviceConfigPayload | null`
  - `reconcileConfig(reported: DeviceConfigPayload | null, desired: DeviceConfigPayload | null): { active: DeviceConfigPayload | null; syncPending: boolean }`
  - `buildCommandPayload(type: "START_MANUAL" | "STOP_MANUAL" | "EMERGENCY_STOP", actor: string, nowSec?: number): string`
  - `buildDesiredConfigPayload(config: SprayerConfigDTO, nowSec?: number): string`
  - `buildDeviceSnapshot(deviceId: string, status: DeviceStatusPayload | null, state: DeviceStatePayload | null, config: DeviceConfigPayload | null, lastMessageAt: string | null): DeviceSnapshotDTO`

- [ ] **Step 1: Create `tests/mqtt-protocol.test.ts` covering all parsers, malformed JSON resilience, `reconcileConfig` LWW cases, and payload builders**

Assertions:
- `mqttTopics("SPRAYER-01")` returns exact topics from spec.
- `parseStatusPayload`, `parseStatePayload`, `parseConfigPayload` return `null` on invalid JSON or out-of-range fields (never throw).
- `parseStatePayload` accepts `tempC: null, tempValid: false`.
- `reconcileConfig`:
  - `desired.updatedAt > reported.updatedAt` -> returns `{ active: desired, syncPending: true }`.
  - `reported.updatedAt >= desired.updatedAt` -> returns `{ active: reported, syncPending: false }`.
  - `reported === null, desired !== null` -> returns `{ active: desired, syncPending: true }`.
- `buildCommandPayload("START_MANUAL", "Admin", 1797112000)` produces exact JSON.
- `buildDesiredConfigPayload` includes `updatedAt` and 4 slots.

- [ ] **Step 2: Run `tests/mqtt-protocol.test.ts` to verify RED**

Run: `pnpm test -- tests/mqtt-protocol.test.ts`
Expected: FAIL (cannot find `@/lib/sprayer/mqtt-protocol`).

- [ ] **Step 3: Implement `lib/sprayer/mqtt-protocol.ts`, update `types.ts`/`validation.ts`/`format.ts`, and delete `sync-helpers.ts`, `sync-service.ts`, `tests/device-sync.test.ts`**

- [ ] **Step 4: Run `tests/mqtt-protocol.test.ts` to verify GREEN**

Run: `pnpm test -- tests/mqtt-protocol.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```powershell
git add lib/sprayer tests/mqtt-protocol.test.ts
git rm lib/sprayer/sync-helpers.ts lib/sprayer/sync-service.ts tests/device-sync.test.ts
git commit -m "feat(mqtt): add MQTT topic protocol parsers, builders, and config LWW reconciliation"
```

---

### Task 3: Add `GET /api/mqtt/config`, Update History/CSV Routes, Remove `/api/device/*`

**Files:**
- Create: `app/api/mqtt/config/route.ts`
- Modify: `app/api/history/cycles/route.ts`
- Modify: `app/api/history/telemetry/route.ts`
- Modify: `app/api/history/reset/route.ts`
- Modify: `app/api/export/csv/route.ts`
- Modify: `proxy.ts` (remove unused `api/device/sync` exclusion)
- Modify: `.env.example` (document `EMQX_WSS_URL`, `EMQX_WEB_USERNAME`, `EMQX_WEB_PASSWORD`; remove `DEVICE_API_KEY`)
- Delete: `app/api/device/sync/route.ts`
- Delete: `app/api/device/live/route.ts`
- Delete: `app/api/device/commands/route.ts`
- Modify: `tests/api-routes.test.ts`

**Interfaces:**
- Produces `GET /api/mqtt/config`:
  - Unauthenticated -> `401`
  - Missing `EMQX_WSS_URL` / `EMQX_WEB_USERNAME` / `EMQX_WEB_PASSWORD` -> `503 { error: "Konfigurasi broker MQTT belum diatur di server." }`
  - Authenticated & configured -> `200 { brokerUrl, username, password, deviceId, clientId }` (with `Cache-Control: no-store`)
- Updated `GET /api/history/cycles`: selects `sprayCycles.triggeredByName` directly (no `user` join).
- Updated `GET /api/history/telemetry`: returns `tempMinC`, `tempMaxC`, `sampleCount`.
- Updated `POST /api/history/reset`: deletes `telemetryLogs` + `sprayCycles` only (no `devices` or `deviceCommands`!).
- Updated `GET /api/export/csv`: `cycles` uses `triggeredByName`; `telemetry` includes `Suhu Rata-rata (C)`, `Suhu Min (C)`, `Suhu Max (C)`, `Sampel`.

- [ ] **Step 1: Update `tests/api-routes.test.ts` to test `GET /api/mqtt/config` (401, 503 unconfigured, 200 with unique `clientId`) and updated `GET /api/export/csv`**

- [ ] **Step 2: Run `tests/api-routes.test.ts` to verify RED**

Run: `pnpm test -- tests/api-routes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `app/api/mqtt/config/route.ts`, update history/csv/proxy/.env.example, delete `app/api/device/*`**

- [ ] **Step 4: Run full Vitest suite to verify GREEN**

Run: `pnpm test`
Expected: PASS across all test suites.

- [ ] **Step 5: Commit Task 3**

```powershell
git add app/api/mqtt app/api/history app/api/export/csv/route.ts proxy.ts .env.example tests/api-routes.test.ts
git rm -r app/api/device
git commit -m "feat(api): add /api/mqtt/config and remove legacy HTTP device sync routes"
```

---

### Task 4: Rework `DeviceProvider` to Live `mqtt.js` (WSS) + History Fetch & Update UI

**Files:**
- Modify: `components/providers/device-provider.tsx`
- Modify: `components/layout/app-shell.tsx` (show broker connecting/reconnecting hint cleanly if MQTT disconnected)
- Modify: `components/dashboard/control-panel.tsx` (replace `pendingCommands` prop with `configSyncPending: boolean`, `mqttConnected: boolean`; keep offline config editing enabled when `mqttConnected`!)
- Modify: `components/dashboard/dashboard-client.tsx` (surface `mqttState` notice if unconfigured/error; show offline config banner note)
- Modify: `components/history/history-client.tsx` (display min–max temperature range in table/tooltip if present)

**Interfaces:**
- Produces in `components/providers/device-provider.tsx`:
  - `useDevice()` returning `{ user, device, mqttState, mqttError, configSyncPending, recentTelemetry, recentCycles, loading, sendCommand, refreshHistory }`

- [ ] **Step 1: Implement `DeviceProvider` using `mqtt` (browser WSS)**

Key details:
- Fetch `GET /api/mqtt/config` + initial `recentTelemetry` (60 pts) & `recentCycles` (5 rows) on mount.
- If `GET /api/mqtt/config` returns `503`, set `mqttState = "unconfigured"` + `mqttError`, still finish `loading = false` so the dashboard & `/history` remain usable without error loops.
- Otherwise connect `mqtt.connect(cfg.brokerUrl, { username, password, clientId, protocolVersion: 4, clean: true, reconnectPeriod: 3000, keepalive: 30 })`, subscribe to `status`, `state`, `config`, `config/desired`, parse payloads via `lib/sprayer/mqtt-protocol.ts`, reconcile config via `reconcileConfig`, and rebuild `device` snapshot via `buildDeviceSnapshot`.
- `sendCommand`:
  - `START_MANUAL` / `STOP_MANUAL` / `EMERGENCY_STOP`: reject with toast if `!mqttConnected || !device.isOnline` (or `waterLow` for `START_MANUAL`); publish QoS 1 non-retained to `cmd`.
  - `UPDATE_CONFIG` / `SET_MODE`: reject with toast only if `!mqttConnected`; publish QoS 1 **retained** to `config/desired` with `updatedAt: Math.floor(Date.now() / 1000)` and optimistically update local `desiredConfig`.
- When `state.pumpOn` transitions `true -> false`, refresh `recentCycles` & `recentTelemetry` after 1500 ms.
- Clean up `client.end(true)` on unmount.

- [ ] **Step 2: Update `AppShell`, `ControlPanel`, `DashboardClient`, and `HistoryClient`**

- `ControlPanel`: accept `configSyncPending` & `mqttConnected`; allow saving config when `mqttConnected` (even if ESP32 is offline, with helper copy `"Pengaturan akan diterapkan saat ESP32 kembali online"` when offline); show `"Menunggu sinkronisasi ESP32..."` spinner badge while `configSyncPending` is true.
- `DashboardClient`: pass `configSyncPending` & `mqttState === "connected"` to `ControlPanel`; show clean warning banner if `mqttState === "unconfigured"` or `"error"`.
- `HistoryClient`: call `refreshHistory()` after reset; show optional min/max temp range in tooltip & table when `tempMinC`/`tempMaxC` differ from `tempC`.

- [ ] **Step 3: Run full static verification (`next typegen`, `typecheck`, `lint`, `test`, `build`)**

Run: `if (Test-Path .next) { Remove-Item -Recurse -Force .next }; pnpm exec next typegen; pnpm typecheck; pnpm lint; pnpm test; pnpm build`
Expected: All exit `0`.

- [ ] **Step 4: Commit Task 4**

```powershell
git add components/providers/device-provider.tsx components/layout/app-shell.tsx components/dashboard/control-panel.tsx components/dashboard/dashboard-client.tsx components/history/history-client.tsx
git commit -m "feat(ui): switch dashboard to real-time EMQX MQTT over WebSockets"
```

---

### Task 5: Swap `.env.local` to Supabase Backup, Re-Initialize Supabase Tables & RPCs, and Verify with Chrome DevTools

**Files:**
- Modify (gitignored): `.env.local` (copied from `.env.local.backup`, preserving any EMQX vars if already present)
- Delete: `ESP32_SERVER_COMMS_GUIDE.md` (superseded by `ESP32_MQTT_COMMS_GUIDE.md`)

- [ ] **Step 1: Swap `.env.local` from `.env.local.backup` (and save current local Postgres `.env.local` to `.env.local.localpg` just in case)**

Never print secret values to output! Verify only which variable keys exist (`DATABASE_URL`, `DIRECT_URL`, `EMQX_WSS_URL`, etc.).

- [ ] **Step 2: Drop old tables on Supabase PostgreSQL, push slimmed Drizzle schema, install RPC functions, and seed admin**

Run:
1. Drop obsolete tables (`alarms`, `alarm_configs`, `system_events`, `device_commands`, `devices`, `telemetry_logs`, `spray_cycles`) cleanly while preserving Better Auth (`user`, `session`, `account`, `verification`) — or recreate `telemetry_logs` + `spray_cycles` fresh!
2. `pnpm exec drizzle-kit push --force`
3. `pnpm db:init-rpc` (installs `ingest_telemetry`, `record_spray_event`, `handle_device_disconnect` + `service_role`-only grants + RLS)
4. `pnpm db:seed` (ensures admin account)

- [ ] **Step 3: Smoke-test all 3 Supabase Postgres RPCs directly against Supabase**

Execute a quick `tsx` test against Supabase Postgres verifying:
- `SELECT public.ingest_telemetry('SPRAYER-01', '{"tempC":29.4,"tempMinC":29.1,"tempMaxC":29.7,"sampleCount":120,"tempValid":true,"waterLow":false,"pumpOn":false,"mode":"SCHEDULE","uptimeSec":100}'::jsonb)` inserts 1 row cleanly.
- `SELECT public.ingest_telemetry('SPRAYER-01', '{"tempC":null,"tempMinC":null,"tempMaxC":null,"sampleCount":0,"tempValid":false,"waterLow":false,"pumpOn":false,"mode":"OFF","uptimeSec":220}'::jsonb)` inserts SQL `NULL` cleanly (no cast error!).
- `record_spray_event` (`MANUAL_STARTED` then `MANUAL_STOPPED`) opens and closes a `spray_cycles` row with `triggered_by_name` and `duration_sec`.
- `handle_device_disconnect` marks an `ACTIVE` cycle as `INTERRUPTED`.
- Clean up smoke-test rows if desired (or leave 1 sample row to view on `/history`).

- [ ] **Step 4: Restart dev server with new Supabase `.env.local` & verify via Chrome DevTools at `http://10.106.7.90:3000/`**

- Verify `/login` → `/` → `/history` (reads live Supabase data!) → `/admin/users`.
- If `EMQX_WSS_URL` / `EMQX_WEB_USERNAME` / `EMQX_WEB_PASSWORD` are configured, verify live WSS connection + real-time MQTT publish/subscribe; if not configured yet, verify graceful `"Broker MQTT belum dikonfigurasi"` state with zero unhandled errors and clean history reads from Supabase!
- Check `list_console_messages` & `list_network_requests` for zero 500s / zero React errors.

- [ ] **Step 5: Remove superseded `ESP32_SERVER_COMMS_GUIDE.md`, commit final docs/cleanup, and run final `typecheck` + `lint` + `test`**

```powershell
git rm ESP32_SERVER_COMMS_GUIDE.md
git add ESP32_MQTT_COMMS_GUIDE.md docs/superpowers/specs/2026-12-13-emqx-mqtt-architecture-design.md docs/superpowers/plans/2026-12-13-emqx-mqtt-dashboard.md
git commit -m "docs(mqtt): add EMQX Serverless architecture spec, plan, and ESP32 MQTT handoff guide"
```
