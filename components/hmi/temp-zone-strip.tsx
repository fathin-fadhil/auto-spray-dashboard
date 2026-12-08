"use client";

import { AlertTriangle, CheckCircle2, Thermometer } from "lucide-react";
import type { AlarmThresholds, TempZone } from "@/lib/scada/types";
import { tempZoneLabelId } from "@/lib/scada/format";
import { cn } from "@/lib/utils";

const ZONES: Array<{ key: TempZone; label: string; colorVar: string }> = [
  { key: "LOLO", label: "LoLo", colorVar: "bg-alarm-lolo" },
  { key: "LO", label: "Lo", colorVar: "bg-alarm-lo" },
  { key: "NORMAL", label: "Normal", colorVar: "bg-alarm-normal" },
  { key: "HI", label: "Hi", colorVar: "bg-alarm-hi" },
  { key: "HIHI", label: "HiHi", colorVar: "bg-alarm-hihi" },
];

export function TempZoneStrip({
  tempC,
  tempValid,
  tempZone,
  thresholds,
}: {
  tempC: number | null;
  tempValid: boolean;
  tempZone: TempZone;
  thresholds: AlarmThresholds;
}) {
  const isCritical = tempZone === "HIHI" || tempZone === "LOLO";
  const isWarning =
    tempZone === "HI" || tempZone === "LO" || tempZone === "FAULT";

  return (
    <section
      aria-label="Pemantauan suhu 5 zona"
      className="rounded-lg border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Thermometer className="size-3.5" aria-hidden="true" />
            <span>Suhu Larutan / Lingkungan (DS18B20)</span>
          </p>
          <p className="mt-1 font-mono text-3xl font-semibold tracking-tight tabular-nums text-foreground">
            {tempValid && tempC !== null ? `${tempC.toFixed(1)} °C` : "T:ERR"}
          </p>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium",
            isCritical
              ? "border-alarm-hihi/40 bg-alarm-hihi-bg text-alarm-hihi"
              : isWarning
                ? "border-alarm-hi/40 bg-alarm-hi-bg text-alarm-hi"
                : "border-primary/35 bg-alarm-normal-bg text-alarm-normal"
          )}
        >
          {isCritical || isWarning ? (
            <AlertTriangle className="size-3.5" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
          )}
          <span>{tempZoneLabelId(tempZone)}</span>
        </span>
      </div>

      {/* 5-Zone SCADA Indicator Bar */}
      <div className="mt-4 grid grid-cols-5 gap-1.5">
        {ZONES.map((z) => {
          const active = tempZone === z.key;
          return (
            <div
              key={z.key}
              className={cn(
                "flex flex-col items-center gap-1 rounded-md border px-1.5 py-2 text-center transition-colors",
                active
                  ? "border-foreground/30 bg-muted"
                  : "border-border/70 bg-background/50 opacity-55"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-full rounded-full",
                  z.colorVar,
                  active ? "opacity-100" : "opacity-35"
                )}
              />
              <span className="font-mono text-[11px] font-medium text-foreground">
                {z.label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
        <span>≤ {thresholds.loloThreshold}°C</span>
        <span>≤ {thresholds.loThreshold}°C</span>
        <span>
          {thresholds.loThreshold}–{thresholds.hiThreshold}°C
        </span>
        <span>≥ {thresholds.hiThreshold}°C</span>
        <span>≥ {thresholds.hihiThreshold}°C</span>
      </div>
    </section>
  );
}
