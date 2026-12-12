import { MIN_VALID_RTC_EPOCH } from "./sync-helpers";
import type { SprayerMode } from "./types";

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

/**
 * Formats the ESP32's UTC epoch (backed by DS1307 RTC / NTP) shifted by the
 * device's configured timezone offset, independent of the browser's locale TZ.
 */
export function formatDeviceClock(
  epochSec: number | null | undefined,
  tzOffsetSec: number = 25200,
  tzLabel?: string | null
): string {
  if (
    typeof epochSec !== "number" ||
    !Number.isFinite(epochSec) ||
    epochSec < MIN_VALID_RTC_EPOCH
  ) {
    return "Belum diatur";
  }

  const shifted = new Date((epochSec + tzOffsetSec) * 1000);
  if (Number.isNaN(shifted.getTime())) return "Belum diatur";

  const pad = (n: number) => String(n).padStart(2, "0");
  const dd = pad(shifted.getUTCDate());
  const mm = pad(shifted.getUTCMonth() + 1);
  const yy = pad(shifted.getUTCFullYear() % 100);
  const hh = pad(shifted.getUTCHours());
  const min = pad(shifted.getUTCMinutes());
  const suffix = tzLabel ? ` ${tzLabel}` : "";
  return `${dd}/${mm}/${yy} ${hh}:${min}${suffix}`;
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

export function triggerSourceLabelId(source: string): string {
  switch (source) {
    case "AUTO_SCHEDULE":
      return "Jadwal Harian";
    case "AUTO_INTERVAL":
      return "Jeda Waktu";
    case "MANUAL_REMOTE":
      return "Manual (Web)";
    case "MANUAL_LOCAL":
      return "Manual (Tombol)";
    default:
      return source;
  }
}

export function cycleOutcomeLabelId(outcome: string): string {
  switch (outcome) {
    case "ACTIVE":
      return "Berlangsung";
    case "COMPLETED":
      return "Selesai";
    case "STOPPED_MANUAL":
      return "Dihentikan";
    case "ABORTED_WATER_LOW":
      return "Air Habis";
    case "EMERGENCY_STOPPED":
      return "Henti Darurat";
    case "INTERRUPTED":
      return "Terputus";
    default:
      return outcome;
  }
}
