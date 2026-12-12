# Auto-Sprayer IoT Dashboard Simplification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Simplify the PPAI SCADA assignment dashboard into a lean, everyday IoT web dashboard for the ESP32 Auto-Sprayer (with DS1307 RTC time display), dropping simulator, ISA alarms/ACK, 5-zone temperature bands, diagnostics, and noisy audit logs while keeping `POST /api/device/sync` 100% compatible with `esp-auto-sprayer`.

**Architecture:** Replace `lib/scada/*` with a compact `lib/sprayer/*` domain layer, slim Drizzle schema to 4 IoT tables (`devices`, `telemetry_logs`, `spray_cycles`, `device_commands`) plus existing Better Auth tables, expose clean `/api/device/*` and `/api/history/*` routes alongside wire-compatible `/api/device/sync`, and rebuild the UI around 3 screens (`/`, `/history`, `/admin/users`) using the existing OKLCH botanical palette.

**Tech Stack:** Next.js 16.5.1 (App Router, `cacheComponents: true`, `proxy.ts`), React 19.3.1, TypeScript 5, Tailwind CSS v4, shadcn/ui, Recharts 3, Drizzle ORM + PostgreSQL (`postgres` driver), Better Auth 1.7, Zod 4, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-13-iot-dashboard-simplification-design.md`

## Global Constraints

- UI copy in Bahasa Indonesia; code, DB identifiers, API routes, comments, and commits in English.
- Zero SCADA/assignment terminology (`SCADA`, `HMI`, `ACK`, `LoLo/Lo/Hi/HiHi`, `Simulasi`, `Tag Registry`, `Historian`) in visible UI or new code identifiers.
- `POST /api/device/sync` request/response JSON wire contract and `x-device-key` auth MUST remain 100% compatible with `esp-auto-sprayer/src/cloud_sync.cpp` (firmware v2.0.0, zero reflashing).
- Preserve exact OKLCH theme palette (`--text`, `--background`, `--primary`, `--secondary`, `--accent`) for both light and dark themes, `Plus Jakarta Sans` + `JetBrains Mono` fonts, and WCAG non-color status cues.
- Preserve Better Auth username/password login, closed `/sign-up*` block, and `/admin/users` RBAC guards.
- Local PostgreSQL database schema re-pushed via `drizzle-kit push` and seeded via `pnpm db:seed`; end-to-end browser verification performed with Chrome DevTools MCP at `http://10.106.7.90:3000/`.

## Review Focus

- **Unset/zero RTC `epochTime`:** When ESP32 boots with unset DS1307 RTC (`epochTime` omitted or `< 1_704_067_200` / 2024-01-01), `devices.deviceEpochTime` and `formatDeviceClock()` must display `"Belum diatur"` instead of `1970-01-01`. Pinned in Task 1 & Task 2 tests.
- **Full ESP32 v2.0.0 sync payload compatibility:** `deviceSyncRequestSchema` must accept real `esp-auto-sprayer` payloads (including `telemetry.epochTime`, `events`, `commandAcks`, `config`, `network`) without failing after alarm/event tables are removed. Pinned in Task 2 tests.
- **Remote control safety & LWW config reconciliation:** `START_MANUAL` returns `409` when device is offline or `waterLow === true`; pending `UPDATE_CONFIG`/`SET_MODE` prevents stale device config from overwriting web edits until acked. Pinned in Task 2 & Task 3 tests.
- **Telemetry throttling without `tempZone`:** `shouldRecordTelemetry()` triggers on `pumpOn`/`waterLow`/`mode`/`tempValid` changes or `10s` active / `30s` idle. Pinned in Task 2 tests.
- **Export & Reset safety after table drops:** `GET /api/export/csv` only queries `spray_cycles` or `telemetry_logs` (fallback to `telemetry` for unknown types) and `POST /api/history/reset` clears IoT history without touching Better Auth `user`/`session`/`account`/`verification`. Pinned in Task 3 tests.

---

### Task 1: Slim Database Schema, Seed Script & CSS Status Tokens

**Files:**
- Modify: `db/schema.ts`
- Modify: `db/seed.ts`
- Modify: `app/globals.css`
- Modify: `tests/db-schema.test.ts`

