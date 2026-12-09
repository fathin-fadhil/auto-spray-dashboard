"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type { SessionUser } from "@/lib/auth-guard";
import {
  applySimulatorCommand,
  createInitialSimulatorState,
  stepSimulatorState,
  type SimulatorState,
} from "@/lib/scada/simulator-engine";
import type {
  AlarmDTO,
  AlarmThresholds,
  DeviceSnapshotDTO,
  LiveHmiResponse,
  PendingCommandDTO,
  SimulatorWaveform,
  SprayerConfigDTO,
  SprayerMode,
  SystemEventDTO,
  TelemetryPointDTO,
} from "@/lib/scada/types";

const DEFAULT_THRESHOLDS: AlarmThresholds = {
  loloThreshold: 15,
  loThreshold: 20,
  hiThreshold: 35,
  hihiThreshold: 42,
  hysteresis: 0.5,
};

interface ScadaContextValue {
  user: SessionUser;
  live: LiveHmiResponse | null;
  loading: boolean;
  hardwareOnline: boolean;
  simRequested: boolean;
  isSimulating: boolean;
  simState: SimulatorState;
  effectiveDevice: DeviceSnapshotDTO | null;
  effectiveAlarmConfig: AlarmThresholds;
  effectiveActiveAlarms: AlarmDTO[];
  effectiveAllSimAlarms: AlarmDTO[];
  effectiveTrend: TelemetryPointDTO[];
  effectiveEvents: SystemEventDTO[];
  pendingCommands: PendingCommandDTO[];
  setSimEnabled: (enabled: boolean) => void;
  patchSimInputs: (patch: {
    waveform?: SimulatorWaveform;
    manualTempC?: number;
    waterLow?: boolean;
    tempValid?: boolean;
  }) => void;
  sendCommand: (
    cmd:
      | { type: "START_MANUAL" }
      | { type: "STOP_MANUAL" }
      | { type: "EMERGENCY_STOP" }
      | { type: "SET_MODE"; payload: { mode: SprayerMode } }
      | { type: "UPDATE_CONFIG"; payload: SprayerConfigDTO }
  ) => Promise<boolean>;
  acknowledgeAlarm: (alarmId: number) => Promise<void>;
  acknowledgeAllAlarms: () => Promise<void>;
  refreshLive: () => Promise<void>;
}

const ScadaContext = createContext<ScadaContextValue | null>(null);

