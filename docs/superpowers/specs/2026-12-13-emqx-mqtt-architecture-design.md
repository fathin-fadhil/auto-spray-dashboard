# Auto-Sprayer EMQX Cloud Serverless MQTT + Supabase Architecture — Design Specification

**Date:** 2026-12-13  
**Size:** Project (Full transport rework: ESP32 ↔ EMQX Cloud Serverless MQTT ↔ Browser WSS + EMQX Webhook → Supabase PostgREST RPCs + slimmed PostgreSQL history schema)  
**Repositories:**
- Web Dashboard (implemented here): `C:\Users\LAPTOP\Documents\Projects\auto-sprayer-dashboard`
- ESP32 Firmware (separate agent; contract documented in [ESP32_MQTT_COMMS_GUIDE.md](../../../ESP32_MQTT_COMMS_GUIDE.md)): `C:\Users\LAPTOP\Documents\Projects\esp-auto-sprayer`

---

## 1. Intent & Why

Previously, every ESP32 update and dashboard action went through HTTP polling (`ESP32 → Vercel Next.js → Supabase Postgres → Browser polling`), adding multi-second round-trip latency and waking Vercel serverless functions continuously.

Rework the communication architecture around **EMQX Cloud Serverless (Forever Free Tier)**:
- **Real-time path (<150 ms, zero Vercel hop, zero Postgres hop):** `ESP32 (MQTTS :8883) ↔ EMQX Cloud Serverless ↔ Browser (WSS :8084 via mqtt.js)`.
- **Historical persistence path (zero Vercel hop, zero Edge Functions):** EMQX Serverless's HTTP Server Connector posts averaged 2-minute telemetry and discrete spray lifecycle events directly to **Supabase PostgREST RPCs** (`ingest_telemetry`, `record_spray_event`, `handle_device_disconnect`).
- **Historical reads:** Next.js dashboard reads `telemetry_logs` and `spray_cycles` from Supabase PostgreSQL via Drizzle as before, and serves scoped browser MQTT credentials behind Better Auth (`GET /api/mqtt/config`).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Strictly within EMQX Cloud Serverless Forever Free Quota** (Spend Limit set to `$0`):
  - Session-minutes: `~60k / 1,000,000` per month (~6%)
  - Public traffic: `~80–120 MB / 1 GB` per month (~10%)
  - Rule action executions: `~22.3k / 1,000,000` per month (~2.2%)
  - Structural resources: **1 / 2 Connectors**, **3 / 4 Rules**, **1 / 1 Action per Rule**.
