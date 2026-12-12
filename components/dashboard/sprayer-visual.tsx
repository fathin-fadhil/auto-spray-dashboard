"use client";

import { AlertTriangle, CheckCircle2, Droplets, Power } from "lucide-react";
import {
  formatDurationHms,
  formatDurationMs,
  modeLabelId,
} from "@/lib/sprayer/format";
import type { DeviceSnapshotDTO } from "@/lib/sprayer/types";
import { cn } from "@/lib/utils";

export function SprayerVisual({ device }: { device: DeviceSnapshotDTO }) {
  const tankAlert = device.waterLow;
  const pumpRunning = device.pumpOn;
  const tempDisplay =
    device.tempValid && device.tempC !== null
      ? `${device.tempC.toFixed(1)}°C`
      : "T:ERR";

  const statusLine = device.manualActive
    ? `Semprot Manual · ${formatDurationMs(device.manualElapsedSec)}`
    : device.sprayingActive
      ? `Menyemprot Otomatis · sisa ${formatDurationMs(device.remainingSec)}`
      : device.mode === "INTERVAL"
        ? `Menunggu Jeda · ${formatDurationHms(device.remainingSec)}`
        : device.mode === "SCHEDULE"
          ? device.nextSlotIndex >= 0 &&
            device.scheduleSlots[device.nextSlotIndex]
            ? `Jadwal Berikutnya · J${device.nextSlotIndex + 1} ${String(device.scheduleSlots[device.nextSlotIndex].hour).padStart(2, "0")}:${String(device.scheduleSlots[device.nextSlotIndex].minute).padStart(2, "0")}`
            : "Jadwal Harian · Menunggu sinkronisasi waktu"
          : "Mode Mati · Penyemprotan otomatis nonaktif";

  return (
    <section
      aria-label="Visualisasi penyemprot"
      className="rounded-lg border border-border bg-card p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Status Penyemprotan
          </h2>
          <p className="text-xs text-muted-foreground">
            Kondisi tangki, sensor suhu, dan pompa secara langsung
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium",
              pumpRunning
                ? "border-primary/40 bg-status-ok-bg text-status-ok"
                : "border-border bg-muted text-muted-foreground"
            )}
          >
            <Power className="size-3.5" aria-hidden="true" />
            <span>Pompa {pumpRunning ? "Aktif" : "Mati"}</span>
          </span>

          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium",
              tankAlert
                ? "border-status-danger/40 bg-status-danger-bg text-status-danger"
                : "border-primary/35 bg-status-ok-bg text-status-ok"
            )}
          >
            {tankAlert ? (
              <AlertTriangle className="size-3.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
            )}
            <span>Tangki {tankAlert ? "Air Habis" : "Terisi"}</span>
          </span>
        </div>
      </div>

      {/* Live Sprayer SVG Visualization */}
      <div className="rounded-md border border-border bg-background/70 p-3 sm:p-4">
        <svg
          viewBox="0 0 640 240"
          role="img"
          aria-label={`Diagram tangki ${tankAlert ? "air habis" : "terisi"}, suhu ${tempDisplay}, pompa ${pumpRunning ? "menyala" : "mati"}`}
          className="h-auto w-full select-none"
        >
          <defs>
            <linearGradient id="tankFluid" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={tankAlert ? "var(--status-danger)" : "var(--accent)"}
                stopOpacity="0.45"
              />
              <stop
                offset="100%"
                stopColor={tankAlert ? "var(--status-danger)" : "var(--primary)"}
                stopOpacity="0.72"
              />
            </linearGradient>
          </defs>

          {/* Tank Outline */}
          <rect
            x="28"
            y="36"
            width="156"
            height="164"
            rx="10"
            fill="var(--card)"
            stroke={tankAlert ? "var(--status-danger)" : "var(--border)"}
            strokeWidth="2"
          />

          {/* Tank Liquid Fill */}
          <rect
            x="32"
            y={tankAlert ? "170" : "76"}
            width="148"
            height={tankAlert ? "26" : "120"}
            rx="6"
            fill="url(#tankFluid)"
            style={{ transition: "y 450ms ease, height 450ms ease" }}
          />

          {/* Tank Labels */}
          <text
            x="106"
            y="24"
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="11"
            fontFamily="var(--font-mono)"
          >
            TANGKI LARUTAN
          </text>
          <text
            x="106"
            y="140"
            textAnchor="middle"
            fill={tankAlert ? "var(--status-danger)" : "var(--foreground)"}
            fontSize="13"
            fontWeight="600"
            fontFamily="var(--font-sans)"
          >
            {tankAlert ? "AIR HABIS" : "LEVEL OK"}
          </text>

          {/* Float Switch Indicator (GPIO 16) */}
          <line
            x1="46"
            y1="158"
            x2="72"
            y2={tankAlert ? "174" : "152"}
            stroke={tankAlert ? "var(--status-danger)" : "var(--primary)"}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle
            cx="46"
            cy="158"
            r="4.5"
            fill={tankAlert ? "var(--status-danger)" : "var(--primary)"}
          />
          <text
            x="38"
            y="218"
            fill="var(--muted-foreground)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            FLOAT GPIO16: {tankAlert ? "LOW" : "HIGH"}
          </text>

          {/* DS18B20 Temperature Probe (GPIO 4) */}
          <line
            x1="156"
            y1="36"
            x2="156"
            y2="122"
            stroke="var(--foreground)"
            strokeWidth="2.5"
            strokeOpacity="0.65"
          />
          <rect
            x="151"
            y="112"
            width="10"
            height="22"
            rx="3"
            fill={device.tempValid ? "var(--primary)" : "var(--status-warn)"}
          />
          <rect
            x="126"
            y="44"
            width="52"
            height="20"
            rx="4"
            fill="var(--background)"
            stroke="var(--border)"
          />
          <text
            x="152"
            y="58"
            textAnchor="middle"
            fill="var(--foreground)"
            fontSize="11"
            fontWeight="600"
            fontFamily="var(--font-mono)"
          >
            {tempDisplay}
          </text>

          {/* Feed Pipe: Tank -> Pump */}
          <path
            d="M 184 166 L 280 166"
            fill="none"
            stroke="var(--border)"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <path
            d="M 184 166 L 280 166"
            fill="none"
            stroke={pumpRunning ? "var(--primary)" : "var(--muted)"}
            strokeWidth="4"
            strokeDasharray={pumpRunning ? "8 6" : undefined}
          >
            {pumpRunning && (
              <animate
                attributeName="stroke-dashoffset"
                from="28"
                to="0"
                dur="0.7s"
                repeatCount="indefinite"
              />
            )}
          </path>

          {/* Centrifugal Pump Unit (GPIO 27) */}
          <circle
            cx="314"
            cy="166"
            r="34"
            fill="var(--card)"
            stroke={pumpRunning ? "var(--primary)" : "var(--border)"}
            strokeWidth="2.5"
          />
          <g transform="translate(314 166)">
            <g>
              {pumpRunning && (
                <animateTransform
                  attributeName="transform"
                  type="rotate"
                  from="0"
                  to="360"
                  dur="1.1s"
                  repeatCount="indefinite"
                />
              )}
              <line
                x1="-14"
                y1="0"
                x2="14"
                y2="0"
                stroke={pumpRunning ? "var(--primary)" : "var(--muted-foreground)"}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <line
                x1="0"
                y1="-14"
                x2="0"
                y2="14"
                stroke={pumpRunning ? "var(--primary)" : "var(--muted-foreground)"}
                strokeWidth="3"
                strokeLinecap="round"
              />
            </g>
            <circle
              r="5"
              fill={pumpRunning ? "var(--accent)" : "var(--muted-foreground)"}
            />
          </g>
          <text
            x="314"
            y="120"
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="11"
            fontFamily="var(--font-mono)"
          >
            POMPA RELAY GPIO27
          </text>
          <text
            x="314"
            y="218"
            textAnchor="middle"
            fill={pumpRunning ? "var(--primary)" : "var(--muted-foreground)"}
            fontSize="11"
            fontWeight="600"
            fontFamily="var(--font-mono)"
          >
            {pumpRunning ? "ON · MENGALIR" : "OFF · SIAGA"}
          </text>

          {/* Discharge Pipe: Pump -> Spray Boom */}
          <path
            d="M 348 166 L 440 166 L 440 94 L 584 94"
            fill="none"
            stroke="var(--border)"
            strokeWidth="10"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 348 166 L 440 166 L 440 94 L 584 94"
            fill="none"
            stroke={pumpRunning ? "var(--primary)" : "var(--muted)"}
            strokeWidth="4"
            strokeLinejoin="round"
            strokeDasharray={pumpRunning ? "8 6" : undefined}
          >
            {pumpRunning && (
              <animate
                attributeName="stroke-dashoffset"
                from="28"
                to="0"
                dur="0.65s"
                repeatCount="indefinite"
              />
            )}
          </path>

          {/* 3 Spray Nozzles */}
          {[478, 528, 578].map((nx, idx) => (
            <g key={nx}>
              <rect
                x={nx - 6}
                y="98"
                width="12"
                height="12"
                rx="2"
                fill="var(--card)"
                stroke="var(--border)"
                strokeWidth="1.5"
              />
              {pumpRunning && (
                <g opacity="0.85">
                  <path
                    d={`M ${nx} 112 L ${nx - 14} 154 L ${nx + 14} 154 Z`}
                    fill="var(--accent)"
                    fillOpacity="0.22"
                  />
                  <circle cx={nx - 5} cy="134" r="2" fill="var(--primary)">
                    <animate
                      attributeName="cy"
                      values="116;156"
                      dur={`${0.7 + idx * 0.1}s`}
                      repeatCount="indefinite"
                    />
                  </circle>
                  <circle cx={nx + 4} cy="126" r="2" fill="var(--accent)">
                    <animate
                      attributeName="cy"
                      values="116;156"
                      dur={`${0.85 + idx * 0.1}s`}
                      repeatCount="indefinite"
                    />
                  </circle>
                </g>
              )}
            </g>
          ))}
          <text
            x="528"
            y="78"
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="11"
            fontFamily="var(--font-mono)"
          >
            NOZZLE SEMPROT
          </text>
        </svg>
      </div>

      {/* Live Process State Footer Bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs">
        <span className="flex items-center gap-2 font-medium text-foreground">
          <Droplets className="size-3.5 text-primary" aria-hidden="true" />
          <span className="font-mono tabular-nums">{statusLine}</span>
        </span>
        <span className="font-mono text-muted-foreground">
          Mode: {modeLabelId(device.mode)}
        </span>
      </div>
    </section>
  );
}