**Interfaces:**
- Produces in `db/schema.ts`:
  - `DEFAULT_DEVICE_ID = "SPRAYER-01"`
  - `DEFAULT_SCHEDULE_SLOTS: ScheduleSlotRecord[]`
  - Better Auth tables: `user`, `session`, `account`, `verification`
  - IoT tables: `devices` (with `deviceEpochTime: bigint("device_epoch_time", { mode: "number" })`, no `tempZone`), `telemetryLogs` (no `tempZone`), `sprayCycles`, `deviceCommands`
  - Removed exports: `DEFAULT_ALARM_THRESHOLDS`, `alarmConfigs`, `alarms`, `systemEvents`
- Produces in `app/globals.css`:
  - `--status-ok` / `--status-ok-bg`, `--status-warn` / `--status-warn-bg`, `--status-danger` / `--status-danger-bg` (mapped in `@theme inline` to `--color-status-*`), replacing `--alarm-*` tokens.

- [ ] **Step 1: Update `tests/db-schema.test.ts` to assert the slimmed 4-table IoT schema and `deviceEpochTime` column**

```ts
import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";

describe("Drizzle PostgreSQL schema (simplified IoT)", () => {
  it("exports Better Auth and 4 lean IoT tables, and removes SCADA tables", () => {
    expect(schema.user).toBeDefined();
    expect(schema.session).toBeDefined();
    expect(schema.account).toBeDefined();
    expect(schema.verification).toBeDefined();
    expect(schema.devices).toBeDefined();
    expect(schema.telemetryLogs).toBeDefined();
    expect(schema.sprayCycles).toBeDefined();
    expect(schema.deviceCommands).toBeDefined();

    expect("alarms" in schema).toBe(false);
    expect("alarmConfigs" in schema).toBe(false);
    expect("systemEvents" in schema).toBe(false);
  });

  it("includes deviceEpochTime on devices and omits tempZone from devices and telemetryLogs", () => {
    const devCols = getTableColumns(schema.devices);
    const logCols = getTableColumns(schema.telemetryLogs);
    expect(devCols.deviceEpochTime).toBeDefined();
    expect("tempZone" in devCols).toBe(false);
    expect("tempZone" in logCols).toBe(false);
  });

  it("defines valid default device ID and 4 schedule slots", () => {
    expect(schema.DEFAULT_DEVICE_ID).toBe("SPRAYER-01");
    expect(schema.DEFAULT_SCHEDULE_SLOTS).toHaveLength(4);
  });
});
```

- [ ] **Step 2: Run schema test to confirm it fails against the old SCADA schema**

Run: `pnpm test -- tests/db-schema.test.ts`
Expected: FAIL (`"alarms" in schema` is `true`, `devCols.deviceEpochTime` is `undefined`).

- [ ] **Step 3: Update `db/schema.ts`, `db/seed.ts`, and `app/globals.css`**

- In `db/schema.ts`: remove `DEFAULT_ALARM_THRESHOLDS`, `alarmConfigs`, `alarms`, `systemEvents`, and both `tempZone` columns; add `deviceEpochTime: bigint("device_epoch_time", { mode: "number" })` (nullable) to `devices`.
- In `db/seed.ts`: remove `alarmConfigs` seeding and update `SEED_ADMIN_NAME` fallback from `"Administrator SCADA"` to `"Administrator"` and log message to `[seed] Device SPRAYER-01 ensured.`.
- In `app/globals.css`: replace `--alarm-lolo`/`--alarm-lo`/`--alarm-normal`/`--alarm-hi`/`--alarm-hihi` (and `-bg` + `@theme inline` mappings) with `--status-ok`, `--status-warn`, `--status-danger` and their `-bg` pairs across `:root`, dark media query, `[data-theme="light"]`, and `[data-theme="dark"]`, keeping exact `--text`, `--background`, `--primary`, `--secondary`, `--accent` OKLCH values. Rename `.scada-table-wrap` to `.data-table-wrap`.

- [ ] **Step 4: Run schema test to verify it passes**

