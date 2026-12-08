import { describe, expect, it } from "vitest";
import { validateAdminUserMutation } from "@/lib/admin-guards";
import { toCsvString } from "@/lib/csv";

describe("CSV serializer", () => {
  it("prepends UTF-8 BOM and escapes commas, quotes, and newlines", () => {
    const csv = toCsvString(
      ["Waktu", "Pesan", "Nilai"],
      [
        ["2026-12-09 07:00:00", 'Suhu "HiHi", cek tangki\nsegera', 43.2],
        ["2026-12-09 07:01:00", "Normal", null],
      ]
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Suhu ""HiHi"", cek tangki\nsegera"');
    expect(csv).toContain("2026-12-09 07:01:00,Normal,");
  });
});

describe("Admin user management safety guards", () => {
  it("blocks self-deletion and self-demotion", () => {
    expect(
      validateAdminUserMutation({
        action: "DELETE",
        actorUserId: "u1",
        targetUserId: "u1",
        targetCurrentRole: "admin",
        totalAdminCount: 2,
      })
    ).toEqual({
      ok: false,
      reason: "Anda tidak dapat menghapus akun Anda sendiri.",
    });

    expect(
      validateAdminUserMutation({
        action: "CHANGE_ROLE",
        actorUserId: "u1",
        targetUserId: "u1",
        targetCurrentRole: "admin",
        nextRole: "user",
        totalAdminCount: 2,
      })
    ).toEqual({
      ok: false,
      reason: "Anda tidak dapat menurunkan peran akun Anda sendiri.",
    });
  });

  it("blocks deleting or demoting the last remaining admin", () => {
    expect(
      validateAdminUserMutation({
        action: "DELETE",
        actorUserId: "u2",
        targetUserId: "u1",
        targetCurrentRole: "admin",
        totalAdminCount: 1,
      })
    ).toEqual({
      ok: false,
      reason: "Tidak dapat menghapus administrator terakhir.",
    });

    expect(
      validateAdminUserMutation({
        action: "CHANGE_ROLE",
        actorUserId: "u2",
        targetUserId: "u1",
        targetCurrentRole: "admin",
        nextRole: "user",
        totalAdminCount: 1,
      })
    ).toEqual({
      ok: false,
      reason: "Harus ada minimal satu administrator aktif.",
    });
  });

  it("allows deleting normal users and extra admins", () => {
    expect(
      validateAdminUserMutation({
        action: "DELETE",
        actorUserId: "u1",
        targetUserId: "u2",
        targetCurrentRole: "user",
        totalAdminCount: 1,
      })
    ).toEqual({ ok: true });

    expect(
      validateAdminUserMutation({
        action: "DELETE",
        actorUserId: "u1",
        targetUserId: "u2",
        targetCurrentRole: "admin",
        totalAdminCount: 2,
      })
    ).toEqual({ ok: true });
  });
});
