import { Suspense } from "react";
import { requirePageAdmin } from "@/lib/auth-guard";
import { AdminUsersClient } from "@/components/admin/users-client";

async function AdminUsersGuard() {
  const admin = await requirePageAdmin();
  return <AdminUsersClient currentUserId={admin.id} />;
}

export default function AdminUsersPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          Memverifikasi hak akses administrator...
        </div>
      }
    >
      <AdminUsersGuard />
    </Suspense>
  );
}
