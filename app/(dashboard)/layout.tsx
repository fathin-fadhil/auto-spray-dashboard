import { Suspense, type ReactNode } from "react";
import { requirePageSession } from "@/lib/auth-guard";
import { ScadaShell } from "@/components/layout/scada-shell";
import { SimulatorProvider } from "@/components/providers/simulator-provider";

async function AuthenticatedDashboard({ children }: { children: ReactNode }) {
  const user = await requirePageSession();
  return (
    <SimulatorProvider user={user}>
      <ScadaShell>{children}</ScadaShell>
    </SimulatorProvider>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh flex items-center justify-center bg-background text-sm text-muted-foreground">
          Memuat sesi SCADA...
        </div>
      }
    >
      <AuthenticatedDashboard>{children}</AuthenticatedDashboard>
    </Suspense>
  );
}
