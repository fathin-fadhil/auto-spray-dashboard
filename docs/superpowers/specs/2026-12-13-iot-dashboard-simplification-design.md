# Auto-Sprayer IoT Dashboard Simplification — Design Specification

**Date:** 2026-12-13  
**Size:** Project (Full-stack simplification: Drizzle/PostgreSQL schema slim-down, API cleanup, SCADA/simulator/alarm removal, modern IoT UI with ESP32 DS1307 RTC display)  
**Repositories:**
- Web Dashboard (modified here): `C:\Users\LAPTOP\Documents\Projects\auto-sprayer-dashboard`
- ESP32 Firmware (read-only reference, zero reflashing required): `C:\Users\LAPTOP\Documents\Projects\esp-auto-sprayer`

---

## 1. Intent & Why

The dashboard was originally built to satisfy **PPAI** university assignment labsheets (ISA-18.2 alarm lifecycle with ACK, 5-zone temperature bands with hysteresis, offline browser simulator, SCADA tag registry, packet trace console, and P&ID process mimic). Now that the assignment is graded, strip all academic SCADA overhead and reshape the app into a clean, practical IoT dashboard for everyday use with the physical ESP32 Auto-Sprayer (including its newly added DS1307 I2C RTC module).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Remove all PPAI assignment bloat:**
  - Delete offline in-memory simulator (`SimulatorProvider`, waveforms, fault injection).
  - Delete ISA alarm lifecycle, ACK workflow, 5-zone temperature thresholds/hysteresis, and `/alarms` page.
  - Delete `/diagnostics` page (SCADA Tag Registry, Sync Packet Trace Console) and noisy `system_events` audit log.
  - Replace P&ID mimic & SCADA jargon with straightforward IoT status cards and controls in Bahasa Indonesia UI (English code/DB/API identifiers).
- **Lean 3-screen IoT application:**
  1. **`/` (Dashboard):** Live status cards (Pump & Active Mode/Countdown, Tank Water Level, DS18B20 Temperature + mini 24h chart, ESP32 DS1307 RTC Clock & Device Info), conditional actionable alert banner (`AIR HABIS` / `Sensor Suhu Error` / `Offline` — auto-clears, no ACK), and Remote Control panel (Mode `Mati` / `Jeda Waktu` / `Jadwal Harian`, Interval & 1–4 Daily Schedule editors, Manual Pump ON/OFF with dry-run/offline guard, Emergency Stop).
  2. **`/history` (Riwayat):** 2-tab operational history — **Riwayat Semprot** (`spray_cycles`) and **Riwayat Suhu & Telemetri** (Recharts temperature line chart with `1J / 6J / 24J / 7H` range selector + telemetry table), with CSV export and Reset Riwayat action.
  3. **`/admin/users` (Pengguna, Admin only):** Existing Better Auth username/password login (closed self-signup) and admin user CRUD.
- **Surface ESP32 DS1307 RTC Time:** Persist `telemetry.epochTime` (already sent by `esp-auto-sprayer/src/cloud_sync.cpp`) on `devices.deviceEpochTime` and display the ESP32's clock alongside `timeSynced` status (`RTC/NTP Aktif` vs `Waktu Belum Diatur`) on the main dashboard.
- **Zero ESP32 Firmware Breakage:** Keep `POST /api/device/sync` (`x-device-key` header, request JSON schema, response `{ ok, serverTime, recommendedIntervalMs, commands }`, and internal `device_commands` queue + LWW config reconciliation) 100% compatible with the existing ESP32 firmware.
- **Clean Simplified PostgreSQL Schema:** Drop `alarms`, `alarm_configs`, `system_events` tables and `tempZone` columns; re-push cleanly to local PostgreSQL via `drizzle-kit push` and re-seed via `pnpm db:seed`.
- **Keep Existing OKLCH Botanical Theme:** Preserve the exact light/dark OKLCH palette (`--text`, `--background`, `--primary`, `--secondary`, `--accent`), `Plus Jakarta Sans` + `JetBrains Mono` typography, responsive desktop rail + mobile bottom nav, and WCAG non-color indicators.

### Non-Goals
- Modifying or reflashing `esp-auto-sprayer` firmware (e.g., adding a web-to-ESP32 `SET_TIME` command).
- Multi-device fleet management UI (single primary unit `SPRAYER-01`).
- Replacing Better Auth or opening public self-registration.

