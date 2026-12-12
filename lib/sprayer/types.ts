export type SprayerMode = "OFF" | "INTERVAL" | "SCHEDULE";

export type CommandType =
  | "START_MANUAL"
  | "STOP_MANUAL"
  | "EMERGENCY_STOP"
  | "SET_MODE"
  | "UPDATE_CONFIG";

export type CommandStatus =
  | "PENDING"
  | "DELIVERED"
  | "ACKED"
  | "REJECTED"
  | "EXPIRED";

export type HardwareEventType =
  | "AUTO_STARTED"
  | "AUTO_FINISHED"
  | "MANUAL_STARTED"
  | "MANUAL_STOPPED"
  | "ABORTED_WATER_LOW"
  | "BLOCKED_WATER_LOW"
  | "EMERGENCY_STOPPED"
  | "LOCAL_CONFIG_CHANGED";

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
  timeSynced: boolean;
  deviceEpochTime: number | null;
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
  configChecksum: string | null;
  configSource: "DEVICE" | "WEB";
  configUpdatedAt: string;
}

export interface PendingCommandDTO {
  id: number;
  type: CommandType;
  status: CommandStatus;
  createdAt: string;
  resultMessage: string | null;
}

export interface TelemetryPointDTO {
  id?: number;
  recordedAt: string;
  tempC: number | null;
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

export interface LiveDeviceResponse {
  device: DeviceSnapshotDTO;
  pendingCommands: PendingCommandDTO[];
  recentTelemetry: TelemetryPointDTO[];
  recentCycles: SprayCycleDTO[];
  serverTime: string;
}
