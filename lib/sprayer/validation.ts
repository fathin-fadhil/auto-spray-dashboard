import { z } from "zod";

export const sprayerModeSchema = z.enum(["OFF", "INTERVAL", "SCHEDULE"]);

export const scheduleSlotSchema = z.object({
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  activeSec: z.number().int().min(1).max(3659),
});

export const sprayerConfigSchema = z.object({
  mode: sprayerModeSchema,
  intervalDelaySec: z.number().int().min(1).max(3_599_999),
  intervalActiveSec: z.number().int().min(1).max(3659),
  scheduleCount: z.number().int().min(1).max(4),
  slots: z.array(scheduleSlotSchema).length(4),
});

export const mqttStatusPayloadSchema = z.object({
  online: z.boolean(),
  fw: z.string().max(32).optional(),
  ssid: z.string().max(64).optional(),
  ip: z.string().max(45).optional(),
  tzLabel: z.string().max(16).optional(),
  tzOffsetSec: z.number().int().min(-43200).max(50400).optional(),
});

export const mqttStatePayloadSchema = z.object({
  tempC: z.number().min(-55).max(125).nullable(),
  tempValid: z.boolean(),
  waterLow: z.boolean(),
  pumpOn: z.boolean(),
  sprayingActive: z.boolean(),
  manualActive: z.boolean(),
  mode: sprayerModeSchema,
  remainingSec: z.number().int().min(0),
  manualElapsedSec: z.number().int().min(0),
  nextSlotIndex: z.number().int().min(-1).max(3),
  uptimeSec: z.number().int().min(0),
  ts: z.number().int().min(0).optional(),
});

export const mqttConfigPayloadSchema = sprayerConfigSchema.extend({
  updatedAt: z.number().int().min(0),
});
