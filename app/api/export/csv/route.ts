import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  DEFAULT_DEVICE_ID,
  alarms,
  sprayCycles,
  systemEvents,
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
  let filename = `autosprayer_${type}_${stamp}.csv`;

  if (type === "alarms") {
    const rows = await db
      .select({
        id: alarms.id,
        tagName: alarms.tagName,
        alarmType: alarms.alarmType,
        severity: alarms.severity,
        status: alarms.status,
        triggerValue: alarms.triggerValue,
        message: alarms.message,
        activatedAt: alarms.activatedAt,
        acknowledgedAt: alarms.acknowledgedAt,
        acknowledgedBy: user.name,
        normalizedAt: alarms.normalizedAt,
      })
      .from(alarms)
      .leftJoin(user, eq(alarms.acknowledgedByUserId, user.id))
      .where(eq(alarms.deviceId, DEFAULT_DEVICE_ID))
      .orderBy(desc(alarms.activatedAt))
      .limit(1000);

    csv = toCsvString(
      [
        "ID",
        "Tag",
        "Tipe Alarm",
        "Tingkat",
        "Status",
        "Nilai Pemicu",
        "Pesan",
        "Waktu Aktif",
        "Waktu ACK",
        "Operator ACK",
        "Waktu Normal",
      ],
      rows.map((r) => [
        r.id,
        r.tagName,
        r.alarmType,
        r.severity,
        r.status,
        r.triggerValue,
        r.message,
        r.activatedAt.toISOString(),
        r.acknowledgedAt?.toISOString() ?? "",
        r.acknowledgedBy ?? "",
        r.normalizedAt?.toISOString() ?? "",
      ])
    );
  } else if (type === "cycles") {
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
  } else if (type === "events") {
    const rows = await db
      .select({
        id: systemEvents.id,
        category: systemEvents.category,
        severity: systemEvents.severity,
        message: systemEvents.message,
        actor: user.name,
        createdAt: systemEvents.createdAt,
      })
      .from(systemEvents)
      .leftJoin(user, eq(systemEvents.actorUserId, user.id))
      .orderBy(desc(systemEvents.createdAt))
      .limit(1000);

    csv = toCsvString(
      ["ID", "Waktu", "Kategori", "Tingkat", "Operator", "Pesan"],
      rows.map((r) => [
        r.id,
        r.createdAt.toISOString(),
        r.category,
        r.severity,
        r.actor ?? "",
        r.message,
      ])
    );
  } else {
    filename = `autosprayer_telemetry_${stamp}.csv`;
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
        "Zona Suhu",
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
        r.tempZone,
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
