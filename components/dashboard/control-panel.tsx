"use client";

import { useState } from "react";
import {
  AlertOctagon,
  Clock,
  Loader2,
  Play,
  Save,
  Square,
} from "lucide-react";
import type { DeviceCommandInput } from "@/components/providers/device-provider";
import type {
  DeviceSnapshotDTO,
  ScheduleSlotDTO,
  SprayerMode,
} from "@/lib/sprayer/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

interface ControlPanelProps {
  device: DeviceSnapshotDTO;
  mqttConnected: boolean;
  configSyncPending: boolean;
  onSendCommand: (cmd: DeviceCommandInput) => Promise<boolean>;
}

function splitHms(totalSec: number) {
  const s = Math.max(1, Math.floor(totalSec));
  return {
    h: Math.floor(s / 3600),
    m: Math.floor((s % 3600) / 60),
    s: s % 60,
  };
}

function splitMs(totalSec: number) {
  const s = Math.max(1, Math.floor(totalSec));
  return {
    m: Math.floor(s / 60),
    s: s % 60,
  };
}

interface ConfigDraft {
  mode: SprayerMode;
  delayH: number;
  delayM: number;
  delayS: number;
  activeM: number;
  activeS: number;
  scheduleCount: number;
  slots: ScheduleSlotDTO[];
}

function buildDraftFromDevice(device: DeviceSnapshotDTO): ConfigDraft {
  const d = splitHms(device.intervalDelaySec);
  const a = splitMs(device.intervalActiveSec);
  return {
    mode: device.mode,
    delayH: d.h,
    delayM: d.m,
    delayS: d.s,
    activeM: a.m,
    activeS: a.s,
    scheduleCount: device.scheduleCount,
    slots: device.scheduleSlots,
  };
}

