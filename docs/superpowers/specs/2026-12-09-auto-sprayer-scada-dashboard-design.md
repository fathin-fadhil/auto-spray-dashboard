# Auto-Sprayer SCADA Web Dashboard & ESP32 Sync — Design Specification

**Date:** 2026-12-09  
**Size:** Project (Full-stack Next.js 16 SCADA/HMI web dashboard + Supabase/Drizzle database + Better Auth RBAC + ESP32 firmware HTTPS sync integration)  
**Repositories:**
- Web Dashboard (built here): `C:\Users\LAPTOP\Documents\Projects\auto-sprayer-dashboard`
- ESP32 Firmware (separate agent; contract documented in `ESP32_SERVER_COMMS_GUIDE.md`): `C:\Users\LAPTOP\Documents\Projects\esp-auto-sprayer`

---

## 1. Intent & Why

Build a responsive, industrial-grade SCADA/HMI web dashboard for the ESP32 Automatic Pesticide Sprayer as the capstone project for **Praktik Pemrograman Aplikasi Industri (PPAI)**.

The system translates core SCADA/HMI engineering concepts taught across PPAI Labsheets 1–8 (typed tags, interactive process mimics, 5-zone alarms with `Activation -> Acknowledgement -> Normalization` lifecycle, database historian with CSV export, protocol/sync diagnostics, actuator audit trails, and hardware-first simulation) onto a real physical ESP32 pesticide sprayer deployed serverlessly on Vercel with Supabase PostgreSQL.

Operators and lecturers can monitor live sprayer telemetry, remotely switch operating modes or schedules, trigger safe manual spraying or emergency stop, acknowledge and inspect historical alarms, verify tag/sync health, and demonstrate alarm/HMI behavior offline via an in-memory simulator when hardware is disconnected.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Full PPAI SCADA Suite in Bahasa Indonesia UI** *(English code, DB identifiers, API routes, comments, and commits)*:
  1. **HMI Monitor & Kendali (`/`):** Live interactive SVG Process Mimic (tank, float switch, pump, spray nozzles), real-time telemetry tags, remote operating mode & interval/daily-schedule controls, manual pump ON/OFF with safety confirmation modal, Emergency Stop with confirmation modal, active alarm banner with quick ACK, and compact live event log.
  2. **Alarm & Historian (`/alarms`):** Configurable 5-zone temperature thresholds (`LoLo`, `Lo`, `Normal`, `Hi`, `HiHi`) plus dry-run, sensor-fault, and offline alarms; full ISA-style lifecycle (`ACTIVATION -> ACKNOWLEDGED -> NORMALIZED`); active alarm queue (per-row and bulk ACK); persistent alarm history table with filters and CSV export; telemetry trend chart with shaded threshold bands.
  3. **Riwayat & Database (`/logs`):** Spray cycle history (`spray_cycles`), throttled telemetry historian (`telemetry_logs`) with date/mode filters and CSV export, and chronological system event audit log (`system_events`).
  4. **Diagnostik Tag & Simulasi (`/diagnostics`):** Live SCADA Tag Inspector table (LS 2/6 pattern), ESP32 HTTPS Sync Packet Trace Console (LS 7 pattern), and Browser-Only In-Memory Offline Simulator Mode (Manual slider, Auto Sine/Ramp/Step, Dry-Run & Sensor Fault injection, hardware-first auto-pause).
  5. **Manajemen Pengguna (`/admin/users`, Admin only):** Create user (username, display name, password, role `admin` | `user`), reset user password, and delete user (with self-delete and last-admin protection).
- **Username/Password Auth with Closed Registration:** Better Auth (`username` + `admin` plugins) backed by Drizzle ORM on Supabase PostgreSQL. No public `/register` page or button; public `/sign-up*` API endpoints explicitly blocked. Both `admin` and `user` roles share full dashboard access; only `admin` accesses user management.
- **Bidirectional Last-Write-Wins ESP32 Sync:** Single atomic HTTPS endpoint (`POST /api/device/sync`) allowing ESP32 (`NetworkTask`, Core 0) to upload telemetry, config state, and edge events while receiving queued remote commands in the same response. Physical LCD edits sync back to Supabase; web edits enqueue commands applied to ESP32 NVS. Hardware dry-run (`WTR:LOW`) and physical Emergency Stop always take absolute priority.
- **Bespoke Anti-AI-Slop UI with Light/Dark OKLCH Theme:** Built on shadcn/ui + Tailwind CSS v4 using the exact user-specified OKLCH palette, responsive across mobile and desktop, adhering to Modern Web Guidance (`color-scheme: light dark`, no-FOUC inline script, safe `color-mix(in oklab, ...)` surfaces, WCAG non-color state indicators, `@container` responsive tables). Takes **functional** SCADA inspiration from the PPAI labsheets only—strictly avoids mimicking their neon/dark-navy R Shiny visual style.
- **ESP32 Integration Contract (`ESP32_SERVER_COMMS_GUIDE.md`):** Deliver a thorough, self-contained protocol & behavior specification at repo root (`ESP32_SERVER_COMMS_GUIDE.md`) so the dedicated ESP32 firmware agent can implement `cloud_sync` with exact agreement on endpoints, headers, JSON schemas, error handling, retry/backoff, and reconciliation rules.
- **Serverless Vercel Deployment:** Zero persistent WebSockets or external MQTT brokers required.

