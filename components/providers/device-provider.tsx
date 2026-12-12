"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type { SessionUser } from "@/lib/auth-guard";
import type {
  DeviceSnapshotDTO,
  LiveDeviceResponse,
  PendingCommandDTO,
  SprayCycleDTO,
  SprayerConfigDTO,
  SprayerMode,
  TelemetryPointDTO,
} from "@/lib/sprayer/types";

export type DeviceCommandInput =
  | { type: "START_MANUAL" }
  | { type: "STOP_MANUAL" }
  | { type: "EMERGENCY_STOP" }
  | { type: "SET_MODE"; payload: { mode: SprayerMode } }
  | { type: "UPDATE_CONFIG"; payload: SprayerConfigDTO };

interface DeviceContextValue {
  user: SessionUser;
  live: LiveDeviceResponse | null;
  device: DeviceSnapshotDTO | null;
  pendingCommands: PendingCommandDTO[];
  recentTelemetry: TelemetryPointDTO[];
  recentCycles: SprayCycleDTO[];
  loading: boolean;
  sendCommand: (cmd: DeviceCommandInput) => Promise<boolean>;
  refreshLive: () => Promise<void>;
}

const DeviceContext = createContext<DeviceContextValue | null>(null);

export function DeviceProvider({
  user,
  children,
}: {
  user: SessionUser;
  children: ReactNode;
}) {
  const [live, setLive] = useState<LiveDeviceResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshLive = useCallback(async () => {
    try {
      const res = await fetch("/api/device/live", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as LiveDeviceResponse;
      setLive(data);
    } catch {
      // Transient network error; next poll tick will retry
    } finally {
      setLoading(false);
    }
  }, []);

  // Non-overlapping 3-second polling loop (pauses when browser tab is hidden)
  useEffect(() => {
    let active = true;
    let timerId: number | null = null;
    let inFlight = false;

    async function poll() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const res = await fetch("/api/device/live", { cache: "no-store" });
        if (res.ok && active) {
          const data = (await res.json()) as LiveDeviceResponse;
          if (active) setLive(data);
        }
      } catch {
        // Transient network error; retry on next tick
      } finally {
        inFlight = false;
        if (active) {
          setLoading(false);
          if (!document.hidden) {
            timerId = window.setTimeout(() => void poll(), 3000);
          }
        }
      }
    }

    void poll();

    const onVisibility = () => {
      if (!document.hidden && active) {
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        void poll();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const sendCommand = useCallback(
    async (cmd: DeviceCommandInput): Promise<boolean> => {
      try {
        const res = await fetch("/api/device/commands", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          toast.error(data.error ?? "Gagal mengirim perintah ke perangkat.");
          return false;
        }
        toast.success("Perintah dikirim ke ESP32.");
        await refreshLive();
        return true;
      } catch {
        toast.error("Kesalahan jaringan saat mengirim perintah.");
        return false;
      }
    },
    [refreshLive]
  );

  const value: DeviceContextValue = {
    user,
    live,
    device: live?.device ?? null,
    pendingCommands: live?.pendingCommands ?? [],
    recentTelemetry: live?.recentTelemetry ?? [],
    recentCycles: live?.recentCycles ?? [],
    loading,
    sendCommand,
    refreshLive,
  };

  return (
    <DeviceContext.Provider value={value}>{children}</DeviceContext.Provider>
  );
}

export function useDevice() {
  const ctx = useContext(DeviceContext);
  if (!ctx) {
    throw new Error("useDevice must be used within DeviceProvider");
  }
  return ctx;
}
