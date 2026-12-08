import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { systemEvents, user } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";

export async function GET(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category");
  const severity = searchParams.get("severity");
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") ?? 80)));

  const filters = [];
  if (category && category !== "ALL") {
    filters.push(eq(systemEvents.category, category));
  }
  if (severity && severity !== "ALL") {
    filters.push(eq(systemEvents.severity, severity));
  }

  const rows = await db
    .select({
      id: systemEvents.id,
      category: systemEvents.category,
      severity: systemEvents.severity,
      message: systemEvents.message,
      actorName: user.name,
      createdAt: systemEvents.createdAt,
    })
    .from(systemEvents)
    .leftJoin(user, eq(systemEvents.actorUserId, user.id))
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(systemEvents.createdAt))
    .limit(limit);

  return NextResponse.json({
    events: rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}