### Non-Goals
- Multi-device fleet selector UI (dashboard opens straight to primary unit `SPRAYER-01`; schema keeps a `devices` table for clean future extensibility).
- Temperature-based automatic pump shutoff or spray blocking (matches ESP32 spec: DS18B20 temperature drives 5-zone monitoring/alarms only; only float-switch `WTR:LOW` and Emergency Stop interlock the pump).
- Writing Offline Simulator telemetry or alarms into Supabase (strictly browser-only in-memory so production Postgres tables contain real hardware data only).
- Public self-signup, email login, OAuth providers, or email verification/reset flows.
- External MQTT broker or Supabase Realtime browser subscriptions.

### Anti-Goals
- **"AI Slop" UI tropes:** No indigo/purple glows, no dot-grid backgrounds, no bubbly `rounded-2xl` nested card-ception, no sparkle emojis or corporate buzzword headers, no generic Inter/Arial typography, no non-functional decorative controls.
- **Safety regression on ESP32:** Network sync stalls, TLS handshakes, or server outages must never block `ControlTask` (Core 1), delay `<50ms` dry-run shutoff, or interrupt offline `INTERVAL` spraying.
- **Database bloat:** Never insert raw 2s/5s telemetry rows unboundedly into Postgres; throttle historian inserts cleanly.
- **Color-only status signaling:** Never communicate alarm severity or pump state via color alone; always pair color with icon + clear Bahasa Indonesia text badge (WCAG 1.4.1).

---

## 3. Technical Constraints & Environment

- **Web Stack:** Next.js `16.5.1` (App Router, `cacheComponents: true`, `partialPrefetching: true`, `proxy.ts` convention), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3` (`@tailwindcss/turbopack`), `pnpm@10.17.1`, shadcn/ui.
- **Database & ORM:** Supabase PostgreSQL + Drizzle ORM (`drizzle-orm`, `postgres` driver with `prepare: false` for Supabase Transaction Pooler port `6543` in `DATABASE_URL`; `DIRECT_URL` port `5432` for `drizzle-kit` schema push/migrations).
- **Authentication:** `better-auth` with `drizzleAdapter(db, { provider: "pg" })`, `username()`, and `admin()` plugins.
- **Required Environment Variables:**
  - `DATABASE_URL` — Supabase Transaction Pooler URI (port `6543`)
  - `DIRECT_URL` — Supabase Direct / Session URI (port `5432`)
  - `BETTER_AUTH_SECRET` — Cryptographic secret (32+ bytes hex/base64)
  - `BETTER_AUTH_URL` — Canonical app URL (e.g. `http://localhost:3000` in dev, `https://<app>.vercel.app` in prod)
  - `DEVICE_API_KEY` — Shared bearer/header secret for `SPRAYER-01` (`x-device-key`)
  - `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` — Initial admin credentials for idempotent `pnpm db:seed`
- **ESP32 Hardware & Firmware Constraints (`esp-auto-sprayer`):**
  - DOIT ESP32 DevKit V1 (PlatformIO, `espressif32` Arduino framework).
  - Existing flash usage is `1,003,521 / 1,310,720 B` (`76.6%`) on default partition -> switch `platformio.ini` to `board_build.partitions = min_spiffs.csv` (`1,966,080 B` app slot) and bump `NETWORK_TASK_STACK_BYTES` from `8192` to `12288` for TLS (`WiFiClientSecure`).
  - Hardware pinout unchanged: LCD I2C (`GPIO 21/22`), DS18B20 (`GPIO 4`), Float Switch (`GPIO 16`, `LOW` = water low), Active-HIGH Pump Relay (`GPIO 27`), 3 vertical buttons (`GPIO 32/33/25`).
- **Color Palette (Exact User Tokens):**
  ```css
  :root[data-theme="light"] {
    --text: oklch(18.35% 0.018 169.44);
    --background: oklch(95.51% 0.017 168.50);
    --primary: oklch(46.83% 0.077 165.73);
    --secondary: oklch(79.88% 0.098 168.61);
    --accent: oklch(63.79% 0.120 164.20);
  }
  :root[data-theme="dark"] {
    --text: oklch(96.08% 0.013 172.37);
    --background: oklch(19.82% 0.023 165.09);
    --primary: oklch(83.17% 0.074 169.49);
    --secondary: oklch(55.81% 0.099 164.78);
    --accent: oklch(77.95% 0.122 166.50);
  }
  ```

---

## 4. Approaches Considered

| Approach | Summary | Tradeoffs | Decision |
|---|---|---|---|
| **A. Unified HTTPS Sync + Direct Drizzle API** | ESP32 polls single atomic `POST /api/device/sync` (5s idle / 2s active spray); browser polls `GET /api/hmi/live` every 3s (paused when tab hidden). Direct Drizzle + Better Auth on Postgres. | 2–5s remote command latency, **but** 100% Vercel serverless, zero extra services, clean auth boundary, minimal ESP32 flash/RAM footprint, only `DATABASE_URL` + `DIRECT_URL` needed from Supabase. | **Chosen** (user approved) |
| **B. HTTPS Sync + Supabase Realtime Push** | Same ESP32 sync endpoint; browser subscribes to Supabase `postgres_changes` WebSocket instead of 3s poll. | ~1–2s faster browser paint after sync, **but** requires extra Supabase public keys + creates Better Auth vs. Supabase RLS mismatch on Realtime channels. | Rejected |
| **C. Managed MQTT Broker + Always-On Bridge** | ESP32 maintains persistent TLS MQTT connection; external worker bridges MQTT into Postgres. | Sub-second manual pump actuation, **but** Vercel serverless cannot host a persistent MQTT subscriber (needs second hosting platform), extra service/creds, heavy ESP32 flash/RAM cost. | Rejected |

