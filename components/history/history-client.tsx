"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Trash2 } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useDevice } from "@/components/providers/device-provider";
import {
  cycleOutcomeLabelId,
  formatDateTimeId,
  formatDurationMs,
  formatTimeId,
  modeLabelId,
  triggerSourceLabelId,
} from "@/lib/sprayer/format";
import type {
  SprayCycleDTO,
  SprayerMode,
  TelemetryPointDTO,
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

type RangeOption = "1h" | "6h" | "24h" | "7d";

const RANGE_OPTIONS: Array<{ value: RangeOption; label: string }> = [
  { value: "1h", label: "1J" },
  { value: "6h", label: "6J" },
  { value: "24h", label: "24J" },
  { value: "7d", label: "7H" },
];

export function HistoryClient() {
  const { refreshHistory } = useDevice();
  const [tab, setTab] = useState<"cycles" | "telemetry">("cycles");
  const [range, setRange] = useState<RangeOption>("24h");
  const [cycles, setCycles] = useState<SprayCycleDTO[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryPointDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const loadData = useCallback(async (selectedRange: RangeOption) => {
    try {
      const [cRes, tRes] = await Promise.all([
        fetch("/api/history/cycles?limit=80", { cache: "no-store" }),
        fetch(`/api/history/telemetry?range=${selectedRange}&limit=150`, {
          cache: "no-store",
        }),
      ]);
      if (cRes.ok) {
        const d = (await cRes.json()) as { cycles: SprayCycleDTO[] };
        setCycles(d.cycles);
      }
      if (tRes.ok) {
        const d = (await tRes.json()) as { logs: TelemetryPointDTO[] };
        setTelemetry(d.logs);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(range);
  }, [loadData, range]);

  async function handleResetHistory() {
    setResetting(true);
    try {
      const res = await fetch("/api/history/reset", { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Gagal mengosongkan riwayat.");
        return;
      }
      toast.success(
        "Seluruh riwayat berhasil dikosongkan (akun pengguna tetap aman)."
      );
      setResetOpen(false);
      await Promise.all([loadData(range), refreshHistory()]);
    } catch {
      toast.error("Kesalahan jaringan saat mereset riwayat.");
    } finally {
      setResetting(false);
    }
  }

  const chartData = [...telemetry]
    .reverse()
    .filter((t) => t.tempValid && t.tempC !== null)
    .map((t) => ({
      time: formatTimeId(t.recordedAt).slice(0, 5),
      tempC: Number(t.tempC!.toFixed(1)),
      tempMinC:
        t.tempMinC !== null && t.tempMinC !== undefined
          ? Number(t.tempMinC.toFixed(1))
          : null,
      tempMaxC:
        t.tempMaxC !== null && t.tempMaxC !== undefined
          ? Number(t.tempMaxC.toFixed(1))
          : null,
    }));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Riwayat Penyemprotan &amp; Suhu
          </h1>
          <p className="text-sm text-muted-foreground">
            Data historis dari Supabase PostgreSQL (rata-rata suhu tiap 2 menit)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadData(range)}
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
            <span>Reset Riwayat</span>
          </Button>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "cycles" | "telemetry")}
      >
        <TabsList>
          <TabsTrigger value="cycles">
            Riwayat Semprot ({cycles.length})
          </TabsTrigger>
          <TabsTrigger value="telemetry">
            Riwayat Suhu &amp; Telemetri ({telemetry.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="cycles" className="mt-4">
          <section className="rounded-lg border border-border bg-card p-4">
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabel riwayat penyemprotan"
              className="data-table-wrap rounded-md border border-border"
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mulai</TableHead>
                    <TableHead>Pemicu</TableHead>
                    <TableHead>Durasi</TableHead>
                    <TableHead>Suhu Awal / Akhir</TableHead>
                    <TableHead>Hasil</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-6 text-center text-xs text-muted-foreground"
                      >
                        Memuat riwayat penyemprotan...
                      </TableCell>
                    </TableRow>
                  ) : cycles.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-6 text-center text-xs text-muted-foreground"
                      >
                        Belum ada siklus penyemprotan tercatat.
                      </TableCell>
                    </TableRow>
                  ) : (
                    cycles.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {formatDateTimeId(c.startedAt)}
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-medium">
                            {triggerSourceLabelId(c.triggerSource)}
                          </span>
                          {c.triggeredByName && (
                            <span className="ml-1 text-muted-foreground">
                              ({c.triggeredByName})
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {c.durationSec !== null
                            ? formatDurationMs(c.durationSec)
                            : "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {c.startTempC !== null
                            ? `${c.startTempC.toFixed(1)}°C`
                            : "—"}
                          {" / "}
                          {c.endTempC !== null
                            ? `${c.endTempC.toFixed(1)}°C`
                            : "—"}
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "rounded px-2 py-0.5 font-mono text-[11px] font-semibold",
                              c.outcome === "COMPLETED" ||
                                c.outcome === "ACTIVE"
                                ? "bg-status-ok-bg text-status-ok"
                                : c.outcome === "ABORTED_WATER_LOW" ||
                                    c.outcome === "EMERGENCY_STOPPED"
                                  ? "bg-status-danger-bg text-status-danger"
                                  : "bg-muted text-muted-foreground"
                            )}
                          >
                            {cycleOutcomeLabelId(c.outcome)}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </section>
        </TabsContent>

        <TabsContent value="telemetry" className="mt-4 flex flex-col gap-4">
          {/* Temperature Trend Chart */}
          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                Grafik Suhu Rata-rata (DS18B20)
              </h2>
              <div className="flex items-center gap-1">
                {RANGE_OPTIONS.map((opt) => (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={range === opt.value ? "default" : "outline"}
                    onClick={() => setRange(opt.value)}
                    className="h-7 px-2.5 font-mono text-xs"
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>

            {chartData.length === 0 ? (
              <div className="flex h-48 items-center justify-center rounded-md border border-border bg-background/60 px-4 text-center text-xs text-muted-foreground">
                Belum ada pembacaan suhu pada rentang waktu ini.
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="time"
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={false}
                      domain={["auto", "auto"]}
                      unit="°"
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--popover)",
                        borderColor: "var(--border)",
                        borderRadius: "6px",
                        fontSize: "12px",
                        color: "var(--popover-foreground)",
                      }}
                      formatter={(value) => [`${value} °C`, "Rata-rata"]}
                    />
                    <Line
                      type="monotone"
                      dataKey="tempC"
                      stroke="var(--primary)"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Telemetry Readings Table */}
          <section className="rounded-lg border border-border bg-card p-4">
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabel log telemetri"
              className="data-table-wrap rounded-md border border-border"
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Suhu (Min–Max)</TableHead>
                    <TableHead>Tangki Air</TableHead>
                    <TableHead>Pompa</TableHead>
                    <TableHead>Mode</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-6 text-center text-xs text-muted-foreground"
                      >
                        Memuat data telemetri...
                      </TableCell>
                    </TableRow>
                  ) : telemetry.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-6 text-center text-xs text-muted-foreground"
                      >
                        Belum ada data telemetri pada rentang waktu ini.
                      </TableCell>
                    </TableRow>
                  ) : (
                    telemetry.map((t, idx) => (
                      <TableRow key={t.id ?? idx}>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {formatDateTimeId(t.recordedAt)}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {t.tempValid && t.tempC !== null ? (
                            <>
                              <span>{t.tempC.toFixed(1)} °C</span>
                              {t.tempMinC !== null &&
                                t.tempMinC !== undefined &&
                                t.tempMaxC !== null &&
                                t.tempMaxC !== undefined && (
                                  <span className="ml-1.5 text-muted-foreground">
                                    ({t.tempMinC.toFixed(1)}–
                                    {t.tempMaxC.toFixed(1)}°)
                                  </span>
                                )}
                            </>
                          ) : (
                            "Error"
                          )}
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                              t.waterLow
                                ? "bg-status-danger-bg text-status-danger"
                                : "bg-status-ok-bg text-status-ok"
                            )}
                          >
                            {t.waterLow ? "HABIS" : "OK"}
                          </span>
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
          </section>
        </TabsContent>
      </Tabs>

      {/* Reset History Confirmation Dialog */}
      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Kosongkan Seluruh Riwayat?</DialogTitle>
            <DialogDescription>
              Semua catatan penyemprotan dan data suhu historis di Supabase akan
              dihapus. Akun pengguna dan sesi login tidak akan terpengaruh.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={resetting}
              onClick={() => void handleResetHistory()}
            >
              {resetting ? "Menghapus..." : "Ya, Kosongkan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
