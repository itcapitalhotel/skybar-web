/** HttpOnly access-token cookie. Readable by Next.js, not by page JavaScript. */
export const SESSION_COOKIE = 'skybar_session';

/** Spring refresh cookie. Path-limited to auth routes and never returned to scripts. */
export const REFRESH_COOKIE = 'refresh_token';

export function readJwtExp(token: string): number | null {
  const payload = readJwtPayload(token);
  return payload && typeof payload.exp === 'number' ? payload.exp : null;
}

export function readJwtPayload(token: string): { exp?: number; role?: string } | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { exp?: number; role?: string };
    return json && typeof json === 'object' ? json : null;
  } catch {
    return null;
  }
}

export function sessionMaxAge(token: string): number {
  const exp = readJwtExp(token);
  if (exp == null) return 60 * 60 * 8;
  return Math.max(60, exp - Math.floor(Date.now() / 1000));
}

/** Only same-site paths. Rejects protocol-relative and off-site redirects. */
export function safeInternalPath(value: string | null | undefined, fallback = '/'): string {
  if (!value) return fallback;
  const path = value.trim();
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.includes('\0')) {
    return fallback;
  }
  return path;
}