---

## 5. Database Schema (Drizzle ORM — PostgreSQL)

### 5.1 Better Auth Tables (Generated/Aligned with `username` & `admin` Plugins)
- `user`: `id`, `name`, `email` (unique, internally synthesized as `<username>@sprayer.local` — never exposed in UI), `emailVerified`, `image`, `createdAt`, `updatedAt`, `username` (unique, not null for app users), `displayUsername`, `role` (`"admin"` | `"user"`, default `"user"`), `banned`, `banReason`, `banExpires`.
- `session`: `id`, `expiresAt`, `token` (unique), `createdAt`, `updatedAt`, `ipAddress`, `userAgent`, `userId` (FK -> `user.id` cascade), `impersonatedBy`.
- `account`: `id`, `accountId`, `providerId`, `userId` (FK -> `user.id` cascade), `password`, tokens, timestamps.
- `verification`: `id`, `identifier`, `value`, `expiresAt`, timestamps.

### 5.2 SCADA Domain Tables

1. **`devices`** (Single primary row `SPRAYER-01` seeded; extensible schema):
   - `id` `text` PK (e.g. `"SPRAYER-01"`)
   - `name` `text` not null (default `"AutoSprayer Unit 01"`)
   - `lastSeenAt` `timestamp with time zone` nullable *(Online status computed server-side: `lastSeenAt != null && now - lastSeenAt <= 30s`)*
   - `firmwareVersion` `text` nullable
   - `wifiSsid` `text` nullable, `ipAddress` `text` nullable, `tzLabel` `text` nullable, `tzOffsetSec` `integer` default `25200`, `timeSynced` `boolean` default `false`
   - Live Telemetry Snapshot: `tempC` `real` nullable, `tempValid` `boolean` default `false`, `waterLow` `boolean` default `false`, `pumpOn` `boolean` default `false`, `sprayingActive` `boolean` default `false`, `manualActive` `boolean` default `false`, `mode` `text` not null default `'OFF'` (`'OFF' | 'INTERVAL' | 'SCHEDULE'`), `remainingSec` `integer` default `0`, `manualElapsedSec` `integer` default `0`, `nextSlotIndex` `integer` default `-1`, `uptimeSec` `bigint` default `0`
   - Active Sprayer Config (mirrors ESP32 `SprayerConfig`): `intervalDelaySec` `integer` not null default `3600`, `intervalActiveSec` `integer` not null default `300`, `scheduleCount` `integer` not null default `1`, `scheduleSlots` `jsonb` not null *(array of 4 `{ hour: number; minute: number; activeSec: number }`)*, `configChecksum` `text` nullable, `configSource` `text` not null default `'DEVICE'` (`'DEVICE' | 'WEB'`), `configUpdatedAt` `timestamp with time zone` default now
   - `updatedAt` `timestamp with time zone` not null default now

2. **`alarm_configs`** (Configurable 5-zone thresholds for temperature tag):
   - `id` `serial` PK
   - `deviceId` `text` not null FK -> `devices.id` cascade
   - `tagName` `text` not null default `'temp_c'` (unique with `deviceId`)
   - `loloThreshold` `real` not null default `15.0` *(<= LoLo)*
   - `loThreshold` `real` not null default `20.0` *(LoLo < T <= Lo)*
   - `hiThreshold` `real` not null default `35.0` *(Hi <= T < HiHi)*
   - `hihiThreshold` `real` not null default `42.0` *(>= HiHi)*
   - `hysteresis` `real` not null default `0.5` *(deadband to prevent alarm chatter)*
   - `updatedByUserId` `text` nullable FK -> `user.id` set null
   - `updatedAt` `timestamp with time zone` not null default now
   - *Validation constraint:* `loloThreshold < loThreshold < hiThreshold < hihiThreshold` and `hysteresis >= 0 && hysteresis <= 5`.

3. **`telemetry_logs`** (Historian time-series, throttled writes):
   - `id` `bigserial` PK
   - `deviceId` `text` not null FK -> `devices.id` cascade
   - `recordedAt` `timestamp with time zone` not null default now *(indexed with `deviceId` desc)*
   - `tempC` `real` nullable
   - `tempValid` `boolean` not null
   - `tempZone` `text` not null (`'LOLO' | 'LO' | 'NORMAL' | 'HI' | 'HIHI' | 'FAULT'`)
   - `waterLow` `boolean` not null
   - `pumpOn` `boolean` not null
   - `mode` `text` not null
   - `uptimeSec` `bigint` not null
   - *Write throttling rule (my call):* Insert a row on `POST /api/device/sync` only when (a) `pumpOn`, `waterLow`, `mode`, or `tempZone` changed since last logged row, OR (b) `>= 10s` elapsed while `pumpOn == true`, OR (c) `>= 30s` elapsed while idle. This yields ~2,880 rows/day idle (~100 KB/day), staying far below Supabase free-tier limits.

