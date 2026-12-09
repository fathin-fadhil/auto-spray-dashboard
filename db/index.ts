import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  pgClient?: ReturnType<typeof postgres>;
};

function getPgClient() {
  if (globalForDb.pgClient) return globalForDb.pgClient;
  const connectionString =
    process.env.DATABASE_URL ??
    "postgresql://postgres:postgres@localhost:5432/postgres";
  // prepare: false is required for Supabase Transaction Pooler (port 6543)
  const client = postgres(connectionString, {
    prepare: false,
    max: process.env.NODE_ENV === "production" ? 5 : 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  if (process.env.NODE_ENV !== "production") {
    globalForDb.pgClient = client;
  }
  return client;
}

export const db = drizzle(getPgClient(), { schema });
export type Database = typeof db;
