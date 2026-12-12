"use client";

import Link from "next/link";
import { Thermometer } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatTimeId } from "@/lib/sprayer/format";
import type { TelemetryPointDTO } from "@/lib/sprayer/types";

export function TempMiniChart({
  points,
}: {
  points: TelemetryPointDTO[];
}) {
  const validData = points
    .filter((p) => p.tempValid && p.tempC !== null)
    .map((p) => ({
      time: formatTimeId(p.recordedAt).slice(0, 5),
      tempC: Number(p.tempC!.toFixed(1)),
    }));

  return (
    <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Thermometer className="size-4 text-primary" aria-hidden="true" />
          <span>Tren Suhu Terbaru</span>
        </h2>
        <Link
          href="/history"
          className="text-xs font-medium text-primary hover:underline"
        >
          Lihat Riwayat Lengkap
        </Link>
      </div>

      {validData.length === 0 ? (
        <div className="flex h-40 items-center justify-center rounded-md border border-border bg-background/60 px-4 text-center text-xs text-muted-foreground">
          Belum ada data suhu yang tercatat dari ESP32.
        </div>
      ) : (
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={validData}
              margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
            >
              <defs>
                <linearGradient id="tempFill" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor="var(--primary)"
                    stopOpacity={0.28}
                  />
                  <stop
                    offset="95%"
                    stopColor="var(--primary)"
                    stopOpacity={0.02}
                  />
                </linearGradient>
              </defs>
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
                formatter={(value) => [`${value} °C`, "Suhu"]}
              />
              <Area
                type="monotone"
                dataKey="tempC"
                stroke="var(--primary)"
                strokeWidth={2}
                fill="url(#tempFill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
