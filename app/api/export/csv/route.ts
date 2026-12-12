import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  DEFAULT_DEVICE_ID,
  sprayCycles,
  telemetryLogs,
  user,
} from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";
import { formatCsvTimestamp, toCsvString } from "@/lib/csv";

export async function GET(request: Request) {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") ?? "telemetry";
  const stamp = formatCsvTimestamp();

  let csv = "";
  let filename = `autosprayer_telemetry_${stamp}.csv`;

  if (type === "cycles") {
    filename = `autosprayer_cycles_${stamp}.csv`;
    const rows = await db
      .select({
        id: sprayCycles.id,
        triggerSource: sprayCycles.triggerSource,
        triggeredBy: user.name,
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
      .limit(1000);

    csv = toCsvString(
      [
        "ID",
        "Sumber Pemicu",
        "Operator",
        "Mulai",
        "Selesai",
        "Durasi (detik)",
        "Suhu Awal (C)",
        "Suhu Akhir (C)",
        "Hasil",
      ],
      rows.map((r) => [
        r.id,
        r.triggerSource,
        r.triggeredBy ?? "",
        r.startedAt.toISOString(),
        r.endedAt?.toISOString() ?? "",
        r.durationSec ?? "",
        r.startTempC ?? "",
        r.endTempC ?? "",
        r.outcome,
      ])
    );
  } else {
    const rows = await db
      .select()
      .from(telemetryLogs)
      .where(eq(telemetryLogs.deviceId, DEFAULT_DEVICE_ID))
      .orderBy(desc(telemetryLogs.recordedAt))
      .limit(1000);

    csv = toCsvString(
      [
        "ID",
        "Waktu",
        "Suhu (C)",
        "Sensor Valid",
        "Air Habis",
        "Pompa ON",
        "Mode",
        "Uptime (detik)",
      ],
      rows.map((r) => [
        r.id,
        r.recordedAt.toISOString(),
        r.tempC ?? "",
        r.tempValid ? "YA" : "TIDAK",
        r.waterLow ? "YA" : "TIDAK",
        r.pumpOn ? "ON" : "OFF",
        r.mode,
        r.uptimeSec,
      ])
    );
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
