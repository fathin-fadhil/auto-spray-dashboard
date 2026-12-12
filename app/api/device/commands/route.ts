import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { DEFAULT_DEVICE_ID, deviceCommands, devices } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";
import { isDeviceOnline } from "@/lib/sprayer/sync-helpers";
import { ensureDevice } from "@/lib/sprayer/sync-service";
import { commandCreateSchema } from "@/lib/sprayer/validation";

export async function POST(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Body JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = commandCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Parameter perintah tidak valid.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const device = await ensureDevice(DEFAULT_DEVICE_ID);
  const online = isDeviceOnline(device.lastSeenAt);
  const cmd = parsed.data;

  if (cmd.type === "START_MANUAL") {
    if (!online) {
      return NextResponse.json(
        {
          error:
            "Perangkat ESP32 sedang offline. Pompa manual tidak dapat dinyalakan.",
        },
        { status: 409 }
      );
    }
    if (device.waterLow) {
      return NextResponse.json(
        { error: "Tangki air kosong — pompa manual diblokir." },
        { status: 409 }
      );
    }
  }

  const now = new Date();

  // Supersede older pending config/mode commands when a new one is queued
  if (cmd.type === "UPDATE_CONFIG" || cmd.type === "SET_MODE") {
    await db
      .update(deviceCommands)
      .set({
        status: "EXPIRED",
        resultMessage: "Digantikan oleh perintah konfigurasi yang lebih baru.",
      })
      .where(
        and(
          eq(deviceCommands.deviceId, DEFAULT_DEVICE_ID),
          inArray(deviceCommands.type, ["UPDATE_CONFIG", "SET_MODE"]),
          inArray(deviceCommands.status, ["PENDING", "DELIVERED"])
        )
      );

    if (cmd.type === "SET_MODE") {
      await db
        .update(devices)
        .set({
          mode: cmd.payload.mode,
          configSource: "WEB",
          configUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(devices.id, DEFAULT_DEVICE_ID));
    } else {
      await db
        .update(devices)
        .set({
          mode: cmd.payload.mode,
          intervalDelaySec: cmd.payload.intervalDelaySec,
          intervalActiveSec: cmd.payload.intervalActiveSec,
          scheduleCount: cmd.payload.scheduleCount,
          scheduleSlots: cmd.payload.slots,
          configSource: "WEB",
          configUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(devices.id, DEFAULT_DEVICE_ID));
    }
  }

  const [inserted] = await db
    .insert(deviceCommands)
    .values({
      deviceId: DEFAULT_DEVICE_ID,
      type: cmd.type,
      payload: cmd.payload,
      status: "PENDING",
      createdByUserId: sessionUser.id,
      createdAt: now,
    })
    .returning();

  return NextResponse.json({ ok: true, command: inserted }, { status: 201 });
}
