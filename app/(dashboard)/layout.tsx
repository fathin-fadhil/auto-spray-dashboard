import { Suspense, type ReactNode } from "react";
import { requirePageSession } from "@/lib/auth-guard";
import { AppShell } from "@/components/layout/app-shell";
import { DeviceProvider } from "@/components/providers/device-provider";

async function AuthenticatedDashboard({ children }: { children: ReactNode }) {
  const user = await requirePageSession();
  return (
    <DeviceProvider user={user}>
      <AppShell>{children}</AppShell>
    </DeviceProvider>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh flex items-center justify-center bg-background text-sm text-muted-foreground">
          Memuat sesi...
        </div>
      }
    >
      <AuthenticatedDashboard>{children}</AuthenticatedDashboard>
    </Suspense>
  );
}