4. **`spray_cycles`** (Pump operation audit trail):
   - `id` `bigserial` PK
   - `deviceId` `text` not null FK -> `devices.id` cascade
   - `triggerSource` `text` not null (`'AUTO_INTERVAL' | 'AUTO_SCHEDULE' | 'MANUAL_LOCAL' | 'MANUAL_REMOTE'`)
   - `triggeredByUserId` `text` nullable FK -> `user.id` set null *(set for `MANUAL_REMOTE`)*
   - `startedAt` `timestamp with time zone` not null *(indexed desc)*
   - `endedAt` `timestamp with time zone` nullable
   - `durationSec` `integer` nullable
   - `startTempC` `real` nullable
   - `endTempC` `real` nullable
   - `outcome` `text` not null (`'ACTIVE' | 'COMPLETED' | 'STOPPED_MANUAL' | 'ABORTED_WATER_LOW' | 'EMERGENCY_STOPPED' | 'INTERRUPTED'`)

5. **`alarms`** (ISA-style alarm lifecycle historian, inspired by LS 4):
   - `id` `bigserial` PK
   - `deviceId` `text` not null FK -> `devices.id` cascade
   - `tagName` `text` not null (`'temp_c' | 'water_level' | 'ds18b20_sensor' | 'device_link'`)
   - `alarmType` `text` not null (`'LOLO' | 'LO' | 'HI' | 'HIHI' | 'DRY_RUN' | 'SENSOR_FAULT' | 'OFFLINE'`)
   - `severity` `text` not null (`'INFO' | 'WARNING' | 'CRITICAL'`)
   - `message` `text` not null *(Bahasa Indonesia operator guidance)*
   - `triggerValue` `real` nullable
   - `status` `text` not null default `'ACTIVATION'` (`'ACTIVATION' | 'ACKNOWLEDGED' | 'NORMALIZED'`)
   - `activatedAt` `timestamp with time zone` not null default now *(indexed desc)*
   - `acknowledgedAt` `timestamp with time zone` nullable
   - `acknowledgedByUserId` `text` nullable FK -> `user.id` set null
   - `normalizedAt` `timestamp with time zone` nullable
   - *Edge-trigger rule:* For any `(deviceId, tagName, alarmType)`, at most one open row (`status != 'NORMALIZED'`) exists at a time. When condition clears (respecting temperature hysteresis), update open row to `status = 'NORMALIZED'`, `normalizedAt = now()`. If temperature transitions directly from `HI` to `HIHI`, normalize `HI` and activate `HIHI`.

6. **`device_commands`** (Reliable command queue for ESP32):
   - `id` `bigserial` PK
   - `deviceId` `text` not null FK -> `devices.id` cascade
   - `type` `text` not null (`'START_MANUAL' | 'STOP_MANUAL' | 'EMERGENCY_STOP' | 'SET_MODE' | 'UPDATE_CONFIG'`)
   - `payload` `jsonb` not null default `'{}'`
   - `status` `text` not null default `'PENDING'` (`'PENDING' | 'DELIVERED' | 'ACKED' | 'REJECTED' | 'EXPIRED'`)
   - `resultMessage` `text` nullable
   - `createdByUserId` `text` nullable FK -> `user.id` set null
   - `createdAt` `timestamp with time zone` not null default now
   - `deliveredAt` `timestamp with time zone` nullable
   - `ackedAt` `timestamp with time zone` nullable
   - *Stale command expiry (my call):* Commands still `PENDING`/`DELIVERED` after 2 minutes expire automatically to `'EXPIRED'` so a long-offline ESP32 never executes a stale `START_MANUAL` hours later when Wi-Fi returns! *(Exception: `UPDATE_CONFIG` / `SET_MODE` expire after 24 hours, superseded if a newer config command is enqueued.)*

7. **`system_events`** (Chronological audit log + Sync Packet Trace Console):
   - `id` `bigserial` PK
   - `deviceId` `text` nullable FK -> `devices.id` cascade
   - `category` `text` not null (`'SYNC' | 'CMD' | 'ALARM' | 'SPRAY' | 'CONFIG' | 'AUTH' | 'SYSTEM'`)
   - `severity` `text` not null (`'INFO' | 'OK' | 'WARN' | 'ERROR'`)
   - `message` `text` not null
   - `metadata` `jsonb` nullable
   - `actorUserId` `text` nullable FK -> `user.id` set null
   - `createdAt` `timestamp with time zone` not null default now *(indexed desc)*

---

## 6. ESP32 ↔ Next.js API Contract & Sync Semantics

### 6.1 `POST /api/device/sync` (ESP32 Endpoint)
- **Auth:** Header `x-device-key` validated with timing-safe comparison (`crypto.timingSafeEqual`) against `process.env.DEVICE_API_KEY`. Returns `401` on mismatch.
- **Request JSON Payload (kept < 1.2 KB):**
  ```json
  {
    "deviceId": "SPRAYER-01",
    "firmwareVersion": "2.0.0",
    "telemetry": {
      "tempC": 29.4,
      "tempValid": true,
      "waterLow": false,
      "pumpOn": false,
      "sprayingActive": false,
      "manualActive": false,
      "mode": "INTERVAL",
      "remainingSec": 1842,
      "manualElapsedSec": 0,
      "nextSlotIndex": -1,
      "uptimeSec": 45210,
      "epochTime": 1796784000
    },
    "network": {
      "ssid": "KebunWiFi",
      "ip": "192.168.1.42",
      "tzLabel": "WIB+07",
      "tzOffsetSec": 25200,
      "timeSynced": true
    },
    "config": {
      "mode": "INTERVAL",
      "intervalDelaySec": 3600,
      "intervalActiveSec": 300,
      "scheduleCount": 2,
      "slots": [
        { "hour": 7, "minute": 0, "activeSec": 300 },
        { "hour": 17, "minute": 0, "activeSec": 300 },
        { "hour": 12, "minute": 0, "activeSec": 300 },
        { "hour": 20, "minute": 0, "activeSec": 300 }
      ],
      "checksum": "a1b2c3d4",
      "localChanged": false
    },
    "events": [
      { "type": "AUTO_STARTED", "uptimeSec": 45100 }
    ],
    "commandAcks": [
      { "id": 42, "status": "ACKED", "message": "OK" }
    ]
  }
  ```
