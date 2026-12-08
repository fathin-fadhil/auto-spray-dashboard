import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  DEFAULT_DEVICE_ID,
  alarms,
  deviceCommands,
  systemEvents,
  telemetryLogs,
  user,
} from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";
import { isDeviceOnline } from "@/lib/scada/sync-helpers";
import {
  checkAndMarkDeviceOffline,
  ensureDeviceAndAlarmConfig,
} from "@/lib/scada/sync-service";
import type {
  AlarmSeverity,
  AlarmStatus,
  AlarmTagName,
  AlarmType,
  CommandStatus,
  CommandType,
  LiveHmiResponse,
  SprayerMode,
  SystemEventCategory,
  SystemEventSeverity,
  TempZone,
} from "@/lib/scada/types";

export async function GET() {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await checkAndMarkDeviceOffline(DEFAULT_DEVICE_ID);
    const { device, alarmCfg } =
      await ensureDeviceAndAlarmConfig(DEFAULT_DEVICE_ID);

    const [activeAlarmRows, pendingCmdRows, telemetryRows, eventRows] =
      await Promise.all([
        db
          .select({
            id: alarms.id,
            deviceId: alarms.deviceId,
            tagName: alarms.tagName,
            alarmType: alarms.alarmType,
            severity: alarms.severity,
            message: alarms.message,
            triggerValue: alarms.triggerValue,
            status: alarms.status,
            activatedAt: alarms.activatedAt,
            acknowledgedAt: alarms.acknowledgedAt,
            normalizedAt: alarms.normalizedAt,
            acknowledgedByName: user.name,
          })
          .from(alarms)
          .leftJoin(user, eq(alarms.acknowledgedByUserId, user.id))
          .where(
            and(
              eq(alarms.deviceId, DEFAULT_DEVICE_ID),
              ne(alarms.status, "NORMALIZED")
            )
          )
          .orderBy(desc(alarms.activatedAt))
          .limit(30),

        db
          .select()
          .from(deviceCommands)
          .where(
            and(
              eq(deviceCommands.deviceId, DEFAULT_DEVICE_ID),
              inArray(deviceCommands.status, ["PENDING", "DELIVERED"])
            )
          )
          .orderBy(desc(deviceCommands.createdAt))
          .limit(10),

        db
          .select()
          .from(telemetryLogs)
          .where(eq(telemetryLogs.deviceId, DEFAULT_DEVICE_ID))
          .orderBy(desc(telemetryLogs.recordedAt))
          .limit(60),

        db
          .select({
            id: systemEvents.id,
            category: systemEvents.category,
            severity: systemEvents.severity,
            message: systemEvents.message,
            createdAt: systemEvents.createdAt,
            actorName: user.name,
          })
          .from(systemEvents)
          .leftJoin(user, eq(systemEvents.actorUserId, user.id))
          .orderBy(desc(systemEvents.createdAt))
          .limit(20),
      ]);

    const now = new Date();
    const payload: LiveHmiResponse = {
      device: {
        id: device.id,
        name: device.name,
        isOnline: isDeviceOnline(device.lastSeenAt, now),
        lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
        firmwareVersion: device.firmwareVersion,
        wifiSsid: device.wifiSsid,
        ipAddress: device.ipAddress,
        tzLabel: device.tzLabel ?? "WIB+07",
        tzOffsetSec: device.tzOffsetSec,
        timeSynced: device.timeSynced,
        tempC: device.tempC,
        tempValid: device.tempValid,
        tempZone: (device.tempZone as TempZone) ?? "NORMAL",
        waterLow: device.waterLow,
        pumpOn: device.pumpOn,
        sprayingActive: device.sprayingActive,
        manualActive: device.manualActive,
        mode: (device.mode as SprayerMode) ?? "OFF",
        remainingSec: device.remainingSec,
        manualElapsedSec: device.manualElapsedSec,
        nextSlotIndex: device.nextSlotIndex,
        uptimeSec: device.uptimeSec,
        intervalDelaySec: device.intervalDelaySec,
        intervalActiveSec: device.intervalActiveSec,
        scheduleCount: device.scheduleCount,
        scheduleSlots: device.scheduleSlots,
        configChecksum: device.configChecksum,
        configSource: device.configSource === "WEB" ? "WEB" : "DEVICE",
        configUpdatedAt: device.configUpdatedAt.toISOString(),
      },
      alarmConfig: {
        loloThreshold: alarmCfg.loloThreshold,
        loThreshold: alarmCfg.loThreshold,
        hiThreshold: alarmCfg.hiThreshold,
        hihiThreshold: alarmCfg.hihiThreshold,
        hysteresis: alarmCfg.hysteresis,
      },
      activeAlarms: activeAlarmRows.map((a) => ({
        id: a.id,
        deviceId: a.deviceId,
        tagName: a.tagName as AlarmTagName,
        alarmType: a.alarmType as AlarmType,
        severity: a.severity as AlarmSeverity,
        message: a.message,
        triggerValue: a.triggerValue,
        status: a.status as AlarmStatus,
        activatedAt: a.activatedAt.toISOString(),
        acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
        acknowledgedByName: a.acknowledgedByName ?? null,
        normalizedAt: a.normalizedAt?.toISOString() ?? null,
      })),
      pendingCommands: pendingCmdRows.map((c) => ({
        id: c.id,
        type: c.type as CommandType,
        status: c.status as CommandStatus,
        createdAt: c.createdAt.toISOString(),
        resultMessage: c.resultMessage,
      })),
      recentTelemetry: [...telemetryRows].reverse().map((t) => ({
        recordedAt: t.recordedAt.toISOString(),
        tempC: t.tempC,
        tempValid: t.tempValid,
        tempZone: t.tempZone as TempZone,
        waterLow: t.waterLow,
        pumpOn: t.pumpOn,
        mode: t.mode as SprayerMode,
      })),
      recentEvents: eventRows.map((e) => ({
        id: e.id,
        category: e.category as SystemEventCategory,
        severity: e.severity as SystemEventSeverity,
        message: e.message,
        actorName: e.actorName ?? null,
        createdAt: e.createdAt.toISOString(),
      })),
      serverTime: now.toISOString(),
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[api/hmi/live] Error:", err);
    return NextResponse.json(
      { error: "Gagal memuat data HMI." },
      { status: 500 }
    );
  }
}