### Anti-Goals
- Re-introducing SCADA terminology (`HMI`, `SCADA`, `Tag Registry`, `ACK`, `LoLo/Lo/Hi/HiHi`, `Historian`) in UI copy or code paths.
- Breaking `POST /api/device/sync` compatibility with `esp-auto-sprayer` (`cloud_sync.cpp`).
- Leaving orphaned routes, dead tables, unused UI primitives (`slider`, `switch`), or unverified pages.

---

## 3. Technical Constraints & Environment

- **Stack:** Next.js `16.5.1` (App Router, `cacheComponents: true`, `partialPrefetching: true`, `proxy.ts`), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3`, shadcn/ui, Recharts `3.11.3`, Better Auth `1.7.30`, Drizzle ORM `0.45.4` + `postgres` driver, Vitest `5.1.2`.
- **Database:** Local PostgreSQL configured in `.env.local`; schema pushed via `pnpm db:push` (`drizzle-kit push --force` for clean destructive drop of removed tables/columns) and seeded via `pnpm db:seed`.
- **Dev Server & Browser Verification:** Next.js dev server accessed at `http://10.106.7.90:3000/` (`allowedDevOrigins: ['10.106.7.90']` already set in `next.config.ts`) and verified end-to-end via Chrome DevTools MCP.

---

## 4. Approaches Considered

| Approach | Summary | Tradeoffs | Decision |
|---|---|---|---|
| **A. Clean Domain Refactor + Compatible ESP32 Sync** | Rename `lib/scada` → `lib/sprayer`, drop `alarms`/`alarm_configs`/`system_events` tables, remove `/alarms` + `/diagnostics` + simulator, consolidate history into `/history`, build clean IoT status cards (including RTC clock) + remote controls, keep `POST /api/device/sync` wire-compatible. | Touches most UI/API files and requires DB re-push (explicitly welcomed by user), **but** produces a genuinely clean, bloat-free IoT codebase with zero dead SCADA code and zero ESP32 reflashing. | **Chosen** |
| **B. UI-Only Hide (Keep Old DB & Backend)** | Hide `/alarms`, `/diagnostics`, and simulator links from nav while keeping old tables and SCADA services. | Faster diff, **but** leaves dead tables, alarm evaluation overhead on every ESP32 sync, and messy `scada` abstractions everywhere. | Rejected |
| **C. Full Rewrite Including New ESP32 Protocol** | Redesign `/api/device/sync` and firmware `cloud_sync.cpp` simultaneously (e.g., removing `commandAcks` or adding `SET_TIME`). | Allows firmware-side features like remote clock set, **but** forces reflashing the ESP32 when the current firmware already sends `epochTime` and works cleanly. | Rejected |

---

## 5. Simplified Database Schema (`db/schema.ts`)

### 5.1 Better Auth Tables (Unchanged)
- `user`, `session`, `account`, `verification`

### 5.2 IoT Domain Tables (4 Tables)
1. **`devices`** (PK `id: text`, default `"SPRAYER-01"`):
   - Metadata & Network: `name`, `lastSeenAt`, `firmwareVersion`, `wifiSsid`, `ipAddress`, `tzLabel` (default `"WIB+07"`), `tzOffsetSec` (default `25200`), `timeSynced` (boolean, default `false`), **`deviceEpochTime` (`bigint` mode `"number"`, nullable — new for DS1307 RTC)**
   - Live Telemetry: `tempC` (`real`), `tempValid` (`boolean`), `waterLow` (`boolean`), `pumpOn` (`boolean`), `sprayingActive` (`boolean`), `manualActive` (`boolean`), `mode` (`text`, `'OFF' | 'INTERVAL' | 'SCHEDULE'`), `remainingSec` (`integer`), `manualElapsedSec` (`integer`), `nextSlotIndex` (`integer`), `uptimeSec` (`bigint`)
   - Active Config (mirrors ESP32 NVS): `intervalDelaySec`, `intervalActiveSec`, `scheduleCount`, `scheduleSlots` (`jsonb`), `configChecksum`, `configSource` (`'DEVICE' | 'WEB'`), `configUpdatedAt`, `updatedAt`
2. **`telemetry_logs`** (throttled sensor snapshots):
   - `id` (`bigserial`), `deviceId` (FK cascade), `recordedAt` (indexed with `deviceId`), `tempC`, `tempValid`, `waterLow`, `pumpOn`, `mode`, `uptimeSec`
   - *Throttling rule:* Record when `pumpOn`, `waterLow`, `mode`, or `tempValid` changed since last row, OR `>= 10s` elapsed while `pumpOn == true`, OR `>= 30s` elapsed while idle.