- **Server Processing Order:**
  1. Validate payload via Zod.
  2. Expire stale pending commands (`START_MANUAL`/`STOP_MANUAL`/`EMERGENCY_STOP` > 2m; older superseded `UPDATE_CONFIG`/`SET_MODE`).
  3. Process `commandAcks`: update `device_commands` rows (`ACKED` or `REJECTED`), write `[ACK]`/`[ERR]` entry to `system_events`.
  4. Reconcile config (Bidirectional Last-Write-Wins):
     - If no unacked `UPDATE_CONFIG`/`SET_MODE` command is currently `PENDING`/`DELIVERED`, update `devices` config columns from ESP32's reported `config`. If `config.localChanged == true` or `checksum` differs from stored `configChecksum`, log a `CONFIG` event (`"Konfigurasi diperbarui dari LCD perangkat"`).
     - If a web `UPDATE_CONFIG`/`SET_MODE` command IS pending, do not overwrite it from the device's old config—deliver the pending command in the response so ESP32 applies it and acks on next sync.
  5. Update `devices` live telemetry & `lastSeenAt = now()`.
  6. Normalize any open `DEVICE_OFFLINE` alarm.
  7. Process `events[]`: open/close `spray_cycles` rows and append `SPRAY`/`ALARM` entries to `system_events`. *(Also reconcile if `pumpOn` changed without an explicit event due to reboot/missed packet.)*
  8. Evaluate alarms:
     - `water_level` (`DRY_RUN`, `CRITICAL`) when `waterLow == true`.
     - `ds18b20_sensor` (`SENSOR_FAULT`, `WARNING`) when `tempValid == false`.
     - `temp_c` 5-zone (`LOLO` CRITICAL, `LO` WARNING, `HI` WARNING, `HIHI` CRITICAL) with hysteresis from `alarm_configs` when `tempValid == true`.
  9. Insert throttled `telemetry_logs` row if criteria met.
  10. Log compact `[SYNC]` trace into `system_events` only on state change, event/ack presence, or every ≥60s heartbeat (keeps trace console clean without flooding DB).
  11. Fetch remaining `PENDING` commands (mark them `DELIVERED` with `deliveredAt = now()`) and return JSON response:
      ```json
      {
        "ok": true,
        "serverTime": 1796784000,
        "recommendedIntervalMs": 5000,
        "commands": [
          { "id": 43, "type": "START_MANUAL", "payload": {} }
        ]
      }
      ```
      *(`recommendedIntervalMs` is `2000` whenever `pumpOn == true` or commands were just delivered, else `5000`.)*

### 6.2 Serverless Offline Detection (Zero Cron Needed)
- Whenever `GET /api/hmi/live` or `GET /api/alarms` runs, if `device.lastSeenAt != null` and `now - device.lastSeenAt > 30_000` ms, the server checks whether an open `DEVICE_OFFLINE` alarm exists and activates one if missing (and closes any orphaned `ACTIVE` spray cycle as `INTERRUPTED` if offline > 60s). When the ESP32 reconnects and calls `/api/device/sync`, `DEVICE_OFFLINE` automatically normalizes.

### 6.3 Authenticated Web API Routes (All Require Valid Better Auth Session)
- `ALL /api/auth/[...all]` — Better Auth handler (blocks `/sign-up*` with `403`).
- `GET /api/hmi/live` — Live device snapshot, computed online state, pending commands, active alarms, alarm config, last 60 telemetry points for mini-trend, latest 20 system events.
- `POST /api/hmi/commands` — Enqueue `START_MANUAL`, `STOP_MANUAL`, `EMERGENCY_STOP`, `SET_MODE`, or `UPDATE_CONFIG` (Zod-validated against ESP32 bounds: delay `1..3599999s`, active `1..3659s`, `1..4` slots). Immediately rejects `START_MANUAL` with `409 Conflict` if device is offline or `waterLow == true`.
- `GET /api/alarms` — Active & historical alarms with query filters (`status`, `severity`, `tagName`, `limit`, `offset`).
- `POST /api/alarms/ack` — Acknowledge single alarm ID or all open `ACTIVATION` alarms (records `acknowledgedByUserId` + `acknowledgedAt` + `system_events` entry).
- `GET / PUT /api/alarms/config` — Read/update 5-zone temperature thresholds + hysteresis.
- `GET /api/logs/telemetry` — Filtered telemetry historian + trend chart series (`range`: `1h | 6h | 24h | 7d | custom`).
- `GET /api/logs/cycles` — Paginated spray cycle audit history.
- `GET /api/logs/events` — Filtered system events + sync trace console feed.
- `GET /api/export/csv` — Streaming CSV download (`type=alarms | telemetry | cycles | events`, optional date range) with timestamped filename `autosprayer_<type>_YYYYMMDD_HHMMSS.csv` and UTF-8 BOM for clean Excel opening.
- `GET / POST /api/admin/users` & `PATCH / DELETE /api/admin/users/[id]` — Admin-only (`role === 'admin'`). Create user (synthesizes `${username}@sprayer.local`), reset password, toggle role (`admin` | `user`), delete user (forbids deleting self or the last remaining admin).

