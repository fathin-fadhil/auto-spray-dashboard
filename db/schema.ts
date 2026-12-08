import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export interface ScheduleSlotRecord {
  hour: number;
  minute: number;
  activeSec: number;
}

export const DEFAULT_DEVICE_ID = "SPRAYER-01";

export const DEFAULT_SCHEDULE_SLOTS: ScheduleSlotRecord[] = [
  { hour: 7, minute: 0, activeSec: 300 },
  { hour: 17, minute: 0, activeSec: 300 },
  { hour: 12, minute: 0, activeSec: 300 },
  { hour: 20, minute: 0, activeSec: 300 },
];

export const DEFAULT_ALARM_THRESHOLDS = {
  loloThreshold: 15.0,
  loThreshold: 20.0,
  hiThreshold: 35.0,
  hihiThreshold: 42.0,
  hysteresis: 0.5,
} as const;

// ============================================================================
// Better Auth Core + Username + Admin Tables
// ============================================================================
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  // Username plugin
  username: text("username").unique(),
  displayUsername: text("display_username"),
  // Admin plugin
  role: text("role").notNull().default("user"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  impersonatedBy: text("impersonated_by"),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", {
    withTimezone: true,
  }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
    withTimezone: true,
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// ============================================================================
// SCADA Domain Tables
// ============================================================================
export const devices = pgTable("devices", {
  id: text("id").primaryKey(),
  name: text("name").notNull().default("AutoSprayer Unit 01"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  firmwareVersion: text("firmware_version"),
  wifiSsid: text("wifi_ssid"),
  ipAddress: text("ip_address"),
  tzLabel: text("tz_label").default("WIB+07"),
  tzOffsetSec: integer("tz_offset_sec").notNull().default(25200),
  timeSynced: boolean("time_synced").notNull().default(false),
  // Live telemetry snapshot
  tempC: real("temp_c"),
  tempValid: boolean("temp_valid").notNull().default(false),
  tempZone: text("temp_zone").notNull().default("NORMAL"),
  waterLow: boolean("water_low").notNull().default(false),
  pumpOn: boolean("pump_on").notNull().default(false),
  sprayingActive: boolean("spraying_active").notNull().default(false),
  manualActive: boolean("manual_active").notNull().default(false),
  mode: text("mode").notNull().default("OFF"),
  remainingSec: integer("remaining_sec").notNull().default(0),
  manualElapsedSec: integer("manual_elapsed_sec").notNull().default(0),
  nextSlotIndex: integer("next_slot_index").notNull().default(-1),
  uptimeSec: bigint("uptime_sec", { mode: "number" }).notNull().default(0),
  // Active sprayer configuration (mirrors ESP32 NVS)
  intervalDelaySec: integer("interval_delay_sec").notNull().default(3600),
  intervalActiveSec: integer("interval_active_sec").notNull().default(300),
  scheduleCount: integer("schedule_count").notNull().default(1),
  scheduleSlots: jsonb("schedule_slots")
    .$type<ScheduleSlotRecord[]>()
    .notNull()
    .default(DEFAULT_SCHEDULE_SLOTS),
  configChecksum: text("config_checksum"),
  configSource: text("config_source").notNull().default("DEVICE"),
  configUpdatedAt: timestamp("config_updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const alarmConfigs = pgTable(
  "alarm_configs",
  {
    id: serial("id").primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    tagName: text("tag_name").notNull().default("temp_c"),
    loloThreshold: real("lolo_threshold")
      .notNull()
      .default(DEFAULT_ALARM_THRESHOLDS.loloThreshold),
    loThreshold: real("lo_threshold")
      .notNull()
      .default(DEFAULT_ALARM_THRESHOLDS.loThreshold),
    hiThreshold: real("hi_threshold")
      .notNull()
      .default(DEFAULT_ALARM_THRESHOLDS.hiThreshold),
    hihiThreshold: real("hihi_threshold")
      .notNull()
      .default(DEFAULT_ALARM_THRESHOLDS.hihiThreshold),
    hysteresis: real("hysteresis")
      .notNull()
      .default(DEFAULT_ALARM_THRESHOLDS.hysteresis),
    updatedByUserId: text("updated_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("alarm_configs_device_tag_idx").on(t.deviceId, t.tagName),
  ]
);

export const telemetryLogs = pgTable(
  "telemetry_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    tempC: real("temp_c"),
    tempValid: boolean("temp_valid").notNull(),
    tempZone: text("temp_zone").notNull(),
    waterLow: boolean("water_low").notNull(),
    pumpOn: boolean("pump_on").notNull(),
    mode: text("mode").notNull(),
    uptimeSec: bigint("uptime_sec", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    index("telemetry_logs_device_time_idx").on(t.deviceId, t.recordedAt),
  ]
);

export const sprayCycles = pgTable(
  "spray_cycles",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    triggerSource: text("trigger_source").notNull(),
    triggeredByUserId: text("triggered_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    durationSec: integer("duration_sec"),
    startTempC: real("start_temp_c"),
    endTempC: real("end_temp_c"),
    outcome: text("outcome").notNull().default("ACTIVE"),
  },
  (t) => [index("spray_cycles_device_start_idx").on(t.deviceId, t.startedAt)]
);

export const alarms = pgTable(
  "alarms",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    tagName: text("tag_name").notNull(),
    alarmType: text("alarm_type").notNull(),
    severity: text("severity").notNull(),
    message: text("message").notNull(),
    triggerValue: real("trigger_value"),
    status: text("status").notNull().default("ACTIVATION"),
    activatedAt: timestamp("activated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    acknowledgedByUserId: text("acknowledged_by_user_id").references(
      () => user.id,
      { onDelete: "set null" }
    ),
    normalizedAt: timestamp("normalized_at", { withTimezone: true }),
  },
  (t) => [
    index("alarms_device_status_idx").on(t.deviceId, t.status),
    index("alarms_device_activated_idx").on(t.deviceId, t.activatedAt),
  ]
);

export const deviceCommands = pgTable(
  "device_commands",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: text("status").notNull().default("PENDING"),
    resultMessage: text("result_message"),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    ackedAt: timestamp("acked_at", { withTimezone: true }),
  },
  (t) => [index("device_commands_device_status_idx").on(t.deviceId, t.status)]
);

export const systemEvents = pgTable(
  "system_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deviceId: text("device_id").references(() => devices.id, {
      onDelete: "cascade",
    }),
    category: text("category").notNull(),
    severity: text("severity").notNull(),
    message: text("message").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("system_events_created_idx").on(t.createdAt)]
);
