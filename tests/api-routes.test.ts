import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireApiSession: vi.fn(),
  dbSelectResult: [] as unknown[],
}));

vi.mock("@/lib/auth-guard", () => ({
  requireApiSession: mocks.requireApiSession,
}));

vi.mock("@/db", () => {
  const chain = {
    from: () => chain,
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

describe("EMQX MQTT config & History API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dbSelectResult = [];
    delete process.env.EMQX_WSS_URL;
    delete process.env.EMQX_WEB_USERNAME;
    delete process.env.EMQX_WEB_PASSWORD;
  });

  it("GET /api/mqtt/config returns 401 unauthenticated, 503 unconfigured, 200 with unique clientId", async () => {
    const { GET } = await import("@/app/api/mqtt/config/route");

    mocks.requireApiSession.mockResolvedValueOnce(null);
    const unauth = await GET();
    expect(unauth.status).toBe(401);

    mocks.requireApiSession.mockResolvedValue({
      id: "u1",
      name: "Admin",
      username: "admin",
      role: "admin",
    });

    const missing = await GET();
    expect(missing.status).toBe(503);

    process.env.EMQX_WSS_URL = "wss://demo.emqxsl.com:8084/mqtt";
    process.env.EMQX_WEB_USERNAME = "web_dashboard";
    process.env.EMQX_WEB_PASSWORD = "secret-password";

    const ok1 = await GET();
    const ok2 = await GET();
    expect(ok1.status).toBe(200);
    expect(ok1.headers.get("Cache-Control")).toContain("no-store");
    const j1 = await ok1.json();
    const j2 = await ok2.json();
    expect(j1.brokerUrl).toBe("wss://demo.emqxsl.com:8084/mqtt");
    expect(j1.username).toBe("web_dashboard");
    expect(j1.deviceId).toBe("SPRAYER-01");
    expect(j1.clientId).toMatch(/^web_admin_/);
    expect(j1.clientId).not.toBe(j2.clientId);
  });

  it("GET /api/export/csv requires auth and includes 2-min averaging columns on telemetry export", async () => {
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
      new Request("http://localhost:3000/api/export/csv?type=telemetry")
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Suhu Rata-rata (C)");
    expect(body).toContain("Suhu Min (C)");
    expect(body).toContain("Suhu Max (C)");
    expect(body).toContain("Jumlah Sampel");
  });
});
