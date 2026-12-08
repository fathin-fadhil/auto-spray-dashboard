import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALARM_THRESHOLDS,
  DEFAULT_DEVICE_ID,
  DEFAULT_SCHEDULE_SLOTS,
  account,
  alarmConfigs,
  alarms,
  deviceCommands,
  devices,
  session,
  sprayCycles,
  systemEvents,
  telemetryLogs,
  user,
  verification,
} from "@/db/schema";

describe("Drizzle PostgreSQL schema", () => {
  it("exports all Better Auth and SCADA tables", () => {
    const tables = [
      user,
      session,
      account,
      verification,
      devices,
      alarmConfigs,
      telemetryLogs,
      sprayCycles,
      alarms,
      deviceCommands,
      systemEvents,
    ];
    for (const tbl of tables) {
      expect(tbl).toBeDefined();
    }
  });

  it("defines valid primary device and default schedule slots", () => {
    expect(DEFAULT_DEVICE_ID).toBe("SPRAYER-01");
    expect(DEFAULT_SCHEDULE_SLOTS).toHaveLength(4);
    for (const slot of DEFAULT_SCHEDULE_SLOTS) {
      expect(slot.hour).toBeGreaterThanOrEqual(0);
      expect(slot.hour).toBeLessThanOrEqual(23);
      expect(slot.minute).toBeGreaterThanOrEqual(0);
      expect(slot.minute).toBeLessThanOrEqual(59);
      expect(slot.activeSec).toBeGreaterThanOrEqual(1);
      expect(slot.activeSec).toBeLessThanOrEqual(3659);
    }
  });

  it("defines strictly ordered 5-zone default temperature alarm thresholds", () => {
    expect(DEFAULT_ALARM_THRESHOLDS.loloThreshold).toBeLessThan(
      DEFAULT_ALARM_THRESHOLDS.loThreshold
    );
    expect(DEFAULT_ALARM_THRESHOLDS.loThreshold).toBeLessThan(
      DEFAULT_ALARM_THRESHOLDS.hiThreshold
    );
    expect(DEFAULT_ALARM_THRESHOLDS.hiThreshold).toBeLessThan(
      DEFAULT_ALARM_THRESHOLDS.hihiThreshold
    );
    expect(DEFAULT_ALARM_THRESHOLDS.hysteresis).toBeGreaterThanOrEqual(0);
  });
});
