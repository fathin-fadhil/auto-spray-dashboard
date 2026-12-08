import { defineConfig } from "drizzle-kit";
import fs from "node:fs";
import path from "node:path";

// Load .env.local or .env when running drizzle-kit CLI
for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(fullPath);
  }
}

function resolveMigrationUrl(): string {
  const direct = process.env.DIRECT_URL;
  const pooled = process.env.DATABASE_URL;
  // Supabase direct db.*.supabase.co hosts are IPv6-only on free tier;
  // fall back to the IPv4 Session Pooler (port 5432 on *.pooler.supabase.com) when available.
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

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: resolveMigrationUrl(),
  },
});
