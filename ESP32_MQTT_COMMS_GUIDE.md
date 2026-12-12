# ESP32 Auto-Sprayer — EMQX Cloud Serverless MQTT Integration Guide

This specification is the **authoritative wire contract** for migrating `esp-auto-sprayer` (`C:\Users\LAPTOP\Documents\Projects\esp-auto-sprayer`) from HTTP polling (`POST /api/device/sync`) to **EMQX Cloud Serverless MQTT (TLS port 8883)**.

The web dashboard connects directly to EMQX over WSS (`8084`) for real-time control/status, while EMQX Serverless pushes averaged telemetry and spray events directly into Supabase PostgreSQL via HTTP Webhook RPCs.

---

## 1. Architecture & Safety Rules (Non-Negotiable)

1. **FreeRTOS Core Isolation (Unchanged):**
   - `ControlTask` (Core 1, Priority 3, 20 ms tick) owns GPIO, pump relay, dry-run float switch (`GPIO 16`), DS18B20 (`GPIO 4`), DS1307 RTC (`Wire1`), 16×2 LCD (`Wire`), and NVS writes.
   - `NetworkTask` (Core 0, Priority 1) owns Wi-Fi STA, Setup Mode AP/Captive Portal, NTP/TZ, and the **MQTT client**.
   - MQTT network stalls, TLS handshakes, or broker outages MUST NEVER block `ControlTask` or delay dry-run `AIR HABIS` pump cutoff.
