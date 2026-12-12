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
    for (const slot of schema.DEFAULT_SCHEDULE_SLOTS) {
      expect(slot.hour).toBeGreaterThanOrEqual(0);
      expect(slot.hour).toBeLessThanOrEqual(23);
      expect(slot.minute).toBeGreaterThanOrEqual(0);
      expect(slot.minute).toBeLessThanOrEqual(59);
      expect(slot.activeSec).toBeGreaterThanOrEqual(1);
      expect(slot.activeSec).toBeLessThanOrEqual(3659);
    }
  });
});
