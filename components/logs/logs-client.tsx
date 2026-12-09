"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useScada } from "@/components/providers/simulator-provider";
import {
  formatDateTimeId,
  formatDurationMs,
  modeLabelId,
} from "@/lib/scada/format";
import type { SprayerMode, SystemEventDTO, TelemetryPointDTO } from "@/lib/scada/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

interface SprayCycleRow {
  id: number;
  triggerSource: string;
  triggeredByName: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  startTempC: number | null;
  endTempC: number | null;
  outcome: string;
}

interface TelemetryRow extends TelemetryPointDTO {
  id: number;
  uptimeSec: number;
}

export function LogsClient() {
  const { refreshLive } = useScada();
  const [tab, setTab] = useState<"cycles" | "telemetry" | "events">("cycles");
  const [cycles, setCycles] = useState<SprayCycleRow[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryRow[]>([]);
  const [events, setEvents] = useState<SystemEventDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [cRes, tRes, eRes] = await Promise.all([
        fetch("/api/logs/cycles?limit=60", { cache: "no-store" }),
        fetch("/api/logs/telemetry?range=7d&limit=100", { cache: "no-store" }),
        fetch("/api/logs/events?limit=100", { cache: "no-store" }),
      ]);
      if (cRes.ok) {
        const d = (await cRes.json()) as { cycles: SprayCycleRow[] };
        setCycles(d.cycles);
      }
      if (tRes.ok) {
        const d = (await tRes.json()) as { logs: TelemetryRow[] };
        setTelemetry(d.logs);
      }
      if (eRes.ok) {
        const d = (await eRes.json()) as { events: SystemEventDTO[] };
        setEvents(d.events);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [cRes, tRes, eRes] = await Promise.all([
          fetch("/api/logs/cycles?limit=60", { cache: "no-store" }),
          fetch("/api/logs/telemetry?range=7d&limit=100", { cache: "no-store" }),
          fetch("/api/logs/events?limit=100", { cache: "no-store" }),
        ]);
        if (!active) return;
        if (cRes.ok) {
          const d = (await cRes.json()) as { cycles: SprayCycleRow[] };
          setCycles(d.cycles);
        }
        if (tRes.ok) {
          const d = (await tRes.json()) as { logs: TelemetryRow[] };
          setTelemetry(d.logs);
        }
        if (eRes.ok) {
          const d = (await eRes.json()) as { events: SystemEventDTO[] };
          setEvents(d.events);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function handleResetDatabase() {
    setResetting(true);
    try {
      const res = await fetch("/api/logs/reset", { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Gagal mengosongkan riwayat database.");
        return;
      }
      toast.success(
        "Seluruh riwayat database berhasil dikosongkan (akun pengguna tetap aman)."
      );
      setResetOpen(false);
      await Promise.all([loadAll(), refreshLive()]);
    } catch {
      toast.error("Kesalahan jaringan saat mereset database.");
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Riwayat & Database Historian
          </h1>
          <p className="text-sm text-muted-foreground">
            Rekaman permanen siklus penyemprotan, telemetri, dan audit sistem
            dari Supabase PostgreSQL
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadAll()}
            className="gap-1.5"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Segarkan</span>
          </Button>
          <Button asChild size="sm" variant="outline" className="gap-1.5">
            <a href={`/api/export/csv?type=${tab}`} download>
              <Download className="size-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </a>
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => setResetOpen(true)}
            className="gap-1.5"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span>Reset Database</span>
          </Button>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "cycles" | "telemetry" | "events")}
      >
        <TabsList>
          <TabsTrigger value="cycles">Siklus Penyemprotan</TabsTrigger>
          <TabsTrigger value="telemetry">Log Telemetri</TabsTrigger>
          <TabsTrigger value="events">Audit Kejadian</TabsTrigger>
        </TabsList>

        <TabsContent value="cycles" className="mt-4">
          <div
            tabIndex={0}
            role="region"
            aria-label="Tabel siklus penyemprotan"
            className="scada-table-wrap rounded-lg border border-border bg-card"
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mulai</TableHead>
                  <TableHead>Sumber</TableHead>
                  <TableHead>Operator</TableHead>
                  <TableHead>Durasi</TableHead>
                  <TableHead>Suhu</TableHead>
                  <TableHead>Hasil</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                      Memuat siklus penyemprotan...
                    </TableCell>
                  </TableRow>
                ) : cycles.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                      Belum ada riwayat siklus penyemprotan.
                    </TableCell>
                  </TableRow>
                ) : (
                  cycles.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                        {formatDateTimeId(c.startedAt)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{c.triggerSource}</TableCell>
                      <TableCell className="text-xs">{c.triggeredByName ?? "Otomatis / LCD"}</TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        {c.durationSec !== null ? formatDurationMs(c.durationSec) : "Berjalan"}
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        {c.startTempC !== null ? `${c.startTempC.toFixed(1)}°C` : "—"}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                            c.outcome === "COMPLETED"
                              ? "bg-alarm-normal-bg text-alarm-normal"
                              : c.outcome === "ABORTED_WATER_LOW" ||
                                  c.outcome === "EMERGENCY_STOPPED"
                                ? "bg-alarm-hihi-bg text-alarm-hihi"
                                : "bg-muted text-muted-foreground"
                          )}
                        >
                          {c.outcome}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="telemetry" className="mt-4">
          <div
            tabIndex={0}
            role="region"
            aria-label="Tabel log telemetri"
            className="scada-table-wrap rounded-lg border border-border bg-card"
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Suhu</TableHead>
                  <TableHead>Zona</TableHead>
                  <TableHead>Tangki</TableHead>
                  <TableHead>Pompa</TableHead>
                  <TableHead>Mode</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                      Memuat log telemetri...
                    </TableCell>
                  </TableRow>
                ) : telemetry.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                      Belum ada rekaman telemetri perangkat keras.
                    </TableCell>
                  </TableRow>
                ) : (
                  telemetry.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                        {formatDateTimeId(t.recordedAt)}
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        {t.tempValid && t.tempC !== null ? `${t.tempC.toFixed(1)} °C` : "T:ERR"}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{t.tempZone}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {t.waterLow ? "AIR HABIS" : "OK"}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {t.pumpOn ? "ON" : "OFF"}
                      </TableCell>
                      <TableCell className="text-xs">
                        {modeLabelId(t.mode as SprayerMode)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="events" className="mt-4">
          <div
            tabIndex={0}
            role="region"
            aria-label="Tabel audit kejadian"
            className="scada-table-wrap rounded-lg border border-border bg-card"
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Kategori</TableHead>
                  <TableHead>Tingkat</TableHead>
                  <TableHead>Operator</TableHead>
                  <TableHead>Pesan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">
                      Memuat audit kejadian...
                    </TableCell>
                  </TableRow>
                ) : events.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">
                      Belum ada catatan audit kejadian.
                    </TableCell>
                  </TableRow>
                ) : (
                  events.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                        {formatDateTimeId(e.createdAt)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{e.category}</TableCell>
                      <TableCell className="font-mono text-xs">{e.severity}</TableCell>
                      <TableCell className="text-xs">{e.actorName ?? "Sistem"}</TableCell>
                      <TableCell className="text-xs">{e.message}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Kosongkan Seluruh Riwayat Database?</DialogTitle>
            <DialogDescription>
              Tindakan ini akan menghapus permanen seluruh data log telemetri,
              siklus penyemprotan, riwayat alarm, antrean perintah, audit
              kejadian, serta mereset status perangkat dan ambang batas alarm ke
              pengaturan awal. Seluruh akun pengguna dan sesi login tidak akan
              terhapus.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={resetting}
              onClick={() => setResetOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={resetting}
              onClick={handleResetDatabase}
            >
              {resetting ? "Mengosongkan..." : "Ya, Kosongkan Riwayat"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