2. **MQTT Library Choice (Recommended, Agent's Call):**
   - **Recommended:** ESP-IDF's built-in **`esp_mqtt_client`** (`#include <mqtt_client.h>`, already included in `espressif32` Arduino framework — zero extra `lib_deps`, native TLS, native QoS 1, native LWT, async background task, automatic exponential-backoff reconnect, no 256-byte buffer cap).
   - You may choose another client library (e.g., `PubSubClient` or `AsyncMqttClient`) if you determine it is cleaner/faster for the codebase, **provided** it satisfies: TLS with `emqxsl-ca.crt` on port `8883`, QoS 1 publish & subscribe, Retained messages, LWT, payloads up to 1 KB, and non-blocking operation on Core 0.
3. **Remove Old HTTP Sync:**
   - Replace `include/cloud_sync.h` & `src/cloud_sync.cpp` HTTP polling (`POST /api/device/sync`, `CommandAck`, `CommandDedupRing`) with MQTT sync (`include/mqtt_sync.h` & `src/mqtt_sync.cpp` or updated `cloud_sync.*`).
   - Keep `board_build.partitions = min_spiffs.csv` and `ArduinoJson@^7.2.0` in `platformio.ini`.

---

## 2. Broker Connection, TLS & Authentication

- **Transport:** MQTT 3.1.1 over TLS (`mqtts://`), Port **`8883`** (EMQX Cloud Serverless has no plaintext port `1883`).
- **Root CA Certificate:** Embed EMQX Cloud Serverless CA certificate (**`emqxsl-ca.crt`**, downloadable from EMQX Cloud Serverless Deployment Overview / `https://assets.emqx.com/data/emqxsl-ca.crt`) in `PROGMEM` / flash.
- **Client ID:** Must be exactly **`SPRAYER-01`** (`DEVICE_ID`). *(EMQX Rule #3 uses `clientid` on `$events/client_disconnected` to close orphaned spray cycles for `SPRAYER-01`.)*
- **Credentials:** Username + Password from EMQX Built-in Database (`esp32_sprayer` + password).
- **Session Options:**
  - `clean_session = true` (NEVER `false` — prevents stale `START_MANUAL` replay after offline outages!)
  - `keepalive = 30` seconds (detects silent power/Wi-Fi loss within ~45s and triggers LWT + Rule #3)
- **Last Will and Testament (LWT):**
  - Topic: `autosprayer/SPRAYER-01/status`
  - Payload: `{"online":false}`
  - QoS: `1`
  - Retain: `true`
- **On MQTT Connected (`MQTT_EVENT_CONNECTED`):**
  1. Subscribe to `autosprayer/SPRAYER-01/cmd` (QoS 1)
  2. Subscribe to `autosprayer/SPRAYER-01/config/desired` (QoS 1)
  3. Publish retained `autosprayer/SPRAYER-01/status` (QoS 1, `retain=true`)
  4. Publish retained `autosprayer/SPRAYER-01/config` (QoS 1, `retain=true`)
  5. Publish retained `autosprayer/SPRAYER-01/state` (QoS 0, `retain=true`)

---

## 3. NVS Config & Captive Portal Provisioning (`SprayerConfig` v3)

Bump `CONFIG_VERSION` from `2` to `3` in `include/config.h` (stay within `static_assert(sizeof(SprayerConfig) <= 512)`):

- **Replace** `serverUrl[129]` and `deviceKey[65]` with:
  - `char mqttHost[97]` (e.g. `"xxxxxxxx.ala.asia-southeast1.emqxsl.com"`)
  - `uint16_t mqttPort` (default `8883`)
  - `char mqttUser[33]` (e.g. `"esp32_sprayer"`)
  - `char mqttPass[65]`
  - `int64_t configUpdatedAt` (UTC Unix seconds of last config change; `0` if never set with valid clock)
- **Compile-time defaults:** Gitignored `include/secrets.h` (with committed `include/secrets.h.example`):
  ```cpp
  #define DEFAULT_MQTT_HOST ""
  #define DEFAULT_MQTT_PORT 8883
  #define DEFAULT_MQTT_USER "esp32_sprayer"
  #define DEFAULT_MQTT_PASS ""
  ```
- **Captive Portal (`AutoSprayer`):** Replace URL/API-key inputs with optional **Broker MQTT (Host)**, **Port MQTT** (`8883`), **Username MQTT**, and **Password MQTT** fields so credentials can be updated in the field without reflashing.
- **MQTT disabled guard:** If `mqttHost[0] == '\0'` or `setupModeActive == true` or `!wifiConnected`, keep MQTT stopped/disconnected cleanly.

---

## 4. Topic Contract & Exact JSON Schemas

All topics are prefixed with `autosprayer/SPRAYER-01/` (`DEVICE_ID`).

### 4.1 `autosprayer/SPRAYER-01/status` (Publish, QoS 1, Retain = `true`)
Published immediately upon connecting (and replaced by LWT `{"online":false}` on disconnect):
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
On clean shutdown or entering Setup Mode (`ENTER_SETUP`), publish `{"online":false}` (`retain=true`, QoS 1) before disconnecting.

### 4.2 `autosprayer/SPRAYER-01/state` (Publish, QoS 0, Retain = `true`)
Real-time telemetry read ONLY by the dashboard (no EMQX rule attached):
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
- **Null rule:** When `tempValid == false` (or `isnan(tempC)` / out of `-55..125`), set `"tempC": null`.
- **Publishing cadence (stays well under 1 GB/month EMQX free traffic quota):**
  - **Immediate publish** whenever ANY of these change: `pumpOn`, `sprayingActive`, `manualActive`, `waterLow`, `mode`, `tempValid`, `nextSlotIndex`, OR `|tempC - lastPublishedTempC| >= 0.2f` (with a minimum 500 ms debounce on temperature jitter).
  - **Periodic heartbeat:** every **`1000 ms`** while `pumpOn == true` (smooth live countdown), or every **`10000 ms`** while `pumpOn == false`.

### 4.3 `autosprayer/SPRAYER-01/config` (Publish, QoS 1, Retain = `true`)
Authoritative reported NVS config. Published on connect and immediately whenever config changes (via LCD buttons or applied `config/desired` or `EMERGENCY_STOP`):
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
- Always include all 4 `slots` (`0..3`), `scheduleCount` (`1..4`), `intervalDelaySec` (`1..3599999`), `intervalActiveSec` (`1..3659`).
- `updatedAt` is `cfg.configUpdatedAt` (UTC Unix seconds).

### 4.4 `autosprayer/SPRAYER-01/config/desired` (Subscribe, QoS 1, Retained by Web)
Same JSON schema as `config` above.

**Bidirectional Timestamp Last-Write-Wins (LWW) Rules:**
1. Validate payload strictly (`mode` in `OFF|INTERVAL|SCHEDULE`, `intervalDelaySec` in `1..3599999`, `intervalActiveSec` in `1..3659`, `scheduleCount` in `1..4`, `slots.size() == 4`, each slot `hour 0..23`, `minute 0..59`, `activeSec 1..3659`, `updatedAt >= 1704067200`). Ignore malformed payloads.
2. Compare `desired.updatedAt` against NVS `cfg.configUpdatedAt`:
   - **If `desired.updatedAt > cfg.configUpdatedAt` (and `!localEditedWithoutClock`):**
     - Apply config via `ControlTask`, set `cfg.configUpdatedAt = desired.updatedAt`, persist to NVS, and immediately publish the updated retained `autosprayer/SPRAYER-01/config`.
   - **If `cfg.configUpdatedAt >= desired.updatedAt` (or `localEditedWithoutClock`):**
     - Ignore the stale `desired` message (local LCD edit wins!) and publish retained `autosprayer/SPRAYER-01/config` so the dashboard syncs to the ESP32's newer config.
3. **Physical LCD edit timestamping:**
   - Whenever the user saves mode/interval/schedule on the LCD:
     - If `epochNow >= 1704067200` (valid DS1307 RTC or NTP clock): set `cfg.configUpdatedAt = epochNow`, `localEditedWithoutClock = false`, save to NVS, and publish retained `config`.
     - If clock is unset (`epochNow < 1704067200`): set `localEditedWithoutClock = true` in RAM; as soon as NTP or `Atur Waktu` sets a valid clock, stamp `cfg.configUpdatedAt = epochNow`, save to NVS, clear the flag, and publish retained `config`.

### 4.5 `autosprayer/SPRAYER-01/cmd` (Subscribe, QoS 1, Non-Retained)
Real-time pump actions sent by the dashboard:
```json
{
  "type": "START_MANUAL",
  "actor": "Administrator",
  "ts": 1797112000
}
```
- Supported `type` values:
  - `"START_MANUAL"`: Forward to `ControlTask` (`SET_MANUAL_PUMP`, `boolArg = true`). Store `actor` (max 48 chars) in a short-lived pending variable so when `MANUAL_STARTED` fires, ESP32 includes `triggerSource: "MANUAL_REMOTE"` and `"actor": "<name>"` in the `events` message! If blocked by `waterLow` or `setupModeActive`, simply do not start (dry-run interlock remains absolute).
  - `"STOP_MANUAL"`: Forward to `ControlTask` (`SET_MANUAL_PUMP`, `boolArg = false`).
  - `"EMERGENCY_STOP"`: Forward to `ControlTask` (`EMERGENCY_STOP`). Forces pump OFF, switches mode to `OFF`, updates `cfg.configUpdatedAt = epochNow` (if valid), saves to NVS, publishes updated retained `config` + `state` + `EMERGENCY_STOPPED` event.
- Ignore any message with invalid/unknown `type`.

### 4.6 `autosprayer/SPRAYER-01/telemetry` (Publish, QoS 1, Retain = `false`)
**Triggers EMQX Rule #1 → Supabase `telemetry_logs`.** Published once every **`120 seconds` (2 minutes)**!

**ESP32 Rolling Window Accumulator (Pure Host-Testable Struct):**
- Sample `TelemetrySnapshot` once per `1000 ms` inside `NetworkTask`:
  - If `tel.tempValid && !isnan(tel.tempC) && tel.tempC >= -55.0f && tel.tempC <= 125.0f`:
    - `tempSum += tel.tempC`
    - `tempMin = min(tempMin, tel.tempC)`
    - `tempMax = max(tempMax, tel.tempC)`
    - `validTempSamples++`
  - `anyWaterLow |= tel.waterLow`
  - `anyPumpOn |= tel.pumpOn`
  - `lastMode = tel.mode`
  - `lastUptimeSec = tel.uptimeSec`
- Every `120,000 ms` (when MQTT is connected), build and publish JSON, then reset the accumulator:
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
  - If `validTempSamples == 0`: set `"tempC": null`, `"tempMinC": null`, `"tempMaxC": null`, `"sampleCount": 0`, `"tempValid": false`.
  - Round `tempC`, `tempMinC`, `tempMaxC` to 1 decimal place (`std::round(v * 10.0f) / 10.0f`).
  - If MQTT is offline when the 120s window ends, simply reset and wait for the next connected window (do not burst stale rows on reconnect).

### 4.7 `autosprayer/SPRAYER-01/events` (Publish, QoS 1, Retain = `false`)
**Triggers EMQX Rule #2 → Supabase `spray_cycles`.** Published immediately when `ControlTask` pushes a spray lifecycle event:
```json
{
  "type": "AUTO_STARTED",
  "triggerSource": "AUTO_SCHEDULE",
  "actor": null,
  "tempC": 29.4,
  "durationSec": null,
  "mode": "SCHEDULE"
}
```
Event mapping:
- `AUTO_STARTED`: `triggerSource` = `"AUTO_SCHEDULE"` if `mode == SCHEDULE` else `"AUTO_INTERVAL"`, `actor = null`, `durationSec = null`. Record `activeCycleStartSec = nowSec`.
- `MANUAL_STARTED`: `triggerSource` = `"MANUAL_REMOTE"` (if triggered by MQTT `START_MANUAL` within last 5s) else `"MANUAL_LOCAL"`; `actor` = remote actor string or `null`; `durationSec = null`. Record `activeCycleStartSec = nowSec`.
- `AUTO_FINISHED`, `MANUAL_STOPPED`, `ABORTED_WATER_LOW`, `EMERGENCY_STOPPED`: `triggerSource = null`, `actor = null`, `durationSec = nowSec - activeCycleStartSec` (clamped `>= 0`).
- Do **NOT** publish `LOCAL_CONFIG_CHANGED` or `BLOCKED_WATER_LOW` to `events` (they are not `spray_cycles` rows; local config changes publish directly to retained `config`).

---

## 5. Verification Checklist for ESP32 Firmware Agent

1. Host C++17 unit tests (`g++ -std=c++17 -Wall -Wextra -Werror -Iinclude`):
   - Rolling 2-minute `TelemetryAccumulator` math (normal readings, partial sensor errors, all sensor errors -> `tempValid: false` & `null` temps, sticky `waterLow`/`pumpOn`).
   - JSON builders for `status`, `state`, `config`, `telemetry`, `events` (exact field names matching Section 4).
   - Parsers & validators for `cmd` and `config/desired` (including LWW timestamp comparison: newer applies, older/equal ignored, invalid bounds rejected).
   - `state` publish trigger logic (immediate on change, 1s active, 10s idle, 0.2°C temp deadband).
   - `SprayerConfig` v3 NVS serialization/checksum & `sizeof(SprayerConfig) <= 512`.
2. PlatformIO build (`pio run`) fits comfortably inside `min_spiffs.csv` flash/RAM budget.
3. Serial monitor confirms TLS connect to EMQX Serverless `:8883` using `emqxsl-ca.crt`, retained `status`/`state`/`config` published, remote `cmd` latency < 200 ms, and 120s averaged `telemetry` published cleanly.
