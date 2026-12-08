import {
  buildCurrentAlarmConditions,
  computeAlarmTransitions,
  evaluateTempZone,
} from "./alarm-engine";
import type {
  AlarmDTO,
  AlarmThresholds,
  ScheduleSlotDTO,
  SimulatorWaveform,
  SprayerConfigDTO,
  SprayerMode,
  SystemEventDTO,
  TelemetryPointDTO,
  TempZone,
} from "./types";

export interface SimulatorState {
  waveform: SimulatorWaveform;
  manualTempC: number;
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
  uptimeSec: number;
  intervalDelaySec: number;
  intervalActiveSec: number;
  scheduleCount: number;
  scheduleSlots: ScheduleSlotDTO[];
  tickCount: number;
  nextAlarmId: number;
  nextEventId: number;
  alarms: AlarmDTO[];
  trend: TelemetryPointDTO[];
  events: SystemEventDTO[];
}

export type SimulatorCommand =
  | { type: "START_MANUAL" }
  | { type: "STOP_MANUAL" }
  | { type: "EMERGENCY_STOP" }
  | { type: "SET_MODE"; mode: SprayerMode }
  | { type: "UPDATE_CONFIG"; config: SprayerConfigDTO }
  | { type: "ACK_ALARM"; alarmId: number; actorName: string }
  | { type: "ACK_ALL"; actorName: string };

const DEFAULT_SLOTS: ScheduleSlotDTO[] = [
  { hour: 7, minute: 0, activeSec: 300 },
  { hour: 17, minute: 0, activeSec: 300 },
  { hour: 12, minute: 0, activeSec: 300 },
  { hour: 20, minute: 0, activeSec: 300 },
];

export function createInitialSimulatorState(
  alarmCfg: AlarmThresholds
): SimulatorState {
  const initialTemp = 28.5;
  const zone = evaluateTempZone(initialTemp, true, "NORMAL", alarmCfg);
  const nowIso = new Date().toISOString();
  return {
    waveform: "MANUAL",
    manualTempC: initialTemp,
    tempC: initialTemp,
    tempValid: true,
    tempZone: zone,
    waterLow: false,
    pumpOn: false,
    sprayingActive: false,
    manualActive: false,
    mode: "INTERVAL",
    remainingSec: 1800,
    manualElapsedSec: 0,
    uptimeSec: 120,
    intervalDelaySec: 3600,
    intervalActiveSec: 300,
    scheduleCount: 2,
    scheduleSlots: DEFAULT_SLOTS,
    tickCount: 0,
    nextAlarmId: 1,
    nextEventId: 2,
    alarms: [],
    trend: [
      {
        recordedAt: nowIso,
        tempC: initialTemp,
        tempValid: true,
        tempZone: zone,
        waterLow: false,
        pumpOn: false,
        mode: "INTERVAL",
      },
    ],
    events: [
      {
        id: 1,
        category: "SYSTEM",
        severity: "INFO",
        message: "Mode Simulasi Lokal aktif (in-memory, tidak disimpan ke DB).",
        createdAt: nowIso,
      },
    ],
  };
}

function appendEvent(
  state: SimulatorState,
  category: SystemEventDTO["category"],
  severity: SystemEventDTO["severity"],
  message: string
): { events: SystemEventDTO[]; nextEventId: number } {
  const entry: SystemEventDTO = {
    id: state.nextEventId,
    category,
    severity,
    message,
    createdAt: new Date().toISOString(),
  };
  return {
    events: [entry, ...state.events].slice(0, 40),
    nextEventId: state.nextEventId + 1,
  };
}

function computeWaveformTemp(
  waveform: SimulatorWaveform,
  manualTempC: number,
  tickCount: number
): number {
  switch (waveform) {
    case "SINE": {
      // Smooth wave 12°C..46°C over 60 ticks to cross all 5 alarm zones
      const val = 29 + 17 * Math.sin((tickCount * Math.PI) / 30);
      return Math.round(val * 10) / 10;
    }
    case "RAMP": {
      const val = 10 + ((tickCount * 1.2) % 38);
      return Math.round(val * 10) / 10;
    }
    case "STEP": {
      const steps = [28.0, 37.5, 44.0, 26.0, 17.5, 13.0];
      return steps[Math.floor(tickCount / 6) % steps.length] ?? 28.0;
    }
    case "MANUAL":
    default:
      return Math.round(manualTempC * 10) / 10;
  }
}

