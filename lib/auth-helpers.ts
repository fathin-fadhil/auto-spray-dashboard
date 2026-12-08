export const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function synthesizeUserEmail(username: string): string {
  return `${normalizeUsername(username)}@sprayer.local`;
}

export function isBlockedAuthPath(path: string): boolean {
  const normalized = path.toLowerCase();
  return normalized === "/sign-up" || normalized.startsWith("/sign-up/");
}
