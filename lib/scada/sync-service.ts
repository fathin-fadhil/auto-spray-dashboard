import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  DEFAULT_ALARM_THRESHOLDS,
  DEFAULT_SCHEDULE_SLOTS,
  alarmConfigs,
  alarms,
  deviceCommands,
  devices,
  sprayCycles,
  systemEvents,
  telemetryLogs,
} from "@/db/schema";
import {
  buildCurrentAlarmConditions,
  computeAlarmTransitions,
  evaluateTempZone,
  shouldRecordTelemetry,
} from "./alarm-engine";
import {
  ORPHAN_CYCLE_OFFLINE_MS,
  isCommandExpired,
  isDeviceOnline,
  shouldAcceptDeviceConfig,
} from "./sync-helpers";
import type {
  AlarmTagName,
  AlarmType,
  CommandType,
  SprayerMode,
  TempZone,
} from "./types";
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

export async function ensureDeviceAndAlarmConfig(deviceId: string) {
  const [deviceRows, alarmCfgRows] = await Promise.all([
    db.select().from(devices).where(eq(devices.id, deviceId)).limit(1),
    db
      .select()
      .from(alarmConfigs)
      .where(
        and(
          eq(alarmConfigs.deviceId, deviceId),
          eq(alarmConfigs.tagName, "temp_c")
        )
      )
      .limit(1),
  ]);

  let device = deviceRows[0];
  let alarmCfg = alarmCfgRows[0];

  if (!device) {
    [device] = await db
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
  }

  if (!alarmCfg) {
    [alarmCfg] = await db
      .insert(alarmConfigs)
      .values({
        deviceId,
        tagName: "temp_c",
        ...DEFAULT_ALARM_THRESHOLDS,
      })
      .returning();
  }

  return { device, alarmCfg };
}

/**
 * Serverless offline detection (no cron required): called on /api/hmi/live & /api/alarms.
 * Activates DEVICE_OFFLINE alarm if lastSeenAt > 30s and closes orphan ACTIVE cycles > 60s.
 * Returns the loaded device & alarmCfg so callers avoid redundant round-trips.
 */
export async function checkAndMarkDeviceOffline(deviceId: string) {
  const now = new Date();
  const { device, alarmCfg } = await ensureDeviceAndAlarmConfig(deviceId);
  const online = isDeviceOnline(device.lastSeenAt, now);

  if (online || !device.lastSeenAt) {
    return { online, device, alarmCfg };
  }

  const existingOffline = await db
    .select({ id: alarms.id })
    .from(alarms)
    .where(
      and(
        eq(alarms.deviceId, deviceId),
        eq(alarms.tagName, "device_link"),
        eq(alarms.alarmType, "OFFLINE"),
        ne(alarms.status, "NORMALIZED")
      )
    )
    .limit(1);

  if (existingOffline.length === 0) {
    await db.insert(alarms).values({
      deviceId,
      tagName: "device_link",
      alarmType: "OFFLINE",
      severity: "WARNING",
      message:
        "Koneksi ESP32 terputus (>30 detik tanpa sinkronisasi). Periksa Wi-Fi atau daya perangkat.",
      triggerValue: null,
      status: "ACTIVATION",
      activatedAt: now,
    });

    await db.insert(systemEvents).values({
      deviceId,
      category: "SYNC",
      severity: "WARN",
      message: "Perangkat terdeteksi OFFLINE (>30 detik tanpa heartbeat).",
    });
  }

  // Close orphan active cycle if offline > 60s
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

  return { online: false, device, alarmCfg };
}

