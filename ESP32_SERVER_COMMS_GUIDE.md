# ESP32 ↔ AutoSprayer SCADA Server Communication Guide

**Target Firmware Repo:** `C:\Users\LAPTOP\Documents\Projects\esp-auto-sprayer`  
**Server Repo:** `C:\Users\LAPTOP\Documents\Projects\auto-sprayer-dashboard` (Next.js 16 on Vercel Serverless + Supabase PostgreSQL)  
**Contract Version:** `2.0.0`

This document is the binding integration contract between the ESP32 firmware and the Next.js SCADA dashboard. Follow every field name, type, range, and reconciliation rule verbatim so both sides stay 100% compatible.

---

## 1. Architecture & Real-Time Safety Rules

- **Single Atomic Endpoint:** `POST <SERVER_BASE_URL>/api/device/sync`
- **FreeRTOS Isolation (Mandatory):**
  - All HTTP/TLS communication **MUST** run exclusively inside `NetworkTask` (Core 0, Priority 1).
  - `ControlTask` (Core 1, Priority 3, 20ms deterministic loop) must **NEVER** perform blocking network calls or wait on HTTP.
  - Dry-run protection (`GPIO 16` float switch `LOW` = `AIR HABIS`) and physical 2-second Emergency Stop (`BTN3` hold while pumping) always remain local to `ControlTask` and **override any remote command**.
  - Do **NOT** run cloud sync while Setup Mode (`AutoSprayer` AP captive portal) is active or while Wi-Fi STA is disconnected.
- **Flash & Stack Budget (Critical — current firmware is at 76.6% flash):**
  - Update `platformio.ini`:
    ```ini
    board_build.partitions = min_spiffs.csv
    lib_deps =
        paulstoffregen/OneWire@^2.3.8
        milesburton/DallasTemperature@^4.0.6
        marcoschwartz/LiquidCrystal_I2C@^1.1.4
        bblanchon/ArduinoJson@^7.2.0
    ```
  - Bump `NETWORK_TASK_STACK_BYTES` in `include/config.h` from `8192` to `12288` so `WiFiClientSecure` TLS handshakes do not overflow stack.

---

## 2. Configuration, Auth & TLS

### Headers
Every sync request **MUST** include:
```http
POST /api/device/sync HTTP/1.1
Host: <your-vercel-app>.vercel.app
Content-Type: application/json
x-device-key: <DEVICE_API_KEY>
```
- The server compares `x-device-key` against `process.env.DEVICE_API_KEY` using timing-safe equality (`crypto.timingSafeEqual`).
- Invalid/missing key returns `401 Unauthorized`.

### Firmware Configuration (`secrets.h` + Captive Portal)
1. Bump `CONFIG_VERSION` from `1` to `2` in `include/config.h` and add to `SprayerConfig` (keep `sizeof(SprayerConfig) <= 512`):
   ```cpp
   char serverUrl[129];   // Base URL without trailing slash, e.g. "https://sprayer.vercel.app"
   char deviceKey[65];    // Matches server DEVICE_API_KEY
   ```
