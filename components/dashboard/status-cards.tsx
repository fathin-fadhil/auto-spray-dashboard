"use client";

import {
  Clock,
  Cpu,
  Droplets,
  Gauge,
  Thermometer,
  Wifi,
} from "lucide-react";
import {
  formatDateTimeId,
  formatDeviceClock,
  formatDurationHms,
  formatDurationMs,
  formatUptime,
  modeLabelId,
} from "@/lib/sprayer/format";
import type { DeviceSnapshotDTO } from "@/lib/sprayer/types";
import { cn } from "@/lib/utils";

function getOperationDetail(device: DeviceSnapshotDTO): string {
  if (device.manualActive) {
    return `Manual berjalan ${formatDurationMs(device.manualElapsedSec)}`;
  }
  if (device.sprayingActive) {
    return `Menyemprot — sisa ${formatDurationMs(device.remainingSec)}`;
  }
  if (device.mode === "INTERVAL") {
    return `Jeda berikutnya ${formatDurationHms(device.remainingSec)}`;
  }
  if (device.mode === "SCHEDULE") {
    if (
      device.nextSlotIndex >= 0 &&
      device.nextSlotIndex < device.scheduleSlots.length
    ) {
      const slot = device.scheduleSlots[device.nextSlotIndex];
      const hh = String(slot.hour).padStart(2, "0");
      const mm = String(slot.minute).padStart(2, "0");
      return `Jadwal J${device.nextSlotIndex + 1} pukul ${hh}:${mm}`;
    }
    return "Menunggu jadwal harian";
  }
  return "Penyemprotan otomatis nonaktif";
}

export function StatusCards({ device }: { device: DeviceSnapshotDTO }) {
  const opDetail = getOperationDetail(device);
  const deviceClock = formatDeviceClock(
    device.deviceEpochTime,
    device.tzOffsetSec,
    device.tzLabel
  );

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {/* 1. Pump & Operating Mode */}
      <article className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Gauge className="size-4 text-primary" aria-hidden="true" />
            Status Pompa
          </span>
          <span
            className={cn(
              "rounded px-2 py-0.5 font-mono text-[11px] font-semibold",
              device.pumpOn
                ? "bg-status-ok-bg text-status-ok"
                : "bg-muted text-muted-foreground"
            )}
          >
            {device.pumpOn ? "MENYEMPROT" : "SIAGA"}
          </span>
        </div>

        <div>
          <p className="text-lg font-semibold tracking-tight text-foreground">
            Mode {modeLabelId(device.mode)}
          </p>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
            {opDetail}
          </p>
        </div>
      </article>

      {/* 2. Water Tank Level */}
      <article className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Droplets className="size-4 text-primary" aria-hidden="true" />
            Tangki Air
          </span>
          <span
            className={cn(
              "rounded px-2 py-0.5 font-mono text-[11px] font-semibold",
              device.waterLow
                ? "bg-status-danger-bg text-status-danger"
                : "bg-status-ok-bg text-status-ok"
            )}
          >
            {device.waterLow ? "AIR HABIS" : "TERSEDIA"}
          </span>
        </div>

        <div>
          <p
            className={cn(
              "text-lg font-semibold tracking-tight",
              device.waterLow ? "text-status-danger" : "text-foreground"
            )}
          >
            {device.waterLow ? "Tangki Kosong" : "Air Cukup"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {device.waterLow
              ? "Pompa dikunci otomatis untuk mencegah kerusakan."
              : "Sensor pelampung normal, siap menyemprot."}
          </p>
        </div>
      </article>

      {/* 3. Temperature (DS18B20) */}
      <article className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Thermometer className="size-4 text-primary" aria-hidden="true" />
            Suhu (DS18B20)
          </span>
          <span
            className={cn(
              "rounded px-2 py-0.5 font-mono text-[11px] font-semibold",
              device.tempValid
                ? "bg-status-ok-bg text-status-ok"
                : "bg-status-warn-bg text-status-warn"
            )}
          >
            {device.tempValid ? "NORMAL" : "ERROR"}
          </span>
        </div>

        <div>
          <p className="font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {device.tempValid && device.tempC !== null
              ? `${device.tempC.toFixed(1)} °C`
              : "Sensor Error"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {device.tempValid
              ? "Pembacaan suhu langsung dari probe 1-Wire."
              : "Periksa kabel sensor DS18B20 pada perangkat."}
          </p>
        </div>
      </article>

      {/* 4. ESP32 RTC Clock & Connectivity */}
      <article className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Clock className="size-4 text-primary" aria-hidden="true" />
            Jam Perangkat (RTC)
          </span>
          <span
            className={cn(
              "rounded px-2 py-0.5 font-mono text-[11px] font-semibold",
              device.timeSynced && device.deviceEpochTime
                ? "bg-status-ok-bg text-status-ok"
                : "bg-status-warn-bg text-status-warn"
            )}
          >
            {device.timeSynced && device.deviceEpochTime
              ? "RTC / NTP AKTIF"
              : "BELUM DIATUR"}
          </span>
        </div>

        <div>
          <p className="font-mono text-base font-semibold tracking-tight text-foreground tabular-nums">
            {deviceClock}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Wifi className="size-3" aria-hidden="true" />
              {device.wifiSsid ?? "—"}
              {device.ipAddress ? ` (${device.ipAddress})` : ""}
            </span>
            <span className="inline-flex items-center gap-1">
              <Cpu className="size-3" aria-hidden="true" />
              Uptime {formatUptime(device.uptimeSec)}
            </span>
          </div>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
            Sinkron: {formatDateTimeId(device.lastSeenAt)}
            {device.firmwareVersion ? ` · FW ${device.firmwareVersion}` : ""}
          </p>
        </div>
      </article>
    </div>
  );
}