3. **`spray_cycles`** (pump run history):
   - `id` (`bigserial`), `deviceId` (FK cascade), `triggerSource` (`'AUTO_INTERVAL' | 'AUTO_SCHEDULE' | 'MANUAL_LOCAL' | 'MANUAL_REMOTE'`), `triggeredByUserId` (FK set null), `startedAt` (indexed with `deviceId`), `endedAt`, `durationSec`, `startTempC`, `endTempC`, `outcome` (`'ACTIVE' | 'COMPLETED' | 'STOPPED_MANUAL' | 'ABORTED_WATER_LOW' | 'EMERGENCY_STOPPED' | 'INTERRUPTED'`)
4. **`device_commands`** (internal remote-control command queue for ESP32 sync):
   - `id` (`bigserial`), `deviceId` (FK cascade), `type` (`'START_MANUAL' | 'STOP_MANUAL' | 'EMERGENCY_STOP' | 'SET_MODE' | 'UPDATE_CONFIG'`), `payload` (`jsonb`), `status` (`'PENDING' | 'DELIVERED' | 'ACKED' | 'REJECTED' | 'EXPIRED'`), `resultMessage`, `createdByUserId`, `createdAt`, `deliveredAt`, `ackedAt`

### 5.3 Removed Tables & Columns
- **Dropped tables:** `alarms`, `alarm_configs`, `system_events`
- **Dropped columns:** `devices.tempZone`, `telemetryLogs.tempZone`

---

## 6. API Surface

### 6.1 ESP32 Endpoint (Wire-Compatible)
- **`POST /api/device/sync`** (`x-device-key` auth):
  - Same Zod request schema (still accepts `telemetry.epochTime`, `events[]`, `commandAcks[]`, `config`, `network`).
  - Processing order:
    1. Expire stale open commands (`START_MANUAL`/`STOP_MANUAL`/`EMERGENCY_STOP` > 2 min; `UPDATE_CONFIG`/`SET_MODE` > 24 h).
    2. Mark incoming `commandAcks[]` rows as `ACKED`/`REJECTED` (needed internally so pending status clears and LWW config reconciliation works).
    3. Reconcile config (LWW: accept device config when no unacked web `UPDATE_CONFIG`/`SET_MODE` command is open).
    4. Update `devices` snapshot including `deviceEpochTime = req.telemetry.epochTime ?? device.deviceEpochTime`.
    5. Process `events[]` (and pump toggle fallback) to open/close `spray_cycles`.
    6. Throttled insert into `telemetry_logs`.
    7. Mark `PENDING` commands as `DELIVERED` and return `{ ok: true, serverTime, recommendedIntervalMs, commands }`.

### 6.2 Authenticated Web API Endpoints
- **`ALL /api/auth/[...all]`** — Better Auth (blocks `/sign-up*`).
- **`GET /api/device/live`** — Ensures device row, closes orphan `ACTIVE` spray cycles if offline > 60s, returns `{ device, pendingCommands, recentTelemetry (last 60), recentCycles (last 5), serverTime }`.
- **`POST /api/device/commands`** — Enqueues `START_MANUAL`, `STOP_MANUAL`, `EMERGENCY_STOP`, `SET_MODE`, or `UPDATE_CONFIG`. Rejects `START_MANUAL` with `409` if offline or `waterLow == true`. Supersedes older pending config commands and updates `devices` config optimistically.
- **`GET /api/history/cycles`** — Recent spray cycles (`limit`, default 50, max 200).
- **`GET /api/history/telemetry`** — Filtered telemetry readings (`range`: `1h | 6h | 24h | 7d`, optional `mode`, `limit` default 120, max 500).
- **`POST /api/history/reset`** — Clears `telemetry_logs`, `spray_cycles`, and `device_commands`, and resets `devices` snapshot to defaults while preserving all Better Auth user/session tables.
- **`GET /api/export/csv`** — CSV download (`type=cycles | telemetry`, UTF-8 BOM, timestamped filename).
- **`GET / POST /api/admin/users` & `PATCH / DELETE /api/admin/users/[id]`** — Unchanged admin user management.

### 6.3 Removed API Routes
- `/api/alarms`, `/api/alarms/ack`, `/api/alarms/config`, `/api/hmi/live`, `/api/hmi/commands`, `/api/logs/cycles`, `/api/logs/telemetry`, `/api/logs/events`, `/api/logs/reset`.

