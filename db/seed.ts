import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_ALARM_THRESHOLDS,
  DEFAULT_DEVICE_ID,
  DEFAULT_SCHEDULE_SLOTS,
  alarmConfigs,
  devices,
} from "./schema";

for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(fullPath);
  }
}

async function seed() {
  const { db } = await import("./index");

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

  console.log("[seed] Device SPRAYER-01 and default alarm config ensured.");
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[seed] Failed:", err);
    process.exit(1);
  });
