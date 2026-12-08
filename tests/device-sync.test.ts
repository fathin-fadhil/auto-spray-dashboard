import { describe, expect, it } from "vitest";
import {
  isCommandExpired,
  isDeviceOnline,
  shouldAcceptDeviceConfig,
  verifyDeviceApiKey,
} from "@/lib/scada/sync-helpers";

describe("ESP32 sync security and reconciliation helpers", () => {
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
    const now = new Date("2026-12-09T06:00:00Z");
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
    expect(isCommandExpired("UPDATE_CONFIG", twentyFiveHoursAgo, now)).toBe(
      true
    );
  });

  it("computes device online state using 30-second heartbeat window", () => {
    const now = new Date("2026-12-09T06:00:00Z");
    expect(isDeviceOnline(null, now)).toBe(false);
    expect(isDeviceOnline(new Date(now.getTime() - 10_000), now)).toBe(true);
    expect(isDeviceOnline(new Date(now.getTime() - 30_000), now)).toBe(true);
    expect(isDeviceOnline(new Date(now.getTime() - 31_000), now)).toBe(false);
  });
});
