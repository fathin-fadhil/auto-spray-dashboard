"use client";

import { useEffect, useState } from "react";
import {
  AlertOctagon,
  Clock,
  Loader2,
  Play,
  Save,
  Square,
} from "lucide-react";
import type {
  DeviceSnapshotDTO,
  PendingCommandDTO,
  ScheduleSlotDTO,
  SprayerMode,
} from "@/lib/scada/types";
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

interface RemoteControlPanelProps {
  device: DeviceSnapshotDTO;
  pendingCommands: PendingCommandDTO[];
  isSimulating: boolean;
  onSendCommand: (
    cmd:
      | { type: "START_MANUAL" }
      | { type: "STOP_MANUAL" }
      | { type: "EMERGENCY_STOP" }
      | { type: "SET_MODE"; payload: { mode: SprayerMode } }
      | {
          type: "UPDATE_CONFIG";
          payload: {
            mode: SprayerMode;
            intervalDelaySec: number;
            intervalActiveSec: number;
            scheduleCount: number;
            slots: ScheduleSlotDTO[];
          };
        }
  ) => Promise<boolean>;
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

export function RemoteControlPanel({
  device,
  pendingCommands,
  isSimulating,
  onSendCommand,
}: RemoteControlPanelProps) {
  const [selectedMode, setSelectedMode] = useState<SprayerMode>(device.mode);
  const [delayH, setDelayH] = useState(() => splitHms(device.intervalDelaySec).h);
  const [delayM, setDelayM] = useState(() => splitHms(device.intervalDelaySec).m);
  const [delayS, setDelayS] = useState(() => splitHms(device.intervalDelaySec).s);
  const [activeM, setActiveM] = useState(() => splitMs(device.intervalActiveSec).m);
  const [activeS, setActiveS] = useState(() => splitMs(device.intervalActiveSec).s);
  const [scheduleCount, setScheduleCount] = useState(device.scheduleCount);
  const [slots, setSlots] = useState<ScheduleSlotDTO[]>(device.scheduleSlots);
  const [dirty, setDirty] = useState(false);

  const [busy, setBusy] = useState(false);
  const [confirmManualOpen, setConfirmManualOpen] = useState(false);
  const [confirmEstopOpen, setConfirmEstopOpen] = useState(false);

  // Sync form from device snapshot unless user is actively editing
  useEffect(() => {
    if (dirty) return;
    setSelectedMode(device.mode);
    const d = splitHms(device.intervalDelaySec);
    setDelayH(d.h);
    setDelayM(d.m);
    setDelayS(d.s);
    const a = splitMs(device.intervalActiveSec);
    setActiveM(a.m);
    setActiveS(a.s);
    setScheduleCount(device.scheduleCount);
    setSlots(device.scheduleSlots);
  }, [device, dirty]);

  const manualDisabledReason = !device.isOnline && !isSimulating
    ? "ESP32 sedang offline"
    : device.waterLow
      ? "AIR HABIS (interlock dry-run aktif)"
      : null;

  async function handleSaveConfig() {
    const intervalDelaySec = Math.max(
      1,
      Math.min(3_599_999, delayH * 3600 + delayM * 60 + delayS)
    );
    const intervalActiveSec = Math.max(
      1,
      Math.min(3659, activeM * 60 + activeS)
    );

    const normalizedSlots: ScheduleSlotDTO[] = [0, 1, 2, 3].map((i) => {
      const s = slots[i] ?? { hour: 7, minute: 0, activeSec: 300 };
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
        mode: selectedMode,
        intervalDelaySec,
        intervalActiveSec,
        scheduleCount: Math.max(1, Math.min(4, scheduleCount)),
        slots: normalizedSlots,
      },
    });
    setBusy(false);
    if (ok) setDirty(false);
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
      aria-label="Kendali jarak jauh"
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Kendali Jarak Jauh
          </h2>
          <p className="text-xs text-muted-foreground">
            Sinkronisasi dua arah dengan NVS ESP32
          </p>
        </div>

        {pendingCommands.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            <span>{pendingCommands.length} menunggu</span>
          </span>
        )}
      </div>

