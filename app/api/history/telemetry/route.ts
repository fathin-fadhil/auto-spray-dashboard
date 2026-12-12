import { and, desc, eq, gte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { DEFAULT_DEVICE_ID, telemetryLogs } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";

const RANGE_MS: Record<string, number> = {
  "1h": 3_600_000,
  "6h": 6 * 3_600_000,
  "24h": 24 * 3_600_000,
  "7d": 7 * 24 * 3_600_000,
};

export async function GET(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const range = searchParams.get("range") ?? "24h";
  const mode = searchParams.get("mode");
  const limit = Math.min(500, Math.max(1, Number(searchParams.get("limit") ?? 120)));

  const filters = [eq(telemetryLogs.deviceId, DEFAULT_DEVICE_ID)];
  const rangeMs = RANGE_MS[range];
  if (rangeMs) {
    filters.push(gte(telemetryLogs.recordedAt, new Date(Date.now() - rangeMs)));
  }
  if (mode && mode !== "ALL") {
    filters.push(eq(telemetryLogs.mode, mode));
  }

  const rows = await db
    .select()
    .from(telemetryLogs)
    .where(and(...filters))
    .orderBy(desc(telemetryLogs.recordedAt))
    .limit(limit);

  return NextResponse.json({
    logs: rows.map((r) => ({
      id: r.id,
      recordedAt: r.recordedAt.toISOString(),
      tempC: r.tempC,
      tempMinC: r.tempMinC,
      tempMaxC: r.tempMaxC,
      sampleCount: r.sampleCount,
      tempValid: r.tempValid,
      waterLow: r.waterLow,
      pumpOn: r.pumpOn,
      mode: r.mode,
      uptimeSec: r.uptimeSec,
    })),
  });
}
