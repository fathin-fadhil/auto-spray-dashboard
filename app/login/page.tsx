"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Droplets, Lock, Moon, Sun, User } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useTheme } from "@/components/providers/theme-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  const router = useRouter();
  const { resolved, toggleTheme } = useTheme();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("Masukkan username dan kata sandi.");
      return;
    }

    setPending(true);
    try {
      const res = await authClient.signIn.username({
        username: trimmedUser,
        password,
      });

      if (res.error) {
        setError("Username atau kata sandi tidak valid.");
        setPending(false);
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Gagal menghubungi server autentikasi. Coba lagi.");
      setPending(false);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col justify-between bg-background text-foreground px-4 py-6 sm:px-6">
      <header className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-md border border-border bg-card text-primary">
            <Droplets className="size-4" aria-hidden="true" />
          </span>
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-tight">
              AutoSprayer SCADA
            </p>
            <p className="font-mono text-xs text-muted-foreground">
              Unit SPRAYER-01
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={toggleTheme}
          aria-label={
            resolved === "dark" ? "Ganti ke tema terang" : "Ganti ke tema gelap"
          }
        >
          {resolved === "dark" ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
        </Button>
      </header>

      <main className="mx-auto my-8 w-full max-w-md">
        <div className="rounded-lg border border-border bg-card p-6 sm:p-8">
          <div className="mb-6 flex flex-col gap-1.5">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Masuk ke Panel Kendali
            </h1>
            <p className="text-sm text-muted-foreground">
              Gunakan akun operator atau administrator yang terdaftar untuk
              memantau dan mengendalikan penyemprot.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-username">Username</Label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="pl-9 font-mono"
                  disabled={pending}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-password">Kata Sandi</Label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-9"
                  disabled={pending}
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-alarm-hihi/40 bg-alarm-hihi-bg px-3 py-2.5 text-sm text-alarm-hihi"
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" className="mt-1 w-full" disabled={pending}>
              {pending ? "Memverifikasi..." : "Masuk"}
            </Button>
          </form>

          <p className="mt-5 border-t border-border pt-4 text-xs text-muted-foreground">
            Akses akun dikelola langsung oleh Administrator. Tidak tersedia
            pendaftaran mandiri.
          </p>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-md text-center font-mono text-xs text-muted-foreground">
        Praktik Pemrograman Aplikasi Industri — HMI/SCADA Web
      </footer>
    </div>
  );
}
