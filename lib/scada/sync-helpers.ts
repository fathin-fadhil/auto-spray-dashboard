import crypto from "node:crypto";
import type { CommandType } from "./types";

export const DEVICE_ONLINE_WINDOW_MS = 30_000;
export const ORPHAN_CYCLE_OFFLINE_MS = 60_000;
export const SHORT_COMMAND_TTL_MS = 2 * 60 * 1000; // 2 minutes
export const CONFIG_COMMAND_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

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
