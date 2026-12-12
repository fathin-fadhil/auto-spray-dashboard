import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";

describe("Drizzle PostgreSQL schema (EMQX MQTT + Supabase history)", () => {
  it("exports Better Auth and 2 IoT history tables, and drops devices/deviceCommands", () => {
    expect(schema.user).toBeDefined();
    expect(schema.session).toBeDefined();
    expect(schema.account).toBeDefined();
    expect(schema.verification).toBeDefined();
    expect(schema.telemetryLogs).toBeDefined();
    expect(schema.sprayCycles).toBeDefined();

    expect("devices" in schema).toBe(false);
    expect("deviceCommands" in schema).toBe(false);
    expect("alarms" in schema).toBe(false);
    expect("alarmConfigs" in schema).toBe(false);
    expect("systemEvents" in schema).toBe(false);
  });

  it("includes 2-min averaging columns on telemetryLogs and triggeredByName on sprayCycles", () => {
    const logCols = getTableColumns(schema.telemetryLogs);
    const cycleCols = getTableColumns(schema.sprayCycles);

    expect(logCols.tempMinC).toBeDefined();
    expect(logCols.tempMaxC).toBeDefined();
    expect(logCols.sampleCount).toBeDefined();
    expect(cycleCols.triggeredByName).toBeDefined();
    expect("triggeredByUserId" in cycleCols).toBe(false);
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
