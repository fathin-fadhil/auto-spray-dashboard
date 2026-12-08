import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { DEFAULT_DEVICE_ID, alarmConfigs, systemEvents } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";
import { ensureDeviceAndAlarmConfig } from "@/lib/scada/sync-service";
import { alarmConfigSchema } from "@/lib/scada/validation";

export async function GET() {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { alarmCfg } = await ensureDeviceAndAlarmConfig(DEFAULT_DEVICE_ID);
  return NextResponse.json({
    loloThreshold: alarmCfg.loloThreshold,
    loThreshold: alarmCfg.loThreshold,
    hiThreshold: alarmCfg.hiThreshold,
    hihiThreshold: alarmCfg.hihiThreshold,
    hysteresis: alarmCfg.hysteresis,
  });
}

export async function PUT(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body JSON tidak valid." }, { status: 400 });
  }

  const parsed = alarmConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Konfigurasi ambang batas tidak valid.",
      },
      { status: 400 }
    );
  }

  await ensureDeviceAndAlarmConfig(DEFAULT_DEVICE_ID);
  const now = new Date();

  await db
    .update(alarmConfigs)
    .set({
      ...parsed.data,
      updatedByUserId: sessionUser.id,
      updatedAt: now,
    })
    .where(
      and(
        eq(alarmConfigs.deviceId, DEFAULT_DEVICE_ID),
        eq(alarmConfigs.tagName, "temp_c")
      )
    );

  await db.insert(systemEvents).values({
    deviceId: DEFAULT_DEVICE_ID,
    category: "CONFIG",
    severity: "INFO",
    message: `Ambang batas alarm suhu diperbarui oleh ${sessionUser.name} (LoLo:${parsed.data.loloThreshold}, Lo:${parsed.data.loThreshold}, Hi:${parsed.data.hiThreshold}, HiHi:${parsed.data.hihiThreshold}°C).`,
    actorUserId: sessionUser.id,
    createdAt: now,
  });

  return NextResponse.json({ ok: true, alarmConfig: parsed.data });
}
