import { and, desc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  DEFAULT_DEVICE_ID,
  deviceCommands,
  sprayCycles,
  telemetryLogs,
  user,
} from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";
import { isDeviceOnline } from "@/lib/sprayer/sync-helpers";
import { checkOrphanCycles } from "@/lib/sprayer/sync-service";
import type {
  CommandStatus,
  CommandType,
  LiveDeviceResponse,
  SprayerMode,
} from "@/lib/sprayer/types";

export async function GET() {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { device } = await checkOrphanCycles(DEFAULT_DEVICE_ID);

    const [pendingCmdRows, telemetryRows, cycleRows] = await Promise.all([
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
          id: sprayCycles.id,
          triggerSource: sprayCycles.triggerSource,
          triggeredByName: user.name,
          startedAt: sprayCycles.startedAt,
          endedAt: sprayCycles.endedAt,
          durationSec: sprayCycles.durationSec,
          startTempC: sprayCycles.startTempC,
          endTempC: sprayCycles.endTempC,
          outcome: sprayCycles.outcome,
        })
        .from(sprayCycles)
        .leftJoin(user, eq(sprayCycles.triggeredByUserId, user.id))
        .where(eq(sprayCycles.deviceId, DEFAULT_DEVICE_ID))
        .orderBy(desc(sprayCycles.startedAt))
        .limit(5),
    ]);

    const now = new Date();
    const payload: LiveDeviceResponse = {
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
        deviceEpochTime: device.deviceEpochTime ?? null,
        tempC: device.tempC,
        tempValid: device.tempValid,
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
      pendingCommands: pendingCmdRows.map((c) => ({
        id: c.id,
        type: c.type as CommandType,
        status: c.status as CommandStatus,
        createdAt: c.createdAt.toISOString(),
        resultMessage: c.resultMessage,
      })),
      recentTelemetry: [...telemetryRows].reverse().map((t) => ({
        id: t.id,
        recordedAt: t.recordedAt.toISOString(),
        tempC: t.tempC,
        tempValid: t.tempValid,
        waterLow: t.waterLow,
        pumpOn: t.pumpOn,
        mode: t.mode as SprayerMode,
        uptimeSec: t.uptimeSec,
      })),
      recentCycles: cycleRows.map((c) => ({
        id: c.id,
        triggerSource: c.triggerSource,
        triggeredByName: c.triggeredByName ?? null,
        startedAt: c.startedAt.toISOString(),
        endedAt: c.endedAt?.toISOString() ?? null,
        durationSec: c.durationSec,
        startTempC: c.startTempC,
        endTempC: c.endTempC,
        outcome: c.outcome,
      })),
      serverTime: now.toISOString(),
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[api/device/live] Error:", err);
    return NextResponse.json(
      { error: "Gagal memuat data perangkat." },
      { status: 500 }
    );
  }
}
