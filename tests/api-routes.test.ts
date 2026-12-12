import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireApiSession: vi.fn(),
  ensureDevice: vi.fn(),
  processDeviceSync: vi.fn(),
  dbSelectResult: [] as unknown[],
}));

vi.mock("@/lib/auth-guard", () => ({
  requireApiSession: mocks.requireApiSession,
}));

vi.mock("@/lib/sprayer/sync-service", () => ({
  ensureDevice: mocks.ensureDevice,
  processDeviceSync: mocks.processDeviceSync,
}));

vi.mock("@/db", () => {
  const chain = {
    from: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => Promise.resolve(mocks.dbSelectResult),
  };
  return {
    db: {
      select: () => chain,
    },
  };
});

describe("Simplified IoT API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dbSelectResult = [];
    process.env.DEVICE_API_KEY = "test-device-key";
  });

  it("POST /api/device/sync rejects bad key (401) and accepts valid ESP32 payload (200)", async () => {
    const { POST } = await import("@/app/api/device/sync/route");

    const badRes = await POST(
      new Request("http://localhost:3000/api/device/sync", {
        method: "POST",
        headers: { "x-device-key": "wrong" },
        body: "{}",
      })
    );
    expect(badRes.status).toBe(401);

    mocks.processDeviceSync.mockResolvedValueOnce({
      ok: true,
      serverTime: 1_765_584_000,
      recommendedIntervalMs: 5000,
      commands: [],
    });

    const okRes = await POST(
      new Request("http://localhost:3000/api/device/sync", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-device-key": "test-device-key",
        },
        body: JSON.stringify({
          deviceId: "SPRAYER-01",
          firmwareVersion: "2.0.0",
          telemetry: {
            tempC: 28.5,
            tempValid: true,
            waterLow: false,
            pumpOn: false,
            sprayingActive: false,
            manualActive: false,
            mode: "OFF",
            remainingSec: 0,
            manualElapsedSec: 0,
            nextSlotIndex: -1,
            uptimeSec: 120,
            epochTime: 1_765_584_000,
          },
          config: {
            mode: "OFF",
            intervalDelaySec: 3600,
            intervalActiveSec: 300,
            scheduleCount: 1,
            slots: [
              { hour: 7, minute: 0, activeSec: 300 },
              { hour: 17, minute: 0, activeSec: 300 },
              { hour: 12, minute: 0, activeSec: 300 },
              { hour: 20, minute: 0, activeSec: 300 },
            ],
          },
        }),
      })
    );

    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.ok).toBe(true);
    expect(mocks.processDeviceSync).toHaveBeenCalledTimes(1);
  });

  it("POST /api/device/commands blocks START_MANUAL with 409 when offline or waterLow", async () => {
    const { POST } = await import("@/app/api/device/commands/route");
    mocks.requireApiSession.mockResolvedValue({
      id: "u1",
      name: "Admin",
      username: "admin",
      role: "admin",
    });

    // Offline device
    mocks.ensureDevice.mockResolvedValueOnce({
      id: "SPRAYER-01",
      lastSeenAt: new Date(Date.now() - 120_000),
      waterLow: false,
    });
    const offlineRes = await POST(
      new Request("http://localhost:3000/api/device/commands", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "START_MANUAL" }),
      })
    );
    expect(offlineRes.status).toBe(409);

    // Online but waterLow
    mocks.ensureDevice.mockResolvedValueOnce({
      id: "SPRAYER-01",
      lastSeenAt: new Date(),
      waterLow: true,
    });
    const dryRes = await POST(
      new Request("http://localhost:3000/api/device/commands", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "START_MANUAL" }),
      })
    );
    expect(dryRes.status).toBe(409);
  });

  it("GET /api/export/csv requires auth and falls back to telemetry CSV for unknown type", async () => {
    const { GET } = await import("@/app/api/export/csv/route");

    mocks.requireApiSession.mockResolvedValueOnce(null);
    const unauth = await GET(
      new Request("http://localhost:3000/api/export/csv?type=telemetry")
    );
    expect(unauth.status).toBe(401);

    mocks.requireApiSession.mockResolvedValueOnce({
      id: "u1",
      name: "Admin",
      username: "admin",
      role: "admin",
    });
    const res = await GET(
      new Request("http://localhost:3000/api/export/csv?type=alarms")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain(
      "autosprayer_telemetry_"
    );
    const body = await res.text();
    expect(body).not.toContain("Zona Suhu");
  });
});
