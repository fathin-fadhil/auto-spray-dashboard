import { describe, expect, it } from "vitest";
import {
  computeAlarmTransitions,
  evaluateTempZone,
  shouldRecordTelemetry,
} from "@/lib/scada/alarm-engine";
import {
  applySimulatorCommand,
  createInitialSimulatorState,
  stepSimulatorState,
} from "@/lib/scada/simulator-engine";
import {
  alarmConfigSchema,
  commandCreateSchema,
  deviceSyncRequestSchema,
} from "@/lib/scada/validation";

const DEFAULT_CFG = {
  loloThreshold: 15,
  loThreshold: 20,
  hiThreshold: 35,
  hihiThreshold: 42,
  hysteresis: 0.5,
};

describe("SCADA 5-zone hysteresis alarm engine", () => {
  it("classifies all 5 zones and sensor fault accurately", () => {
    expect(evaluateTempZone(null, false, "NORMAL", DEFAULT_CFG)).toBe("FAULT");
    expect(evaluateTempZone(14.5, true, "NORMAL", DEFAULT_CFG)).toBe("LOLO");
    expect(evaluateTempZone(18.0, true, "NORMAL", DEFAULT_CFG)).toBe("LO");
    expect(evaluateTempZone(28.0, true, "NORMAL", DEFAULT_CFG)).toBe("NORMAL");
    expect(evaluateTempZone(36.0, true, "NORMAL", DEFAULT_CFG)).toBe("HI");
    expect(evaluateTempZone(43.0, true, "NORMAL", DEFAULT_CFG)).toBe("HIHI");
  });

  it("applies hysteresis deadband to prevent alarm chatter around threshold", () => {
    // Already in HI (>= 35), temp dips to 34.7 (still > 35 - 0.5 = 34.5) -> stays HI
    expect(evaluateTempZone(34.7, true, "HI", DEFAULT_CFG)).toBe("HI");
    // Drops below 34.5 -> returns to NORMAL
    expect(evaluateTempZone(34.4, true, "HI", DEFAULT_CFG)).toBe("NORMAL");
    // Already in LO (<= 20), rises to 20.3 (still < 20 + 0.5 = 20.5) -> stays LO
    expect(evaluateTempZone(20.3, true, "LO", DEFAULT_CFG)).toBe("LO");
    // Rises above 20.5 -> returns to NORMAL
    expect(evaluateTempZone(20.6, true, "LO", DEFAULT_CFG)).toBe("NORMAL");
  });

  it("normalizes HI and activates HIHI on direct escalation", () => {
    const res = computeAlarmTransitions(
      [{ tagName: "temp_c", alarmType: "HI" }],
      [
        {
          tagName: "temp_c",
          alarmType: "HIHI",
          severity: "CRITICAL",
          message: "Suhu sangat tinggi",
          triggerValue: 43.2,
        },
      ]
    );
    expect(res.toNormalize).toEqual([{ tagName: "temp_c", alarmType: "HI" }]);
    expect(res.toActivate).toHaveLength(1);
    expect(res.toActivate[0]?.alarmType).toBe("HIHI");
  });

  it("throttles historian telemetry writes cleanly", () => {
    const baseTime = 1_700_000_000_000;
    const last = {
      recordedAtMs: baseTime,
      pumpOn: false,
      waterLow: false,
      mode: "INTERVAL" as const,
      tempZone: "NORMAL" as const,
    };

    // Same state 5s later while idle -> skip
    expect(
      shouldRecordTelemetry(
        last,
        { pumpOn: false, waterLow: false, mode: "INTERVAL", tempZone: "NORMAL" },
        baseTime + 5_000
      )
    ).toBe(false);

    // Same state 31s later while idle -> record
    expect(
      shouldRecordTelemetry(
        last,
        { pumpOn: false, waterLow: false, mode: "INTERVAL", tempZone: "NORMAL" },
        baseTime + 31_000
      )
    ).toBe(true);

    // State changed 2s later -> record immediately
    expect(
      shouldRecordTelemetry(
        last,
        { pumpOn: true, waterLow: false, mode: "INTERVAL", tempZone: "NORMAL" },
        baseTime + 2_000
      )
    ).toBe(true);

    // Pumping 11s later -> record
    expect(
      shouldRecordTelemetry(
        { ...last, pumpOn: true },
        { pumpOn: true, waterLow: false, mode: "INTERVAL", tempZone: "NORMAL" },
        baseTime + 11_000
      )
    ).toBe(true);
  });
});