2. Provide a gitignored `include/secrets.h` (plus committed `include/secrets.h.example`) defining compile-time defaults `DEFAULT_SERVER_URL` and `DEFAULT_DEVICE_KEY` when NVS fields are empty.
3. Add optional **URL Server Dashboard** and **Kunci API Perangkat** inputs to the existing `AutoSprayer` Captive Portal (`src/net_time.cpp`) so operators can change the Vercel URL or API key in the field without reflashing.
4. **HTTPS vs. Local Dev HTTP:**
   - If `serverUrl` starts with `https://`, use `WiFiClientSecure` (pin Let's Encrypt / ISRG Root X1 CA or allow optional `CLOUD_SYNC_ALLOW_INSECURE_TLS` build flag for testing).
   - If `serverUrl` starts with `http://`, use plain `WiFiClient` (for local LAN dev testing against `http://<PC_LAN_IP>:3000`).

---

## 3. Polling Cadence, Timeouts & Backoff

- **Adaptive Sync Interval:** Honor `recommendedIntervalMs` from the server's last `200 OK` response:
  - `2000 ms` when `pumpOn == true` or a command was just delivered/pending ACK.
  - `5000 ms` when idle.
- **HTTP Timeouts:** Connect timeout `3000 ms`, read timeout `4000 ms`.
- **Error Backoff:** On network/HTTP failure (`code <= 0` or `>= 500`), back off exponentially: `5s -> 10s -> 20s -> 30s` (cap at `30s`), resetting immediately to `5s` on the next `200 OK`.
- **Offline Heartbeat Threshold:** The server marks the device `OFFLINE` and raises a `DEVICE_OFFLINE` warning alarm if no sync arrives for **> 30 seconds**. When the ESP32 reconnects and sends its next sync, `DEVICE_OFFLINE` automatically normalizes.

---

## 4. Exact Request Payload (`POST /api/device/sync`)

Validated strictly by Zod (`lib/scada/validation.ts`). Keep payload under `1.2 KB`.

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

### Field Constraints & Mapping to Existing Firmware Structs

| JSON Field | Type / Bounds | ESP32 Source |
|---|---|---|
| `deviceId` | string (`"SPRAYER-01"`) | Constant `"SPRAYER-01"` |
| `firmwareVersion` | string (optional, <= 32) | e.g. `"2.0.0"` |
| `telemetry.tempC` | float `-55..125` or `null` | `snap.tempValid ? snap.tempC : null` |
| `telemetry.tempValid` | boolean | `snap.tempValid` |
| `telemetry.waterLow` | boolean | `snap.waterLow` (`true` = `AIR HABIS`) |
| `telemetry.pumpOn` | boolean | `snap.pumpOn` |
| `telemetry.sprayingActive` | boolean | `snap.sprayingActive` |
| `telemetry.manualActive` | boolean | `snap.manualActive` |
| `telemetry.mode` | `"OFF" \| "INTERVAL" \| "SCHEDULE"` | `SprayerMode` enum |
| `telemetry.remainingSec` | uint32 `>= 0` | `snap.remainingSec` |
| `telemetry.manualElapsedSec` | uint32 `>= 0` | `snap.manualElapsedSec` |
| `telemetry.nextSlotIndex` | int `-1..3` | `snap.nextSlotIndex` |
| `telemetry.uptimeSec` | uint64 `>= 0` | `snap.uptimeSec` |
| `telemetry.epochTime` | int64 `>= 0` (optional) | `snap.epochTime` |
| `config.intervalDelaySec` | int `1..3599999` | `cfg.intervalDelaySec` |
| `config.intervalActiveSec` | int `1..3659` | `cfg.intervalActiveSec` |
| `config.scheduleCount` | int `1..4` | `cfg.scheduleCount` |
| `config.slots` | **Always length 4** array of `{hour: 0..23, minute: 0..59, activeSec: 1..3659}` | `cfg.slots[0..3]` |
| `config.checksum` | hex string (optional, <= 32) | `snprintf(..., "%08lx", cfg.checksum)` |
| `config.localChanged` | boolean (optional) | `true` once after operator saves edit on 3-button LCD; clear only after HTTP `200 OK` |

### Allowed `events[].type` Values (Edge-Triggered Ring Buffer)
Queue these in a bounded FreeRTOS queue (depth 16) from `ControlTask -> NetworkTask`, and **only drain/clear them after receiving HTTP `200 OK`**:
- `"AUTO_STARTED"` — Automatic interval or daily schedule spray began.
- `"AUTO_FINISHED"` — Automatic spray completed full active duration.
- `"MANUAL_STARTED"` — Manual pump started (local LCD menu or remote command).
- `"MANUAL_STOPPED"` — Manual pump stopped (local menu, remote command, or 60m cap).
- `"ABORTED_WATER_LOW"` — Active auto/manual spray aborted immediately by `WTR:LOW`.
- `"BLOCKED_WATER_LOW"` — Spray trigger or manual start rejected because `WTR:LOW`.
- `"EMERGENCY_STOPPED"` — Emergency stop triggered (physical 2s `BTN3` hold or remote command) -> mode switched to `OFF`.
- `"LOCAL_CONFIG_CHANGED"` — Operator modified mode/interval/schedule via the physical 3-button LCD.

---

## 5. Exact Response Payload & Command Handling

On success (`HTTP 200 OK`), the server responds:
```json
{
  "ok": true,
  "serverTime": 1796784000,
  "recommendedIntervalMs": 2000,
  "commands": [
    {
      "id": 43,
      "type": "START_MANUAL",
      "payload": {}
    }
  ]
}
```

### Supported `commands[].type` Values

| `type` | `payload` Shape | Required ESP32 Action in `ControlTask` | ACK Result |
|---|---|---|---|
| `"START_MANUAL"` | `{}` | Call `gSprayer.startManualSpray(readings.waterLow, nowSec)`. If `waterLow` or Setup Mode active, **MUST REJECT** (never bypass dry-run interlock!). | `ACKED` (`"OK"`) or `REJECTED` (`"AIR HABIS"`) |
| `"STOP_MANUAL"` | `{}` | Call `gSprayer.stopManualSpray(nowSec)`. | `ACKED` (`"OK"`) |
| `"EMERGENCY_STOP"` | `{}` | Force pump OFF, set `mode = OFF`, persist to NVS (`gSprayer.emergencyStop(nowSec)` + `storageUpdateSprayerConfig`), wake LCD & show `POMPA DIMATIKAN` toast. | `ACKED` (`"OK"`) |
| `"SET_MODE"` | `{ "mode": "OFF" \| "INTERVAL" \| "SCHEDULE" }` | Call `gSprayer.setMode(mode, nowSec)` and persist to NVS. | `ACKED` (`"OK"`) |
| `"UPDATE_CONFIG"` | `{ "mode", "intervalDelaySec", "intervalActiveSec", "scheduleCount", "slots": [4 slots] }` | Sanitize via `sanitizeConfig`, call `gSprayer.applyConfig(newCfg, nowSec)`, persist to NVS (`storageUpdateSprayerConfig`). Do **not** set `localChanged = true` for remote updates! | `ACKED` (`"OK"`) or `REJECTED` (`"INVALID_CONFIG"`) |

### Command Acknowledgement Lifecycle (`commandAcks[]`)
1. When `NetworkTask` receives `commands[]`, enqueue each command to `ControlTask` (including its integer `id`).
2. `ControlTask` executes the command, updates NVS if needed, and pushes `{ id, status: "ACKED" | "REJECTED", message }` back to `NetworkTask`.
3. `NetworkTask` includes those `commandAcks[]` in the **very next** `POST /api/device/sync` (sent ~2s later) and clears them once `200 OK` is received.
4. **Deduplication:** Track the last ~8 processed command IDs in RAM so if a network timeout causes a retry, the same command ID is never executed twice.

---

## 6. Bidirectional Last-Write-Wins Config Reconciliation

- **Web → ESP32:** When a user saves a mode or schedule on the web dashboard, the server enqueues an `UPDATE_CONFIG` (or `SET_MODE`) command. While that command is `PENDING` or `DELIVERED`, the server **ignores** the ESP32's older `config` block so it cannot overwrite the pending web change. Once the ESP32 applies the command, persists it to NVS, and returns `commandAcks: [{ id, status: "ACKED" }]`, both sides hold the identical config.
- **ESP32 → Web:** When an operator edits mode, interval, or schedules using the physical 3-button LCD, the ESP32 saves to NVS, computes its new `cfg.checksum`, sets `localChanged = true`, and pushes a `LOCAL_CONFIG_CHANGED` event. On the next sync (assuming no unacked web config command is pending), the server updates PostgreSQL to match the ESP32's NVS config and logs `"Konfigurasi perangkat diperbarui dari LCD"`.

---

## 7. Quick Verification (`curl` / PowerShell)

Test against local dev (`http://localhost:3000`) or Vercel (`https://<your-app>.vercel.app`):

```powershell
$headers = @{
  "Content-Type" = "application/json"
  "x-device-key" = "YOUR_DEVICE_API_KEY"
}
$body = @{
  deviceId = "SPRAYER-01"
  firmwareVersion = "2.0.0"
  telemetry = @{
    tempC = 29.5
    tempValid = $true
    waterLow = $false
    pumpOn = $false
    sprayingActive = $false
    manualActive = $false
    mode = "INTERVAL"
    remainingSec = 1800
    manualElapsedSec = 0
    nextSlotIndex = -1
    uptimeSec = 3600
    epochTime = [int][double]::Parse((Get-Date -UFormat %s))
  }
  network = @{
    ssid = "LabPPAI-WiFi"
    ip = "192.168.1.42"
    tzLabel = "WIB+07"
    tzOffsetSec = 25200
    timeSynced = $true
  }
  config = @{
    mode = "INTERVAL"
    intervalDelaySec = 3600
    intervalActiveSec = 300
    scheduleCount = 2
    slots = @(
      @{ hour = 7; minute = 0; activeSec = 300 },
      @{ hour = 17; minute = 0; activeSec = 300 },
      @{ hour = 12; minute = 0; activeSec = 300 },
      @{ hour = 20; minute = 0; activeSec = 300 }
    )
    checksum = "a1b2c3d4"
    localChanged = $false
  }
  events = @()
  commandAcks = @()
} | ConvertTo-Json -Depth 5

Invoke-RestMethod -Uri "http://localhost:3000/api/device/sync" -Method Post -Headers $headers -Body $body
```

Expected response (`200 OK`):
```json
{
  "ok": true,
  "serverTime": 1796784000,
  "recommendedIntervalMs": 5000,
  "commands": []
}
```