export async function processDeviceSync(
  req: DeviceSyncRequest
): Promise<DeviceSyncResponse> {
  const now = new Date();
  const { device, alarmCfg } = await ensureDeviceAndAlarmConfig(req.deviceId);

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

  // 2. Process command acknowledgements from ESP32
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

    await db.insert(systemEvents).values({
      deviceId: req.deviceId,
      category: "CMD",
      severity: ack.status === "ACKED" ? "OK" : "ERROR",
      message: `Perintah #${ack.id} ${ack.status === "ACKED" ? "dieksekusi" : "ditolak"} oleh ESP32${ack.message ? `: ${ack.message}` : ""}.`,
    });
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

  // 4. Evaluate 5-zone temperature band with hysteresis
  const nextTempZone = evaluateTempZone(
    req.telemetry.tempC,
    req.telemetry.tempValid,
    (device.tempZone as TempZone) ?? "NORMAL",
    alarmCfg
  );

  // 5. Update live device snapshot
  const configChangedOnDevice =
    acceptDeviceConfig &&
    (req.config.localChanged === true ||
      (req.config.checksum && req.config.checksum !== device.configChecksum));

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
      tempC: req.telemetry.tempC,
      tempValid: req.telemetry.tempValid,
      tempZone: nextTempZone,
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

  if (configChangedOnDevice) {
    await db.insert(systemEvents).values({
      deviceId: req.deviceId,
      category: "CONFIG",
      severity: "INFO",
      message: `Konfigurasi perangkat diperbarui dari LCD (mode ${req.config.mode}).`,
    });
  }

  // 6. Normalize any open DEVICE_OFFLINE alarm
  await db
    .update(alarms)
    .set({ status: "NORMALIZED", normalizedAt: now })
    .where(
      and(
        eq(alarms.deviceId, req.deviceId),
        eq(alarms.tagName, "device_link"),
        eq(alarms.alarmType, "OFFLINE"),
        ne(alarms.status, "NORMALIZED")
      )
    );

  // 7. Process hardware events & spray_cycles lifecycle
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

  const openCycle = async (triggerSource: string, actorUserId?: string | null) => {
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
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "SPRAY",
          severity: "OK",
          message: `Penyemprotan otomatis dimulai (${src === "AUTO_SCHEDULE" ? "Jadwal Harian" : "Jeda Waktu"}).`,
        });
        break;
      }
      case "AUTO_FINISHED": {
        await closeActiveCycle("COMPLETED");
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "SPRAY",
          severity: "OK",
          message: "Penyemprotan otomatis selesai.",
        });
        break;
      }
      case "MANUAL_STARTED": {
        // Check if a recent START_MANUAL web command was just acked
        const recentManualCmd = openCommands.find(
          (c) => c.type === "START_MANUAL" && ackedIds.has(c.id)
        );
        await openCycle(
          recentManualCmd ? "MANUAL_REMOTE" : "MANUAL_LOCAL",
          recentManualCmd?.createdByUserId
        );
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "SPRAY",
          severity: "OK",
          message: recentManualCmd
            ? "Pompa manual dinyalakan dari dashboard web."
            : "Pompa manual dinyalakan dari tombol perangkat.",
        });
        break;
      }
      case "MANUAL_STOPPED": {
        await closeActiveCycle("STOPPED_MANUAL");
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "SPRAY",
          severity: "INFO",
          message: "Pompa manual dihentikan.",
        });
        break;
      }
      case "ABORTED_WATER_LOW": {
        await closeActiveCycle("ABORTED_WATER_LOW");
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "ALARM",
          severity: "ERROR",
          message: "Penyemprotan dihentikan paksa: AIR HABIS (interlock dry-run).",
        });
        break;
      }
      case "BLOCKED_WATER_LOW": {
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "ALARM",
          severity: "WARN",
          message: "Percobaan penyemprotan diblokir: AIR HABIS.",
        });
        break;
      }
      case "EMERGENCY_STOPPED": {
        await closeActiveCycle("EMERGENCY_STOPPED");
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "ALARM",
          severity: "ERROR",
          message: "EMERGENCY STOP diaktifkan — pompa mati & mode berubah ke MATI.",
        });
        break;
      }
      case "LOCAL_CONFIG_CHANGED": {
        await db.insert(systemEvents).values({
          deviceId: req.deviceId,
          category: "CONFIG",
          severity: "INFO",
          message: "Pengaturan diubah secara lokal melalui tombol LCD ESP32.",
        });
        break;
      }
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

  // 8. Evaluate edge-triggered alarms (temp_c, water_level, ds18b20_sensor)
  const openHardwareAlarms = await db
    .select()
    .from(alarms)
    .where(
      and(
        eq(alarms.deviceId, req.deviceId),
        ne(alarms.status, "NORMALIZED"),
        ne(alarms.tagName, "device_link")
      )
    );

  const nextConditions = buildCurrentAlarmConditions({
    tempC: req.telemetry.tempC,
    tempValid: req.telemetry.tempValid,
    tempZone: nextTempZone,
    waterLow: req.telemetry.waterLow,
  });

  const { toActivate, toNormalize } = computeAlarmTransitions(
    openHardwareAlarms.map((a) => ({
      tagName: a.tagName as AlarmTagName,
      alarmType: a.alarmType as AlarmType,
    })),
    nextConditions
  );

  for (const norm of toNormalize) {
    await db
      .update(alarms)
      .set({ status: "NORMALIZED", normalizedAt: now })
      .where(
        and(
          eq(alarms.deviceId, req.deviceId),
          eq(alarms.tagName, norm.tagName),
          eq(alarms.alarmType, norm.alarmType),
          ne(alarms.status, "NORMALIZED")
        )
      );
  }

  for (const cond of toActivate) {
    await db.insert(alarms).values({
      deviceId: req.deviceId,
      tagName: cond.tagName,
      alarmType: cond.alarmType,
      severity: cond.severity,
      message: cond.message,
      triggerValue: cond.triggerValue,
      status: "ACTIVATION",
      activatedAt: now,
    });
    await db.insert(systemEvents).values({
      deviceId: req.deviceId,
      category: "ALARM",
      severity: cond.severity === "CRITICAL" ? "ERROR" : "WARN",
      message: `Alarm ${cond.alarmType}: ${cond.message}`,
    });
  }

  // 9. Throttled telemetry_logs historian insert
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
          tempZone: lastLog.tempZone as TempZone,
        }
      : null,
    {
      pumpOn: req.telemetry.pumpOn,
      waterLow: req.telemetry.waterLow,
      mode: req.telemetry.mode,
      tempZone: nextTempZone,
    },
    now.getTime()
  );

  if (shouldLog) {
    await db.insert(telemetryLogs).values({
      deviceId: req.deviceId,
      recordedAt: now,
      tempC: req.telemetry.tempC,
      tempValid: req.telemetry.tempValid,
      tempZone: nextTempZone,
      waterLow: req.telemetry.waterLow,
      pumpOn: req.telemetry.pumpOn,
      mode: req.telemetry.mode,
      uptimeSec: req.telemetry.uptimeSec,
    });
  }

  // 10. Deliver remaining PENDING commands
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

  // Log compact [SYNC] trace on state change, commands delivered, or >=60s heartbeat
  const [lastSyncEv] = await db
    .select({ createdAt: systemEvents.createdAt })
    .from(systemEvents)
    .where(
      and(
        eq(systemEvents.deviceId, req.deviceId),
        eq(systemEvents.category, "SYNC")
      )
    )
    .orderBy(desc(systemEvents.createdAt))
    .limit(1);

  const shouldLogSyncTrace =
    pendingToDeliver.length > 0 ||
    req.events.length > 0 ||
    req.commandAcks.length > 0 ||
    !lastSyncEv ||
    now.getTime() - lastSyncEv.createdAt.getTime() >= 60_000;

  if (shouldLogSyncTrace) {
    const tempStr =
      req.telemetry.tempValid && req.telemetry.tempC !== null
        ? `${req.telemetry.tempC.toFixed(1)}°C`
        : "T:ERR";
    await db.insert(systemEvents).values({
      deviceId: req.deviceId,
      category: "SYNC",
      severity: "INFO",
      message: `Sync OK (${tempStr}, Air:${req.telemetry.waterLow ? "HABIS" : "OK"}, Pompa:${req.telemetry.pumpOn ? "ON" : "OFF"}, Mode:${req.telemetry.mode}${pendingToDeliver.length > 0 ? `, Cmd:${pendingToDeliver.length}` : ""}).`,
    });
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