export function stepSimulatorState(
  state: SimulatorState,
  dtMs: number,
  alarmCfg: AlarmThresholds
): SimulatorState {
  const dtSec = Math.max(1, Math.round(dtMs / 1000));
  const nextTick = state.tickCount + 1;
  const nowIso = new Date().toISOString();

  const nextTemp = state.tempValid
    ? computeWaveformTemp(state.waveform, state.manualTempC, nextTick)
    : null;
  const nextZone = evaluateTempZone(
    nextTemp,
    state.tempValid,
    state.tempZone,
    alarmCfg
  );

  let pumpOn = state.pumpOn;
  let sprayingActive = state.sprayingActive;
  let manualActive = state.manualActive;
  let remainingSec = state.remainingSec;
  let manualElapsedSec = state.manualElapsedSec;
  let events = state.events;
  let nextEventId = state.nextEventId;

  // Enforce dry-run safety interlock identically to ESP32 firmware
  if (state.waterLow && pumpOn) {
    pumpOn = false;
    sprayingActive = false;
    manualActive = false;
    manualElapsedSec = 0;
    remainingSec = state.intervalDelaySec;
    const ev = appendEvent(
      { ...state, events, nextEventId },
      "ALARM",
      "ERROR",
      "[SIM] Pompa dihentikan otomatis: AIR HABIS (interlock dry-run)."
    );
    events = ev.events;
    nextEventId = ev.nextEventId;
  } else if (manualActive) {
    manualElapsedSec += dtSec;
    if (manualElapsedSec >= 3600) {
      pumpOn = false;
      manualActive = false;
      manualElapsedSec = 0;
      remainingSec = state.intervalDelaySec;
    }
  } else if (state.mode === "INTERVAL") {
    if (sprayingActive) {
      remainingSec = Math.max(0, remainingSec - dtSec);
      if (remainingSec === 0) {
        sprayingActive = false;
        pumpOn = false;
        remainingSec = state.intervalDelaySec;
      }
    } else {
      remainingSec = Math.max(0, remainingSec - dtSec);
      if (remainingSec === 0) {
        if (state.waterLow) {
          remainingSec = state.intervalDelaySec;
        } else {
          sprayingActive = true;
          pumpOn = true;
          remainingSec = state.intervalActiveSec;
        }
      }
    }
  }

  // Evaluate in-memory ISA alarm lifecycle
  const openAlarms = state.alarms.filter((a) => a.status !== "NORMALIZED");
  const nextConditions = buildCurrentAlarmConditions({
    tempC: nextTemp,
    tempValid: state.tempValid,
    tempZone: nextZone,
    waterLow: state.waterLow,
  });

  const { toActivate, toNormalize } = computeAlarmTransitions(
    openAlarms.map((a) => ({ tagName: a.tagName, alarmType: a.alarmType })),
    nextConditions
  );

  let nextAlarmId = state.nextAlarmId;
  const normalizeSet = new Set(
    toNormalize.map((n) => `${n.tagName}::${n.alarmType}`)
  );

  let updatedAlarms = state.alarms.map((a) => {
    if (
      a.status !== "NORMALIZED" &&
      normalizeSet.has(`${a.tagName}::${a.alarmType}`)
    ) {
      return { ...a, status: "NORMALIZED" as const, normalizedAt: nowIso };
    }
    return a;
  });

  for (const cond of toActivate) {
    const newAlarm: AlarmDTO = {
      id: nextAlarmId++,
      deviceId: "SPRAYER-01",
      tagName: cond.tagName,
      alarmType: cond.alarmType,
      severity: cond.severity,
      message: cond.message,
      triggerValue: cond.triggerValue,
      status: "ACTIVATION",
      activatedAt: nowIso,
      acknowledgedAt: null,
      normalizedAt: null,
    };
    updatedAlarms = [newAlarm, ...updatedAlarms].slice(0, 50);
    const ev = appendEvent(
      { ...state, events, nextEventId },
      "ALARM",
      cond.severity === "CRITICAL" ? "ERROR" : "WARN",
      `[SIM] Alarm ${cond.alarmType}: ${cond.message}`
    );
    events = ev.events;
    nextEventId = ev.nextEventId;
  }

  const point: TelemetryPointDTO = {
    recordedAt: nowIso,
    tempC: nextTemp,
    tempValid: state.tempValid,
    tempZone: nextZone,
    waterLow: state.waterLow,
    pumpOn,
    mode: state.mode,
  };

  return {
    ...state,
    tempC: nextTemp,
    tempZone: nextZone,
    pumpOn,
    sprayingActive,
    manualActive,
    remainingSec,
    manualElapsedSec,
    uptimeSec: state.uptimeSec + dtSec,
    tickCount: nextTick,
    nextAlarmId,
    nextEventId,
    alarms: updatedAlarms,
    trend: [...state.trend, point].slice(-120),
    events,
  };
}

