import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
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
// IoT History Tables (Written by EMQX Serverless -> Supabase PostgREST RPCs)
// Live status/config/commands travel directly over EMQX Cloud Serverless MQTT.
// ============================================================================
export const telemetryLogs = pgTable(
  "telemetry_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deviceId: text("device_id").notNull().default(DEFAULT_DEVICE_ID),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    tempC: real("temp_c"),
    tempMinC: real("temp_min_c"),
    tempMaxC: real("temp_max_c"),
    sampleCount: integer("sample_count").notNull().default(1),
    tempValid: boolean("temp_valid").notNull().default(false),
    waterLow: boolean("water_low").notNull().default(false),
    pumpOn: boolean("pump_on").notNull().default(false),
    mode: text("mode").notNull().default("OFF"),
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
    deviceId: text("device_id").notNull().default(DEFAULT_DEVICE_ID),
    triggerSource: text("trigger_source").notNull(),
    triggeredByName: text("triggered_by_name"),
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