---

## 7. Authentication & Security Architecture

- **Library:** Better Auth (`better-auth`) configured with `drizzleAdapter(db, { provider: "pg" })`, `username()`, and `admin()` plugins.
- **Closed Registration:** `hooks.before` intercepts any request whose path starts with `/sign-up` and throws `APIError("FORBIDDEN", { message: "Pendaftaran publik dinonaktifkan." })`. No registration UI exists anywhere.
- **Username-Only UX:** Login form at `/login` has only **Username** and **Kata Sandi** inputs calling `authClient.signIn.username({ username, password })`. Admin user creation form asks for **Username**, **Nama Lengkap**, **Kata Sandi**, and **Peran (`Operator` / `Admin`)**—never email.
- **Route Protection (Next.js 16):**
  - `proxy.ts` performs fast cookie-presence redirect from protected routes to `/login` (and from `/login` to `/` if cookie present), excluding `/api/device/sync`, `/api/auth/*`, and static assets.
  - Every protected Server Component layout/page and every Web API Route Handler enforces authoritative server-side session verification via `auth.api.getSession({ headers: await headers() })` (never trusting `proxy.ts` cookie presence alone!). Admin routes additionally verify `session.user.role === "admin"`.
- **First-Run Seeding:** Idempotent `pnpm db:seed` script (run via `tsx`) ensures:
  1. Default `SPRAYER-01` row in `devices`.
  2. Default `temp_c` 5-zone row in `alarm_configs`.
  3. Initial `admin` account from `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` (created via Better Auth server API so password hashing matches runtime).

---

## 8. UI/UX Design System & Multi-Screen Layout

### 8.1 Visual Direction (Precision Agriculture SCADA — Zero AI Slop)
- **Aesthetic:** Crisp modern industrial instrument inspired by precision-agriculture hardware control panels—grounded botanical-sage light mode and deep pine-slate dark mode using the exact user-specified OKLCH tokens.
- **Token Architecture (`app/globals.css` + Tailwind v4 `@theme inline`):**
  - Keep exact `:root[data-theme="light"]` and `:root[data-theme="dark"]` tokens (`--text`, `--background`, `--primary`, `--secondary`, `--accent`), plus `:root { color-scheme: light dark; }` system fallback and an inline no-FOUC `<script>` in `app/layout.tsx` reading `localStorage("theme")` -> setting `data-theme` and `<meta name="color-scheme">` before first paint.
  - Derive elevated surfaces (`--surface-1`, `--surface-2`, `--border-subtle`) using `color-mix(in oklab, ...)` (avoiding `in oklch` low-chroma Chromium bug).
  - Semantic SCADA alarm tokens (`--alarm-lolo` violet, `--alarm-lo` sky-blue, `--alarm-normal` emerald/primary, `--alarm-hi` amber, `--alarm-hihi` crimson) calibrated separately for light and dark themes for >= 4.5:1 text contrast and >= 3:1 UI contrast, always paired with icons + text labels.
- **Typography (`next/font/google`):**
  - UI & Headings: `Plus Jakarta Sans` (crisp geometric readability, not default Inter/Arial).
  - SCADA Numerals, Tags, Clocks & Packet Traces: `JetBrains Mono` with `font-variant-numeric: tabular-nums` so live countdowns and temperatures never jitter horizontally.
- **Anti-AI-Slop Guardrails:**
  - Hairline `1px` structural borders + tonal surface contrast instead of drop-shadow card-ception.
  - Sharp architectural radii (`6px`–`10px`), intentional asymmetric SCADA layout (process mimic + live controls dominate; no 4 identical filler KPI boxes).
  - Zero decorative emojis, zero marketing fluff, zero purple/indigo gradients.

### 8.2 Responsive Application Shell
- **Desktop (`>= 1024px`):** Slim collapsible left rail navigation (`HMI Monitor`, `Alarm & Tren`, `Riwayat & DB`, `Diagnostik & Simulasi`, plus `Pengguna` for Admin) + compact top SCADA status strip (`Unit: SPRAYER-01`, live connection pill `ONLINE` / `OFFLINE` / `SIMULASI LOKAL`, active alarm counter pill linking to `/alarms`, live WIB digital clock `HH:MM:SS`, Theme toggle, User role menu + Logout).
- **Mobile (`< 1024px`):** Compact sticky top bar (status pill + alarm badge + theme/user menu) + fixed thumb-friendly bottom navigation bar (44px+ touch targets, `dvh`-safe layout). Tables use `@container` responsive stacked cards on narrow screens.

### 8.3 Screen Breakdown

