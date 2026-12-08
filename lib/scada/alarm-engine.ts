import type {
  AlarmSeverity,
  AlarmTagName,
  AlarmThresholds,
  AlarmType,
  SprayerMode,
  TempZone,
} from "./types";

export interface OpenAlarmKey {
  tagName: AlarmTagName;
  alarmType: AlarmType;
}

export interface ActiveAlarmCondition {
  tagName: AlarmTagName;
  alarmType: AlarmType;
  severity: AlarmSeverity;
  message: string;
  triggerValue: number | null;
}

export interface TelemetryLogSummary {
  recordedAtMs: number;
  pumpOn: boolean;
  waterLow: boolean;
  mode: SprayerMode;
  tempZone: TempZone;
}

export interface TelemetrySample {
  pumpOn: boolean;
  waterLow: boolean;
  mode: SprayerMode;
  tempZone: TempZone;
}

/**
 * Evaluates 5-zone temperature band with deadband hysteresis so sensor jitter
 * near a threshold does not cause rapid alarm flapping.
 */
export function evaluateTempZone(
  tempC: number | null,
  tempValid: boolean,
  prevZone: TempZone,
  cfg: AlarmThresholds
): TempZone {
  if (!tempValid || tempC === null || Number.isNaN(tempC)) {
    return "FAULT";
  }

  const h = Math.max(0, cfg.hysteresis);

  // Check extreme outer bands first (always escalate immediately)
  if (tempC >= cfg.hihiThreshold) return "HIHI";
  if (tempC <= cfg.loloThreshold) return "LOLO";

  // Hold HIHI until temp drops below hihiThreshold - h
  if (prevZone === "HIHI" && tempC > cfg.hihiThreshold - h) {
    return "HIHI";
  }

  // Hold LOLO until temp rises above loloThreshold + h
  if (prevZone === "LOLO" && tempC < cfg.loloThreshold + h) {
    return "LOLO";
  }

  // Check HI / LO entry
  if (tempC >= cfg.hiThreshold) return "HI";
  if (tempC <= cfg.loThreshold) return "LO";

  // Hold HI until temp drops below hiThreshold - h
  if (prevZone === "HI" && tempC > cfg.hiThreshold - h) {
    return "HI";
  }

  // Hold LO until temp rises above loThreshold + h
  if (prevZone === "LO" && tempC < cfg.loThreshold + h) {
    return "LO";
  }

  return "NORMAL";
}

export function buildCurrentAlarmConditions(params: {
  tempC: number | null;
  tempValid: boolean;
  tempZone: TempZone;
  waterLow: boolean;
}): ActiveAlarmCondition[] {
  const conditions: ActiveAlarmCondition[] = [];

  if (params.waterLow) {
    conditions.push({
      tagName: "water_level",
      alarmType: "DRY_RUN",
      severity: "CRITICAL",
      message:
        "Tangki kosong (AIR HABIS) — interlock memblokir pompa untuk mencegah dry-run.",
      triggerValue: 0,
    });
  }

  if (!params.tempValid || params.tempC === null) {
    conditions.push({
      tagName: "ds18b20_sensor",
      alarmType: "SENSOR_FAULT",
      severity: "WARNING",
      message:
        "Sensor suhu DS18B20 tidak terbaca (T:ERR). Periksa kabel dan resistor pull-up 4.7kΩ.",
      triggerValue: null,
    });
  } else if (params.tempZone === "HIHI") {
    conditions.push({
      tagName: "temp_c",
      alarmType: "HIHI",
      severity: "CRITICAL",
      message: `Suhu sangat tinggi (${params.tempC.toFixed(1)}°C) melewati batas kritis HiHi.`,
      triggerValue: params.tempC,
    });
  } else if (params.tempZone === "HI") {
    conditions.push({
      tagName: "temp_c",
      alarmType: "HI",
      severity: "WARNING",
      message: `Suhu tinggi (${params.tempC.toFixed(1)}°C) memasuki zona peringatan Hi.`,
      triggerValue: params.tempC,
    });
  } else if (params.tempZone === "LO") {
    conditions.push({
      tagName: "temp_c",
      alarmType: "LO",
      severity: "WARNING",
      message: `Suhu rendah (${params.tempC.toFixed(1)}°C) memasuki zona peringatan Lo.`,
      triggerValue: params.tempC,
    });
  } else if (params.tempZone === "LOLO") {
    conditions.push({
      tagName: "temp_c",
      alarmType: "LOLO",
      severity: "CRITICAL",
      message: `Suhu sangat rendah (${params.tempC.toFixed(1)}°C) melewati batas kritis LoLo.`,
      triggerValue: params.tempC,
    });
  }

  return conditions;
}

export function computeAlarmTransitions(
  openAlarms: OpenAlarmKey[],
  nextConditions: ActiveAlarmCondition[]
): {
  toActivate: ActiveAlarmCondition[];
  toNormalize: OpenAlarmKey[];
} {
  const keyOf = (t: AlarmTagName, a: AlarmType) => `${t}::${a}`;
  const openSet = new Set(openAlarms.map((o) => keyOf(o.tagName, o.alarmType)));
  const nextSet = new Set(
    nextConditions.map((c) => keyOf(c.tagName, c.alarmType))
  );

  const toActivate = nextConditions.filter(
    (c) => !openSet.has(keyOf(c.tagName, c.alarmType))
  );
  const toNormalize = openAlarms.filter(
    (o) => !nextSet.has(keyOf(o.tagName, o.alarmType))
  );

  return { toActivate, toNormalize };
}

/**
 * Throttles telemetry_logs writes:
 * - Always record on state/zone change
 * - Record every >= 10s while pump is ON
 * - Record every >= 30s while idle
 */
export function shouldRecordTelemetry(
  lastLog: TelemetryLogSummary | null,
  current: TelemetrySample,
  nowMs: number
): boolean {
  if (!lastLog) return true;

  if (
    lastLog.pumpOn !== current.pumpOn ||
    lastLog.waterLow !== current.waterLow ||
    lastLog.mode !== current.mode ||
    lastLog.tempZone !== current.tempZone
  ) {
    return true;
  }

  const elapsedMs = nowMs - lastLog.recordedAtMs;
  const thresholdMs = current.pumpOn ? 10_000 : 30_000;
  return elapsedMs >= thresholdMs;
}