---

## 7. UI Architecture & Screens

### 7.1 Navigation Shell (`components/layout/app-shell.tsx`)
- **3 nav items** (2 for regular users, 3 for admin):
  - `Dashboard` (`/`)
  - `Riwayat` (`/history`)
  - `Pengguna` (`/admin/users`, admin only)
- **Top bar:** Unit ID (`SPRAYER-01`), clean `Online` / `Offline` pill, local WIB clock, theme toggle, user menu + logout. No alarm counter badge, no simulator banner.

### 7.2 Main Dashboard (`/`, `components/dashboard/dashboard-client.tsx`)
- **Actionable Alert Strip (conditional, auto-clearing, no ACK):**
  - Shown only if `device.waterLow` (`Tangki Air Kosong — pompa diblokir otomatis`), `!device.tempValid && device.isOnline` (`Sensor Suhu DS18B20 Error`), or `!device.isOnline` (`Perangkat ESP32 Offline`).
- **Primary 2-Column Layout (`lg:grid-cols-12`, 7/5 split):**
  - **Left Column (`lg:col-span-7`) — Live Status & Telemetry:**
    - **4-Card Status Grid (`grid-cols-1 sm:grid-cols-2`):**
      1. **Status Pompa & Mode:** Active badge (`MENYEMPROT` / `SIAGA`), mode label (`Mati` / `Jeda Waktu` / `Jadwal Harian`), tabular countdown (`remainingSec`, `manualElapsedSec`, or next scheduled slot).
      2. **Tangki Air:** `Air Tersedia` vs `Air Habis` (clear icon + status pill).
      3. **Suhu Lingkungan:** Large tabular `°C` reading (or `Sensor Error`), DS18B20 label.
      4. **Jam Perangkat (RTC) & Koneksi:** Formatted ESP32 clock from `deviceEpochTime` (adjusted to `tzOffsetSec`/`tzLabel`, showing `RTC/NTP Aktif` or `Belum Diatur`), Wi-Fi SSID, IP, uptime, firmware version, last sync.
    - **Mini Temperature Trend Card:** Clean Recharts `AreaChart`/`LineChart` of recent telemetry points (no 5-zone threshold bands) linking to `/history`.
    - **Recent Spray Cycles Card:** Compact list of last 5 `spray_cycles` linking to `/history`.
  - **Right Column (`lg:col-span-5`) — Remote Control Panel (`components/dashboard/control-panel.tsx`):**
    - Mode selector (`Mati` / `Jeda Waktu` / `Jadwal Harian`).
    - Interval editor (`Jeda` H:M:S + `Durasi Semprot` M:S) or Schedule editor (1–4 slots `HH:MM` + `MM:SS`) + Save Config button.
    - Manual Pump ON/OFF (with safety dialog before starting; disabled with clear reason if offline or `waterLow`) + Emergency Stop button (with confirm dialog).
    - Subtle syncing badge when `pendingCommands.length > 0`.

### 7.3 History Page (`/history`, `components/history/history-client.tsx`)
- Header with `Segarkan`, `Export CSV`, and `Reset Riwayat` (confirm dialog).
- 2 tabs:
  - **Riwayat Semprot:** `spray_cycles` table (Waktu Mulai, Pemicu, Durasi, Suhu Awal/Akhir, Hasil).
  - **Riwayat Telemetri:** Recharts temperature chart with `1J / 6J / 24J / 7H` range pills + `telemetry_logs` table (Waktu, Suhu, Air, Pompa, Mode).

### 7.4 Styling Tokens (`app/globals.css`)
- Keep exact OKLCH palette (`--text`, `--background`, `--primary`, `--secondary`, `--accent`).
- Replace `--alarm-lolo`/`--alarm-lo`/`--alarm-normal`/`--alarm-hi`/`--alarm-hihi` with 3 clean IoT status tokens:
  - `--status-ok` / `--status-ok-bg`
  - `--status-warn` / `--status-warn-bg`
  - `--status-danger` / `--status-danger-bg`

---

## 8. Left to the Builder

- Exact Recharts styling (axis formatting, tooltip copy, responsive container height) for the dashboard mini-chart and `/history` temperature chart.
- Exact card spacing, icon choices from `lucide-react`, and Bahasa Indonesia micro-copy on badges and empty states.
- Updating `ESP32_SERVER_COMMS_GUIDE.md` summary note if helpful (non-blocking, since the wire contract itself is unchanged).
