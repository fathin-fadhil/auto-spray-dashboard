import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { DEFAULT_DEVICE_ID, sprayCycles, user } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";

export async function GET(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") ?? 50)));

  const rows = await db
    .select({
      id: sprayCycles.id,
      triggerSource: sprayCycles.triggerSource,
      triggeredByName: user.name,
      startedAt: sprayCycles.startedAt,
      endedAt: sprayCycles.endedAt,
      durationSec: sprayCycles.durationSec,
      startTempC: sprayCycles.startTempC,
      endTempC: sprayCycles.endTempC,
      outcome: sprayCycles.outcome,
    })
    .from(sprayCycles)
    .leftJoin(user, eq(sprayCycles.triggeredByUserId, user.id))
    .where(eq(sprayCycles.deviceId, DEFAULT_DEVICE_ID))
    .orderBy(desc(sprayCycles.startedAt))
    .limit(limit);

  return NextResponse.json({
    cycles: rows.map((r) => ({
      ...r,
      startedAt: r.startedAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
    })),
  });
}
