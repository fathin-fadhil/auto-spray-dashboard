export type SprayerMode = "OFF" | "INTERVAL" | "SCHEDULE";

export type MqttConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "unconfigured"
  | "error";

export type RealtimeCommandType =
  | "START_MANUAL"
  | "STOP_MANUAL"
  | "EMERGENCY_STOP";

export interface ScheduleSlotDTO {
  hour: number;
  minute: number;
  activeSec: number;
}

export interface SprayerConfigDTO {
  mode: SprayerMode;
  intervalDelaySec: number;
  intervalActiveSec: number;
  scheduleCount: number;
  slots: ScheduleSlotDTO[];
}

export interface DeviceStatusPayload {
  online: boolean;
  fw?: string;
  ssid?: string;
  ip?: string;
  tzLabel?: string;
  tzOffsetSec?: number;
}

export interface DeviceStatePayload {
  tempC: number | null;
  tempValid: boolean;
  waterLow: boolean;
  pumpOn: boolean;
  sprayingActive: boolean;
  manualActive: boolean;
  mode: SprayerMode;
  remainingSec: number;
  manualElapsedSec: number;
  nextSlotIndex: number;
  uptimeSec: number;
  ts?: number;
}

export interface DeviceConfigPayload extends SprayerConfigDTO {
  updatedAt: number;
}

export interface DeviceSnapshotDTO {
  id: string;
  name: string;
  isOnline: boolean;
  lastSeenAt: string | null;
  firmwareVersion: string | null;
  wifiSsid: string | null;
  ipAddress: string | null;
  tzLabel: string;
  tzOffsetSec: number;
  tempC: number | null;
  tempValid: boolean;
  waterLow: boolean;
  pumpOn: boolean;
  sprayingActive: boolean;
  manualActive: boolean;
  mode: SprayerMode;
  remainingSec: number;
  manualElapsedSec: number;
  nextSlotIndex: number;
  uptimeSec: number;
  intervalDelaySec: number;
  intervalActiveSec: number;
  scheduleCount: number;
  scheduleSlots: ScheduleSlotDTO[];
  configUpdatedAt: number;
}

export interface TelemetryPointDTO {
  id?: number;
  recordedAt: string;
  tempC: number | null;
  tempMinC?: number | null;
  tempMaxC?: number | null;
  sampleCount?: number;
  tempValid: boolean;
  waterLow: boolean;
  pumpOn: boolean;
  mode: SprayerMode;
  uptimeSec?: number;
}

export interface SprayCycleDTO {
  id: number;
  triggerSource: string;
  triggeredByName: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  startTempC: number | null;
  endTempC: number | null;
  outcome: string;
}

export interface MqttClientConfigResponse {
  brokerUrl: string;
  username: string;
  password: string;
  deviceId: string;
  clientId: string;
}
