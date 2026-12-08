import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  DEFAULT_ALARM_THRESHOLDS,
  DEFAULT_DEVICE_ID,
  DEFAULT_SCHEDULE_SLOTS,
  alarmConfigs,
  devices,
  user,
} from "./schema";
import { normalizeUsername, synthesizeUserEmail } from "../lib/auth-helpers";

for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(fullPath);
  }
}

async function seed() {
  const { db } = await import("./index");
  const { auth } = await import("../lib/auth");

  await db
    .insert(devices)
    .values({
      id: DEFAULT_DEVICE_ID,
      name: "AutoSprayer Unit 01",
      mode: "OFF",
      intervalDelaySec: 3600,
      intervalActiveSec: 300,
      scheduleCount: 1,
      scheduleSlots: DEFAULT_SCHEDULE_SLOTS,
      configSource: "DEVICE",
    })
    .onConflictDoNothing({ target: devices.id });

  await db
    .insert(alarmConfigs)
    .values({
      deviceId: DEFAULT_DEVICE_ID,
      tagName: "temp_c",
      ...DEFAULT_ALARM_THRESHOLDS,
    })
    .onConflictDoNothing({
      target: [alarmConfigs.deviceId, alarmConfigs.tagName],
    });

  const adminUsername = normalizeUsername(
    process.env.SEED_ADMIN_USERNAME ?? "admin"
  );
  const adminPassword =
    process.env.SEED_ADMIN_PASSWORD ?? "ChangeMeAdmin123!";
  const adminName = process.env.SEED_ADMIN_NAME ?? "Administrator SCADA";

  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.username, adminUsername))
    .limit(1);

  if (existing.length === 0) {
    await auth.api.createUser({
      body: {
        email: synthesizeUserEmail(adminUsername),
        password: adminPassword,
        name: adminName,
        role: "admin",
        data: {
          username: adminUsername,
          displayUsername: adminUsername,
        },
      },
    });
    console.log(`[seed] Created initial admin user "${adminUsername}".`);
  } else {
    console.log(`[seed] Admin user "${adminUsername}" already exists.`);
  }

  console.log("[seed] Device SPRAYER-01 and default alarm config ensured.");
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[seed] Failed:", err);
    process.exit(1);
  });
