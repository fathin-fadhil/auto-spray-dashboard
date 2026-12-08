import { desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { systemEvents, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { requireApiAdmin } from "@/lib/auth-guard";
import {
  USERNAME_REGEX,
  normalizeUsername,
  synthesizeUserEmail,
} from "@/lib/auth-helpers";

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(
      USERNAME_REGEX,
      "Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung)."
    ),
  name: z.string().trim().min(2, "Nama minimal 2 karakter.").max(80),
  password: z.string().min(6, "Kata sandi minimal 6 karakter.").max(128),
  role: z.enum(["admin", "user"]).default("user"),
});

export async function GET() {
  const adminUser = await requireApiAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rows = await db
    .select({
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
    })
    .from(user)
    .orderBy(desc(user.createdAt));

  return NextResponse.json({
    users: rows.map((r) => ({
      id: r.id,
      username: r.username ?? "",
      name: r.name,
      role: r.role === "admin" ? "admin" : "user",
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  const adminUser = await requireApiAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body JSON tidak valid." }, { status: 400 });
  }

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pengguna tidak valid." },
      { status: 400 }
    );
  }

  const normalized = normalizeUsername(parsed.data.username);
  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.username, normalized))
    .limit(1);

  if (existing.length > 0) {
    return NextResponse.json(
      { error: `Username "${normalized}" sudah digunakan.` },
      { status: 409 }
    );
  }

  try {
    const created = await auth.api.createUser({
      headers: await headers(),
      body: {
        email: synthesizeUserEmail(normalized),
        password: parsed.data.password,
        name: parsed.data.name,
        role: parsed.data.role,
        data: {
          username: normalized,
          displayUsername: parsed.data.username,
        },
      },
    });

    await db.insert(systemEvents).values({
      category: "AUTH",
      severity: "OK",
      message: `Admin ${adminUser.name} menambahkan pengguna "${normalized}" (peran: ${parsed.data.role}).`,
      actorUserId: adminUser.id,
    });

    return NextResponse.json(
      {
        ok: true,
        user: {
          id: created.user.id,
          username: normalized,
          name: created.user.name,
          role: parsed.data.role,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[api/admin/users] Create error:", err);
    return NextResponse.json(
      { error: "Gagal membuat pengguna baru." },
      { status: 500 }
    );
  }
}
