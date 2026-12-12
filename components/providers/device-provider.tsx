"use client";

import mqtt, { type MqttClient } from "mqtt";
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
import { DEFAULT_DEVICE_ID } from "@/db/schema";
import type { SessionUser } from "@/lib/auth-guard";
import {
  buildCommandPayload,
  buildDesiredConfigPayload,
  buildDeviceSnapshot,
  mqttTopics,
  parseConfigPayload,
  parseStatePayload,
  parseStatusPayload,
  reconcileConfig,
} from "@/lib/sprayer/mqtt-protocol";
import type {
  DeviceConfigPayload,
  DeviceSnapshotDTO,
  DeviceStatePayload,
  DeviceStatusPayload,
  MqttClientConfigResponse,
  MqttConnectionState,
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
  device: DeviceSnapshotDTO;
  mqttState: MqttConnectionState;
  mqttError: string | null;
  configSyncPending: boolean;
  recentTelemetry: TelemetryPointDTO[];
  recentCycles: SprayCycleDTO[];
  loading: boolean;
  sendCommand: (cmd: DeviceCommandInput) => Promise<boolean>;
  refreshHistory: () => Promise<void>;
}

const DeviceContext = createContext<DeviceContextValue | null>(null);

export function DeviceProvider({
  user,
  children,
}: {
  user: SessionUser;
  children: ReactNode;
}) {
  const [deviceId, setDeviceId] = useState(DEFAULT_DEVICE_ID);
  const [mqttState, setMqttState] = useState<MqttConnectionState>("connecting");
  const [mqttError, setMqttError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [statusMsg, setStatusMsg] = useState<DeviceStatusPayload | null>(null);
  const [stateMsg, setStateMsg] = useState<DeviceStatePayload | null>(null);
  const [reportedCfg, setReportedCfg] = useState<DeviceConfigPayload | null>(
    null
  );
  const [desiredCfg, setDesiredCfg] = useState<DeviceConfigPayload | null>(
    null
  );
  const [lastSeenAt, setLastSeenAt] = useState<string | null>(null);

  const [recentTelemetry, setRecentTelemetry] = useState<TelemetryPointDTO[]>(
    []
  );
  const [recentCycles, setRecentCycles] = useState<SprayCycleDTO[]>([]);

  const clientRef = useRef<MqttClient | null>(null);
  const prevPumpOnRef = useRef<boolean>(false);

  const refreshHistory = useCallback(async () => {
    try {
      const [tRes, cRes] = await Promise.all([
        fetch("/api/history/telemetry?range=24h&limit=60", {
          cache: "no-store",
        }),
        fetch("/api/history/cycles?limit=5", { cache: "no-store" }),
      ]);
      if (tRes.ok) {
        const tData = (await tRes.json()) as { logs: TelemetryPointDTO[] };
        setRecentTelemetry([...tData.logs].reverse());
      }
      if (cRes.ok) {
        const cData = (await cRes.json()) as { cycles: SprayCycleDTO[] };
        setRecentCycles(cData.cycles);
      }
    } catch {
      // Transient network error; retry on next refresh
    }
  }, []);

  // Load initial PostgreSQL history + gentle 60s refresh while visible
  useEffect(() => {
    let active = true;
    async function loadInitial() {
      try {
        const [tRes, cRes] = await Promise.all([
          fetch("/api/history/telemetry?range=24h&limit=60", {
            cache: "no-store",
          }),
          fetch("/api/history/cycles?limit=5", { cache: "no-store" }),
        ]);
        if (!active) return;
        if (tRes.ok) {
          const tData = (await tRes.json()) as { logs: TelemetryPointDTO[] };
          if (active) setRecentTelemetry([...tData.logs].reverse());
        }
        if (cRes.ok) {
          const cData = (await cRes.json()) as { cycles: SprayCycleDTO[] };
          if (active) setRecentCycles(cData.cycles);
        }
      } catch {
        // Transient network error; next interval will retry
      }
    }
    void loadInitial();
    const id = window.setInterval(() => {
      if (!document.hidden && active) void loadInitial();
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // Connect browser directly to EMQX Cloud Serverless over WSS
  useEffect(() => {
    let cancelled = false;
    let client: MqttClient | null = null;

    async function connectMqtt() {
      try {
        const res = await fetch("/api/mqtt/config", { cache: "no-store" });
        if (cancelled) return;

        if (res.status === 503) {
          const data = (await res.json()) as { error?: string };
          setMqttState("unconfigured");
          setMqttError(
            data.error ?? "Konfigurasi broker MQTT (EMQX) belum diatur."
          );
          setLoading(false);
          return;
        }

        if (!res.ok) {
          setMqttState("error");
          setMqttError("Gagal mengambil konfigurasi broker MQTT.");
          setLoading(false);
          return;
        }

        const cfg = (await res.json()) as MqttClientConfigResponse;
        if (cancelled) return;

        setDeviceId(cfg.deviceId);
        const topics = mqttTopics(cfg.deviceId);

        client = mqtt.connect(cfg.brokerUrl, {
          username: cfg.username,
          password: cfg.password,
          clientId: cfg.clientId,
          protocolVersion: 4,
          clean: true,
          keepalive: 30,
          reconnectPeriod: 3000,
          connectTimeout: 15_000,
        });
        clientRef.current = client;

        client.on("connect", () => {
          if (cancelled) return;
          setMqttState("connected");
          setMqttError(null);
          setLoading(false);
          client?.subscribe(
            {
              [topics.status]: { qos: 1 },
              [topics.state]: { qos: 0 },
              [topics.config]: { qos: 1 },
              [topics.configDesired]: { qos: 1 },
            },
            (err) => {
              if (err && !cancelled) {
                setMqttError(`Gagal berlangganan topik MQTT: ${err.message}`);
              }
            }
          );
        });

        client.on("reconnect", () => {
          if (!cancelled) setMqttState("reconnecting");
        });

        client.on("offline", () => {
          if (!cancelled) setMqttState("reconnecting");
        });

        client.on("error", (err) => {
          if (!cancelled) {
            setMqttState("error");
            setMqttError(err.message || "Kesalahan koneksi broker EMQX.");
            setLoading(false);
          }
        });

        client.on("message", (topic, payloadBuf) => {
          if (cancelled) return;
          const text = payloadBuf.toString("utf8");

          if (topic === topics.status) {
            const parsed = parseStatusPayload(text);
            if (parsed) {
              setStatusMsg(parsed);
              if (parsed.online) setLastSeenAt(new Date().toISOString());
            }
          } else if (topic === topics.state) {
            const parsed = parseStatePayload(text);
            if (parsed) {
              setStateMsg(parsed);
              setLastSeenAt(new Date().toISOString());
              if (prevPumpOnRef.current && !parsed.pumpOn) {
                window.setTimeout(() => void refreshHistory(), 1500);
              }
              prevPumpOnRef.current = parsed.pumpOn;
            }
          } else if (topic === topics.config) {
            const parsed = parseConfigPayload(text);
            if (parsed) setReportedCfg(parsed);
          } else if (topic === topics.configDesired) {
            const parsed = parseConfigPayload(text);
            if (parsed) setDesiredCfg(parsed);
          }
        });
      } catch {
        if (!cancelled) {
          setMqttState("error");
          setMqttError("Gagal menghubungi server untuk konfigurasi MQTT.");
          setLoading(false);
        }
      }
    }

    void connectMqtt();

    return () => {
      cancelled = true;
      clientRef.current = null;
      client?.end(true);
    };
  }, [refreshHistory]);

  const { active: activeConfig, syncPending: configSyncPending } = useMemo(
    () => reconcileConfig(reportedCfg, desiredCfg),
    [reportedCfg, desiredCfg]
  );

  const device = useMemo(
    () =>
      buildDeviceSnapshot(
        deviceId,
        statusMsg,
        stateMsg,
        activeConfig,
        lastSeenAt
      ),
    [deviceId, statusMsg, stateMsg, activeConfig, lastSeenAt]
  );

  const sendCommand = useCallback(
    async (cmd: DeviceCommandInput): Promise<boolean> => {
      const client = clientRef.current;
      if (!client || mqttState !== "connected") {
        toast.error("Koneksi broker MQTT belum terhubung.");
        return false;
      }

      const topics = mqttTopics(deviceId);
      const nowSec = Math.floor(Date.now() / 1000);

      if (
        cmd.type === "START_MANUAL" ||
        cmd.type === "STOP_MANUAL" ||
        cmd.type === "EMERGENCY_STOP"
      ) {
        if (!device.isOnline) {
          toast.error(
            "Perangkat ESP32 sedang offline. Aksi pompa tidak dapat dikirim."
          );
          return false;
        }
        if (cmd.type === "START_MANUAL" && device.waterLow) {
          toast.error("Tangki air kosong — pompa manual diblokir.");
          return false;
        }

        const body = buildCommandPayload(cmd.type, user.name, nowSec);
        return await new Promise<boolean>((resolve) => {
          client.publish(topics.cmd, body, { qos: 1, retain: false }, (err) => {
            if (err) {
              toast.error("Gagal mengirim perintah ke EMQX.");
              resolve(false);
              return;
            }
            toast.success("Perintah dikirim ke ESP32.");
            resolve(true);
          });
        });
      }

      const nextCfg: SprayerConfigDTO =
        cmd.type === "SET_MODE"
          ? {
              mode: cmd.payload.mode,
              intervalDelaySec: device.intervalDelaySec,
              intervalActiveSec: device.intervalActiveSec,
              scheduleCount: device.scheduleCount,
              slots: device.scheduleSlots,
            }
          : cmd.payload;

      const body = buildDesiredConfigPayload(nextCfg, nowSec);
      return await new Promise<boolean>((resolve) => {
        client.publish(
          topics.configDesired,
          body,
          { qos: 1, retain: true },
          (err) => {
            if (err) {
              toast.error("Gagal menyimpan pengaturan ke EMQX.");
              resolve(false);
              return;
            }
            setDesiredCfg({ ...nextCfg, updatedAt: nowSec });
            toast.success(
              device.isOnline
                ? "Pengaturan dikirim ke ESP32."
                : "Pengaturan diantrekan — akan diterapkan saat ESP32 online."
            );
            resolve(true);
          }
        );
      });
    },
    [device, deviceId, mqttState, user.name]
  );

  const value: DeviceContextValue = {
    user,
    device,
    mqttState,
    mqttError,
    configSyncPending,
    recentTelemetry,
    recentCycles,
    loading,
    sendCommand,
    refreshHistory,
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
