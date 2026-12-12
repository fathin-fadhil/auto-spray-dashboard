import { describe, expect, it } from "vitest";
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
import type { DeviceConfigPayload } from "@/lib/sprayer/types";

const BASE_SLOTS = [
  { hour: 7, minute: 0, activeSec: 300 },
  { hour: 17, minute: 0, activeSec: 300 },
  { hour: 12, minute: 0, activeSec: 300 },
  { hour: 20, minute: 0, activeSec: 300 },
];

describe("EMQX MQTT protocol parsers, builders, and config LWW reconciliation", () => {
  it("builds exact topic names for a device ID", () => {
    expect(mqttTopics("SPRAYER-01")).toEqual({
      status: "autosprayer/SPRAYER-01/status",
      state: "autosprayer/SPRAYER-01/state",
      config: "autosprayer/SPRAYER-01/config",
      configDesired: "autosprayer/SPRAYER-01/config/desired",
      cmd: "autosprayer/SPRAYER-01/cmd",
      telemetry: "autosprayer/SPRAYER-01/telemetry",
      events: "autosprayer/SPRAYER-01/events",
    });
  });

  it("safely returns null on malformed JSON or out-of-range fields", () => {
    expect(parseStatusPayload("{not json")).toBeNull();
    expect(parseStatusPayload("{}")).toBeNull();
    expect(parseStatePayload("bad")).toBeNull();
    expect(parseConfigPayload("{\"mode\":\"INVALID\"}")).toBeNull();
    expect(
      parseConfigPayload(
        JSON.stringify({
          mode: "SCHEDULE",
          intervalDelaySec: 0, // invalid (< 1)
          intervalActiveSec: 300,
          scheduleCount: 2,
          slots: BASE_SLOTS,
          updatedAt: 1_797_112_000,
        })
      )
    ).toBeNull();
  });

  it("parses valid status, state (including null tempC), and config payloads", () => {
    const status = parseStatusPayload(
      JSON.stringify({
        online: true,
        fw: "3.0.0",
        ssid: "KebunWiFi",
        ip: "192.168.1.42",
        tzLabel: "WIB+07",
        tzOffsetSec: 25200,
      })
    );
    expect(status?.online).toBe(true);
    expect(status?.ssid).toBe("KebunWiFi");

    const lwt = parseStatusPayload(JSON.stringify({ online: false }));
    expect(lwt?.online).toBe(false);

    const state = parseStatePayload(
      JSON.stringify({
        tempC: null,
        tempValid: false,
        waterLow: true,
        pumpOn: false,
        sprayingActive: false,
        manualActive: false,
        mode: "OFF",
        remainingSec: 0,
        manualElapsedSec: 0,
        nextSlotIndex: -1,
        uptimeSec: 120,
        ts: 1_797_112_000,
      })
    );
    expect(state?.tempC).toBeNull();
    expect(state?.tempValid).toBe(false);
    expect(state?.waterLow).toBe(true);

    const cfg = parseConfigPayload(
      JSON.stringify({
        mode: "SCHEDULE",
        intervalDelaySec: 3600,
        intervalActiveSec: 300,
        scheduleCount: 2,
        slots: BASE_SLOTS,
        updatedAt: 1_797_112_000,
      })
    );
    expect(cfg?.mode).toBe("SCHEDULE");
    expect(cfg?.updatedAt).toBe(1_797_112_000);
  });

  it("reconciles reported config vs desired config using UTC timestamp LWW", () => {
    const reported: DeviceConfigPayload = {
      mode: "OFF",
      intervalDelaySec: 3600,
      intervalActiveSec: 300,
      scheduleCount: 1,
      slots: BASE_SLOTS,
      updatedAt: 1_797_112_000,
    };
    const newerDesired: DeviceConfigPayload = {
      ...reported,
      mode: "SCHEDULE",
      scheduleCount: 2,
      updatedAt: 1_797_112_100,
    };
    const olderDesired: DeviceConfigPayload = {
      ...reported,
      mode: "INTERVAL",
      updatedAt: 1_797_111_900,
    };

    expect(reconcileConfig(reported, newerDesired)).toEqual({
      active: newerDesired,
      syncPending: true,
    });
    expect(reconcileConfig(reported, olderDesired)).toEqual({
      active: reported,
      syncPending: false,
    });
    expect(reconcileConfig(reported, { ...newerDesired, updatedAt: reported.updatedAt })).toEqual({
      active: reported,
      syncPending: false,
    });
    expect(reconcileConfig(null, newerDesired)).toEqual({
      active: newerDesired,
      syncPending: true,
    });
  });

  it("builds exact command and desired config JSON payloads and composes DeviceSnapshotDTO", () => {
    const cmdJson = JSON.parse(
      buildCommandPayload("START_MANUAL", "Administrator", 1_797_112_000)
    );
    expect(cmdJson).toEqual({
      type: "START_MANUAL",
      actor: "Administrator",
      ts: 1_797_112_000,
    });

    const desiredJson = JSON.parse(
      buildDesiredConfigPayload(
        {
          mode: "INTERVAL",
          intervalDelaySec: 1800,
          intervalActiveSec: 120,
          scheduleCount: 1,
          slots: BASE_SLOTS,
        },
        1_797_112_500
      )
    );
    expect(desiredJson.mode).toBe("INTERVAL");
    expect(desiredJson.updatedAt).toBe(1_797_112_500);
    expect(desiredJson.slots).toHaveLength(4);

    const snap = buildDeviceSnapshot(
      "SPRAYER-01",
      { online: true, fw: "3.0.0", ssid: "KebunWiFi", ip: "192.168.1.42" },
      {
        tempC: 29.4,
        tempValid: true,
        waterLow: false,
        pumpOn: true,
        sprayingActive: true,
        manualActive: false,
        mode: "SCHEDULE",
        remainingSec: 250,
        manualElapsedSec: 0,
        nextSlotIndex: 0,
        uptimeSec: 500,
      },
      {
        mode: "SCHEDULE",
        intervalDelaySec: 3600,
        intervalActiveSec: 300,
        scheduleCount: 2,
        slots: BASE_SLOTS,
        updatedAt: 1_797_112_000,
      },
      "2026-12-13T00:00:00.000Z"
    );
    expect(snap.isOnline).toBe(true);
    expect(snap.pumpOn).toBe(true);
    expect(snap.scheduleCount).toBe(2);
    expect(snap.wifiSsid).toBe("KebunWiFi");
  });
});
