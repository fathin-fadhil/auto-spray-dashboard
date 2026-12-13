"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  Droplets,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  Moon,
  Shield,
  Sun,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { useDevice } from "@/components/providers/device-provider";
import { useTheme } from "@/components/providers/theme-provider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/history", label: "Riwayat", icon: History },
  { href: "/admin/users", label: "Pengguna", icon: Users, adminOnly: true },
];

function useLocalClock() {
  const [clock, setClock] = useState("--:--:--");
  useEffect(() => {
    const fmt = () => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      );
    };
    fmt();
    const id = window.setInterval(fmt, 1000);
    return () => window.clearInterval(id);
  }, []);
  return clock;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, device, mqttState } = useDevice();
  const { resolved, toggleTheme } = useTheme();
  const clock = useLocalClock();

  const isOnline = device.isOnline && mqttState === "connected";
  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === "admin"
  );

  async function handleSignOut() {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="min-h-dvh flex bg-background text-foreground">
      {/* Desktop Left Rail */}
      <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col lg:border-r lg:border-border lg:bg-card">
        <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
          <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Droplets className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold tracking-tight">
              AutoSprayer
            </p>
            <p className="truncate font-mono text-xs text-muted-foreground">
              {device.id}
            </p>
          </div>
        </div>

        <nav
          aria-label="Navigasi utama"
          className="flex flex-1 flex-col gap-1 p-3"
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground/80 hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-3 text-xs text-muted-foreground">
          <div className="flex items-center justify-between">
            <span>Peran</span>
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Shield className="size-3.5 text-primary" aria-hidden="true" />
              {user.role === "admin" ? "Admin" : "Operator"}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Status Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-card/95 px-3 backdrop-blur sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/"
              className="flex items-center gap-2 lg:hidden"
              aria-label="AutoSprayer Dashboard"
            >
              <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Droplets className="size-4" aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold tracking-tight">
                AutoSprayer
              </span>
            </Link>

            {mqttState === "connecting" || mqttState === "reconnecting" ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                <Loader2
                  className="size-3.5 shrink-0 animate-spin"
                  aria-hidden="true"
                />
                <span>
                  {mqttState === "connecting"
                    ? "Menghubungkan..."
                    : "Menyambung ulang..."}
                </span>
              </span>
            ) : isOnline ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-primary/35 bg-status-ok-bg px-2.5 py-1 text-xs font-medium text-status-ok">
                <Wifi className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  <span className="hidden sm:inline">ESP32 </span>Online
                </span>
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  <span className="hidden sm:inline">ESP32 </span>Offline
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <time
              className="hidden rounded-md border border-border bg-background px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums sm:inline-block"
              aria-label="Waktu lokal"
            >
              {clock} WIB
            </time>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={
                resolved === "dark"
                  ? "Ganti ke tema terang"
                  : "Ganti ke tema gelap"
              }
            >
              {resolved === "dark" ? (
                <Sun className="size-4" aria-hidden="true" />
              ) : (
                <Moon className="size-4" aria-hidden="true" />
              )}
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2 font-mono">
                  <span className="max-w-24 truncate">{user.username}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium text-foreground">
                      {user.name}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      @{user.username} (
                      {user.role === "admin" ? "Admin" : "Operator"})
                    </span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  {user.role === "admin" && (
                    <DropdownMenuItem asChild>
                      <Link href="/admin/users" className="cursor-pointer">
                        <Users className="mr-2 size-4" aria-hidden="true" />
                        Manajemen Pengguna
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={handleSignOut}
                    className="cursor-pointer text-destructive focus:text-destructive"
                  >
                    <LogOut className="mr-2 size-4" aria-hidden="true" />
                    Keluar
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-3 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-5 sm:pt-6 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi mobile"
        className="fixed inset-x-0 bottom-0 z-30 flex min-h-16 items-stretch border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors",
                active
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
