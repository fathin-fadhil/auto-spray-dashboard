import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  DEFAULT_SCHEDULE_SLOTS,
  deviceCommands,
  devices,
  sprayCycles,
  telemetryLogs,
} from "@/db/schema";
import {
  ORPHAN_CYCLE_OFFLINE_MS,
  isCommandExpired,
  isDeviceOnline,
  normalizeRtcEpoch,
  shouldAcceptDeviceConfig,
  shouldRecordTelemetry,
} from "./sync-helpers";
import type { CommandType, SprayerMode } from "./types";
import type { DeviceSyncRequest } from "./validation";

export interface DeviceSyncResponse {
  ok: true;
  serverTime: number;
  recommendedIntervalMs: number;
  commands: Array<{
    id: number;
    type: CommandType;
    payload: Record<string, unknown>;
  }>;
}

export async function ensureDevice(deviceId: string) {
  const [existing] = await db
    .select()
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(devices)
    .values({
      id: deviceId,
      name: "AutoSprayer Unit 01",
      mode: "OFF",
      intervalDelaySec: 3600,
      intervalActiveSec: 300,
      scheduleCount: 1,
      scheduleSlots: DEFAULT_SCHEDULE_SLOTS,
      configSource: "DEVICE",
    })
    .returning();

  return created;
}

/**
 * Closes any orphaned ACTIVE spray cycle if the ESP32 has been offline > 60s.
 */
export async function checkOrphanCycles(deviceId: string) {
  const now = new Date();
  const device = await ensureDevice(deviceId);
  const online = isDeviceOnline(device.lastSeenAt, now);

  if (online || !device.lastSeenAt) {
    return { online, device };
  }

  if (now.getTime() - device.lastSeenAt.getTime() > ORPHAN_CYCLE_OFFLINE_MS) {
    const activeCycles = await db
      .select()
      .from(sprayCycles)
      .where(
        and(eq(sprayCycles.deviceId, deviceId), eq(sprayCycles.outcome, "ACTIVE"))
      );

    for (const cycle of activeCycles) {
      const durationSec = Math.max(
        0,
        Math.round((now.getTime() - cycle.startedAt.getTime()) / 1000)
      );
      await db
        .update(sprayCycles)
        .set({
          endedAt: now,
          durationSec,
          endTempC: device.tempC,
          outcome: "INTERRUPTED",
        })
        .where(eq(sprayCycles.id, cycle.id));
    }
  }

  return { online: false, device };
}

