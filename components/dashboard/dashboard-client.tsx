"use client";

import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  Cpu,
  History,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useDevice } from "@/components/providers/device-provider";
import { ControlPanel } from "@/components/dashboard/control-panel";
import { SprayerVisual } from "@/components/dashboard/sprayer-visual";
import { TempMiniChart } from "@/components/dashboard/temp-mini-chart";
import {
  cycleOutcomeLabelId,
  formatDateTimeId,
  formatDurationMs,
  formatUptime,
  triggerSourceLabelId,
} from "@/lib/sprayer/format";
import { cn } from "@/lib/utils";

export function DashboardClient() {
  const {
    loading,
    device,
    mqttState,
    mqttError,
    configSyncPending,
    recentTelemetry,
    recentCycles,
    sendCommand,
  } = useDevice();

  if (loading) {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Menghubungkan ke broker MQTT ({device.id})...
      </div>
    );
  }

  const mqttConnected = mqttState === "connected";

  return (
    <div className="flex flex-col gap-5">
      {/* Page Heading & Quick Hardware Metadata */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Dashboard AutoSprayer
          </h1>
          <p className="text-sm text-muted-foreground">
            Pemantauan dan kendali langsung perangkat ESP32 ({device.id})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <Wifi className="size-3.5 text-primary" aria-hidden="true" />
            {device.wifiSsid ?? "Belum terhubung"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5 text-primary" aria-hidden="true" />
            Uptime {formatUptime(device.uptimeSec)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="size-3.5 text-primary" aria-hidden="true" />
            Sinkron: {formatDateTimeId(device.lastSeenAt)}
          </span>
        </div>
      </div>

      {/* MQTT Broker Configuration / Connection Banner */}
      {(mqttState === "unconfigured" || mqttState === "error") && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-status-warn/40 bg-status-warn-bg px-4 py-3 text-sm text-status-warn"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">
              {mqttState === "unconfigured"
                ? "Broker MQTT (EMQX) Belum Dikonfigurasi"
                : "Koneksi Broker MQTT Bermasalah"}
            </p>
            <p className="text-xs opacity-90">
              {mqttError ??
                "Atur EMQX_WSS_URL, EMQX_WEB_USERNAME, dan EMQX_WEB_PASSWORD di environment server untuk data real-time."}
            </p>
          </div>
        </div>
      )}

      {/* Actionable Auto-Clearing Device Banners */}
      {device.waterLow && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-status-danger/40 bg-status-danger-bg px-4 py-3 text-sm text-status-danger"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">Tangki Air Kosong (AIR HABIS)</p>
            <p className="text-xs opacity-90">
              Pompa diblokir otomatis untuk mencegah dry-run. Isi ulang tangki
              agar penyemprotan dapat berjalan kembali.
            </p>
          </div>
        </div>
      )}

      {mqttConnected && !device.isOnline && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/70 px-4 py-3 text-sm text-foreground"
        >
          <WifiOff
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div>
            <p className="font-medium">Perangkat ESP32 sedang offline</p>
            <p className="text-xs text-muted-foreground">
              Menampilkan status terakhir dari broker MQTT. Perubahan jadwal
              tetap dapat disimpan dan akan otomatis diterapkan saat ESP32
              kembali online.
            </p>
          </div>
        </div>
      )}

      {mqttConnected && device.isOnline && !device.tempValid && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-status-warn/40 bg-status-warn-bg px-4 py-3 text-sm text-status-warn"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">Sensor Suhu DS18B20 Tidak Terbaca</p>
            <p className="text-xs opacity-90">
              Periksa sambungan kabel sensor suhu pada ESP32. Fungsi
              penyemprotan tetap beroperasi normal.
            </p>
          </div>
        </div>
      )}

      {/* Primary Workspace: Visualization & Charts (7) + Controls (5) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-7">
          <SprayerVisual device={device} />
          <TempMiniChart points={recentTelemetry} />

          {/* Compact Recent Spray Cycles */}
          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <History className="size-4 text-primary" aria-hidden="true" />
                <span>Penyemprotan Terakhir</span>
              </h2>
              <Link
                href="/history"
                className="text-xs font-medium text-primary hover:underline"
              >
                Semua Riwayat
              </Link>
            </div>

            {recentCycles.length === 0 ? (
              <p className="rounded-md border border-border bg-background/60 px-3 py-5 text-center text-xs text-muted-foreground">
                Belum ada riwayat penyemprotan.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {recentCycles.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-background/60 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium text-foreground">
                        {triggerSourceLabelId(c.triggerSource)}
                        {c.triggeredByName ? ` · ${c.triggeredByName}` : ""}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatDateTimeId(c.startedAt)}
                        {c.durationSec !== null
                          ? ` · Durasi ${formatDurationMs(c.durationSec)}`
                          : ""}
                      </span>
                    </div>

                    <span
                      className={cn(
                        "rounded px-2 py-0.5 font-mono text-[11px] font-semibold",
                        c.outcome === "COMPLETED" || c.outcome === "ACTIVE"
                          ? "bg-status-ok-bg text-status-ok"
                          : c.outcome === "ABORTED_WATER_LOW" ||
                              c.outcome === "EMERGENCY_STOPPED"
                            ? "bg-status-danger-bg text-status-danger"
                            : "bg-muted text-muted-foreground"
                      )}
                    >
                      {cycleOutcomeLabelId(c.outcome)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="lg:col-span-5">
          <ControlPanel
            device={device}
            mqttConnected={mqttConnected}
            configSyncPending={configSyncPending}
            onSendCommand={sendCommand}
          />
        </div>
      </div>
    </div>
  );
}
