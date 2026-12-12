import { describe, expect, it } from "vitest";
import { formatDeviceClock } from "@/lib/sprayer/format";
import {
  isCommandExpired,
  isDeviceOnline,
  normalizeRtcEpoch,
  shouldAcceptDeviceConfig,
  shouldRecordTelemetry,
  verifyDeviceApiKey,
} from "@/lib/sprayer/sync-helpers";
import { deviceSyncRequestSchema } from "@/lib/sprayer/validation";

describe("ESP32 sync security, RTC helpers, and throttling", () => {
  it("validates x-device-key using timing-safe equality", () => {
    expect(verifyDeviceApiKey("secret-key-123", "secret-key-123")).toBe(true);
    expect(verifyDeviceApiKey("secret-key-124", "secret-key-123")).toBe(false);
    expect(verifyDeviceApiKey("short", "secret-key-123")).toBe(false);
    expect(verifyDeviceApiKey("", "secret-key-123")).toBe(false);
    expect(verifyDeviceApiKey(null, "secret-key-123")).toBe(false);
    expect(verifyDeviceApiKey("secret-key-123", "")).toBe(false);
    expect(verifyDeviceApiKey("secret-key-123", undefined)).toBe(false);
  });

  it("preserves pending web config commands until ESP32 acknowledges them", () => {
    expect(shouldAcceptDeviceConfig(true)).toBe(false);
    expect(shouldAcceptDeviceConfig(false)).toBe(true);
  });

  it("expires stale manual/estop commands after 2 minutes and config commands after 24 hours", () => {
    const now = new Date("2026-12-13T06:00:00Z");
    const ninetySecAgo = new Date(now.getTime() - 90_000);
    const threeMinAgo = new Date(now.getTime() - 180_000);
    const oneHourAgo = new Date(now.getTime() - 3_600_000);
    const twentyFiveHoursAgo = new Date(now.getTime() - 25 * 3_600_000);

    expect(isCommandExpired("START_MANUAL", ninetySecAgo, now)).toBe(false);
    expect(isCommandExpired("START_MANUAL", threeMinAgo, now)).toBe(true);
    expect(isCommandExpired("STOP_MANUAL", threeMinAgo, now)).toBe(true);
    expect(isCommandExpired("EMERGENCY_STOP", threeMinAgo, now)).toBe(true);

    expect(isCommandExpired("UPDATE_CONFIG", oneHourAgo, now)).toBe(false);
    expect(isCommandExpired("SET_MODE", oneHourAgo, now)).toBe(false);
    expect(isCommandExpired("UPDATE_CONFIG", twentyFiveHoursAgo, now)).toBe(true);
  });

  it("computes device online state using 30-second heartbeat window", () => {
    const now = new Date("2026-12-13T06:00:00Z");
    expect(isDeviceOnline(null, now)).toBe(false);
    expect(isDeviceOnline(new Date(now.getTime() - 10_000), now)).toBe(true);
    expect(isDeviceOnline(new Date(now.getTime() - 30_000), now)).toBe(true);
    expect(isDeviceOnline(new Date(now.getTime() - 31_000), now)).toBe(false);
  });

  it("normalizes unset or pre-2024 RTC epochTime to null and formats valid RTC clock", () => {
    expect(normalizeRtcEpoch(undefined)).toBeNull();
    expect(normalizeRtcEpoch(null)).toBeNull();
    expect(normalizeRtcEpoch(0)).toBeNull();
    expect(normalizeRtcEpoch(1_000_000_000)).toBeNull();
    expect(normalizeRtcEpoch(1_765_584_000)).toBe(1_765_584_000);

    expect(formatDeviceClock(null, 25200, "WIB+07")).toBe("Belum diatur");
    expect(formatDeviceClock(0, 25200, "WIB+07")).toBe("Belum diatur");
    // 2025-12-13T00:00:00Z + 25200s (WIB+07) => 13/12/25 07:00 WIB+07
    expect(formatDeviceClock(1_765_584_000, 25200, "WIB+07")).toBe(
      "13/12/25 07:00 WIB+07"
    );
  });

  it("throttles telemetry_logs writes without tempZone", () => {
    const t0 = 1_765_584_000_000;
    const base = {
      pumpOn: false,
      waterLow: false,
      mode: "INTERVAL" as const,
      tempValid: true,
    };

    expect(shouldRecordTelemetry(null, base, t0)).toBe(true);
    expect(
      shouldRecordTelemetry({ ...base, recordedAtMs: t0 }, base, t0 + 29_000)
    ).toBe(false);
    expect(
      shouldRecordTelemetry({ ...base, recordedAtMs: t0 }, base, t0 + 30_000)
    ).toBe(true);
    expect(
      shouldRecordTelemetry(
        { ...base, pumpOn: true, recordedAtMs: t0 },
        { ...base, pumpOn: true },
        t0 + 9_000
      )
    ).toBe(false);
    expect(
      shouldRecordTelemetry(
        { ...base, pumpOn: true, recordedAtMs: t0 },
        { ...base, pumpOn: true },
        t0 + 10_000
      )
    ).toBe(true);
    expect(
      shouldRecordTelemetry(
        { ...base, recordedAtMs: t0 },
        { ...base, tempValid: false },
        t0 + 2_000
      )
    ).toBe(true);
  });

  it("accepts a full ESP32 v2.0.0 sync payload with RTC epochTime, events, and commandAcks", () => {
    const parsed = deviceSyncRequestSchema.safeParse({
      deviceId: "SPRAYER-01",
      firmwareVersion: "2.0.0",
      telemetry: {
        tempC: 29.4,
        tempValid: true,
        waterLow: false,
        pumpOn: false,
        sprayingActive: false,
        manualActive: false,
        mode: "SCHEDULE",
        remainingSec: 1800,
        manualElapsedSec: 0,
        nextSlotIndex: 0,
        uptimeSec: 45210,
        epochTime: 1_765_584_000,
      },
      network: {
        ssid: "KebunWiFi",
        ip: "192.168.1.42",
        tzLabel: "WIB+07",
        tzOffsetSec: 25200,
        timeSynced: true,
      },
      config: {
        mode: "SCHEDULE",
        intervalDelaySec: 3600,
        intervalActiveSec: 300,
        scheduleCount: 2,
        slots: [
          { hour: 7, minute: 0, activeSec: 300 },
          { hour: 17, minute: 0, activeSec: 300 },
          { hour: 12, minute: 0, activeSec: 300 },
          { hour: 20, minute: 0, activeSec: 300 },
        ],
        checksum: "a1b2c3d4",
        localChanged: false,
      },
      events: [{ type: "AUTO_STARTED", uptimeSec: 45100 }],
      commandAcks: [{ id: 42, status: "ACKED", message: "OK" }],
    });

    expect(parsed.success).toBe(true);
  });
});
