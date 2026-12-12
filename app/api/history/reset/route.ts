import { NextResponse } from "next/server";
import { db } from "@/db";
import { sprayCycles, telemetryLogs } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";

/**
 * Empties all IoT history tables (telemetry_logs and spray_cycles)
 * while preserving Better Auth user, session, account, and verification tables.
 */
export async function POST() {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const deleted = await db.transaction(async (tx) => {
      const delTelemetry = await tx
        .delete(telemetryLogs)
        .returning({ id: telemetryLogs.id });
      const delCycles = await tx
        .delete(sprayCycles)
        .returning({ id: sprayCycles.id });

      return {
        telemetryLogs: delTelemetry.length,
        sprayCycles: delCycles.length,
      };
    });

    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    console.error("[api/history/reset] Error:", err);
    return NextResponse.json(
      { error: "Gagal mengosongkan riwayat database." },
      { status: 500 }
    );
  }
}
