import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { DEFAULT_DEVICE_ID, sprayCycles } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";

export async function GET(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") ?? 50)));

  const rows = await db
    .select()
    .from(sprayCycles)
    .where(eq(sprayCycles.deviceId, DEFAULT_DEVICE_ID))
    .orderBy(desc(sprayCycles.startedAt))
    .limit(limit);

  return NextResponse.json({
    cycles: rows.map((r) => ({
      id: r.id,
      triggerSource: r.triggerSource,
      triggeredByName: r.triggeredByName ?? null,
      startedAt: r.startedAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
      durationSec: r.durationSec,
      startTempC: r.startTempC,
      endTempC: r.endTempC,
      outcome: r.outcome,
    })),
  });
}