export async function processDeviceSync(
  req: DeviceSyncRequest
): Promise<DeviceSyncResponse> {
  const now = new Date();
  const device = await ensureDevice(req.deviceId);

  // 1. Expire stale pending/delivered commands
  const openCommands = await db
    .select()
    .from(deviceCommands)
    .where(
      and(
        eq(deviceCommands.deviceId, req.deviceId),
        inArray(deviceCommands.status, ["PENDING", "DELIVERED"])
      )
    );

  const expiredIds = openCommands
    .filter((c) => isCommandExpired(c.type as CommandType, c.createdAt, now))
    .map((c) => c.id);

  if (expiredIds.length > 0) {
    await db
      .update(deviceCommands)
      .set({
        status: "EXPIRED",
        resultMessage: "Perintah kedaluwarsa sebelum dieksekusi perangkat.",
      })
      .where(inArray(deviceCommands.id, expiredIds));
  }

  // 2. Process command acknowledgements from ESP32 (internal queue tracking)
  const ackedIds = new Set<number>();
  for (const ack of req.commandAcks) {
    ackedIds.add(ack.id);
    await db
      .update(deviceCommands)
      .set({
        status: ack.status,
        resultMessage: ack.message ?? (ack.status === "ACKED" ? "OK" : "Ditolak"),
        ackedAt: now,
      })
      .where(
        and(
          eq(deviceCommands.id, ack.id),
          eq(deviceCommands.deviceId, req.deviceId)
        )
      );
  }

  // 3. Reconcile config (Bidirectional Last-Write-Wins)
  const remainingOpenConfigCmds = openCommands.filter(
    (c) =>
      !expiredIds.includes(c.id) &&
      !ackedIds.has(c.id) &&
      (c.type === "UPDATE_CONFIG" || c.type === "SET_MODE")
  );
  const acceptDeviceConfig = shouldAcceptDeviceConfig(
    remainingOpenConfigCmds.length > 0
  );

  // 4. Update live device snapshot (including DS1307 RTC epochTime)
  const configChangedOnDevice =
    acceptDeviceConfig &&
    (req.config.localChanged === true ||
      (req.config.checksum && req.config.checksum !== device.configChecksum));

  const normalizedEpoch = normalizeRtcEpoch(req.telemetry.epochTime);
  const nextDeviceEpoch =
    normalizedEpoch !== null
      ? normalizedEpoch
      : req.network?.timeSynced === false
        ? null
        : device.deviceEpochTime;

  await db
    .update(devices)
    .set({
      lastSeenAt: now,
      firmwareVersion: req.firmwareVersion ?? device.firmwareVersion,
      wifiSsid: req.network?.ssid ?? device.wifiSsid,
      ipAddress: req.network?.ip ?? device.ipAddress,
      tzLabel: req.network?.tzLabel ?? device.tzLabel,
      tzOffsetSec: req.network?.tzOffsetSec ?? device.tzOffsetSec,
      timeSynced: req.network?.timeSynced ?? device.timeSynced,
      deviceEpochTime: nextDeviceEpoch,
      tempC: req.telemetry.tempC,
      tempValid: req.telemetry.tempValid,
      waterLow: req.telemetry.waterLow,
      pumpOn: req.telemetry.pumpOn,
      sprayingActive: req.telemetry.sprayingActive,
      manualActive: req.telemetry.manualActive,
      mode: req.telemetry.mode,
      remainingSec: req.telemetry.remainingSec,
      manualElapsedSec: req.telemetry.manualElapsedSec,
      nextSlotIndex: req.telemetry.nextSlotIndex,
      uptimeSec: req.telemetry.uptimeSec,
      ...(acceptDeviceConfig
        ? {
            intervalDelaySec: req.config.intervalDelaySec,
            intervalActiveSec: req.config.intervalActiveSec,
            scheduleCount: req.config.scheduleCount,
            scheduleSlots: req.config.slots,
            configChecksum: req.config.checksum ?? device.configChecksum,
            ...(configChangedOnDevice
              ? { configSource: "DEVICE", configUpdatedAt: now }
              : {}),
          }
        : {}),
      updatedAt: now,
    })
    .where(eq(devices.id, req.deviceId));

  // 5. Process hardware events & spray_cycles lifecycle
  const closeActiveCycle = async (outcome: string) => {
    const active = await db
      .select()
      .from(sprayCycles)
      .where(
        and(
          eq(sprayCycles.deviceId, req.deviceId),
          eq(sprayCycles.outcome, "ACTIVE")
        )
      )
      .orderBy(desc(sprayCycles.startedAt))
      .limit(1);

    if (active[0]) {
      const durationSec = Math.max(
        0,
        Math.round((now.getTime() - active[0].startedAt.getTime()) / 1000)
      );
      await db
        .update(sprayCycles)
        .set({
          endedAt: now,
          durationSec,
          endTempC: req.telemetry.tempC,
          outcome,
        })
        .where(eq(sprayCycles.id, active[0].id));
    }
  };

  const openCycle = async (
    triggerSource: string,
    actorUserId?: string | null
  ) => {
    await closeActiveCycle("INTERRUPTED");
    await db.insert(sprayCycles).values({
      deviceId: req.deviceId,
      triggerSource,
      triggeredByUserId: actorUserId ?? null,
      startedAt: now,
      startTempC: req.telemetry.tempC,
      outcome: "ACTIVE",
    });
  };

  for (const ev of req.events) {
    switch (ev.type) {
      case "AUTO_STARTED": {
        const src =
          req.telemetry.mode === "SCHEDULE" ? "AUTO_SCHEDULE" : "AUTO_INTERVAL";
        await openCycle(src);
        break;
      }
      case "AUTO_FINISHED": {
        await closeActiveCycle("COMPLETED");
        break;
      }
      case "MANUAL_STARTED": {
        const recentManualCmd = openCommands.find(
          (c) => c.type === "START_MANUAL" && ackedIds.has(c.id)
        );
        await openCycle(
          recentManualCmd ? "MANUAL_REMOTE" : "MANUAL_LOCAL",
          recentManualCmd?.createdByUserId
        );
        break;
      }
      case "MANUAL_STOPPED": {
        await closeActiveCycle("STOPPED_MANUAL");
        break;
      }
      case "ABORTED_WATER_LOW": {
        await closeActiveCycle("ABORTED_WATER_LOW");
        break;
      }
      case "EMERGENCY_STOPPED": {
        await closeActiveCycle("EMERGENCY_STOPPED");
        break;
      }
      default:
        break;
    }
  }

  // Fallback reconciliation if pumpOn toggled without an explicit event
  if (req.events.length === 0 && req.telemetry.pumpOn !== device.pumpOn) {
    if (req.telemetry.pumpOn) {
      await openCycle(
        req.telemetry.manualActive
          ? "MANUAL_LOCAL"
          : req.telemetry.mode === "SCHEDULE"
            ? "AUTO_SCHEDULE"
            : "AUTO_INTERVAL"
      );
    } else {
      await closeActiveCycle(
        req.telemetry.waterLow ? "ABORTED_WATER_LOW" : "COMPLETED"
      );
    }
  }

  // 6. Throttled telemetry_logs insert
  const [lastLog] = await db
    .select()
    .from(telemetryLogs)
    .where(eq(telemetryLogs.deviceId, req.deviceId))
    .orderBy(desc(telemetryLogs.recordedAt))
    .limit(1);

  const shouldLog = shouldRecordTelemetry(
    lastLog
      ? {
          recordedAtMs: lastLog.recordedAt.getTime(),
          pumpOn: lastLog.pumpOn,
          waterLow: lastLog.waterLow,
          mode: lastLog.mode as SprayerMode,
          tempValid: lastLog.tempValid,
        }
      : null,
    {
      pumpOn: req.telemetry.pumpOn,
      waterLow: req.telemetry.waterLow,
      mode: req.telemetry.mode,
      tempValid: req.telemetry.tempValid,
    },
    now.getTime()
  );

  if (shouldLog) {
    await db.insert(telemetryLogs).values({
      deviceId: req.deviceId,
      recordedAt: now,
      tempC: req.telemetry.tempC,
      tempValid: req.telemetry.tempValid,
      waterLow: req.telemetry.waterLow,
      pumpOn: req.telemetry.pumpOn,
      mode: req.telemetry.mode,
      uptimeSec: req.telemetry.uptimeSec,
    });
  }

  // 7. Deliver remaining PENDING commands
  const pendingToDeliver = await db
    .select()
    .from(deviceCommands)
    .where(
      and(
        eq(deviceCommands.deviceId, req.deviceId),
        eq(deviceCommands.status, "PENDING")
      )
    )
    .orderBy(deviceCommands.createdAt);

  if (pendingToDeliver.length > 0) {
    await db
      .update(deviceCommands)
      .set({ status: "DELIVERED", deliveredAt: now })
      .where(
        inArray(
          deviceCommands.id,
          pendingToDeliver.map((c) => c.id)
        )
      );
  }

  const recommendedIntervalMs =
    req.telemetry.pumpOn || pendingToDeliver.length > 0 ? 2000 : 5000;

  return {
    ok: true,
    serverTime: Math.floor(now.getTime() / 1000),
    recommendedIntervalMs,
    commands: pendingToDeliver.map((c) => ({
      id: c.id,
      type: c.type as CommandType,
      payload: c.payload ?? {},
    })),
  };
}