export function ControlPanel({
  device,
  mqttConnected,
  configSyncPending,
  onSendCommand,
}: ControlPanelProps) {
  const [draft, setDraft] = useState<ConfigDraft | null>(null);
  const form = draft ?? buildDraftFromDevice(device);
  const dirty = draft !== null;

  const updateForm = (updater: (prev: ConfigDraft) => ConfigDraft) => {
    setDraft((prev) => updater(prev ?? buildDraftFromDevice(device)));
  };

  const [busy, setBusy] = useState(false);
  const [confirmManualOpen, setConfirmManualOpen] = useState(false);
  const [confirmEstopOpen, setConfirmEstopOpen] = useState(false);

  const manualDisabledReason = !mqttConnected
    ? "Broker MQTT belum terhubung"
    : !device.isOnline
      ? "ESP32 sedang offline"
      : device.waterLow
        ? "Tangki air kosong"
        : null;

  async function handleSaveConfig() {
    const intervalDelaySec = Math.max(
      1,
      Math.min(3_599_999, form.delayH * 3600 + form.delayM * 60 + form.delayS)
    );
    const intervalActiveSec = Math.max(
      1,
      Math.min(3659, form.activeM * 60 + form.activeS)
    );

    const normalizedSlots: ScheduleSlotDTO[] = [0, 1, 2, 3].map((i) => {
      const s = form.slots[i] ?? { hour: 7, minute: 0, activeSec: 300 };
      return {
        hour: Math.max(0, Math.min(23, Math.floor(s.hour))),
        minute: Math.max(0, Math.min(59, Math.floor(s.minute))),
        activeSec: Math.max(1, Math.min(3659, Math.floor(s.activeSec))),
      };
    });

    setBusy(true);
    const ok = await onSendCommand({
      type: "UPDATE_CONFIG",
      payload: {
        mode: form.mode,
        intervalDelaySec,
        intervalActiveSec,
        scheduleCount: Math.max(1, Math.min(4, form.scheduleCount)),
        slots: normalizedSlots,
      },
    });
    setBusy(false);
    if (ok) setDraft(null);
  }

  async function handleConfirmManual() {
    setBusy(true);
    await onSendCommand(
      device.manualActive ? { type: "STOP_MANUAL" } : { type: "START_MANUAL" }
    );
    setBusy(false);
    setConfirmManualOpen(false);
  }

  async function handleConfirmEstop() {
    setBusy(true);
    await onSendCommand({ type: "EMERGENCY_STOP" });
    setBusy(false);
    setConfirmEstopOpen(false);
  }

  return (
    <section
      aria-label="Kendali perangkat"
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Kendali Perangkat
          </h2>
          <p className="text-xs text-muted-foreground">
            Kendali real-time langsung via MQTT EMQX
          </p>
        </div>

        {configSyncPending && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            <span>Menunggu ESP32...</span>
          </span>
        )}
      </div>

      {/* Manual Pump & Emergency Stop */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Button
          type="button"
          variant={device.manualActive ? "secondary" : "default"}
          disabled={
            busy ||
            !mqttConnected ||
            !device.isOnline ||
            (!device.manualActive && manualDisabledReason !== null)
          }
          onClick={() => setConfirmManualOpen(true)}
          className="h-11 justify-center gap-2"
        >
          {device.manualActive ? (
            <>
              <Square className="size-4" aria-hidden="true" />
              <span>Matikan Pompa</span>
            </>
          ) : (
            <>
              <Play className="size-4" aria-hidden="true" />
              <span>Pompa Manual</span>
            </>
          )}
        </Button>

        <Button
          type="button"
          variant="destructive"
          disabled={busy || !mqttConnected || !device.isOnline || !device.pumpOn}
          onClick={() => setConfirmEstopOpen(true)}
          className="h-11 justify-center gap-2"
        >
          <AlertOctagon className="size-4" aria-hidden="true" />
          <span>Hentikan Darurat</span>
        </Button>
      </div>

      {manualDisabledReason && !device.manualActive && (
        <p className="text-xs text-status-warn">
          Pompa manual nonaktif: {manualDisabledReason}.
        </p>
      )}

      <Separator />

      {/* Operating Mode Selector */}
      <div className="flex flex-col gap-2">
        <Label>Mode Operasi</Label>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { value: "OFF", label: "Mati" },
              { value: "INTERVAL", label: "Jeda Waktu" },
              { value: "SCHEDULE", label: "Jadwal" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => updateForm((p) => ({ ...p, mode: opt.value }))}
              className={cn(
                "h-9 rounded-md border px-2 text-xs font-medium transition-colors",
                form.mode === opt.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-muted"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mode-Specific Parameter Editors */}
      {form.mode === "INTERVAL" && (
        <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">
              Jeda Antar Semprot (Jam : Menit : Detik)
            </Label>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Input
                  type="number"
                  min={0}
                  max={999}
                  value={form.delayH}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      delayH: Math.max(
                        0,
                        Math.min(999, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  aria-label="Jam jeda"
                  className="font-mono tabular-nums"
                />
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  Jam (0–999)
                </span>
              </div>
              <div>
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={form.delayM}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      delayM: Math.max(
                        0,
                        Math.min(59, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  aria-label="Menit jeda"
                  className="font-mono tabular-nums"
                />
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  Menit
                </span>
              </div>
              <div>
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={form.delayS}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      delayS: Math.max(
                        0,
                        Math.min(59, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  aria-label="Detik jeda"
                  className="font-mono tabular-nums"
                />
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  Detik
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">
              Durasi Semprot Aktif (Menit : Detik)
            </Label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Input
                  type="number"
                  min={0}
                  max={60}
                  value={form.activeM}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      activeM: Math.max(
                        0,
                        Math.min(60, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  aria-label="Menit aktif"
                  className="font-mono tabular-nums"
                />
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  Menit (0–60)
                </span>
              </div>
              <div>
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={form.activeS}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      activeS: Math.max(
                        0,
                        Math.min(59, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  aria-label="Detik aktif"
                  className="font-mono tabular-nums"
                />
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  Detik
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {form.mode === "SCHEDULE" && (
        <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="slot-count" className="text-xs">
              Jumlah Slot Harian
            </Label>
            <Select
              value={String(form.scheduleCount)}
              onValueChange={(val) =>
                updateForm((p) => ({ ...p, scheduleCount: Number(val) }))
              }
            >
              <SelectTrigger
                id="slot-count"
                className="h-8 w-28 font-mono text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {[1, 2, 3, 4].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} Slot
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2">
            {Array.from({ length: form.scheduleCount }).map((_, idx) => {
              const slot = form.slots[idx] ?? {
                hour: 7,
                minute: 0,
                activeSec: 300,
              };
              const timeStr = `${String(slot.hour).padStart(2, "0")}:${String(slot.minute).padStart(2, "0")}`;
              const durMin = Math.floor(slot.activeSec / 60);
              const durSec = slot.activeSec % 60;

              return (
                <div
                  key={idx}
                  className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 rounded border border-border/80 bg-card px-2.5 py-2"
                >
                  <span className="flex items-center gap-1 font-mono text-xs font-medium text-muted-foreground">
                    <Clock className="size-3" aria-hidden="true" />J{idx + 1}
                  </span>
                  <Input
                    type="time"
                    value={timeStr}
                    onChange={(e) => {
                      const [hh, mm] = e.target.value.split(":").map(Number);
                      updateForm((p) => {
                        const copy = [...p.slots];
                        copy[idx] = {
                          ...slot,
                          hour: Number.isFinite(hh) ? hh : 0,
                          minute: Number.isFinite(mm) ? mm : 0,
                        };
                        return { ...p, slots: copy };
                      });
                    }}
                    aria-label={`Jam mulai jadwal ${idx + 1}`}
                    className="h-8 font-mono text-xs"
                  />
                  <div className="flex items-center gap-1">
                    <Input
                      type="number"
                      min={0}
                      max={60}
                      value={durMin}
                      onChange={(e) => {
                        const m = Math.max(
                          0,
                          Math.min(60, Number(e.target.value) || 0)
                        );
                        updateForm((p) => {
                          const copy = [...p.slots];
                          copy[idx] = {
                            ...slot,
                            activeSec: Math.max(1, m * 60 + durSec),
                          };
                          return { ...p, slots: copy };
                        });
                      }}
                      aria-label={`Menit durasi jadwal ${idx + 1}`}
                      className="h-8 font-mono text-xs tabular-nums"
                    />
                    <span className="text-[11px] text-muted-foreground">m</span>
                    <Input
                      type="number"
                      min={0}
                      max={59}
                      value={durSec}
                      onChange={(e) => {
                        const s = Math.max(
                          0,
                          Math.min(59, Number(e.target.value) || 0)
                        );
                        updateForm((p) => {
                          const copy = [...p.slots];
                          copy[idx] = {
                            ...slot,
                            activeSec: Math.max(1, durMin * 60 + s),
                          };
                          return { ...p, slots: copy };
                        });
                      }}
                      aria-label={`Detik durasi jadwal ${idx + 1}`}
                      className="h-8 font-mono text-xs tabular-nums"
                    />
                    <span className="text-[11px] text-muted-foreground">d</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Button
        type="button"
        onClick={handleSaveConfig}
        disabled={busy || !dirty || !mqttConnected}
        className="w-full gap-2"
      >
        <Save className="size-4" aria-hidden="true" />
        <span>
          {!mqttConnected
            ? "Broker MQTT Belum Terhubung"
            : dirty
              ? device.isOnline
                ? "Simpan & Kirim ke ESP32"
                : "Simpan (Antre Saat ESP32 Online)"
              : configSyncPending
                ? "Menunggu ESP32 Menerapkan..."
                : "Pengaturan Tersinkron"}
        </span>
      </Button>

      {/* Manual Pump Confirmation Dialog */}
      <Dialog open={confirmManualOpen} onOpenChange={setConfirmManualOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {device.manualActive
                ? "Matikan Pompa Manual?"
                : "Nyalakan Pompa Manual?"}
            </DialogTitle>
            <DialogDescription>
              {device.manualActive
                ? "Pompa penyemprot akan segera dimatikan dan perangkat kembali siaga."
                : "Pastikan area penyemprotan aman. Batas otomatis pompa manual adalah 60 menit dan proteksi tangki kosong tetap aktif."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmManualOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleConfirmManual}
              disabled={busy}
            >
              {device.manualActive ? "Ya, Matikan" : "Ya, Nyalakan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Emergency Stop Confirmation Dialog */}
      <Dialog open={confirmEstopOpen} onOpenChange={setConfirmEstopOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Konfirmasi Hentikan Darurat</DialogTitle>
            <DialogDescription>
              Tindakan ini akan mematikan pompa segera dan mengubah mode operasi
              ke MATI agar jadwal otomatis tidak menyala ulang.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmEstopOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmEstop}
              disabled={busy}
            >
              Aktifkan Hentikan Darurat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
