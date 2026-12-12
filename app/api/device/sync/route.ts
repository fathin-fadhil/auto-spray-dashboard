import { NextResponse } from "next/server";
import { verifyDeviceApiKey } from "@/lib/sprayer/sync-helpers";
import { processDeviceSync } from "@/lib/sprayer/sync-service";
import { deviceSyncRequestSchema } from "@/lib/sprayer/validation";

export async function POST(request: Request) {
  const providedKey = request.headers.get("x-device-key");
  if (!verifyDeviceApiKey(providedKey, process.env.DEVICE_API_KEY)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized device key" },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const parsed = deviceSyncRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Validation failed",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  try {
    const result = await processDeviceSync(parsed.data);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    console.error("[api/device/sync] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
