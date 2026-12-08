export interface AdminMutationCheckInput {
  action: "DELETE" | "CHANGE_ROLE";
  actorUserId: string;
  targetUserId: string;
  targetCurrentRole: string;
  nextRole?: "admin" | "user";
  totalAdminCount: number;
}

export function validateAdminUserMutation(
  input: AdminMutationCheckInput
): { ok: true } | { ok: false; reason: string } {
  const isSelf = input.actorUserId === input.targetUserId;
  const isTargetAdmin = input.targetCurrentRole === "admin";

  if (input.action === "DELETE") {
    if (isSelf) {
      return {
        ok: false,
        reason: "Anda tidak dapat menghapus akun Anda sendiri.",
      };
    }
    if (isTargetAdmin && input.totalAdminCount <= 1) {
      return {
        ok: false,
        reason: "Tidak dapat menghapus administrator terakhir.",
      };
    }
    return { ok: true };
  }

  // CHANGE_ROLE
  if (isSelf && input.nextRole === "user") {
    return {
      ok: false,
      reason: "Anda tidak dapat menurunkan peran akun Anda sendiri.",
    };
  }
  if (isTargetAdmin && input.nextRole === "user" && input.totalAdminCount <= 1) {
    return {
      ok: false,
      reason: "Harus ada minimal satu administrator aktif.",
    };
  }
  return { ok: true };
}
