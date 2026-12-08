import { count, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { systemEvents, user } from "@/db/schema";
import { validateAdminUserMutation } from "@/lib/admin-guards";
import { auth } from "@/lib/auth";
import { requireApiAdmin } from "@/lib/auth-guard";

const patchUserSchema = z.object({
  role: z.enum(["admin", "user"]).optional(),
  password: z.string().min(6, "Kata sandi minimal 6 karakter.").max(128).optional(),
  name: z.string().trim().min(2).max(80).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const adminUser = await requireApiAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body JSON tidak valid." }, { status: 400 });
  }

  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pembaruan tidak valid." },
      { status: 400 }
    );
  }

  const [target] = await db
    .select()
    .from(user)
    .where(eq(user.id, id))
    .limit(1);

  if (!target) {
    return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
  }

  if (parsed.data.role && parsed.data.role !== target.role) {
    const [{ value: adminCount }] = await db
      .select({ value: count() })
      .from(user)
      .where(eq(user.role, "admin"));

    const check = validateAdminUserMutation({
      action: "CHANGE_ROLE",
      actorUserId: adminUser.id,
      targetUserId: target.id,
      targetCurrentRole: target.role,
      nextRole: parsed.data.role,
      totalAdminCount: Number(adminCount),
    });

    if (!check.ok) {
      return NextResponse.json({ error: check.reason }, { status: 400 });
    }

    await auth.api.setRole({
      headers: await headers(),
      body: { userId: target.id, role: parsed.data.role },
    });
  }

  if (parsed.data.password) {
    await auth.api.setUserPassword({
      headers: await headers(),
      body: { userId: target.id, newPassword: parsed.data.password },
    });
  }

  if (parsed.data.name) {
    await db
      .update(user)
      .set({ name: parsed.data.name, updatedAt: new Date() })
      .where(eq(user.id, target.id));
  }

  await db.insert(systemEvents).values({
    category: "AUTH",
    severity: "INFO",
    message: `Admin ${adminUser.name} memperbarui akun "${target.username ?? target.name}".`,
    actorUserId: adminUser.id,
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const adminUser = await requireApiAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const [target] = await db
    .select()
    .from(user)
    .where(eq(user.id, id))
    .limit(1);

  if (!target) {
    return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
  }

  const [{ value: adminCount }] = await db
    .select({ value: count() })
    .from(user)
    .where(eq(user.role, "admin"));

  const check = validateAdminUserMutation({
    action: "DELETE",
    actorUserId: adminUser.id,
    targetUserId: target.id,
    targetCurrentRole: target.role,
    totalAdminCount: Number(adminCount),
  });

  if (!check.ok) {
    return NextResponse.json({ error: check.reason }, { status: 400 });
  }

  await auth.api.removeUser({
    headers: await headers(),
    body: { userId: target.id },
  });

  await db.insert(systemEvents).values({
    category: "AUTH",
    severity: "WARN",
    message: `Admin ${adminUser.name} menghapus akun "${target.username ?? target.name}".`,
    actorUserId: adminUser.id,
  });

  return NextResponse.json({ ok: true });
}
