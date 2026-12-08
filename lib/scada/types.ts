export type SprayerMode = "OFF" | "INTERVAL" | "SCHEDULE";

export type TempZone = "LOLO" | "LO" | "NORMAL" | "HI" | "HIHI" | "FAULT";

export type AlarmTagName =
  | "temp_c"
  | "water_level"
  | "ds18b20_sensor"
  | "device_link";

export type AlarmType =
  | "LOLO"
  | "LO"
  | "HI"
  | "HIHI"
  | "DRY_RUN"
  | "SENSOR_FAULT"
  | "OFFLINE";

export type AlarmSeverity = "INFO" | "WARNING" | "CRITICAL";

export type AlarmStatus = "ACTIVATION" | "ACKNOWLEDGED" | "NORMALIZED";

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

export type SystemEventCategory =
  | "SYNC"
  | "CMD"
  | "ALARM"
  | "SPRAY"
  | "CONFIG"
  | "AUTH"
  | "SYSTEM";

export type SystemEventSeverity = "INFO" | "OK" | "WARN" | "ERROR";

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

export interface AlarmThresholds {
  loloThreshold: number;
  loThreshold: number;
  hiThreshold: number;
  hihiThreshold: number;
  hysteresis: number;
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
  tempC: number | null;
  tempValid: boolean;
  tempZone: TempZone;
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

export interface AlarmDTO {
  id: number;
  deviceId: string;
  tagName: AlarmTagName;
  alarmType: AlarmType;
  severity: AlarmSeverity;
  message: string;
  triggerValue: number | null;
  status: AlarmStatus;
  activatedAt: string;
  acknowledgedAt: string | null;
  acknowledgedByName?: string | null;
  normalizedAt: string | null;
}

export interface PendingCommandDTO {
  id: number;
  type: CommandType;
  status: CommandStatus;
  createdAt: string;
  resultMessage: string | null;
}

export interface TelemetryPointDTO {
  recordedAt: string;
  tempC: number | null;
  tempValid: boolean;
  tempZone: TempZone;
  waterLow: boolean;
  pumpOn: boolean;
  mode: SprayerMode;
}

export interface SystemEventDTO {
  id: number;
  category: SystemEventCategory;
  severity: SystemEventSeverity;
  message: string;
  actorName?: string | null;
  createdAt: string;
}

export interface LiveHmiResponse {
  device: DeviceSnapshotDTO;
  alarmConfig: AlarmThresholds;
  activeAlarms: AlarmDTO[];
  pendingCommands: PendingCommandDTO[];
  recentTelemetry: TelemetryPointDTO[];
  recentEvents: SystemEventDTO[];
  serverTime: string;
}

export type SimulatorWaveform = "MANUAL" | "SINE" | "RAMP" | "STEP";
