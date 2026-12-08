import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { DEFAULT_DEVICE_ID, alarms, systemEvents } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";

const ackSchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({ alarmId: z.number().int().positive() }),
]);

export async function POST(request: Request) {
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

  const parsed = ackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Permintaan ACK tidak valid." }, { status: 400 });
  }

  const now = new Date();
  if ("all" in parsed.data) {
    const updated = await db
      .update(alarms)
      .set({
        status: "ACKNOWLEDGED",
        acknowledgedAt: now,
        acknowledgedByUserId: sessionUser.id,
      })
      .where(
        and(
          eq(alarms.deviceId, DEFAULT_DEVICE_ID),
          eq(alarms.status, "ACTIVATION")
        )
      )
      .returning({ id: alarms.id });

    if (updated.length > 0) {
      await db.insert(systemEvents).values({
        deviceId: DEFAULT_DEVICE_ID,
        category: "ALARM",
        severity: "OK",
        message: `${updated.length} alarm aktif dikonfirmasi (ACK) oleh ${sessionUser.name}.`,
        actorUserId: sessionUser.id,
        createdAt: now,
      });
    }

    return NextResponse.json({ ok: true, count: updated.length });
  }

  const updated = await db
    .update(alarms)
    .set({
      status: "ACKNOWLEDGED",
      acknowledgedAt: now,
      acknowledgedByUserId: sessionUser.id,
    })
    .where(
      and(
        eq(alarms.id, parsed.data.alarmId),
        eq(alarms.deviceId, DEFAULT_DEVICE_ID),
        eq(alarms.status, "ACTIVATION")
      )
    )
    .returning({ id: alarms.id, alarmType: alarms.alarmType });

  if (updated.length > 0) {
    await db.insert(systemEvents).values({
      deviceId: DEFAULT_DEVICE_ID,
      category: "ALARM",
      severity: "OK",
      message: `Alarm #${updated[0].id} (${updated[0].alarmType}) dikonfirmasi (ACK) oleh ${sessionUser.name}.`,
      actorUserId: sessionUser.id,
      createdAt: now,
    });
  }

  return NextResponse.json({ ok: true, count: updated.length });
}
