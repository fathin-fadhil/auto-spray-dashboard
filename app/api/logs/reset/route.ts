import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  DEFAULT_ALARM_THRESHOLDS,
  DEFAULT_DEVICE_ID,
  DEFAULT_SCHEDULE_SLOTS,
  alarmConfigs,
  alarms,
  deviceCommands,
  devices,
  sprayCycles,
  systemEvents,
  telemetryLogs,
} from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";

/**
 * Empties all SCADA history tables and resets device/alarm state to factory defaults
 * while preserving all Better Auth user, session, account, and verification tables.
 */
export async function POST() {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date();
    const deleted = await db.transaction(async (tx) => {
      const delTelemetry = await tx
        .delete(telemetryLogs)
        .returning({ id: telemetryLogs.id });
      const delCycles = await tx
        .delete(sprayCycles)
        .returning({ id: sprayCycles.id });
      const delAlarms = await tx.delete(alarms).returning({ id: alarms.id });
      const delCommands = await tx
        .delete(deviceCommands)
        .returning({ id: deviceCommands.id });
      const delEvents = await tx
        .delete(systemEvents)
        .returning({ id: systemEvents.id });

      await tx
        .update(devices)
        .set({
          lastSeenAt: null,
          firmwareVersion: null,
          wifiSsid: null,
          ipAddress: null,
          tzLabel: "WIB+07",
          tzOffsetSec: 25200,
          timeSynced: false,
          tempC: null,
          tempValid: false,
          tempZone: "NORMAL",
          waterLow: false,
          pumpOn: false,
          sprayingActive: false,
          manualActive: false,
          mode: "OFF",
          remainingSec: 0,
          manualElapsedSec: 0,
          nextSlotIndex: -1,
          uptimeSec: 0,
          intervalDelaySec: 3600,
          intervalActiveSec: 300,
          scheduleCount: 1,
          scheduleSlots: DEFAULT_SCHEDULE_SLOTS,
          configChecksum: null,
          configSource: "DEVICE",
          configUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(devices.id, DEFAULT_DEVICE_ID));

      await tx
        .update(alarmConfigs)
        .set({
          ...DEFAULT_ALARM_THRESHOLDS,
          updatedByUserId: sessionUser.id,
          updatedAt: now,
        })
        .where(eq(alarmConfigs.deviceId, DEFAULT_DEVICE_ID));

      return {
        telemetryLogs: delTelemetry.length,
        sprayCycles: delCycles.length,
        alarms: delAlarms.length,
        deviceCommands: delCommands.length,
        systemEvents: delEvents.length,
      };
    });

    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    console.error("[api/logs/reset] Error:", err);
    return NextResponse.json(
      { error: "Gagal mengosongkan riwayat database." },
      { status: 500 }
    );
  }
}
