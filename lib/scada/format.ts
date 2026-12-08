import type { SprayerMode, TempZone } from "./types";

export function formatDurationHms(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(hrs).padStart(2, "0")}:${pad(mins)}:${pad(secs)}`;
}

export function formatDurationMs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatUptime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const days = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}h ${hrs}j ${mins}m`;
  if (hrs > 0) return `${hrs}j ${mins}m`;
  return `${mins}m ${s % 60}d`;
}

export function formatDateTimeId(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function formatTimeId(iso: string | null | undefined): string {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function modeLabelId(mode: SprayerMode): string {
  switch (mode) {
    case "OFF":
      return "Mati";
    case "INTERVAL":
      return "Jeda Waktu";
    case "SCHEDULE":
      return "Jadwal Harian";
  }
}

export function tempZoneLabelId(zone: TempZone): string {
  switch (zone) {
    case "LOLO":
      return "Kritis Rendah (LoLo)";
    case "LO":
      return "Rendah (Lo)";
    case "NORMAL":
      return "Normal";
    case "HI":
      return "Tinggi (Hi)";
    case "HIHI":
      return "Kritis Tinggi (HiHi)";
    case "FAULT":
      return "Sensor Error";
  }
}
