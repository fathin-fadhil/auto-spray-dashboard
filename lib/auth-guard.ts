import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";

export interface SessionUser {
  id: string;
  name: string;
  username: string;
  role: "admin" | "user";
}

export async function getServerSession(): Promise<{
  user: SessionUser;
} | null> {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) return null;

  const rawRole = (session.user as { role?: string | null }).role;
  const rawUsername =
    (session.user as { username?: string | null }).username ??
    session.user.email.split("@")[0] ??
    "user";

  return {
    user: {
      id: session.user.id,
      name: session.user.name,
      username: rawUsername,
      role: rawRole === "admin" ? "admin" : "user",
    },
  };
}

export async function requirePageSession(): Promise<SessionUser> {
  const session = await getServerSession();
  if (!session) {
    redirect("/login");
  }
  return session.user;
}

export async function requirePageAdmin(): Promise<SessionUser> {
  const user = await requirePageSession();
  if (user.role !== "admin") {
    redirect("/");
  }
  return user;
}

export async function requireApiSession(): Promise<SessionUser | null> {
  const session = await getServerSession();
  return session?.user ?? null;
}

export async function requireApiAdmin(): Promise<SessionUser | null> {
  const session = await getServerSession();
  if (!session || session.user.role !== "admin") return null;
  return session.user;
}
