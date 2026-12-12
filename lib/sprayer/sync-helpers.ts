import crypto from "node:crypto";
import type { CommandType, SprayerMode } from "./types";

export const DEVICE_ONLINE_WINDOW_MS = 30_000;
export const ORPHAN_CYCLE_OFFLINE_MS = 60_000;
export const SHORT_COMMAND_TTL_MS = 2 * 60 * 1000; // 2 minutes
export const CONFIG_COMMAND_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MIN_VALID_RTC_EPOCH = 1_704_067_200; // 2024-01-01T00:00:00Z

export interface TelemetryLogSummary {
  recordedAtMs: number;
  pumpOn: boolean;
  waterLow: boolean;
  mode: SprayerMode;
  tempValid: boolean;
}

export interface TelemetrySample {
  pumpOn: boolean;
  waterLow: boolean;
  mode: SprayerMode;
  tempValid: boolean;
}

export function verifyDeviceApiKey(
  provided: string | null,
  expected: string | undefined
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function shouldAcceptDeviceConfig(hasPendingConfigCmd: boolean): boolean {
  return !hasPendingConfigCmd;
}

export function isCommandExpired(
  type: CommandType,
  createdAt: Date,
  now: Date = new Date()
): boolean {
  const ageMs = now.getTime() - createdAt.getTime();
  const ttl =
    type === "UPDATE_CONFIG" || type === "SET_MODE"
      ? CONFIG_COMMAND_TTL_MS
      : SHORT_COMMAND_TTL_MS;
  return ageMs > ttl;
}

export function isDeviceOnline(
  lastSeenAt: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lastSeenAt) return false;
  return now.getTime() - lastSeenAt.getTime() <= DEVICE_ONLINE_WINDOW_MS;
}

export function normalizeRtcEpoch(
  epochTime: number | null | undefined
): number | null {
  if (
    typeof epochTime !== "number" ||
    !Number.isFinite(epochTime) ||
    epochTime < MIN_VALID_RTC_EPOCH
  ) {
    return null;
  }
  return Math.floor(epochTime);
}

/**
 * Throttles telemetry_logs writes:
 * - Always record on state change (pump, water, mode, sensor validity)
 * - Record every >= 10s while pump is ON
 * - Record every >= 30s while idle
 */
export function shouldRecordTelemetry(
  lastLog: TelemetryLogSummary | null,
  current: TelemetrySample,
  nowMs: number
): boolean {
  if (!lastLog) return true;

  if (
    lastLog.pumpOn !== current.pumpOn ||
    lastLog.waterLow !== current.waterLow ||
    lastLog.mode !== current.mode ||
    lastLog.tempValid !== current.tempValid
  ) {
    return true;
  }

  const elapsedMs = nowMs - lastLog.recordedAtMs;
  const thresholdMs = current.pumpOn ? 10_000 : 30_000;
  return elapsedMs >= thresholdMs;
}