- **Instant Online/Offline & Live Status:** Use MQTT **Last Will and Testament (LWT)** on `status` (`retain=true`) and retained `state` / `config` messages so opening the dashboard renders current hardware state in <150 ms.
- **2-Minute Averaged Telemetry on ESP32:** Separate live `state` topic (no EMQX rule attached) from 2-minute averaged `telemetry` topic (triggers EMQX Rule #1 → Supabase `telemetry_logs` with `tempC` avg, `tempMinC`, `tempMaxC`, `sampleCount`), keeping DB rows at ~720/day (~21.6k/mo).
- **Offline Config Editing with Timestamp LWW:** Browser can edit Mode/Interval/Schedule even while ESP32 is offline by publishing retained `config/desired` with UTC `updatedAt`; ESP32 compares against NVS `configUpdatedAt` (leveraging the DS1307 RTC) on reconnect and keeps whichever edit is newer. Manual pump & Emergency Stop stay strictly non-retained (`cmd`) and online-only.
- **Least-Privilege Security:** Two separate EMQX Built-in Auth users (`esp32_sprayer` and `web_dashboard`) with strict topic ACLs; browser never has publish access to `telemetry` or `events`; `web_dashboard` credentials served only behind Better Auth (`GET /api/mqtt/config`); Supabase RPC functions restricted to `service_role` only.
- **Slimmed PostgreSQL Schema:** Drop `devices` and `device_commands` tables (live state & commands now live in EMQX); keep only `telemetry_logs`, `spray_cycles`, and Better Auth tables (`user`, `session`, `account`, `verification`).
- **Self-Contained ESP32 Agent Handoff:** Deliver `ESP32_MQTT_COMMS_GUIDE.md` at repo root pinning the exact wire contract while recommending ESP-IDF `esp_mqtt_client` (`<mqtt_client.h>`) and allowing the ESP32 agent to select the optimal C++ MQTT client.

### Non-Goals
- Upgrading to paid EMQX Cloud Dedicated (native PostgreSQL sink & JWT auth are Dedicated-only and intentionally avoided).
- Deploying Supabase Edge Functions (PostgREST + Postgres RPCs handle all persistence natively).
- Multi-device fleet UI (primary unit remains `SPRAYER-01`; topic wildcard `autosprayer/+/...` keeps schema extensible).
- Displaying RTC/NTP internals in the dashboard UI (keep existing clean SVG visualization + timing metadata).

### Anti-Goals
- Exposing EMQX credentials in `NEXT_PUBLIC_*` client bundles or allowing `anon` Supabase key to invoke ingestion RPCs.
- Putting an EMQX Rule on the high-frequency `state` topic (would waste rule-action quota and bloat Supabase).
- Using `cleanSession=false` or retained `cmd` for `START_MANUAL` / `EMERGENCY_STOP` (risks delayed pump activation hours after disconnect).
- Allowing EMQX Serverless spend overages (always configure Spend Limit = `$0`).

---

## 3. Approaches Considered

| Approach | Summary | Tradeoffs | Decision |
|---|---|---|---|
| **A. EMQX Serverless + Supabase PostgREST RPC + Browser `mqtt.js`** | Real-time via EMQX (`8883`/`8084`); EMQX 1 HTTP Connector + 3 Rules POST raw JSON directly to Supabase `/rest/v1/rpc/*` (`service_role`). | Uses only free Serverless HTTP connector, zero Edge Functions, zero Vercel hop for telemetry/events, native Postgres `jsonb` handles `null` cleanly. Requires public Supabase URL (standard for Supabase Cloud). | **Chosen** |
| **B. EMQX Serverless + Supabase Edge Function + Browser `mqtt.js`** | Same real-time MQTT path, but EMQX webhooks hit a Deno Edge Function that inserts into Postgres. | Supports arbitrary TS logic, **but** adds Supabase CLI deployment, extra cold starts, and another codebase to maintain for simple SQL inserts/updates. | Rejected |
| **C. EMQX Serverless + Next.js `/api/mqtt/ingest` Webhook** | Same real-time MQTT path, but EMQX webhooks hit a Vercel Next.js route using Drizzle. | Keeps all writes in Drizzle, **but** still wakes Vercel serverless functions every 2 minutes instead of writing directly to Supabase. | Rejected |

---

## 4. MQTT Topic Topology & Wire Protocol

Base prefix: `autosprayer/{deviceId}` (currently `autosprayer/SPRAYER-01`).

| Topic | Direction | QoS | Retain | EMQX Rule | Purpose & Cadence |
|---|---|---|---|---|---|
| `autosprayer/{id}/status` | ESP32 → Broker → Web | 1 | **true** | None | Connection state. ESP32 publishes `{"online":true,"fw":"3.0.0","ssid":"...","ip":"..."}` on connect; Broker publishes **LWT** `{"online":false}` immediately on ungraceful disconnect. |
| `autosprayer/{id}/state` | ESP32 → Broker → Web | 0 | **true** | None | Live status for SVG visualization & countdown. Event-driven (immediate on pump/water/mode/temp ≥ 0.2°C change) + heartbeat: **1s** while `pumpOn=true`, **10s** idle. |
| `autosprayer/{id}/config` | ESP32 → Broker → Web | 1 | **true** | None | Authoritative reported NVS config from ESP32. Published on connect and after any LCD or remote config save. Includes `updatedAt` (UTC epoch seconds). |
| `autosprayer/{id}/config/desired` | Web → Broker → ESP32 | 1 | **true** | None | Desired config written by dashboard (works online OR offline). Carries UTC `updatedAt`. ESP32 applies iff `desired.updatedAt > cfg.configUpdatedAt`. |
| `autosprayer/{id}/cmd` | Web → Broker → ESP32 | 1 | **false** | None | Real-time actions (`START_MANUAL`, `STOP_MANUAL`, `EMERGENCY_STOP`) — online-only, never retained. |
| `autosprayer/{id}/telemetry` | ESP32 → Broker → Supabase | 1 | **false** | **Rule #1** | 2-minute averaged sensor reading (`tempC` avg, `tempMinC`, `tempMaxC`, `sampleCount`, `tempValid`, `waterLow`, `pumpOn`, `mode`, `uptimeSec`). |
| `autosprayer/{id}/events` | ESP32 → Broker → Supabase | 1 | **false** | **Rule #2** | Discrete pump lifecycle events (`AUTO_STARTED`, `AUTO_FINISHED`, `MANUAL_STARTED`, `MANUAL_STOPPED`, `ABORTED_WATER_LOW`, `EMERGENCY_STOPPED`). |
| `$events/client_disconnected` | Broker → Supabase | — | — | **Rule #3** | System event filtered to `username = 'esp32_sprayer'` — closes any orphaned `ACTIVE` `spray_cycles` row as `INTERRUPTED`. |

### Exact JSON Payloads

1. **`status`** (retained, QoS 1; LWT payload is `{"online":false}`):
   ```json
   {
     "online": true,
     "fw": "3.0.0",
     "ssid": "KebunWiFi",
     "ip": "192.168.1.42",
     "tzLabel": "WIB+07",
     "tzOffsetSec": 25200
   }
   ```
2. **`state`** (retained, QoS 0):
   ```json
   {
     "tempC": 29.4,
     "tempValid": true,
     "waterLow": false,
     "pumpOn": false,
     "sprayingActive": false,
     "manualActive": false,
     "mode": "SCHEDULE",
     "remainingSec": 1800,
     "manualElapsedSec": 0,
     "nextSlotIndex": 0,
     "uptimeSec": 45210,
     "ts": 1797112000
   }
   ```
   *(If `tempValid` is `false`, `tempC` MUST be JSON `null`.)*
3. **`config`** & **`config/desired`** (retained, QoS 1):
   ```json
   {
     "mode": "SCHEDULE",
     "intervalDelaySec": 3600,
     "intervalActiveSec": 300,
     "scheduleCount": 2,
     "slots": [
       { "hour": 7, "minute": 0, "activeSec": 300 },
       { "hour": 17, "minute": 0, "activeSec": 300 },
       { "hour": 12, "minute": 0, "activeSec": 300 },
       { "hour": 20, "minute": 0, "activeSec": 300 }
     ],
     "updatedAt": 1797112000
   }
   ```
4. **`cmd`** (non-retained, QoS 1):
   ```json
   { "type": "START_MANUAL", "actor": "Administrator", "ts": 1797112000 }
   ```
   Valid `type`: `"START_MANUAL"` | `"STOP_MANUAL"` | `"EMERGENCY_STOP"`.
5. **`telemetry`** (non-retained, QoS 1 — published every **120 seconds** by ESP32):
   ```json
   {
     "tempC": 29.4,
     "tempMinC": 29.1,
     "tempMaxC": 29.7,
     "sampleCount": 120,
     "tempValid": true,
     "waterLow": false,
     "pumpOn": false,
     "mode": "SCHEDULE",
     "uptimeSec": 45210
   }
   ```
   - Over each 120s window (sampled every 1s when DS18B20 is polled): `tempC` = arithmetic mean rounded to 1 decimal (`null` if `sampleCount == 0`), `tempValid` = `sampleCount > 0`, `waterLow` = `true` if water was low at any point during the window (sticky safety flag), `pumpOn` = `true` if pump ran at any point during the window, `mode` = mode at flush time.
6. **`events`** (non-retained, QoS 1):
   ```json
   {
     "type": "MANUAL_STARTED",
     "triggerSource": "MANUAL_REMOTE",
     "actor": "Administrator",
     "tempC": 29.4,
     "durationSec": 0,
     "mode": "SCHEDULE"
   }
   ```
   - `type`: `"AUTO_STARTED"` | `"AUTO_FINISHED"` | `"MANUAL_STARTED"` | `"MANUAL_STOPPED"` | `"ABORTED_WATER_LOW"` | `"EMERGENCY_STOPPED"`
   - `triggerSource` (used on `*_STARTED`): `"AUTO_INTERVAL"` | `"AUTO_SCHEDULE"` | `"MANUAL_LOCAL"` | `"MANUAL_REMOTE"`
   - `actor`: string for `MANUAL_REMOTE` (echoed from `cmd.actor`), else `null`
   - `durationSec`: elapsed spray seconds on finish/stop/abort/estop (or `null` on start)

### Bidirectional Offline Config Reconciliation (`config` vs `config/desired`)
- **ESP32:** Stores `int64_t configUpdatedAt` in NVS (UTC Unix seconds).
  - On physical LCD edit: if system clock is valid (`>= 1704067200`), set `cfg.configUpdatedAt = epochNow`; if clock is unset, set `cfg.configUpdatedAt = 0` and mark `localEditedWithoutClock = true` (once NTP/RTC sets valid time, stamp `epochNow`). Publish updated retained `config`.
  - On receiving `config/desired`: validate bounds (`delay 1..3599999`, `active 1..3659`, `scheduleCount 1..4`, 4 valid slots). Apply and save to NVS **iff** `desired.updatedAt > cfg.configUpdatedAt` (and not blocked by an unsynced-clock local edit). Immediately publish updated retained `config` (with `updatedAt = desired.updatedAt`). If `cfg.configUpdatedAt >= desired.updatedAt`, ignore `desired` and re-publish retained `config` so the browser sees ESP32's newer LCD config.
- **Dashboard:** Subscribes to both `config` (reported) and `config/desired`.
  - Displays whichever has the higher `updatedAt` (so offline edits saved on the dashboard stay visible immediately across page reloads!).
  - Shows `"Menunggu sinkronisasi ESP32"` badge whenever `desired.updatedAt > reported.updatedAt`; badge disappears automatically the instant ESP32 applies the config and publishes updated `config`.

---

## 5. EMQX Cloud Serverless Setup Guide (Console Settings)

1. **Create Deployment:**
   - Plan: **Serverless** (Free Tier), choose nearest region (e.g., `ap-southeast-1` Singapore for Indonesia + Supabase Singapore).
   - **Spend Limit:** Set to **`$0`** (strictly caps usage to the forever-free quota — never bills).
   - Note from **Overview**: Broker Address (`<id>.ala.asia-southeast1.emqxsl.com`), Ports `8883` (MQTTS) & `8084` (WSS), and download **`emqxsl-ca.crt`**.

2. **Access Control → Authentication (Built-in Database):**
   Create 2 users with strong generated passwords:
   - `esp32_sprayer`
   - `web_dashboard`

3. **Access Control → Authorization (Built-in Database ACL Rules — evaluated top-to-bottom):**

   | Username | Action | Permission | Topic |
   |---|---|---|---|
   | `esp32_sprayer` | Publish | Allow | `autosprayer/SPRAYER-01/status` |
   | `esp32_sprayer` | Publish | Allow | `autosprayer/SPRAYER-01/state` |
   | `esp32_sprayer` | Publish | Allow | `autosprayer/SPRAYER-01/config` |
   | `esp32_sprayer` | Publish | Allow | `autosprayer/SPRAYER-01/telemetry` |
   | `esp32_sprayer` | Publish | Allow | `autosprayer/SPRAYER-01/events` |
   | `esp32_sprayer` | Subscribe | Allow | `autosprayer/SPRAYER-01/cmd` |
   | `esp32_sprayer` | Subscribe | Allow | `autosprayer/SPRAYER-01/config/desired` |
   | `esp32_sprayer` | All | Deny | `#` |
   | `web_dashboard` | Subscribe | Allow | `autosprayer/SPRAYER-01/status` |
   | `web_dashboard` | Subscribe | Allow | `autosprayer/SPRAYER-01/state` |
   | `web_dashboard` | Subscribe | Allow | `autosprayer/SPRAYER-01/config` |
   | `web_dashboard` | Subscribe | Allow | `autosprayer/SPRAYER-01/config/desired` |
   | `web_dashboard` | Publish | Allow | `autosprayer/SPRAYER-01/cmd` |
   | `web_dashboard` | Publish | Allow | `autosprayer/SPRAYER-01/config/desired` |
   | `web_dashboard` | All | Deny | `#` |

4. **Data Integration → Connector (`1 / 2`):**
   - Type: **HTTP Server (Webhook)**
   - Name: `supabase_postgrest`
   - Base URL: `https://<your-project-ref>.supabase.co`
   - Headers *(uses Supabase's new Secret API key `sb_secret_...`, NOT legacy `service_role` JWT)*:
     - `Content-Type`: `application/json`
     - `apikey`: `sb_secret_<your-emqx-secret-key>`
     - *(Do **NOT** add an `Authorization: Bearer ...` header — `sb_secret_...` is not a JWT and PostgREST rejects non-JWTs in `Authorization`! Supabase's gateway automatically maps `apikey: sb_secret_...` to PostgreSQL's `service_role`.)*

5. **Data Integration → Rules (`3 / 4`, 1 Action per Rule):**
   - **Rule 1 (`ingest_telemetry`):**
     - SQL:
       ```sql
       SELECT
         nth(2, split(topic, '/')) AS device_id,
         payload
       FROM
         "autosprayer/+/telemetry"
       ```
     - Action: Connector `supabase_postgrest`, Method `POST`, URL Path `/rest/v1/rpc/ingest_telemetry`
     - Body Template:
       ```json
       {"p_device_id": "${device_id}", "p_payload": ${payload}}
       ```
   - **Rule 2 (`record_spray_event`):**
     - SQL:
       ```sql
       SELECT
         nth(2, split(topic, '/')) AS device_id,
         payload
       FROM
         "autosprayer/+/events"
       ```
     - Action: Connector `supabase_postgrest`, Method `POST`, URL Path `/rest/v1/rpc/record_spray_event`
     - Body Template:
       ```json
       {"p_device_id": "${device_id}", "p_payload": ${payload}}
       ```
   - **Rule 3 (`handle_esp32_disconnect`):**
     - SQL:
       ```sql
       SELECT
         clientid AS device_id,
         reason
       FROM
         "$events/client_disconnected"
       WHERE
         username = 'esp32_sprayer'
       ```
     - Action: Connector `supabase_postgrest`, Method `POST`, URL Path `/rest/v1/rpc/handle_device_disconnect`
     - Body Template:
       ```json
       {"p_device_id": "${device_id}", "p_reason": "${reason}"}
       ```

### Monthly Free-Tier Quota Math
- **Session Minutes:** 1 ESP32 24/7 (`43,200`) + dashboard open 4h/day (`7,200`) = `~50,400 / 1,000,000` (**5.0%**)
- **Rule Executions:** `telemetry` every 2m (`21,600`) + `events` (`~600`) + disconnects (`~100`) = `~22,300 / 1,000,000` (**2.2%**)
- **Public Traffic:** `state` (220 B × 10s idle = `57 MB` in + `10 MB` out for 4h/day browser; or `114 MB` total even if browser open 24/7) + `telemetry` (`6 MB`) + `events`/`config` (`<1 MB`) = **`~75–125 MB / 1,024 MB`** (**7–12%**)

---

## 6. Supabase PostgreSQL Schema & RPC Functions

### 6.1 Drizzle Schema (`db/schema.ts`)
- **Better Auth Tables (unchanged):** `user`, `session`, `account`, `verification`
- **Dropped Tables:** `devices`, `device_commands`
- **IoT History Tables (2 Tables):**
  1. **`telemetry_logs`:**
     - `id` `bigserial` PK
     - `deviceId` `text` not null (default `'SPRAYER-01'`)
     - `recordedAt` `timestamptz` not null default `now()`
     - `tempC` `real` nullable *(2-min average)*
     - `tempMinC` `real` nullable *(2-min min)*
     - `tempMaxC` `real` nullable *(2-min max)*
     - `sampleCount` `integer` not null default `1`
     - `tempValid` `boolean` not null
     - `waterLow` `boolean` not null
     - `pumpOn` `boolean` not null
     - `mode` `text` not null
     - `uptimeSec` `bigint` (mode `"number"`) not null default `0`
     - Index: `(deviceId, recordedAt)`
  2. **`spray_cycles`:**
     - `id` `bigserial` PK
     - `deviceId` `text` not null
     - `triggerSource` `text` not null (`'AUTO_INTERVAL' | 'AUTO_SCHEDULE' | 'MANUAL_LOCAL' | 'MANUAL_REMOTE'`)
     - `triggeredByName` `text` nullable *(operator name echoed from MQTT `cmd.actor`)*
     - `startedAt` `timestamptz` not null default `now()`
     - `endedAt` `timestamptz` nullable
     - `durationSec` `integer` nullable
     - `startTempC` `real` nullable
     - `endTempC` `real` nullable
     - `outcome` `text` not null default `'ACTIVE'` (`'ACTIVE' | 'COMPLETED' | 'STOPPED_MANUAL' | 'ABORTED_WATER_LOW' | 'EMERGENCY_STOPPED' | 'INTERRUPTED'`)
     - Index: `(deviceId, startedAt)`

### 6.2 Supabase PostgreSQL RPC Functions (`db/mqtt-rpc.sql` + `db/init-mqtt-rpc.ts`)
Installed idempotently via `pnpm db:init-rpc` (and runnable directly in Supabase SQL Editor):

1. **`public.ingest_telemetry(p_device_id text, p_payload jsonb) RETURNS void`:**
   - Parses `tempC`, `tempMinC`, `tempMaxC`, `sampleCount`, `tempValid`, `waterLow`, `pumpOn`, `mode`, `uptimeSec` from `p_payload` with safe `NULLIF`/`COALESCE` handling and inserts into `public.telemetry_logs`.
2. **`public.record_spray_event(p_device_id text, p_payload jsonb) RETURNS void`:**
   - On `AUTO_STARTED` / `MANUAL_STARTED`: closes any lingering `ACTIVE` cycle for `p_device_id` as `INTERRUPTED`, then inserts a new `ACTIVE` row into `public.spray_cycles`.
   - On `AUTO_FINISHED` (`COMPLETED`), `MANUAL_STOPPED` (`STOPPED_MANUAL`), `ABORTED_WATER_LOW` (`ABORTED_WATER_LOW`), `EMERGENCY_STOPPED` (`EMERGENCY_STOPPED`): updates the latest `ACTIVE` cycle for `p_device_id` with `ended_at = NOW()`, `duration_sec`, `end_temp_c`, and `outcome`.
3. **`public.handle_device_disconnect(p_device_id text, p_reason text DEFAULT NULL) RETURNS void`:**
   - Updates any `ACTIVE` cycle for `p_device_id` to `outcome = 'INTERRUPTED'`, `ended_at = NOW()`, `duration_sec = EXTRACT(EPOCH FROM (NOW() - started_at))::int`.
4. **Permissions:** `REVOKE ALL` from `PUBLIC, anon, authenticated`; `GRANT EXECUTE` to `service_role` only. Also enable RLS (with no public policies) on `telemetry_logs` and `spray_cycles` so PostgREST `anon` key cannot read/write them (Next.js connects via Drizzle postgres role; EMQX uses `service_role`).

---

## 7. Next.js Dashboard Architecture

### 7.1 Environment Variables
- Existing: `DATABASE_URL`, `DIRECT_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`
- **New (server-only, never `NEXT_PUBLIC_*`):**
  - `EMQX_WSS_URL` — e.g. `wss://<id>.ala.asia-southeast1.emqxsl.com:8084/mqtt`
  - `EMQX_WEB_USERNAME` — e.g. `web_dashboard`
  - `EMQX_WEB_PASSWORD` — strong password created in EMQX console
- **Removed:** `DEVICE_API_KEY` (no longer needed once `POST /api/device/sync` is removed).

### 7.2 API Surface
- **Added:**
  - `GET /api/mqtt/config` (Better Auth protected) → `{ brokerUrl, username, password, deviceId, clientId }` (generates per-session unique `clientId` like `web_<username>_<8hex>`).
- **Kept (reads/resets Supabase PostgreSQL):**
  - `GET /api/history/cycles` (uses `sprayCycles.triggeredByName` directly — no `user` join needed!)
  - `GET /api/history/telemetry` (includes `tempMinC`, `tempMaxC`, `sampleCount`)
  - `POST /api/history/reset` (deletes `telemetry_logs` + `spray_cycles`; preserves Better Auth tables)
  - `GET /api/export/csv` (`type=cycles | telemetry`, adds `Suhu Min (C)`, `Suhu Max (C)`, `Jumlah Sampel` to telemetry CSV)
  - `ALL /api/auth/[...all]`, `GET/POST /api/admin/users`, `PATCH/DELETE /api/admin/users/[id]`
- **Removed:**
  - `POST /api/device/sync`, `GET /api/device/live`, `POST /api/device/commands`, `lib/sprayer/sync-service.ts`, `lib/sprayer/sync-helpers.ts` (replaced by `lib/sprayer/mqtt-protocol.ts` pure parsers/builders!).

### 7.3 Frontend Real-Time Provider (`components/providers/device-provider.tsx`)
- Installs `mqtt` (`mqtt.js` v5).
- On mount:
  1. Fetches `GET /api/mqtt/config` AND initial history snapshot (`GET /api/history/telemetry?range=24h&limit=60` + `GET /api/history/cycles?limit=5`).
  2. Connects `mqtt.connect(brokerUrl, { username, password, clientId, protocolVersion: 4, clean: true, reconnectPeriod: 3000, keepalive: 30 })`.
  3. Subscribes to:
     - `autosprayer/SPRAYER-01/status`
     - `autosprayer/SPRAYER-01/state`
     - `autosprayer/SPRAYER-01/config`
     - `autosprayer/SPRAYER-01/config/desired`
  4. Tracks `mqttState: "connecting" | "connected" | "reconnecting" | "error"` (surfaced gracefully in top bar if broker creds are missing or browser loses internet).
  5. Reconciles `effectiveConfig`: if `desiredConfig && (!reportedConfig || desiredConfig.updatedAt > reportedConfig.updatedAt)`, show `desiredConfig` + `configSyncPending = true`; otherwise show `reportedConfig` + `configSyncPending = false`.
  6. `sendCommand`:
     - `START_MANUAL` / `STOP_MANUAL` / `EMERGENCY_STOP`: requires `mqttConnected && device.isOnline` (and `!waterLow` for `START_MANUAL`), publishes QoS 1 non-retained JSON to `autosprayer/SPRAYER-01/cmd` with `actor: user.name`.
     - `UPDATE_CONFIG` / `SET_MODE`: works online OR offline as long as `mqttConnected`; publishes QoS 1 **retained** JSON to `autosprayer/SPRAYER-01/config/desired` with `updatedAt: Math.floor(Date.now() / 1000)`.
  7. When `state.pumpOn` flips from `true` → `false` (spray ended), triggers a lightweight refresh of `recentCycles` (`GET /api/history/cycles?limit=5`) after ~1.5s so the "Penyemprotan Terakhir" card updates automatically!
  8. All existing UI components (`AppShell`, `DashboardClient`, `SprayerVisual`, `TempMiniChart`, `ControlPanel`, `HistoryClient`, `AdminUsersClient`) keep their exact look and layout — now updating in real time (<150 ms) instead of 3-second polling!

---

## 8. Left to the Builder

- Exact Recharts formatting for optional min/max temperature range tooltip on `/history` telemetry chart.
- Exact toast wording for MQTT broker connection loss/recovery and offline config queued state.
- Exact `ESP32_MQTT_COMMS_GUIDE.md` formatting and C++ struct sizing check (delivered alongside this spec).