describe("SCADA Zod validation", () => {
  it("rejects out-of-range ESP32 config and inverted alarm thresholds", () => {
    expect(
      commandCreateSchema.safeParse({
        type: "UPDATE_CONFIG",
        payload: {
          mode: "INTERVAL",
          intervalDelaySec: 0,
          intervalActiveSec: 300,
          scheduleCount: 1,
          slots: [
            { hour: 7, minute: 0, activeSec: 300 },
            { hour: 17, minute: 0, activeSec: 300 },
            { hour: 12, minute: 0, activeSec: 300 },
            { hour: 20, minute: 0, activeSec: 300 },
          ],
        },
      }).success
    ).toBe(false);

    expect(
      alarmConfigSchema.safeParse({
        loloThreshold: 15,
        loThreshold: 36,
        hiThreshold: 35,
        hihiThreshold: 42,
        hysteresis: 0.5,
      }).success
    ).toBe(false);

    expect(
      deviceSyncRequestSchema.safeParse({
        deviceId: "SPRAYER-01",
        telemetry: {
          tempC: 28.5,
          tempValid: true,
          waterLow: false,
          pumpOn: false,
          sprayingActive: false,
          manualActive: false,
          mode: "INTERVAL",
          remainingSec: 1200,
          manualElapsedSec: 0,
          nextSlotIndex: -1,
          uptimeSec: 100,
          epochTime: 1796784000,
        },
        network: {
          ssid: "KebunWiFi",
          ip: "192.168.1.42",
          tzLabel: "WIB+07",
          tzOffsetSec: 25200,
          timeSynced: true,
        },
        config: {
          mode: "INTERVAL",
          intervalDelaySec: 3600,
          intervalActiveSec: 300,
          scheduleCount: 1,
          slots: [
            { hour: 7, minute: 0, activeSec: 300 },
            { hour: 17, minute: 0, activeSec: 300 },
            { hour: 12, minute: 0, activeSec: 300 },
            { hour: 20, minute: 0, activeSec: 300 },
          ],
          checksum: "abcd1234",
          localChanged: false,
        },
      }).success
    ).toBe(true);
  });
});

describe("Browser-only in-memory simulator engine", () => {
  it("enforces dry-run waterLow interlock and Emergency Stop -> OFF", () => {
    let sim = createInitialSimulatorState(DEFAULT_CFG);
    sim = { ...sim, waterLow: true };

    // Manual start blocked when waterLow === true
    const blocked = applySimulatorCommand(sim, { type: "START_MANUAL" });
    expect(blocked.pumpOn).toBe(false);
    expect(blocked.manualActive).toBe(false);

    // Refill water -> manual start succeeds
    const started = applySimulatorCommand(
      { ...sim, waterLow: false },
      { type: "START_MANUAL" }
    );
    expect(started.pumpOn).toBe(true);
    expect(started.manualActive).toBe(true);

    // Emergency stop turns pump off and sets mode OFF
    const stopped = applySimulatorCommand(started, { type: "EMERGENCY_STOP" });
    expect(stopped.pumpOn).toBe(false);
    expect(stopped.mode).toBe("OFF");

    // Step advances uptime & generates alarms when temp >= HIHI
    const highTemp = stepSimulatorState(
      { ...stopped, waveform: "MANUAL", manualTempC: 44.0 },
      1000,
      DEFAULT_CFG
    );
    expect(highTemp.tempZone).toBe("HIHI");
    expect(highTemp.alarms.some((a) => a.alarmType === "HIHI")).toBe(true);
  });
});
