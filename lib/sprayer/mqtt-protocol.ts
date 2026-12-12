import { DEFAULT_SCHEDULE_SLOTS } from "@/db/schema";
import type {
  DeviceConfigPayload,
  DeviceSnapshotDTO,
  DeviceStatePayload,
  DeviceStatusPayload,
  RealtimeCommandType,
  SprayerConfigDTO,
} from "./types";
import {
  mqttConfigPayloadSchema,
  mqttStatePayloadSchema,
  mqttStatusPayloadSchema,
} from "./validation";

export function mqttTopics(deviceId: string) {
  const base = `autosprayer/${deviceId}`;
  return {
    status: `${base}/status`,
    state: `${base}/state`,
    config: `${base}/config`,
    configDesired: `${base}/config/desired`,
    cmd: `${base}/cmd`,
    telemetry: `${base}/telemetry`,
    events: `${base}/events`,
  } as const;
}

function safeJsonParse(raw: string): unknown | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseStatusPayload(raw: string): DeviceStatusPayload | null {
  const json = safeJsonParse(raw);
  if (json === null) return null;
  const parsed = mqttStatusPayloadSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export function parseStatePayload(raw: string): DeviceStatePayload | null {
  const json = safeJsonParse(raw);
  if (json === null) return null;
  const parsed = mqttStatePayloadSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export function parseConfigPayload(raw: string): DeviceConfigPayload | null {
  const json = safeJsonParse(raw);
  if (json === null) return null;
  const parsed = mqttConfigPayloadSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/**
 * Bidirectional UTC timestamp LWW reconciliation between ESP32 reported config
 * and dashboard retained desired config.
 */
export function reconcileConfig(
  reported: DeviceConfigPayload | null,
  desired: DeviceConfigPayload | null
): { active: DeviceConfigPayload | null; syncPending: boolean } {
  if (!desired) {
    return { active: reported, syncPending: false };
  }
  if (!reported || desired.updatedAt > reported.updatedAt) {
    return { active: desired, syncPending: true };
  }
  return { active: reported, syncPending: false };
}

export function buildCommandPayload(
  type: RealtimeCommandType,
  actor: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): string {
  return JSON.stringify({
    type,
    actor: actor.slice(0, 48),
    ts: Math.floor(nowSec),
  });
}

export function buildDesiredConfigPayload(
  config: SprayerConfigDTO,
  nowSec: number = Math.floor(Date.now() / 1000)
): string {
  return JSON.stringify({
    mode: config.mode,
    intervalDelaySec: config.intervalDelaySec,
    intervalActiveSec: config.intervalActiveSec,
    scheduleCount: config.scheduleCount,
    slots: config.slots,
    updatedAt: Math.floor(nowSec),
  });
}

export function buildDeviceSnapshot(
  deviceId: string,
  status: DeviceStatusPayload | null,
  state: DeviceStatePayload | null,
  config: DeviceConfigPayload | null,
  lastSeenAt: string | null
): DeviceSnapshotDTO {
  return {
    id: deviceId,
    name: "AutoSprayer Unit 01",
    isOnline: status?.online ?? false,
    lastSeenAt,
    firmwareVersion: status?.fw ?? null,
    wifiSsid: status?.ssid ?? null,
    ipAddress: status?.ip ?? null,
    tzLabel: status?.tzLabel ?? "WIB+07",
    tzOffsetSec: status?.tzOffsetSec ?? 25200,
    tempC: state?.tempC ?? null,
    tempValid: state?.tempValid ?? false,
    waterLow: state?.waterLow ?? false,
    pumpOn: state?.pumpOn ?? false,
    sprayingActive: state?.sprayingActive ?? false,
    manualActive: state?.manualActive ?? false,
    mode: config?.mode ?? state?.mode ?? "OFF",
    remainingSec: state?.remainingSec ?? 0,
    manualElapsedSec: state?.manualElapsedSec ?? 0,
    nextSlotIndex: state?.nextSlotIndex ?? -1,
    uptimeSec: state?.uptimeSec ?? 0,
    intervalDelaySec: config?.intervalDelaySec ?? 3600,
    intervalActiveSec: config?.intervalActiveSec ?? 300,
    scheduleCount: config?.scheduleCount ?? 1,
    scheduleSlots: config?.slots ?? DEFAULT_SCHEDULE_SLOTS,
    configUpdatedAt: config?.updatedAt ?? 0,
  };
}