      {/* Manual Pump & Emergency Stop Safety Actions */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Button
          type="button"
          variant={device.manualActive ? "secondary" : "default"}
          disabled={busy || (!device.manualActive && manualDisabledReason !== null)}
          onClick={() => setConfirmManualOpen(true)}
          className="h-11 justify-center gap-2"
        >
          {device.manualActive ? (
            <>
              <Square className="size-4" aria-hidden="true" />
              <span>Matikan Pompa Manual</span>
            </>
          ) : (
            <>
              <Play className="size-4" aria-hidden="true" />
              <span>Nyalakan Pompa Manual</span>
            </>
          )}
        </Button>

        <Button
          type="button"
          variant="destructive"
          disabled={busy || (!device.pumpOn && !isSimulating)}
          onClick={() => setConfirmEstopOpen(true)}
          className="h-11 justify-center gap-2"
        >
          <AlertOctagon className="size-4" aria-hidden="true" />
          <span>Hentikan Darurat</span>
        </Button>
      </div>

      {manualDisabledReason && !device.manualActive && (
        <p className="text-xs text-alarm-hi">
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
              onClick={() => {
                setSelectedMode(opt.value);
                setDirty(true);
              }}
              className={cn(
                "h-9 rounded-md border px-2 text-xs font-medium transition-colors",
                selectedMode === opt.value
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
      {selectedMode === "INTERVAL" && (
        <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Jeda Antar Semprot (Jam : Menit : Detik)</Label>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Input
                  type="number"
                  min={0}
                  max={999}
                  value={delayH}
                  onChange={(e) => {
                    setDelayH(Math.max(0, Math.min(999, Number(e.target.value) || 0)));
                    setDirty(true);
                  }}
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
                  value={delayM}
                  onChange={(e) => {
                    setDelayM(Math.max(0, Math.min(59, Number(e.target.value) || 0)));
                    setDirty(true);
                  }}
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
                  value={delayS}
                  onChange={(e) => {
                    setDelayS(Math.max(0, Math.min(59, Number(e.target.value) || 0)));
                    setDirty(true);
                  }}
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
            <Label className="text-xs">Durasi Semprot Aktif (Menit : Detik)</Label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Input
                  type="number"
                  min={0}
                  max={60}
                  value={activeM}
                  onChange={(e) => {
                    setActiveM(Math.max(0, Math.min(60, Number(e.target.value) || 0)));
                    setDirty(true);
                  }}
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
                  value={activeS}
                  onChange={(e) => {
                    setActiveS(Math.max(0, Math.min(59, Number(e.target.value) || 0)));
                    setDirty(true);
                  }}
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

      {selectedMode === "SCHEDULE" && (
        <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="slot-count" className="text-xs">
              Jumlah Slot Harian
            </Label>
            <Select
              value={String(scheduleCount)}
              onValueChange={(val) => {
                setScheduleCount(Number(val));
                setDirty(true);
              }}
            >
              <SelectTrigger id="slot-count" className="h-8 w-28 font-mono text-xs">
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
            {Array.from({ length: scheduleCount }).map((_, idx) => {
              const slot = slots[idx] ?? { hour: 7, minute: 0, activeSec: 300 };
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
                      setSlots((prev) => {
                        const copy = [...prev];
                        copy[idx] = {
                          ...slot,
                          hour: Number.isFinite(hh) ? hh : 0,
                          minute: Number.isFinite(mm) ? mm : 0,
                        };
                        return copy;
                      });
                      setDirty(true);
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
                        const m = Math.max(0, Math.min(60, Number(e.target.value) || 0));
                        setSlots((prev) => {
                          const copy = [...prev];
                          copy[idx] = {
                            ...slot,
                            activeSec: Math.max(1, m * 60 + durSec),
                          };
                          return copy;
                        });
                        setDirty(true);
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
                        const s = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                        setSlots((prev) => {
                          const copy = [...prev];
                          copy[idx] = {
                            ...slot,
                            activeSec: Math.max(1, durMin * 60 + s),
                          };
                          return copy;
                        });
                        setDirty(true);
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
        disabled={busy || !dirty}
        className="w-full gap-2"
      >
        <Save className="size-4" aria-hidden="true" />
        <span>{dirty ? "Simpan & Kirim ke ESP32" : "Konfigurasi Tersinkron"}</span>
      </Button>

      {/* Manual Pump Safety Confirmation Dialog */}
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
                ? "Pompa penyemprot akan segera dimatikan dan sistem kembali ke mode siaga."
                : "Pastikan area penyemprotan aman dan nozzle tidak mengarah ke manusia. Batas otomatis manual adalah 60 menit dan interlock AIR HABIS tetap aktif."}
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
              Tindakan ini akan memutus daya pompa segera dan mengubah mode
              operasi ke MATI (tersimpan di NVS ESP32) agar jadwal otomatis tidak
              menyala ulang.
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