1. **`/login` — Masuk Sistem:** Minimal centered instrument card with sprayer emblem, `Username` + `Kata Sandi` inputs, clear error state, theme toggle, zero registration link.
2. **`/` — HMI Monitor & Kendali:**
   - **Offline / Simulator / Dry-Run Alert Banner** (shown conditionally at top when applicable, with quick ACK button for active alarms).
   - **Primary Row (Asymmetric 7/5 split on desktop, stacked on mobile):**
     - *Left (Process Mimic & Live Telemetry):* Interactive SVG P&ID Process Mimic showing pesticide tank (animated fluid state `OK` vs `AIR HABIS` warning), float switch indicator (`GPIO 16`), DS18B20 probe with live °C readout + 5-zone LED strip (`LoLo | Lo | Normal | Hi | HiHi`), Pump Relay unit (`GPIO 27`, animated flow & nozzle mist when `pumpOn == true`), and active mode/countdown bar (`JEDA 00:42:15` / `J1 -> 07:00` / `MANUAL 01:12` / `MODE: MATI`).
     - *Right (Kendali Jarak Jauh / Remote Control):* Mode selector (`Mati` / `Jeda Waktu` / `Jadwal Harian`), collapsible/tabbed **Interval Editor** (`HHH:MM:SS` delay + `MM:SS` active) & **Schedule Editor** (1–4 slots with `HH:MM` + `MM:SS`), **Pompa Manual** toggle button (opens safety confirmation modal; disabled with explanation when `waterLow` or `offline`), and prominent **Emergency Stop** button (enabled while pump ON; opens 2-step confirmation modal switching mode to `MATI`). Pending command status badge (`Menunggu konfirmasi ESP32...`).
   - **Secondary Row:** Compact **Active Alarms** panel (with inline `ACK` buttons) + **Log Kejadian Terbaru** (latest 10 severity-coded events).
3. **`/alarms` — Alarm & Tren:**
   - **Active Alarms Queue** with per-row `ACK` + `ACK Semua` button, severity badges (`KRITIS`/`PERINGATAN`), and lifecycle pills (`AKTIF` / `DIKONFIRMASI` / `NORMAL`).
   - **5-Zone Temperature Alarm Configurator** (`LoLo`, `Lo`, `Hi`, `HiHi`, `Histeresis`) with live visual zone bar preview + save button.
   - **Telemetry Trend Chart** (Recharts responsive chart with shaded alarm zone bands, dashed threshold lines, range selector `1J / 6J / 24J / 7H`).
   - **Persistent Alarm History Table** (searchable, filterable by status/tag/severity, one-click `Export CSV`).
4. **`/logs` — Riwayat & Database:**
   - Tabbed SCADA Historian views:
     - **Siklus Penyemprotan (`spray_cycles`):** Trigger type, operator (if remote manual), start/end time, duration, temperature, outcome badge (`SELESAI`, `AIR HABIS`, `E-STOP`, `MANUAL`).
     - **Log Telemetri (`telemetry_logs`):** Paginated historian readings with date/mode filters + `Export CSV`.
     - **Audit Kejadian (`system_events`):** Complete chronological audit trail with category/severity filters + `Export CSV`.
5. **`/diagnostics` — Diagnostik Tag & Simulasi:**
   - **Mode Simulasi Lokal (Full Interactive In-Memory — User Decided):**
  - Powered by a shared isomorphic pure TypeScript alarm evaluator (`lib/scada/alarm-engine.ts`) and a root `SimulatorProvider` context so navigation across `/`, `/alarms`, and `/diagnostics` preserves live simulated state seamlessly without ever writing to Supabase.
  - **Hardware-First Priority:** Automatically pauses/overrides with a notice whenever the real ESP32 reports online (`lastSeenAt <= 30s`).
  - **Controls on `/diagnostics`:** Toggle switch to activate local simulation, Waveform selector (`Manual`, `Sinus`, `Ramp`, `Step`), Temperature slider (`0–60°C`), Dry-Run Fault toggle (`Simulasi AIR HABIS`), Sensor Disconnect toggle (`Simulasi T:ERR`), plus quick simulated Pump/Mode switches.
  - **Cross-Screen Interactive Scope:** While active, a persistent amber banner (`MODE SIMULASI LOKAL — DATA TIDAK DISIMPAN KE DB`) appears across affected views:
    - **`/` (HMI Monitor & Kendali):** SVG mimic, live tags, 5-zone strip, active alarm banner (with inline `ACK`), and all remote controls (`Mode`, `Jeda`/`Jadwal`, `Pompa Manual` respecting simulated `AIR HABIS` interlock, and `Emergency Stop`) operate interactively on simulated state in memory.
    - **`/alarms` (Alarm & Tren):** Live Active Alarms queue (`ACTIVATION -> ACKNOWLEDGED -> NORMALIZED` lifecycle with per-row and bulk `ACK`), top-bar active alarm counter, and live rolling Trend Chart (in-memory 120-point ring buffer with shaded threshold bands from current `alarm_configs`) run from simulated state. The Persistent Alarm History table below remains strictly hardware DB-backed (labeled `Riwayat DB Perangkat Keras`).
    - **`/logs` (Riwayat & Database):** Remains strictly hardware DB-backed (zero simulated rows).
   - **SCADA Tag Registry Table (LS 2/6):** Live table listing every tag (`SPRAYER_TEMP_C`, `TANK_FLOAT_LOW`, `PUMP_RELAY_OUT`, `OP_MODE`, `SPRAY_REMAINING_S`, `WIFI_RSSI_IP`, `NTP_SYNCED`, `UPTIME_S`), Pin/Source, Data Type, Current Value, Unit, Quality (`GOOD`/`BAD`/`SIMULATED`).
   - **ESP32 Sync Packet Trace Console (LS 7):** Monospace color-coded stream of `[SYNC]`, `[CMD]`, `[ACK]`, `[ERR]` entries with filter pills and connection health stats (`Last Seen`, `IP`, `SSID`, `Firmware`, `Timezone`).
