import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { DEFAULT_DEVICE_ID } from "@/db/schema";
import { requireApiSession } from "@/lib/auth-guard";
import type { MqttClientConfigResponse } from "@/lib/sprayer/types";

export async function GET() {
  const sessionUser = await requireApiSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const brokerUrl = process.env.EMQX_WSS_URL?.trim();
  const username = process.env.EMQX_WEB_USERNAME?.trim();
  const password = process.env.EMQX_WEB_PASSWORD?.trim();

  if (!brokerUrl || !username || !password) {
    return NextResponse.json(
      { error: "Konfigurasi broker MQTT (EMQX) belum diatur di server." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const safeUser = sessionUser.username
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 16);
  const rand = crypto.randomBytes(4).toString("hex");
  const payload: MqttClientConfigResponse = {
    brokerUrl,
    username,
    password,
    deviceId: DEFAULT_DEVICE_ID,
    clientId: `web_${safeUser || "user"}_${rand}`,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
