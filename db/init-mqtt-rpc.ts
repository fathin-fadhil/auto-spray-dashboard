import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(fullPath);
  }
}

function resolveMigrationUrl(): string {
  const direct = process.env.DIRECT_URL;
  const pooled = process.env.DATABASE_URL;
  if (
    direct &&
    direct.includes(".supabase.co") &&
    pooled &&
    pooled.includes(".pooler.supabase.com")
  ) {
    return pooled.replace(":6543/", ":5432/");
  }
  return direct ?? pooled ?? "";
}

async function initMqttRpc() {
  const url = resolveMigrationUrl();
  if (!url) {
    throw new Error("Missing DIRECT_URL or DATABASE_URL in environment.");
  }

  const sqlPath = path.resolve(process.cwd(), "db/mqtt-rpc.sql");
  const ddl = fs.readFileSync(sqlPath, "utf8");

  const sql = postgres(url, { prepare: false, max: 1 });
  try {
    await sql.unsafe(ddl);
    console.log(
      "[db:init-rpc] Installed ingest_telemetry, record_spray_event, handle_device_disconnect and RLS."
    );
  } finally {
    await sql.end();
  }
}

initMqttRpc()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[db:init-rpc] Failed:", err);
    process.exit(1);
  });