export function SimulatorProvider({
  user,
  children,
}: {
  user: SessionUser;
  children: ReactNode;
}) {
  const [live, setLive] = useState<LiveHmiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [simRequested, setSimRequested] = useState(false);
  const [simState, setSimState] = useState<SimulatorState>(() =>
    createInitialSimulatorState(DEFAULT_THRESHOLDS)
  );
  const prevHardwareOnline = useRef(false);

  const alarmConfig = live?.alarmConfig ?? DEFAULT_THRESHOLDS;
  const hardwareOnline = live?.device.isOnline ?? false;
  // Hardware-first priority: simulation only runs when real ESP32 is offline
  const isSimulating = simRequested && !hardwareOnline;

  const refreshLive = useCallback(async () => {
    try {
      const res = await fetch("/api/hmi/live", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as LiveHmiResponse;
      setLive(data);
    } catch {
      // Transient network error; retry on next poll tick
    } finally {
      setLoading(false);
    }
  }, []);

  // Notify when real hardware takes over from local simulator
  useEffect(() => {
    if (hardwareOnline && !prevHardwareOnline.current && simRequested) {
      toast.info(
        "Perangkat ESP32 terhubung — Mode Simulasi Lokal dijeda otomatis (prioritas perangkat keras)."
      );
    }
    prevHardwareOnline.current = hardwareOnline;
  }, [hardwareOnline, simRequested]);

  // Non-overlapping 3-second polling loop (pauses when browser tab is hidden)
  useEffect(() => {
    let active = true;
    let timerId: number | null = null;
    let inFlight = false;

    async function poll() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const res = await fetch("/api/hmi/live", { cache: "no-store" });
        if (res.ok && active) {
          const data = (await res.json()) as LiveHmiResponse;
          if (active) setLive(data);
        }
      } catch {
        // Transient network error; retry on next poll tick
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

  // 1-second local simulator tick when active
  useEffect(() => {
    if (!isSimulating) return;
    const id = window.setInterval(() => {
      setSimState((prev) => stepSimulatorState(prev, 1000, alarmConfig));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isSimulating, alarmConfig]);

  const setSimEnabled = useCallback(
    (enabled: boolean) => {
      if (enabled && hardwareOnline) {
        toast.warning(
          "ESP32 sedang online. Mode Simulasi Lokal hanya aktif saat perangkat keras offline."
        );
        return;
      }
      setSimRequested(enabled);
      if (enabled) {
        setSimState(createInitialSimulatorState(alarmConfig));
        toast.info("Mode Simulasi Lokal diaktifkan (data tidak disimpan ke DB).");
      } else {
        toast.info("Mode Simulasi Lokal dimatikan.");
      }
    },
    [alarmConfig, hardwareOnline]
  );

  const patchSimInputs = useCallback(
    (patch: {
      waveform?: SimulatorWaveform;
      manualTempC?: number;
      waterLow?: boolean;
      tempValid?: boolean;
    }) => {
      setSimState((prev) =>
        stepSimulatorState({ ...prev, ...patch }, 1000, alarmConfig)
      );
    },
    [alarmConfig]
  );

  const sendCommand = useCallback(
    async (
      cmd:
        | { type: "START_MANUAL" }
        | { type: "STOP_MANUAL" }
        | { type: "EMERGENCY_STOP" }
        | { type: "SET_MODE"; payload: { mode: SprayerMode } }
        | { type: "UPDATE_CONFIG"; payload: SprayerConfigDTO }
    ): Promise<boolean> => {
      if (isSimulating) {
        if (cmd.type === "START_MANUAL" && simState.waterLow) {
          toast.error("AIR HABIS — pompa manual diblokir oleh interlock dry-run.");
          return false;
        }
        setSimState((prev) => {
          if (cmd.type === "SET_MODE") {
            return applySimulatorCommand(prev, {
              type: "SET_MODE",
              mode: cmd.payload.mode,
            });
          }
          if (cmd.type === "UPDATE_CONFIG") {
            return applySimulatorCommand(prev, {
              type: "UPDATE_CONFIG",
              config: cmd.payload,
            });
          }
          return applySimulatorCommand(prev, cmd);
        });
        toast.success("Perintah diterapkan pada Simulasi Lokal.");
        return true;
      }

      try {
        const res = await fetch("/api/hmi/commands", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          toast.error(data.error ?? "Gagal mengirim perintah ke perangkat.");
          return false;
        }
        toast.success("Perintah dikirim — menunggu konfirmasi ESP32.");
        await refreshLive();
        return true;
      } catch {
        toast.error("Kesalahan jaringan saat mengirim perintah.");
        return false;
      }
    },
    [isSimulating, refreshLive, simState.waterLow]
  );

  const acknowledgeAlarm = useCallback(
    async (alarmId: number) => {
      if (isSimulating) {
        setSimState((prev) =>
          applySimulatorCommand(prev, {
            type: "ACK_ALARM",
            alarmId,
            actorName: user.name,
          })
        );
        toast.success(`Alarm simulasi #${alarmId} dikonfirmasi (ACK).`);
        return;
      }

      const res = await fetch("/api/alarms/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alarmId }),
      });
      if (res.ok) {
        toast.success(`Alarm #${alarmId} dikonfirmasi (ACK).`);
        await refreshLive();
      } else {
        toast.error("Gagal mengonfirmasi alarm.");
      }
    },
    [isSimulating, refreshLive, user.name]
  );

  const acknowledgeAllAlarms = useCallback(async () => {
    if (isSimulating) {
      setSimState((prev) =>
        applySimulatorCommand(prev, { type: "ACK_ALL", actorName: user.name })
      );
      toast.success("Semua alarm simulasi aktif telah dikonfirmasi.");
      return;
    }

    const res = await fetch("/api/alarms/ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    if (res.ok) {
      toast.success("Semua alarm aktif telah dikonfirmasi (ACK).");
      await refreshLive();
    } else {
      toast.error("Gagal mengonfirmasi alarm.");
    }
  }, [isSimulating, refreshLive, user.name]);

  const effectiveDevice: DeviceSnapshotDTO | null = useMemo(() => {
    if (isSimulating) {
      return {
        id: "SPRAYER-01",
        name: "AutoSprayer Unit 01 (Simulasi)",
        isOnline: true,
        lastSeenAt: new Date().toISOString(),
        firmwareVersion: "SIM-LOCAL",
        wifiSsid: "Simulasi Lokal",
        ipAddress: "127.0.0.1",
        tzLabel: "WIB+07",
        tzOffsetSec: 25200,
        timeSynced: true,
        tempC: simState.tempC,
        tempValid: simState.tempValid,
        tempZone: simState.tempZone,
        waterLow: simState.waterLow,
        pumpOn: simState.pumpOn,
        sprayingActive: simState.sprayingActive,
        manualActive: simState.manualActive,
        mode: simState.mode,
        remainingSec: simState.remainingSec,
        manualElapsedSec: simState.manualElapsedSec,
        nextSlotIndex: simState.mode === "SCHEDULE" ? 0 : -1,
        uptimeSec: simState.uptimeSec,
        intervalDelaySec: simState.intervalDelaySec,
        intervalActiveSec: simState.intervalActiveSec,
        scheduleCount: simState.scheduleCount,
        scheduleSlots: simState.scheduleSlots,
        configChecksum: "sim-local",
        configSource: "WEB",
        configUpdatedAt: new Date().toISOString(),
      };
    }
    return live?.device ?? null;
  }, [isSimulating, live?.device, simState]);

  const effectiveActiveAlarms = useMemo(() => {
    if (isSimulating) {
      return simState.alarms.filter((a) => a.status !== "NORMALIZED");
    }
    return live?.activeAlarms ?? [];
  }, [isSimulating, live?.activeAlarms, simState.alarms]);

  const effectiveTrend = useMemo(() => {
    if (isSimulating) return simState.trend;
    return live?.recentTelemetry ?? [];
  }, [isSimulating, live?.recentTelemetry, simState.trend]);

  const effectiveEvents = useMemo(() => {
    if (isSimulating) return simState.events;
    return live?.recentEvents ?? [];
  }, [isSimulating, live?.recentEvents, simState.events]);

  const value: ScadaContextValue = {
    user,
    live,
    loading,
    hardwareOnline,
    simRequested,
    isSimulating,
    simState,
    effectiveDevice,
    effectiveAlarmConfig: alarmConfig,
    effectiveActiveAlarms,
    effectiveAllSimAlarms: simState.alarms,
    effectiveTrend,
    effectiveEvents,
    pendingCommands: isSimulating ? [] : (live?.pendingCommands ?? []),
    setSimEnabled,
    patchSimInputs,
    sendCommand,
    acknowledgeAlarm,
    acknowledgeAllAlarms,
    refreshLive,
  };

  return (
    <ScadaContext.Provider value={value}>{children}</ScadaContext.Provider>
  );
}

export function useScada() {
  const ctx = useContext(ScadaContext);
  if (!ctx) {
    throw new Error("useScada must be used within SimulatorProvider");
  }
  return ctx;
}