export function applySimulatorCommand(
  state: SimulatorState,
  cmd: SimulatorCommand
): SimulatorState {
  const nowIso = new Date().toISOString();

  switch (cmd.type) {
    case "START_MANUAL": {
      if (state.waterLow) {
        const ev = appendEvent(
          state,
          "CMD",
          "WARN",
          "[SIM] Pompa manual ditolak: AIR HABIS."
        );
        return { ...state, ...ev };
      }
      const ev = appendEvent(
        state,
        "SPRAY",
        "OK",
        "[SIM] Pompa manual dinyalakan."
      );
      return {
        ...state,
        ...ev,
        pumpOn: true,
        sprayingActive: false,
        manualActive: true,
        manualElapsedSec: 0,
      };
    }

    case "STOP_MANUAL": {
      const ev = appendEvent(
        state,
        "SPRAY",
        "INFO",
        "[SIM] Pompa manual dimatikan."
      );
      return {
        ...state,
        ...ev,
        pumpOn: false,
        manualActive: false,
        manualElapsedSec: 0,
        remainingSec: state.intervalDelaySec,
      };
    }

    case "EMERGENCY_STOP": {
      const ev = appendEvent(
        state,
        "ALARM",
        "ERROR",
        "[SIM] EMERGENCY STOP diaktifkan — pompa mati & mode berubah ke MATI."
      );
      return {
        ...state,
        ...ev,
        pumpOn: false,
        sprayingActive: false,
        manualActive: false,
        manualElapsedSec: 0,
        mode: "OFF",
        remainingSec: 0,
      };
    }

    case "SET_MODE": {
      const ev = appendEvent(
        state,
        "CONFIG",
        "OK",
        `[SIM] Mode operasi diubah ke ${cmd.mode}.`
      );
      return {
        ...state,
        ...ev,
        mode: cmd.mode,
        sprayingActive: false,
        pumpOn: state.manualActive,
        remainingSec:
          cmd.mode === "INTERVAL" ? state.intervalDelaySec : 0,
      };
    }

    case "UPDATE_CONFIG": {
      const ev = appendEvent(
        state,
        "CONFIG",
        "OK",
        `[SIM] Konfigurasi diperbarui (mode ${cmd.config.mode}).`
      );
      return {
        ...state,
        ...ev,
        mode: cmd.config.mode,
        intervalDelaySec: cmd.config.intervalDelaySec,
        intervalActiveSec: cmd.config.intervalActiveSec,
        scheduleCount: cmd.config.scheduleCount,
        scheduleSlots: cmd.config.slots,
        sprayingActive: false,
        pumpOn: state.manualActive,
        remainingSec:
          cmd.config.mode === "INTERVAL" ? cmd.config.intervalDelaySec : 0,
      };
    }

    case "ACK_ALARM": {
      const updated = state.alarms.map((a) =>
        a.id === cmd.alarmId && a.status === "ACTIVATION"
          ? {
              ...a,
              status: "ACKNOWLEDGED" as const,
              acknowledgedAt: nowIso,
              acknowledgedByName: cmd.actorName,
            }
          : a
      );
      const ev = appendEvent(
        state,
        "ALARM",
        "OK",
        `[SIM] Alarm #${cmd.alarmId} dikonfirmasi (ACK) oleh ${cmd.actorName}.`
      );
      return { ...state, ...ev, alarms: updated };
    }

    case "ACK_ALL": {
      const updated = state.alarms.map((a) =>
        a.status === "ACTIVATION"
          ? {
              ...a,
              status: "ACKNOWLEDGED" as const,
              acknowledgedAt: nowIso,
              acknowledgedByName: cmd.actorName,
            }
          : a
      );
      const ev = appendEvent(
        state,
        "ALARM",
        "OK",
        `[SIM] Semua alarm aktif dikonfirmasi (ACK) oleh ${cmd.actorName}.`
      );
      return { ...state, ...ev, alarms: updated };
    }
  }
}
