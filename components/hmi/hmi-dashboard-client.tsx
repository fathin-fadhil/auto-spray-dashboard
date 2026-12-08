"use client";

import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  Check,
  Clock,
  Cpu,
  Wifi,
} from "lucide-react";
import { useScada } from "@/components/providers/simulator-provider";
import { ProcessMimic } from "@/components/hmi/process-mimic";
import { RemoteControlPanel } from "@/components/hmi/remote-control-panel";
import { TempZoneStrip } from "@/components/hmi/temp-zone-strip";
import {
  formatDateTimeId,
  formatTimeId,
  formatUptime,
} from "@/lib/scada/format";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function HmiDashboardClient() {
  const {
    loading,
    effectiveDevice,
    effectiveAlarmConfig,
    effectiveActiveAlarms,
    effectiveEvents,
    pendingCommands,
    isSimulating,
    sendCommand,
    acknowledgeAlarm,
    acknowledgeAllAlarms,
  } = useScada();

  if (loading || !effectiveDevice) {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Memuat telemetri perangkat SPRAYER-01...
      </div>
    );
  }

  const unackedAlarms = effectiveActiveAlarms.filter(
    (a) => a.status === "ACTIVATION"
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Page Heading & Quick Hardware Metadata */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Monitor HMI & Kendali
          </h1>
          <p className="text-sm text-muted-foreground">
            Pemantauan langsung penyemprot pestisida otomatis ESP32
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <Wifi className="size-3.5 text-primary" aria-hidden="true" />
            {effectiveDevice.wifiSsid ?? "Belum terhubung"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5 text-primary" aria-hidden="true" />
            Uptime {formatUptime(effectiveDevice.uptimeSec)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="size-3.5 text-primary" aria-hidden="true" />
            Sinkron: {formatDateTimeId(effectiveDevice.lastSeenAt)}
          </span>
        </div>
      </div>

      {/* Conditional Active Unacknowledged Alarm Banner */}
      {unackedAlarms.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-alarm-hihi/40 bg-alarm-hihi-bg px-4 py-3 text-alarm-hihi"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-semibold">
                {unackedAlarms.length} Alarm Aktif Memerlukan Konfirmasi (ACK)
              </p>
              <p className="text-xs opacity-90">{unackedAlarms[0]?.message}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void acknowledgeAllAlarms()}
              className="border-alarm-hihi/40 bg-background/80 text-alarm-hihi hover:bg-background"
            >
              <Check className="mr-1.5 size-3.5" aria-hidden="true" />
              ACK Semua
            </Button>
            <Button asChild size="sm" variant="ghost" className="text-alarm-hihi">
              <Link href="/alarms">Lihat Detail</Link>
            </Button>
          </div>
        </div>
      )}

      {/* Primary Asymmetric SCADA Workspace (7 / 5 split) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-7">
          <ProcessMimic device={effectiveDevice} />
          <TempZoneStrip
            tempC={effectiveDevice.tempC}
            tempValid={effectiveDevice.tempValid}
            tempZone={effectiveDevice.tempZone}
            thresholds={effectiveAlarmConfig}
          />
        </div>

        <div className="lg:col-span-5">
          <RemoteControlPanel
            device={effectiveDevice}
            pendingCommands={pendingCommands}
            isSimulating={isSimulating}
            onSendCommand={sendCommand}
          />
        </div>
      </div>

      {/* Secondary Row: Active Alarms + Recent System Events */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Bell className="size-4 text-primary" aria-hidden="true" />
              <span>Alarm Aktif ({effectiveActiveAlarms.length})</span>
            </h2>
            <Link
              href="/alarms"
              className="text-xs font-medium text-primary hover:underline"
            >
              Buka Historian Alarm
            </Link>
          </div>

          {effectiveActiveAlarms.length === 0 ? (
            <p className="rounded-md border border-border bg-background/60 px-3 py-5 text-center text-xs text-muted-foreground">
              Semua parameter dalam batas normal. Tidak ada alarm aktif.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {effectiveActiveAlarms.slice(0, 5).map((alarm) => (
                <li
                  key={alarm.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/70 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                          alarm.severity === "CRITICAL"
                            ? "bg-alarm-hihi-bg text-alarm-hihi"
                            : "bg-alarm-hi-bg text-alarm-hi"
                        )}
                      >
                        {alarm.alarmType}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatTimeId(alarm.activatedAt)}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {alarm.status === "ACKNOWLEDGED" ? "Diakui" : "Aktif"}
                      </span>
                    </div>
                    <p className="mt-1 text-foreground">{alarm.message}</p>
                  </div>

                  {alarm.status === "ACTIVATION" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void acknowledgeAlarm(alarm.id)}
                      className="h-7 px-2.5 text-xs"
                    >
                      ACK
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-border bg-card p-4 sm:p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              Log Kejadian Terbaru
            </h2>
            <Link
              href="/logs"
              className="text-xs font-medium text-primary hover:underline"
            >
              Semua Riwayat
            </Link>
          </div>

          {effectiveEvents.length === 0 ? (
            <p className="rounded-md border border-border bg-background/60 px-3 py-5 text-center text-xs text-muted-foreground">
              Belum ada catatan kejadian.
            </p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1">
              {effectiveEvents.slice(0, 10).map((ev) => (
                <li
                  key={ev.id}
                  className="flex items-start gap-2 rounded border border-border/70 bg-background/50 px-2.5 py-1.5 text-xs"
                >
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {formatTimeId(ev.createdAt)}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                      ev.severity === "ERROR"
                        ? "bg-alarm-hihi-bg text-alarm-hihi"
                        : ev.severity === "WARN"
                          ? "bg-alarm-hi-bg text-alarm-hi"
                          : ev.severity === "OK"
                            ? "bg-alarm-normal-bg text-alarm-normal"
                            : "bg-muted text-muted-foreground"
                    )}
                  >
                    {ev.category}
                  </span>
                  <span className="min-w-0 flex-1 text-foreground/90">
                    {ev.message}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
