"use client";

import Link from "next/link";
import { Activity, Cpu, Radio, Terminal, Wifi } from "lucide-react";
import { useScada } from "@/components/providers/simulator-provider";
import { formatDateTimeId, formatTimeId, formatUptime } from "@/lib/scada/format";
import type { SimulatorWaveform } from "@/lib/scada/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function DiagnosticsClient() {
  const {
    hardwareOnline,
    isSimulating,
    simRequested,
    simState,
    effectiveDevice,
    effectiveEvents,
    setSimEnabled,
    patchSimInputs,
  } = useScada();

  const qualityLabel = isSimulating
    ? "SIMULATED"
    : hardwareOnline
      ? "GOOD"
      : "STALE";

  const tags = effectiveDevice
    ? [
        {
          id: "SPRAYER_TEMP_C",
          pin: "GPIO 4 (1-Wire DS18B20)",
          type: "Float",
          value:
            effectiveDevice.tempValid && effectiveDevice.tempC !== null
              ? effectiveDevice.tempC.toFixed(1)
              : "ERR",
          unit: "°C",
          quality: effectiveDevice.tempValid ? qualityLabel : "BAD",
        },
        {
          id: "TANK_FLOAT_LOW",
          pin: "GPIO 16 (INPUT_PULLUP)",
          type: "Boolean",
          value: effectiveDevice.waterLow ? "TRUE (AIR HABIS)" : "FALSE (OK)",
          unit: "—",
          quality: qualityLabel,
        },
        {
          id: "PUMP_RELAY_OUT",
          pin: "GPIO 27 (Active-HIGH)",
          type: "Boolean",
          value: effectiveDevice.pumpOn ? "ON" : "OFF",
          unit: "—",
          quality: qualityLabel,
        },
        {
          id: "OP_MODE",
          pin: "NVS Flash",
          type: "Enum",
          value: effectiveDevice.mode,
          unit: "—",
          quality: qualityLabel,
        },
        {
          id: "SPRAY_REMAINING_S",
          pin: "esp_timer (64-bit)",
          type: "UInt32",
          value: String(effectiveDevice.remainingSec),
          unit: "detik",
          quality: qualityLabel,
        },
        {
          id: "NTP_TIME_SYNC",
          pin: "NetworkTask (Core 0)",
          type: "Boolean",
          value: effectiveDevice.timeSynced ? "SYNCED" : "UNSYNCED",
          unit: effectiveDevice.tzLabel,
          quality: qualityLabel,
        },
        {
          id: "DEVICE_UPTIME_S",
          pin: "esp_timer",
          type: "UInt64",
          value: `${effectiveDevice.uptimeSec} (${formatUptime(effectiveDevice.uptimeSec)})`,
          unit: "detik",
          quality: qualityLabel,
        },
      ]
    : [];

  const syncTrace = effectiveEvents.filter(
    (e) => e.category === "SYNC" || e.category === "CMD" || e.category === "ALARM"
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Diagnostik Tag & Simulasi Lokal
        </h1>
        <p className="text-sm text-muted-foreground">
          Inspeksi register tag SCADA, konsol jejak sinkronisasi ESP32, dan
          simulator offline untuk pengujian tanpa perangkat keras
        </p>
      </div>

      {/* Offline Browser-Only Simulator Deck */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Radio className="mt-0.5 size-4 text-primary" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Mode Simulasi Lokal (In-Memory)
              </h2>
              <p className="text-xs text-muted-foreground">
                Prioritas perangkat keras: simulasi otomatis dijeda jika ESP32
                asli terhubung. Data simulasi tidak pernah ditulis ke Supabase.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Label htmlFor="sim-toggle" className="text-xs font-medium">
              {isSimulating ? "Simulasi Aktif" : "Nonaktif"}
            </Label>
            <Switch
              id="sim-toggle"
              checked={simRequested}
              disabled={hardwareOnline}
              onCheckedChange={setSimEnabled}
            />
          </div>
        </div>

        {hardwareOnline && (
          <p className="mt-3 rounded-md border border-primary/30 bg-alarm-normal-bg px-3 py-2 text-xs text-alarm-normal">
            ESP32 fisik sedang online — Mode Simulasi Lokal terkunci agar tidak
            mengganggu pembacaan sensor nyata.
          </p>
        )}

        {isSimulating && (
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-4 md:grid-cols-2">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs">Pola Gelombang Suhu</Label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { key: "MANUAL", label: "Manual" },
                      { key: "SINE", label: "Sinus" },
                      { key: "RAMP", label: "Ramp" },
                      { key: "STEP", label: "Step" },
                    ] as Array<{ key: SimulatorWaveform; label: string }>
                  ).map((w) => (
                    <Button
                      key={w.key}
                      type="button"
                      size="sm"
                      variant={simState.waveform === w.key ? "default" : "outline"}
                      onClick={() => patchSimInputs({ waveform: w.key })}
                      className="h-8 text-xs"
                    >
                      {w.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="sim-temp-slider">Nilai Suhu Manual</Label>
                  <span className="font-mono font-semibold tabular-nums">
                    {simState.manualTempC.toFixed(1)} °C
                  </span>
                </div>
                <Slider
                  id="sim-temp-slider"
                  min={5}
                  max={50}
                  step={0.5}
                  disabled={simState.waveform !== "MANUAL"}
                  value={[simState.manualTempC]}
                  onValueChange={([val]) =>
                    patchSimInputs({ manualTempC: val ?? 28.5 })
                  }
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-background/60 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Injeksi Gangguan: AIR HABIS (GPIO 16 LOW)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Menguji interlock dry-run dan alarm kritis
                  </p>
                </div>
                <Switch
                  checked={simState.waterLow}
                  onCheckedChange={(checked) =>
                    patchSimInputs({ waterLow: checked })
                  }
                  aria-label="Simulasi air habis"
                />
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Injeksi Gangguan: Sensor Suhu Putus (T:ERR)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Menguji alarm SENSOR_FAULT pada DS18B20
                  </p>
                </div>
                <Switch
                  checked={!simState.tempValid}
                  onCheckedChange={(checked) =>
                    patchSimInputs({ tempValid: !checked })
                  }
                  aria-label="Simulasi sensor error"
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button asChild size="sm" variant="outline" className="text-xs">
                  <Link href="/">Lihat di Monitor HMI</Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="text-xs">
                  <Link href="/alarms">Lihat di Alarm & Tren</Link>
                </Button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SCADA Tag Registry Table */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Activity className="size-4 text-primary" aria-hidden="true" />
            <span>Registri Tag SCADA</span>
          </h2>
          {effectiveDevice && (
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Wifi className="size-3.5" aria-hidden="true" />
                {effectiveDevice.ipAddress ?? "—"}
              </span>
              <span className="inline-flex items-center gap-1">
                <Cpu className="size-3.5" aria-hidden="true" />
                FW {effectiveDevice.firmwareVersion ?? "—"}
              </span>
              <span>Sinkron: {formatDateTimeId(effectiveDevice.lastSeenAt)}</span>
            </div>
          )}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel registri tag SCADA"
          className="scada-table-wrap rounded-md border border-border"
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tag ID</TableHead>
                <TableHead>Sumber / Pin</TableHead>
                <TableHead>Tipe</TableHead>
                <TableHead>Nilai Saat Ini</TableHead>
                <TableHead>Satuan</TableHead>
                <TableHead>Kualitas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tags.map((tag) => (
                <TableRow key={tag.id}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {tag.id}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {tag.pin}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{tag.type}</TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">
                    {tag.value}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {tag.unit}
                  </TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                        tag.quality === "GOOD"
                          ? "bg-alarm-normal-bg text-alarm-normal"
                          : tag.quality === "SIMULATED"
                            ? "bg-alarm-hi-bg text-alarm-hi"
                            : "bg-alarm-hihi-bg text-alarm-hihi"
                      )}
                    >
                      {tag.quality}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      {/* ESP32 HTTPS Sync Packet Trace Console */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-foreground">
          <Terminal className="size-4 text-primary" aria-hidden="true" />
          <span>Konsol Jejak Sinkronisasi & Perintah</span>
        </h2>

        <div className="max-h-72 overflow-y-auto rounded-md border border-border bg-background p-3 font-mono text-xs">
          {syncTrace.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground">
              Menunggu paket sinkronisasi pertama dari ESP32 (`POST /api/device/sync`)...
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {syncTrace.map((ev) => (
                <li key={ev.id} className="flex items-start gap-2">
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    [{formatTimeId(ev.createdAt)}]
                  </span>
                  <span
                    className={cn(
                      "shrink-0 font-semibold",
                      ev.severity === "ERROR"
                        ? "text-alarm-hihi"
                        : ev.severity === "WARN"
                          ? "text-alarm-hi"
                          : ev.severity === "OK"
                            ? "text-alarm-normal"
                            : "text-primary"
                    )}
                  >
                    [{ev.category}]
                  </span>
                  <span className="text-foreground/90">{ev.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