Run: `pnpm test -- tests/db-schema.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 5: Commit Task 1**

```powershell
git add db/schema.ts db/seed.ts app/globals.css tests/db-schema.test.ts
git commit -m "refactor(db): simplify schema to 4 IoT tables and add deviceEpochTime"
```

---

### Task 2: Replace `lib/scada/*` with Clean `lib/sprayer/*` Domain Layer

**Files:**
- Create: `lib/sprayer/types.ts`
- Create: `lib/sprayer/validation.ts`
- Create: `lib/sprayer/sync-helpers.ts`
- Create: `lib/sprayer/format.ts`
- Create: `lib/sprayer/sync-service.ts`
- Delete: `lib/scada/alarm-engine.ts`
- Delete: `lib/scada/simulator-engine.ts`
- Delete: `lib/scada/types.ts`
- Delete: `lib/scada/validation.ts`
- Delete: `lib/scada/sync-helpers.ts`
- Delete: `lib/scada/format.ts`
- Delete: `lib/scada/sync-service.ts`
- Delete: `tests/scada-engine.test.ts`
- Modify: `tests/device-sync.test.ts`

**Interfaces:**
- Produces in `lib/sprayer/types.ts`:
  - `SprayerMode`, `CommandType`, `CommandStatus`, `HardwareEventType`, `ScheduleSlotDTO`, `SprayerConfigDTO`
  - `DeviceSnapshotDTO` (adds `deviceEpochTime: number | null`, omits `tempZone`)
  - `PendingCommandDTO`, `TelemetryPointDTO` (omits `tempZone`), `SprayCycleDTO`, `LiveDeviceResponse` (`{ device, pendingCommands, recentTelemetry, recentCycles, serverTime }`)
- Produces in `lib/sprayer/validation.ts`:
  - `sprayerModeSchema`, `scheduleSlotSchema`, `sprayerConfigSchema`, `hardwareEventSchema`, `commandAckSchema`, `deviceSyncRequestSchema`, `commandCreateSchema`, `type DeviceSyncRequest`, `type CommandCreateInput`
- Produces in `lib/sprayer/sync-helpers.ts`:
  - `DEVICE_ONLINE_WINDOW_MS = 30_000`, `ORPHAN_CYCLE_OFFLINE_MS = 60_000`, `MIN_VALID_RTC_EPOCH = 1_704_067_200` (2024-01-01T00:00:00Z)
  - `verifyDeviceApiKey(provided: string | null, expected: string | undefined): boolean`
  - `shouldAcceptDeviceConfig(hasPendingConfigCmd: boolean): boolean`
  - `isCommandExpired(type: CommandType, createdAt: Date, now?: Date): boolean`
  - `isDeviceOnline(lastSeenAt: Date | null | undefined, now?: Date): boolean`
  - `normalizeRtcEpoch(epochTime: number | null | undefined): number | null`
  - `shouldRecordTelemetry(lastLog: TelemetryLogSummary | null, current: TelemetrySample, nowMs: number): boolean`
- Produces in `lib/sprayer/format.ts`:
  - `formatDurationHms`, `formatDurationMs`, `formatUptime`, `formatDateTimeId`, `formatTimeId`, `modeLabelId`, `formatDeviceClock(epochSec: number | null, tzOffsetSec: number, tzLabel?: string | null): string`
- Produces in `lib/sprayer/sync-service.ts`:
  - `ensureDevice(deviceId: string)`
  - `checkOrphanCycles(deviceId: string)` (replaces `checkAndMarkDeviceOffline`, closes orphan `ACTIVE` cycles > 60s offline, returns `{ online, device }`)
  - `processDeviceSync(req: DeviceSyncRequest): Promise<DeviceSyncResponse>`

- [ ] **Step 1: Write updated unit tests in `tests/device-sync.test.ts`**

Test assertions to include:
- `verifyDeviceApiKey` timing-safe checks (existing assertions).
- `shouldAcceptDeviceConfig`, `isCommandExpired`, `isDeviceOnline` (existing assertions).
- `normalizeRtcEpoch`: returns `null` for `undefined`, `null`, `0`, `1_000_000_000` (pre-2024); returns epoch number for `1_797_100_000`.
- `formatDeviceClock`: returns `"Belum diatur"` when `epochSec` is `null` or `< 1_704_067_200`; formats valid UTC epoch shifted by `tzOffsetSec` (e.g., `1_765_584_000` + `25200` WIB -> `"13/12/25 07:00 WIB+07"` or matching `DD/MM/YY HH:MM`).
- `shouldRecordTelemetry`: returns `true` when `lastLog` is `null`, on `pumpOn`/`waterLow`/`mode`/`tempValid` change, after `>= 10_000ms` with `pumpOn: true`, after `>= 30_000ms` when idle; returns `false` at `9_000ms` active or `29_000ms` idle with unchanged state.
- `deviceSyncRequestSchema`: parses a full realistic ESP32 v2.0.0 JSON payload including `telemetry.epochTime`, `events`, `commandAcks`, `config`, `network`.

- [ ] **Step 2: Run `tests/device-sync.test.ts` to verify it fails before `lib/sprayer/*` exists**

Run: `pnpm test -- tests/device-sync.test.ts`
Expected: FAIL (cannot resolve `@/lib/sprayer/...`).

- [ ] **Step 3: Create `lib/sprayer/{types,validation,sync-helpers,format,sync-service}.ts` and delete `lib/scada/*` + `tests/scada-engine.test.ts`**

- `lib/sprayer/sync-service.ts`:
  - `ensureDevice(deviceId)`: select or insert default `SPRAYER-01` row in `devices`.
  - `checkOrphanCycles(deviceId)`: calls `ensureDevice`, computes `online = isDeviceOnline(device.lastSeenAt, now)`, closes any `sprayCycles` where `outcome = 'ACTIVE'` if offline > `ORPHAN_CYCLE_OFFLINE_MS`, returns `{ online, device }`.
  - `processDeviceSync(req)`:
    1. Expire stale open `deviceCommands`.
    2. Apply `req.commandAcks` to `deviceCommands` (`ACKED`/`REJECTED`, `ackedAt = now`).
    3. Compute `acceptDeviceConfig` via `shouldAcceptDeviceConfig`.
    4. Compute `normalizedEpoch = normalizeRtcEpoch(req.telemetry.epochTime)`.
    5. Update `devices` row (telemetry + network + `deviceEpochTime: normalizedEpoch ?? (req.network?.timeSynced === false ? null : device.deviceEpochTime)` + config if `acceptDeviceConfig`).
    6. Process `req.events` (and `pumpOn` toggle fallback) to open/close `sprayCycles`.
    7. Throttled insert into `telemetryLogs` via `shouldRecordTelemetry`.
    8. Mark remaining `PENDING` commands as `DELIVERED` and return `{ ok: true, serverTime, recommendedIntervalMs, commands }`.
- Delete all files under `lib/scada/` and `tests/scada-engine.test.ts`.

- [ ] **Step 4: Run tests to verify `lib/sprayer/*` passes**

Run: `pnpm test -- tests/device-sync.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```powershell
git add lib/sprayer tests/device-sync.test.ts
git rm -r lib/scada tests/scada-engine.test.ts
git commit -m "refactor(core): replace lib/scada with lean lib/sprayer domain layer"
```

---

### Task 3: Simplify API Routes (`/api/device/*`, `/api/history/*`, `/api/export/csv`)

**Files:**
- Modify: `app/api/device/sync/route.ts`
- Create: `app/api/device/live/route.ts`
- Create: `app/api/device/commands/route.ts`
- Create: `app/api/history/cycles/route.ts`
- Create: `app/api/history/telemetry/route.ts`
- Create: `app/api/history/reset/route.ts`
- Modify: `app/api/export/csv/route.ts`
- Delete: `app/api/alarms/route.ts`
- Delete: `app/api/alarms/ack/route.ts`
- Delete: `app/api/alarms/config/route.ts`
- Delete: `app/api/hmi/live/route.ts`
- Delete: `app/api/hmi/commands/route.ts`
- Delete: `app/api/logs/cycles/route.ts`
- Delete: `app/api/logs/telemetry/route.ts`
- Delete: `app/api/logs/events/route.ts`
- Delete: `app/api/logs/reset/route.ts`
- Create: `tests/api-routes.test.ts`

**Interfaces:**
- Consumes: `lib/sprayer/*`, `db/schema.ts`, `lib/auth-guard.ts`, `lib/csv.ts`
- Produces HTTP API:
  - `POST /api/device/sync` -> `DeviceSyncResponse` (200) | 400 | 401
  - `GET /api/device/live` -> `LiveDeviceResponse` (200) | 401
  - `POST /api/device/commands` -> `{ ok: true, command }` (201) | 400 | 401 | 409
  - `GET /api/history/cycles` -> `{ cycles: SprayCycleDTO[] }`
  - `GET /api/history/telemetry` -> `{ logs: TelemetryPointDTO[] }`
  - `POST /api/history/reset` -> `{ ok: true, deleted: { telemetryLogs, sprayCycles, deviceCommands } }`
  - `GET /api/export/csv?type=cycles|telemetry` -> `text/csv; charset=utf-8` (unknown `type` falls back to `telemetry`)

- [ ] **Step 1: Write unit/handler tests in `tests/api-routes.test.ts`**

Test assertions (mocking `@/lib/auth-guard` and `@/db` / `@/lib/sprayer/sync-service`):
- `POST /api/device/sync`: returns `401` on invalid `x-device-key`, `400` on invalid JSON/schema, `200` with `DeviceSyncResponse` on valid ESP32 payload.
- `POST /api/device/commands`: returns `409` for `START_MANUAL` when device is offline; returns `409` for `START_MANUAL` when `waterLow === true`.
- `GET /api/export/csv`: returns `401` when unauthenticated; for `type=unknown` falls back to `autosprayer_telemetry_*.csv` filename and never references `alarms` or `events`.

- [ ] **Step 2: Run new API tests to verify they fail before route refactor**

Run: `pnpm test -- tests/api-routes.test.ts`
Expected: FAIL (missing `/api/device/commands` or old imports).

- [ ] **Step 3: Implement the simplified API routes and remove old `/api/alarms`, `/api/hmi`, `/api/logs` routes**

- Update `app/api/device/sync/route.ts` to import from `@/lib/sprayer/*`.
- Create `app/api/device/live/route.ts`: calls `checkOrphanCycles(DEFAULT_DEVICE_ID)`, queries `pendingCommands` (limit 10), `recentTelemetry` (last 60 reversed chronologically), and `recentCycles` (last 5 joined with `user.name`), returns `LiveDeviceResponse` including `device.deviceEpochTime`.
- Create `app/api/device/commands/route.ts`: same validation + `409` offline/dry-run guard + config command superseding + optimistic `devices` config update, without inserting into dropped `systemEvents`.
- Create `app/api/history/cycles/route.ts` and `app/api/history/telemetry/route.ts` (omit `tempZone`).
- Create `app/api/history/reset/route.ts`: transactionally deletes `telemetryLogs`, `sprayCycles`, `deviceCommands` and resets `devices` snapshot (including `deviceEpochTime: null`), preserving Better Auth tables.
- Update `app/api/export/csv/route.ts`: support `type=cycles` and `type=telemetry` (default fallback), removing `alarms`, `events`, and `Zona Suhu` column.
- Delete `app/api/alarms/*`, `app/api/hmi/*`, `app/api/logs/*`.

- [ ] **Step 4: Run all Vitest tests**

Run: `pnpm test`
Expected: PASS across all test suites.

- [ ] **Step 5: Commit Task 3**

```powershell
git add app/api/device app/api/history app/api/export/csv/route.ts tests/api-routes.test.ts
git rm -r app/api/alarms app/api/hmi app/api/logs
git commit -m "refactor(api): streamline endpoints to /api/device and /api/history"
```

---

### Task 4: Build Lean `DeviceProvider`, `AppShell` & Clean `/login` Copy

**Files:**
- Create: `components/providers/device-provider.tsx`
- Create: `components/layout/app-shell.tsx`
- Modify: `app/(dashboard)/layout.tsx`
- Modify: `app/layout.tsx`
- Modify: `app/login/page.tsx`
- Delete: `components/providers/simulator-provider.tsx`
- Delete: `components/layout/scada-shell.tsx`
- Delete: `components/ui/slider.tsx`
- Delete: `components/ui/switch.tsx`

**Interfaces:**
- Consumes: `LiveDeviceResponse`, `CommandCreateInput` from `lib/sprayer/*`, `SessionUser` from `lib/auth-guard.ts`
- Produces in `components/providers/device-provider.tsx`:
  - `DeviceProvider({ user, children })`
  - `useDevice()` returning `{ user, live, device, pendingCommands, recentTelemetry, recentCycles, loading, sendCommand, refreshLive }`
- Produces in `components/layout/app-shell.tsx`:
  - `AppShell({ children })` with 3 nav items (`/` Dashboard, `/history` Riwayat, `/admin/users` Pengguna [admin only]), clean `Online`/`Offline` status pill, WIB clock, theme toggle, user menu + logout.

- [ ] **Step 1: Create `components/providers/device-provider.tsx`**

- Non-overlapping 3-second polling of `GET /api/device/live` (pauses when `document.hidden`, resumes immediately on `visibilitychange`).
- `sendCommand(cmd)` posts to `POST /api/device/commands`, shows clean Indonesian Sonner toast on success/error, and calls `refreshLive()`.
- Zero simulator state, zero alarm ACK handlers.

- [ ] **Step 2: Create `components/layout/app-shell.tsx` and update `app/(dashboard)/layout.tsx`, `app/layout.tsx`, `app/login/page.tsx`**

- `AppShell`: desktop left rail (`w-56`) + sticky top header + mobile bottom nav bar. Status pill uses `bg-status-ok-bg text-status-ok` when online and `bg-muted text-muted-foreground` when offline. No alarm counter pill, no simulator banner.
- `app/(dashboard)/layout.tsx`: wrap children in `DeviceProvider` + `AppShell`, fallback text `"Memuat sesi..."`.
- `app/layout.tsx`: update `<title>` / metadata from SCADA wording to `"AutoSprayer IoT — Dashboard ESP32"`.
- `app/login/page.tsx`: replace `"AutoSprayer SCADA"` / `"HMI/SCADA Web"` with `"AutoSprayer IoT"` / `"Panel IoT ESP32"`, and replace `border-alarm-hihi/40 bg-alarm-hihi-bg text-alarm-hihi` with `border-status-danger/40 bg-status-danger-bg text-status-danger`.
- Remove `components/providers/simulator-provider.tsx`, `components/layout/scada-shell.tsx`, and unused `components/ui/slider.tsx`, `components/ui/switch.tsx`.

- [ ] **Step 3: Verify TypeScript compilation for layout/shell/provider layer (or check after Task 5/6)**

Wait to run full `pnpm typecheck` once pages are wired in Tasks 5–6, or verify no stray imports to deleted `simulator-provider` / `scada-shell` remain in touched files.

- [ ] **Step 4: Commit Task 4**

```powershell
git add components/providers/device-provider.tsx components/layout/app-shell.tsx app/\(dashboard\)/layout.tsx app/layout.tsx app/login/page.tsx
git rm components/providers/simulator-provider.tsx components/layout/scada-shell.tsx components/ui/slider.tsx components/ui/switch.tsx
git commit -m "refactor(ui): replace SCADA shell and simulator provider with lean IoT shell"
```

---

### Task 5: Build Simplified Main Dashboard (`/`) with RTC Clock & Remote Controls

**Files:**
- Create: `components/dashboard/status-cards.tsx`
- Create: `components/dashboard/temp-mini-chart.tsx`
- Create: `components/dashboard/control-panel.tsx`
- Create: `components/dashboard/dashboard-client.tsx`
- Modify: `app/(dashboard)/page.tsx`
- Delete: `components/hmi/hmi-dashboard-client.tsx`
- Delete: `components/hmi/process-mimic.tsx`
- Delete: `components/hmi/remote-control-panel.tsx`
- Delete: `components/hmi/temp-zone-strip.tsx`

**Interfaces:**
- Consumes: `useDevice()` from `components/providers/device-provider.tsx`, formatting helpers (`formatDeviceClock`, `formatDurationHms`, `formatDurationMs`, `formatUptime`, `modeLabelId`, `formatDateTimeId`) from `lib/sprayer/format.ts`
- Produces:
  - `DashboardClient` rendered by `app/(dashboard)/page.tsx`

- [ ] **Step 1: Create `components/dashboard/status-cards.tsx`**

Implement a clean 4-card responsive grid (`grid-cols-1 sm:grid-cols-2 gap-4`) with tabular monospace values and non-color icon + text badges:
1. **Status Pompa & Mode:** Badge (`MENYEMPROT` / `SIAGA`), mode (`Mati` / `Jeda Waktu` / `Jadwal Harian`), countdown (`remainingSec` / `manualElapsedSec` / next schedule slot `HH:MM`).
2. **Tangki Air:** `Air Tersedia` (`status-ok`) vs `Air Habis` (`status-danger`, dry-run interlock notice).
3. **Suhu (DS18B20):** Large `29.4 °C` readout or `Sensor Error` (`status-warn`).
4. **Jam Perangkat (RTC) & Koneksi:** Live ESP32 clock via `formatDeviceClock(device.deviceEpochTime, device.tzOffsetSec, device.tzLabel)` + badge (`RTC / NTP Aktif` vs `Waktu Belum Diatur`), Wi-Fi SSID, IP address, uptime, firmware version, and last sync timestamp.

- [ ] **Step 2: Create `components/dashboard/temp-mini-chart.tsx`**

Compact Recharts `ResponsiveContainer` (`height={180}`) `AreaChart` showing recent temperature points (`recentTelemetry`) in clean primary stroke/fill with custom tooltip and graceful empty state when no valid temperature data exists yet.

- [ ] **Step 3: Create `components/dashboard/control-panel.tsx`**

Cleanly refactored remote control panel (no `isSimulating` prop, no SCADA wording):
- Mode selector (`Mati` / `Jeda Waktu` / `Jadwal Harian`).
- Interval editor (`Jeda` H/M/S + `Durasi Semprot` M/S) when `INTERVAL`, or Daily Schedule editor (`1–4` slots with `HH:MM` + `MM:SS`) when `SCHEDULE`, plus `Simpan Pengaturan` button.
- `Pompa Manual` ON/OFF button (safety confirm dialog before starting; disabled with clear helper text when offline or `waterLow`).
- `Hentikan Darurat` (Emergency Stop) button with confirmation dialog, enabled when `pumpOn` is true.
- Subtle `"Menyinkronkan perintah ke ESP32..."` indicator while `pendingCommands.length > 0`.

- [ ] **Step 4: Create `components/dashboard/dashboard-client.tsx`, update `app/(dashboard)/page.tsx`, and delete `components/hmi/*`**

- `DashboardClient` layout:
  - Header (`Dashboard AutoSprayer` + device name/ID)
  - Conditional auto-clearing alert strip (no ACK buttons): shown for `waterLow` (danger), `!tempValid && isOnline` (warn), or `!isOnline` (muted/warn).
  - Asymmetric 12-col workspace (`lg:col-span-7` for `StatusCards` + `TempMiniChart` + compact `Riwayat Semprot Terbaru` list linking to `/history`; `lg:col-span-5` for `ControlPanel`).
- Update `app/(dashboard)/page.tsx` to render `<DashboardClient />`.
- Delete `components/hmi/*`.

- [ ] **Step 5: Commit Task 5**

```powershell
git add components/dashboard app/\(dashboard\)/page.tsx
git rm -r components/hmi
git commit -m "feat(dashboard): build clean IoT status cards with RTC clock and remote control"
```

---

### Task 6: Build Simplified `/history` Page & Delete Obsolete SCADA Pages

**Files:**
- Create: `components/history/history-client.tsx`
- Create: `app/(dashboard)/history/page.tsx`
- Delete: `app/(dashboard)/alarms/page.tsx`
- Delete: `app/(dashboard)/diagnostics/page.tsx`
- Delete: `app/(dashboard)/logs/page.tsx`
- Delete: `components/alarms/alarms-client.tsx`
- Delete: `components/diagnostics/diagnostics-client.tsx`
- Delete: `components/logs/logs-client.tsx`
- Modify: `components/admin/users-client.tsx` (check/replace any `--alarm-*` or `.scada-table-wrap` class references)

**Interfaces:**
- Consumes: `GET /api/history/cycles`, `GET /api/history/telemetry?range=...`, `POST /api/history/reset`, `GET /api/export/csv?type=cycles|telemetry`, `useDevice().refreshLive`
- Produces:
  - `HistoryClient` rendered by `app/(dashboard)/history/page.tsx`

- [ ] **Step 1: Create `components/history/history-client.tsx` and `app/(dashboard)/history/page.tsx`**

- Header: `Riwayat Penyemprotan & Suhu` with `Segarkan`, `Export CSV` (`/api/export/csv?type=${tab}`), and `Reset Riwayat` button opening a confirmation dialog (`POST /api/history/reset`).
- Tab 1 — **Riwayat Semprot (`cycles`)**: table of `spray_cycles` (Mulai, Pemicu, Operator, Durasi, Suhu Awal/Akhir, Hasil badge using `status-ok`/`status-warn`/`status-danger`).
- Tab 2 — **Riwayat Suhu & Telemetri (`telemetry`)**: range selector (`1J`, `6J`, `24J`, `7H`), Recharts temperature `LineChart` (no 5-zone bands), and readings table (Waktu, Suhu, Air, Pompa, Mode) wrapped in `.data-table-wrap`.

- [ ] **Step 2: Inspect `components/admin/users-client.tsx` and replace any leftover `scada-table-wrap` or `alarm-*` classes**

Ensure `/admin/users` uses `.data-table-wrap` and `status-*` tokens cleanly and has zero SCADA copy.

- [ ] **Step 3: Delete `/alarms`, `/diagnostics`, `/logs` pages and their client components**

Remove `app/(dashboard)/alarms`, `app/(dashboard)/diagnostics`, `app/(dashboard)/logs`, `components/alarms`, `components/diagnostics`, `components/logs`.

- [ ] **Step 4: Run full static verification (`typecheck`, `lint`, `test`, `build`)**

Run: `pnpm typecheck; pnpm lint; pnpm test; pnpm build`
Expected: All 4 commands exit with code `0` and zero TypeScript/ESLint/test/build errors.

- [ ] **Step 5: Commit Task 6**

```powershell
git add components/history app/\(dashboard\)/history components/admin/users-client.tsx
git rm -r app/\(dashboard\)/alarms app/\(dashboard\)/diagnostics app/\(dashboard\)/logs components/alarms components/diagnostics components/logs
git commit -m "feat(history): consolidate history page and remove SCADA alarms and diagnostics"
```

---

### Task 7: Local PostgreSQL Push, Seed & End-to-End Chrome DevTools Verification

**Files:**
- Modify (only if bugs are found during live verification): affected source files

- [ ] **Step 1: Push simplified schema to local PostgreSQL and run seed**

Run:
```powershell
pnpm drizzle-kit push --force
pnpm db:seed
```
Expected: `alarms`, `alarm_configs`, `system_events`, and `temp_zone` columns dropped; `devices.device_epoch_time` added; `SPRAYER-01` and admin user ensured.

- [ ] **Step 2: Start Next.js dev server bound for `http://10.106.7.90:3000/`**

Check if port 3000 is already running; if not, start `pnpm dev -- -H 0.0.0.0 -p 3000` as a daemon background task and verify HTTP response from `http://10.106.7.90:3000/login`.

- [ ] **Step 3: Send realistic ESP32 v2.0.0 sync payloads to `POST http://10.106.7.90:3000/api/device/sync`**

Test with `x-device-key` from `.env.local`:
1. Sync with valid `telemetry.epochTime`, `tempC: 29.4`, `waterLow: false`, `pumpOn: false`, `mode: "SCHEDULE"`, `timeSynced: true`, `events: [{ type: "AUTO_STARTED" }]` -> verify `200 { ok: true, serverTime, recommendedIntervalMs, commands }`.
2. Sync with `pumpOn: true` then `AUTO_FINISHED` -> confirm `spray_cycles` and `telemetry_logs` populate.
3. Sync with `waterLow: true` -> verify actionable alert banner appears on `/` (without any ACK button) and Manual Pump button disables cleanly.
4. Sync back to `waterLow: false` -> verify alert banner auto-clears.

- [ ] **Step 4: End-to-end Chrome DevTools MCP audit at `http://10.106.7.90:3000/`**

Verify via Chrome DevTools MCP:
- `/login`: renders clean IoT branding, logs in as seeded admin, redirects to `/`.
- `/`: shows `Online` pill, 4 IoT status cards including live ESP32 RTC clock, mini temperature chart, recent spray cycles, and working Remote Control panel (changing mode/config enqueues command -> reflected on next ESP32 sync).
- `/history`: both tabs (`Riwayat Semprot`, `Riwayat Telemetri` with chart & range buttons) render cleanly; CSV export returns 200.
- `/admin/users`: renders user table cleanly.
- Removed routes (`/alarms`, `/diagnostics`, `/logs`): return 404 (no broken nav links).
- Theme toggle (light & dark) and responsive viewports (desktop `1280×800` + mobile `390×844`): clean layout, no horizontal overflow.
- `list_console_messages` & `list_network_requests`: zero runtime errors, zero 500s, zero hydration mismatches.

- [ ] **Step 5: Final clean verification & commit any polish fixes**

Run: `pnpm typecheck; pnpm lint; pnpm test; pnpm build`
Expected: All pass cleanly with exit code `0`.
