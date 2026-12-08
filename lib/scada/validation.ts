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

export const alarmConfigSchema = z
  .object({
    loloThreshold: z.number().min(-40).max(100),
    loThreshold: z.number().min(-40).max(100),
    hiThreshold: z.number().min(-40).max(100),
    hihiThreshold: z.number().min(-40).max(100),
    hysteresis: z.number().min(0).max(5),
  })
  .refine(
    (d) =>
      d.loloThreshold < d.loThreshold &&
      d.loThreshold < d.hiThreshold &&
      d.hiThreshold < d.hihiThreshold,
    {
      message:
        "Ambang batas harus berurutan ketat: LoLo < Lo < Hi < HiHi.",
    }
  );

export const hardwareEventSchema = z.object({
  type: z.enum([
    "AUTO_STARTED",
    "AUTO_FINISHED",
    "MANUAL_STARTED",
    "MANUAL_STOPPED",
    "ABORTED_WATER_LOW",
    "BLOCKED_WATER_LOW",
    "EMERGENCY_STOPPED",
    "LOCAL_CONFIG_CHANGED",
  ]),
  uptimeSec: z.number().int().min(0).optional(),
  detail: z.string().max(120).optional(),
});

export const commandAckSchema = z.object({
  id: z.number().int().positive(),
  status: z.enum(["ACKED", "REJECTED"]),
  message: z.string().max(160).optional(),
});

export const deviceSyncRequestSchema = z.object({
  deviceId: z.string().min(1).max(64),
  firmwareVersion: z.string().max(32).optional(),
  telemetry: z.object({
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
    epochTime: z.number().int().min(0).optional(),
  }),
  network: z
    .object({
      ssid: z.string().max(64).optional(),
      ip: z.string().max(45).optional(),
      tzLabel: z.string().max(16).optional(),
      tzOffsetSec: z.number().int().min(-43200).max(50400).optional(),
      timeSynced: z.boolean().optional(),
    })
    .optional(),
  config: sprayerConfigSchema.extend({
    checksum: z.string().max(32).optional(),
    localChanged: z.boolean().optional(),
  }),
  events: z.array(hardwareEventSchema).max(32).optional().default([]),
  commandAcks: z.array(commandAckSchema).max(16).optional().default([]),
});

export type DeviceSyncRequest = z.infer<typeof deviceSyncRequestSchema>;

export const commandCreateSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("START_MANUAL"),
    payload: z.object({}).optional().default({}),
  }),
  z.object({
    type: z.literal("STOP_MANUAL"),
    payload: z.object({}).optional().default({}),
  }),
  z.object({
    type: z.literal("EMERGENCY_STOP"),
    payload: z.object({}).optional().default({}),
  }),
  z.object({
    type: z.literal("SET_MODE"),
    payload: z.object({
      mode: sprayerModeSchema,
    }),
  }),
  z.object({
    type: z.literal("UPDATE_CONFIG"),
    payload: sprayerConfigSchema,
  }),
]);

export type CommandCreateInput = z.infer<typeof commandCreateSchema>;
