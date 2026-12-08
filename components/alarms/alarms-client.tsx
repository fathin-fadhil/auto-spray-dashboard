"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Download,
  RefreshCw,
  Save,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useScada } from "@/components/providers/simulator-provider";
import type { AlarmDTO, AlarmThresholds, TelemetryPointDTO } from "@/lib/scada/types";
import { formatDateTimeId, formatTimeId } from "@/lib/scada/format";
import { Button } from "@/components/ui/button";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

function statusLabel(status: AlarmDTO["status"]) {
  switch (status) {
    case "ACTIVATION":
      return "Aktif";
    case "ACKNOWLEDGED":
      return "Diakui (ACK)";
    case "NORMALIZED":
      return "Normal";
  }
}

export function AlarmsClient() {
  const {
    isSimulating,
    effectiveAlarmConfig,
    effectiveActiveAlarms,
    effectiveTrend,
    acknowledgeAlarm,
    acknowledgeAllAlarms,
    refreshLive,
  } = useScada();

  // Editable 5-zone thresholds (draft overrides live config while editing)
  const [cfgDraft, setCfgDraft] = useState<AlarmThresholds | null>(null);
  const cfg = cfgDraft ?? effectiveAlarmConfig;
  const setCfg = (updater: (prev: AlarmThresholds) => AlarmThresholds) =>
    setCfgDraft((prev) => updater(prev ?? effectiveAlarmConfig));
  const [savingCfg, setSavingCfg] = useState(false);

  // Trend chart range (DB-backed when not simulating)
  const [range, setRange] = useState<"1h" | "6h" | "24h" | "7d">("24h");
  const [dbTrend, setDbTrend] = useState<TelemetryPointDTO[]>([]);

  // Persistent DB Alarm History
  const [history, setHistory] = useState<AlarmDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [loadingHistory, setLoadingHistory] = useState(true);

  const fetchHistory = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        severity: severityFilter,
        limit: "80",
      });
      const res = await fetch(`/api/alarms?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { alarms: AlarmDTO[] };
        setHistory(data.alarms);
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [statusFilter, severityFilter]);

  const fetchTrend = useCallback(async () => {
    const res = await fetch(`/api/logs/telemetry?range=${range}&limit=120`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { logs: TelemetryPointDTO[] };
      setDbTrend([...data.logs].reverse());
    }
  }, [range]);

  useEffect(() => {
    let active = true;
    async function loadHistory() {
      try {
        const qs = new URLSearchParams({
          status: statusFilter,
          severity: severityFilter,
          limit: "80",
        });
        const res = await fetch(`/api/alarms?${qs.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && active) {
          const data = (await res.json()) as { alarms: AlarmDTO[] };
          setHistory(data.alarms);
        }
      } finally {
        if (active) setLoadingHistory(false);
      }
    }
    void loadHistory();
    return () => {
      active = false;
    };
  }, [statusFilter, severityFilter]);

  useEffect(() => {
    if (isSimulating) return;
    let active = true;
    async function loadTrend() {
      const res = await fetch(`/api/logs/telemetry?range=${range}&limit=120`, {
        cache: "no-store",
      });
      if (res.ok && active) {
        const data = (await res.json()) as { logs: TelemetryPointDTO[] };
        setDbTrend([...data.logs].reverse());
      }
    }
    void loadTrend();
    return () => {
      active = false;
    };
  }, [range, isSimulating]);

  async function handleSaveConfig() {
    setSavingCfg(true);
    try {
      const res = await fetch("/api/alarms/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Gagal menyimpan ambang batas.");
        return;
      }
      toast.success("Ambang batas alarm 5-zona tersimpan.");
      setCfgDraft(null);
      await refreshLive();
    } finally {
      setSavingCfg(false);
    }
  }

  const chartSource = isSimulating
    ? effectiveTrend
    : dbTrend.length > 0
      ? dbTrend
      : effectiveTrend;

  const chartData = chartSource
    .filter((p) => p.tempValid && p.tempC !== null)
    .map((p) => ({
      time: formatTimeId(p.recordedAt),
      tempC: Number(p.tempC?.toFixed(2)),
    }));

  const unackedCount = effectiveActiveAlarms.filter(
    (a) => a.status === "ACTIVATION"
  ).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Alarm & Tren Telemetri
          </h1>
          <p className="text-sm text-muted-foreground">
            Siklus hidup alarm (Aktif, ACK, Normal), ambang batas suhu 5-zona,
            dan grafik historis
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void fetchHistory();
              if (!isSimulating) void fetchTrend();
            }}
            className="gap-1.5"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Segarkan</span>
          </Button>
          <Button asChild size="sm" variant="outline" className="gap-1.5">
            <a href="/api/export/csv?type=alarms" download>
              <Download className="size-3.5" aria-hidden="true" />
              <span>Export CSV Alarm</span>
            </a>
          </Button>
        </div>
      </div>

      {/* Active Alarms + 5-Zone Configurator */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Active Alarms Queue */}
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Bell className="size-4 text-primary" aria-hidden="true" />
              <span>
                Antrean Alarm Aktif ({effectiveActiveAlarms.length})
                {isSimulating ? " — Simulasi" : ""}
              </span>
            </h2>
            {unackedCount > 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => void acknowledgeAllAlarms()}
                className="gap-1.5"
              >
                <Check className="size-3.5" aria-hidden="true" />
                <span>ACK Semua ({unackedCount})</span>
              </Button>
            )}
          </div>

          {effectiveActiveAlarms.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-md border border-primary/30 bg-alarm-normal-bg px-4 py-5 text-sm text-alarm-normal">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              <span>Semua parameter normal. Tidak ada alarm aktif saat ini.</span>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {effectiveActiveAlarms.map((alarm) => (
                <div
                  key={alarm.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-background/70 p-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                          alarm.severity === "CRITICAL"
                            ? "bg-alarm-hihi-bg text-alarm-hihi"
                            : "bg-alarm-hi-bg text-alarm-hi"
                        )}
                      >
                        <AlertTriangle className="size-3" aria-hidden="true" />
                        {alarm.alarmType}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        {alarm.tagName}
                      </span>
                      <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px]">
                        {statusLabel(alarm.status)}
                      </span>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {formatDateTimeId(alarm.activatedAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-foreground">
                      {alarm.message}
                    </p>
                    {alarm.acknowledgedAt && (
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        Diakui oleh {alarm.acknowledgedByName ?? "Operator"} pada{" "}
                        {formatTimeId(alarm.acknowledgedAt)}
                      </p>
                    )}
                  </div>

                  {alarm.status === "ACTIVATION" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void acknowledgeAlarm(alarm.id)}
                    >
                      ACK
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5-Zone Threshold Configurator */}
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5 lg:col-span-5">
          <h2 className="text-base font-semibold text-foreground">
            Ambang Batas Suhu 5-Zona
          </h2>
          <p className="mb-4 text-xs text-muted-foreground">
            Hanya untuk pemantauan & alarm (tidak memutus pompa secara otomatis)
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="cfg-lolo" className="text-xs">
                LoLo Kritis (°C)
              </Label>
              <Input
                id="cfg-lolo"
                type="number"
                step="0.5"
                value={cfg.loloThreshold}
                onChange={(e) =>
                  setCfg((p) => ({ ...p, loloThreshold: Number(e.target.value) }))
                }
                className="font-mono tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cfg-lo" className="text-xs">
                Lo Peringatan (°C)
              </Label>
              <Input
                id="cfg-lo"
                type="number"
                step="0.5"
                value={cfg.loThreshold}
                onChange={(e) =>
                  setCfg((p) => ({ ...p, loThreshold: Number(e.target.value) }))
                }
                className="font-mono tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cfg-hi" className="text-xs">
                Hi Peringatan (°C)
              </Label>
              <Input
                id="cfg-hi"
                type="number"
                step="0.5"
                value={cfg.hiThreshold}
                onChange={(e) =>
                  setCfg((p) => ({ ...p, hiThreshold: Number(e.target.value) }))
                }
                className="font-mono tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cfg-hihi" className="text-xs">
                HiHi Kritis (°C)
              </Label>
              <Input
                id="cfg-hihi"
                type="number"
                step="0.5"
                value={cfg.hihiThreshold}
                onChange={(e) =>
                  setCfg((p) => ({ ...p, hihiThreshold: Number(e.target.value) }))
                }
                className="font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-1">
            <Label htmlFor="cfg-hyst" className="text-xs">
              Histeresis Deadband (°C)
            </Label>
            <Input
              id="cfg-hyst"
              type="number"
              step="0.1"
              min={0}
              max={5}
              value={cfg.hysteresis}
              onChange={(e) =>
                setCfg((p) => ({ ...p, hysteresis: Number(e.target.value) }))
              }
              className="font-mono tabular-nums"
            />
          </div>

          <Button
            type="button"
            onClick={handleSaveConfig}
            disabled={savingCfg}
            className="mt-4 w-full gap-2"
          >
            <Save className="size-4" aria-hidden="true" />
            <span>{savingCfg ? "Menyimpan..." : "Simpan Ambang Batas"}</span>
          </Button>
        </section>
      </div>

      {/* Telemetry Trend Chart with Shaded Threshold Bands */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Grafik Tren Suhu {isSimulating ? "(Simulasi Lokal)" : "(Historian DB)"}
            </h2>
            <p className="text-xs text-muted-foreground">
              Menampilkan garis batas HiHi ({effectiveAlarmConfig.hihiThreshold}°C),
              Hi ({effectiveAlarmConfig.hiThreshold}°C), Lo (
              {effectiveAlarmConfig.loThreshold}°C), dan LoLo (
              {effectiveAlarmConfig.loloThreshold}°C)
            </p>
          </div>

          {!isSimulating && (
            <div className="flex items-center gap-1">
              {(["1h", "6h", "24h", "7d"] as const).map((r) => (
                <Button
                  key={r}
                  type="button"
                  size="sm"
                  variant={range === r ? "default" : "outline"}
                  onClick={() => setRange(r)}
                  className="h-8 px-2.5 font-mono text-xs"
                >
                  {r === "1h" ? "1J" : r === "6h" ? "6J" : r === "24h" ? "24J" : "7H"}
                </Button>
              ))}
            </div>
          )}
        </div>

        <div className="h-72 w-full">
          {chartData.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-md border border-border bg-background/60 text-sm text-muted-foreground">
              Belum ada data suhu untuk ditampilkan.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 10, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="time"
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                />
                <YAxis
                  domain={[0, 55]}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  unit="°"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--popover)",
                    borderColor: "var(--border)",
                    borderRadius: "6px",
                    fontSize: "12px",
                  }}
                />
                <ReferenceArea
                  y1={effectiveAlarmConfig.hiThreshold}
                  y2={effectiveAlarmConfig.hihiThreshold}
                  fill="var(--alarm-hi)"
                  fillOpacity={0.08}
                />
                <ReferenceArea
                  y1={effectiveAlarmConfig.hihiThreshold}
                  y2={55}
                  fill="var(--alarm-hihi)"
                  fillOpacity={0.1}
                />
                <ReferenceArea
                  y1={0}
                  y2={effectiveAlarmConfig.loloThreshold}
                  fill="var(--alarm-lolo)"
                  fillOpacity={0.08}
                />
                <ReferenceLine
                  y={effectiveAlarmConfig.hihiThreshold}
                  stroke="var(--alarm-hihi)"
                  strokeDasharray="4 4"
                />
                <ReferenceLine
                  y={effectiveAlarmConfig.hiThreshold}
                  stroke="var(--alarm-hi)"
                  strokeDasharray="4 4"
                />
                <ReferenceLine
                  y={effectiveAlarmConfig.loThreshold}
                  stroke="var(--alarm-lo)"
                  strokeDasharray="4 4"
                />
                <ReferenceLine
                  y={effectiveAlarmConfig.loloThreshold}
                  stroke="var(--alarm-lolo)"
                  strokeDasharray="4 4"
                />
                <Line
                  type="monotone"
                  dataKey="tempC"
                  name="Suhu (°C)"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Persistent Hardware Alarm History Table */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Riwayat DB Perangkat Keras
            </h2>
            <p className="text-xs text-muted-foreground">
              Data historis alarm dari PostgreSQL (tidak mencakup simulasi lokal)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-8 w-36 text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ALL">Semua Status</SelectItem>
                  <SelectItem value="ACTIVATION">Aktif</SelectItem>
                  <SelectItem value="ACKNOWLEDGED">Diakui (ACK)</SelectItem>
                  <SelectItem value="NORMALIZED">Normal</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select value={severityFilter} onValueChange={setSeverityFilter}>
              <SelectTrigger className="h-8 w-36 text-xs">
                <SelectValue placeholder="Tingkat" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ALL">Semua Tingkat</SelectItem>
                  <SelectItem value="CRITICAL">Kritis</SelectItem>
                  <SelectItem value="WARNING">Peringatan</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel riwayat alarm"
          className="scada-table-wrap rounded-md border border-border"
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Waktu Aktif</TableHead>
                <TableHead>Tipe</TableHead>
                <TableHead>Tag</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Pesan</TableHead>
                <TableHead>Waktu Normal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingHistory ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                    Memuat riwayat alarm...
                  </TableCell>
                </TableRow>
              ) : history.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                    Belum ada riwayat alarm tersimpan.
                  </TableCell>
                </TableRow>
              ) : (
                history.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatDateTimeId(row.activatedAt)}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                          row.severity === "CRITICAL"
                            ? "bg-alarm-hihi-bg text-alarm-hihi"
                            : "bg-alarm-hi-bg text-alarm-hi"
                        )}
                      >
                        {row.alarmType}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.tagName}</TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {statusLabel(row.status)}
                    </TableCell>
                    <TableCell className="max-w-md text-xs">{row.message}</TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">
                      {formatDateTimeId(row.normalizedAt)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
