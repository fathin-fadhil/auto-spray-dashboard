import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { DEFAULT_DEVICE_ID, alarms, user } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";
import { checkAndMarkDeviceOffline } from "@/lib/scada/sync-service";

export async function GET(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await checkAndMarkDeviceOffline(DEFAULT_DEVICE_ID);

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const severity = searchParams.get("severity");
  const tagName = searchParams.get("tagName");
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") ?? 50)));

  const filters = [eq(alarms.deviceId, DEFAULT_DEVICE_ID)];
  if (status && status !== "ALL") filters.push(eq(alarms.status, status));
  if (severity && severity !== "ALL") filters.push(eq(alarms.severity, severity));
  if (tagName && tagName !== "ALL") filters.push(eq(alarms.tagName, tagName));

  const rows = await db
    .select({
      id: alarms.id,
      deviceId: alarms.deviceId,
      tagName: alarms.tagName,
      alarmType: alarms.alarmType,
      severity: alarms.severity,
      message: alarms.message,
      triggerValue: alarms.triggerValue,
      status: alarms.status,
      activatedAt: alarms.activatedAt,
      acknowledgedAt: alarms.acknowledgedAt,
      normalizedAt: alarms.normalizedAt,
      acknowledgedByName: user.name,
    })
    .from(alarms)
    .leftJoin(user, eq(alarms.acknowledgedByUserId, user.id))
    .where(and(...filters))
    .orderBy(desc(alarms.activatedAt))
    .limit(limit);

  return NextResponse.json({
    alarms: rows.map((r) => ({
      ...r,
      activatedAt: r.activatedAt.toISOString(),
      acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
      normalizedAt: r.normalizedAt?.toISOString() ?? null,
    })),
  });
}
