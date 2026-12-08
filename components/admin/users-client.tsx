"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { KeyRound, Plus, Shield, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/scada/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface UserRow {
  id: string;
  username: string;
  name: string;
  role: "admin" | "user";
  createdAt: string;
}

export function AdminUsersClient({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"user" | "admin">("user");

  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { users: UserRow[] };
        setUsers(data.users);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/admin/users", { cache: "no-store" });
        if (res.ok && active) {
          const data = (await res.json()) as { users: UserRow[] };
          setUsers(data.users);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const adminCount = users.filter((u) => u.role === "admin").length;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          name: newName,
          password: newPassword,
          role: newRole,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Gagal menambah pengguna.");
        return;
      }
      toast.success(`Pengguna "${newUsername}" berhasil dibuat.`);
      setCreateOpen(false);
      setNewUsername("");
      setNewName("");
      setNewPassword("");
      setNewRole("user");
      await fetchUsers();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/users/${resetTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: resetPassword }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Gagal mengubah kata sandi.");
        return;
      }
      toast.success(`Kata sandi "${resetTarget.username}" diperbarui.`);
      setResetTarget(null);
      setResetPassword("");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/users/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Gagal menghapus pengguna.");
        return;
      }
      toast.success(`Pengguna "${deleteTarget.username}" telah dihapus.`);
      setDeleteTarget(null);
      await fetchUsers();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Manajemen Pengguna
          </h1>
          <p className="text-sm text-muted-foreground">
            Tambah atau hapus akun operator dan administrator (login menggunakan
            username dan kata sandi)
          </p>
        </div>

        <Button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="gap-1.5"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>Tambah Pengguna</span>
        </Button>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Daftar pengguna"
        className="scada-table-wrap rounded-lg border border-border bg-card"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Username</TableHead>
              <TableHead>Nama Lengkap</TableHead>
              <TableHead>Peran</TableHead>
              <TableHead>Dibuat</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">
                  Memuat daftar pengguna...
                </TableCell>
              </TableRow>
            ) : (
              users.map((u) => {
                const isSelf = u.id === currentUserId;
                const isLastAdmin = u.role === "admin" && adminCount <= 1;
                const cannotDelete = isSelf || isLastAdmin;

                return (
                  <TableRow key={u.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      {u.username}
                      {isSelf && (
                        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          Anda
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{u.name}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-xs font-medium">
                        {u.role === "admin" ? (
                          <Shield className="size-3 text-primary" aria-hidden="true" />
                        ) : (
                          <User className="size-3 text-muted-foreground" aria-hidden="true" />
                        )}
                        {u.role === "admin" ? "Admin" : "Operator"}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">
                      {formatDateTimeId(u.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPassword("");
                          }}
                          className="h-8 gap-1 text-xs"
                        >
                          <KeyRound className="size-3.5" aria-hidden="true" />
                          <span>Sandi</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={cannotDelete}
                          title={
                            isSelf
                              ? "Tidak dapat menghapus akun sendiri"
                              : isLastAdmin
                                ? "Minimal satu administrator harus aktif"
                                : "Hapus pengguna"
                          }
                          onClick={() => setDeleteTarget(u)}
                          className="h-8 gap-1 text-xs"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          <span>Hapus</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Create User Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Pengguna Baru</DialogTitle>
            <DialogDescription>
              Semua pengguna memiliki akses penuh ke dashboard HMI; hanya Admin
              yang dapat mengelola akun pengguna.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-username">Username</Label>
              <Input
                id="create-username"
                required
                minLength={3}
                maxLength={32}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="operator1"
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-name">Nama Lengkap</Label>
              <Input
                id="create-name"
                required
                minLength={2}
                maxLength={80}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Budi Santoso"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-password">Kata Sandi</Label>
              <Input
                id="create-password"
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-role">Peran</Label>
              <Select
                value={newRole}
                onValueChange={(v) => setNewRole(v as "user" | "admin")}
              >
                <SelectTrigger id="create-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="user">Operator</SelectItem>
                    <SelectItem value="admin">Administrator</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter className="mt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Menyimpan..." : "Buat Pengguna"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog
        open={resetTarget !== null}
        onOpenChange={(open) => !open && setResetTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah Kata Sandi</DialogTitle>
            <DialogDescription>
              Tetapkan kata sandi baru untuk akun{" "}
              <span className="font-mono font-semibold">
                @{resetTarget?.username}
              </span>
              .
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleResetPassword} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reset-password">Kata Sandi Baru</Label>
              <Input
                id="reset-password"
                type="password"
                required
                minLength={6}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setResetTarget(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Menyimpan..." : "Simpan Kata Sandi"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Pengguna?</DialogTitle>
            <DialogDescription>
              Akun{" "}
              <span className="font-mono font-semibold">
                @{deleteTarget?.username}
              </span>{" "}
              ({deleteTarget?.name}) akan dihapus permanen beserta seluruh sesi
              aktifnya.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={submitting}
              onClick={handleDelete}
            >
              {submitting ? "Menghapus..." : "Hapus Permanen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