6. **`/admin/users` — Manajemen Pengguna (Admin Only):**
   - User directory table (`Username`, `Nama`, `Peran`, `Dibuat`, actions).
   - `Tambah Pengguna` dialog (Username, Nama Lengkap, Kata Sandi, Peran `user` | `admin`).
   - Per-row `Ubah Kata Sandi` dialog and `Hapus` confirmation dialog (disables self-delete and last-admin delete with explicit reason).

---

## 9. ESP32 Firmware Rework (`esp-auto-sprayer`)

- **Partition & Stack Budget (`platformio.ini` & `include/config.h`):**
  - Add `board_build.partitions = min_spiffs.csv` (~1.9 MB app partition) and `bblanchon/ArduinoJson@^7.2.0` to `lib_deps`.
  - Increase `NETWORK_TASK_STACK_BYTES` from `8192` to `12288` for TLS (`WiFiClientSecure`).
- **Config & Captive Portal (`include/config.h`, `src/storage.cpp`, `src/net_time.cpp`):**
  - Bump `CONFIG_VERSION = 2` (with clean fallback migration or defaults for new fields): add `char serverUrl[129]` and `char deviceKey[65]` to `SprayerConfig` (keep `sizeof(SprayerConfig) <= 512` check satisfied!).
  - Optional gitignored `include/secrets.h` (with committed `include/secrets.h.example`) provides compile-time default `DEFAULT_SERVER_URL` and `DEFAULT_DEVICE_KEY`, while the Captive Portal (`AutoSprayer`) adds optional "URL Server Dashboard" and "Kunci API Perangkat" fields so URL/key can also be updated in the field without reflashing.
- **ControlTask ↔ NetworkTask Synchronization (`src/main.cpp`, `include/sprayer.h`):**
  - Extend `ControlCmdType` with `EMERGENCY_STOP` and extend `ControlCommand` (or a dedicated mutex-protected pending-config slot) so `NetworkTask` can safely push `UPDATE_CONFIG`, `SET_MODE`, `SET_MANUAL_PUMP`, and `EMERGENCY_STOP` to `ControlTask` (Core 1) without ever touching GPIO/NVS directly from Core 0.
  - Add a bounded FreeRTOS event ring/queue (`gEventQueue`, depth 16) where `ControlTask` posts `SprayerEvent` + `LOCAL_CONFIG_CHANGED` + command execution ACKs (`cmdId`, `ok`, `reason`) for `NetworkTask` to flush on the next sync.
- **Cloud Sync Module (`include/cloud_sync.h`, `src/cloud_sync.cpp`):**
  - Runs inside `NetworkTask` (Core 0) only when `wifiConnected && !setupModeActive && serverUrl[0] != '\0'`.
  - Adaptive interval: `2000ms` when pump active or command ack pending, `5000ms` idle, backing off up to `30000ms` on consecutive HTTP errors.
  - Sends `POST <serverUrl>/api/device/sync` with `x-device-key` header, `3000ms` connect / `4000ms` read timeout, supports both `https://` (`WiFiClientSecure` with TLS) and `http://` (for local LAN dev testing).
  - Parses response `commands[]`, enqueues each into `ControlTask`, and reports `commandAcks[]` on the next sync.
  - Preserves all existing host C++17 unit tests and adds host tests for sync JSON serialization/deserialization and config reconciliation.

---

## 10. Skills & Verification Plan

- **Skills to Install (`npx skills add`, after design approval):**
  - `anthropics/skills@frontend-design`
  - `shadcn-ui/ui@shadcn`
  - `better-auth/skills@better-auth-best-practices`
  - `vercel-labs/agent-skills@vercel-react-best-practices`
- **Verification:**
  - Web: `pnpm typecheck` / `pnpm lint` / `pnpm build`, Drizzle schema push + seed verification, end-to-end API tests (including simulated ESP32 `POST /api/device/sync` calls, alarm lifecycle transitions, closed `/sign-up` check, admin RBAC), and live visual + responsive + dark/light + console-error audit via **Chrome DevTools MCP**.
  - ESP32: Host C++17 unit tests (`g++ -std=c++17 -Wall -Wextra -Werror`) + PlatformIO build (`pio run`) verifying flash/RAM budget cleanly fits `min_spiffs.csv`.

---

## 11. Left to the Builder

- Exact SVG path geometry and micro-animation curves for the Tank + Float Switch + Pump + Spray Nozzle P&ID mimic.
- Exact shadcn/ui component selection (`Card`, `Table`, `Dialog`, `Tabs`, `Badge`, `Switch`, `Slider`, `Sheet`, `DropdownMenu`, `Sonner`/`Toast`) and Recharts configuration details.
- Exact pagination defaults (e.g., 25 rows/page) and exact CSV column header labels in Bahasa Indonesia.
- Exact `WiFiClientSecure` root CA vs. insecure TLS build flag option for local dev vs. Vercel production HTTPS on ESP32 (recommend shipping Let's Encrypt / Vercel root CA bundle with a `CLOUD_SYNC_ALLOW_INSECURE_TLS` dev flag).
- Exact local in-memory `SimulatorProvider` tick interval (e.g. 500ms–1000ms) and waveform math (Sine/Ramp/Step bounds and period).
