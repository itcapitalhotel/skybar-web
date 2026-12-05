// ─── API Configuration ────────────────────────────────────────────────────────
// Browser (Mac or phone): requests go to same-origin /api → Next.js proxies to Spring Boot.
// This avoids CORS preflight (4028 → 8080 cross-origin).
// WebSockets still connect directly to port 8080 via getWsBaseUrl().

const DEFAULT_API = 'http://127.0.0.1:8080/api';

/** Resolve API base URL at call time. */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    // Same-origin proxy: http://172.20.15.99:4028/api/... → Next → API_PROXY_TARGET/api/...
    return `${window.location.origin}/api`;
  }
  const target = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080';
  return `${target.replace(/\/$/, '')}/api`;
}

/** WebSocket base (direct to Spring Boot — not proxied by Next.js). */
export function getWsBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const { hostname, protocol } = window.location;
    const wsProtocol = protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProtocol}//${hostname}:8080`;
  }
  const target = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080';
  return target.replace(/^http/, 'ws').replace(/\/$/, '');
}

/** @deprecated use getApiBaseUrl() */
export const API_BASE_URL = '/api';

// Token storage key used by the login flow
export const AUTH_TOKEN_KEY = 'skybar_auth_token';
export const AUTH_USER_KEY = 'skybar_auth_user';
export const AUTH_REFRESH_KEY = 'skybar_refresh_token';

export interface StoredAuthUser {
  id: string;
  name: string;
  role: string;
  terminalId?: string;
  avatar?: string;
}

function scrubBrowserTokens(): void {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    localStorage.removeItem(AUTH_REFRESH_KEY);
    sessionStorage.removeItem(AUTH_REFRESH_KEY);
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } catch { /* private mode */ }
}

/** Access tokens live in an HttpOnly cookie. Scripts cannot read them. */
export function getAuthToken(): string | null {
  if (typeof window !== 'undefined') scrubBrowserTokens();
  return null;
}

export function getRefreshToken(): string | null {
  return null;
}

export function setRefreshToken(_token: string | null | undefined): void {
  scrubBrowserTokens();
}

export function isAccessTokenExpiring(_token: string, _skewMs = 15_000): boolean {
  return false;
}

/** @deprecated The session cookie is set by POST /api/session. */
export function setAuthToken(_token: string): void {
  scrubBrowserTokens();
}

/** Remove the display profile. DELETE /api/session clears the cookies. */
export function clearAuthToken(): void {
  if (typeof window === 'undefined') return;
  scrubBrowserTokens();
  try {
    sessionStorage.removeItem(AUTH_USER_KEY);
  } catch { /* private mode */ }
}

export function setAuthUser(user: StoredAuthUser): void {
  if (typeof window === 'undefined') return;
  scrubBrowserTokens();
  try {
    sessionStorage.setItem(AUTH_USER_KEY, JSON.stringify({
      id: user.id,
      name: user.name,
      role: user.role,
      terminalId: user.terminalId,
      avatar: user.avatar,
    }));
  } catch { /* private mode */ }
}

export function getAuthUser(): StoredAuthUser | null {
  if (typeof window === 'undefined') return null;
  scrubBrowserTokens();
  try {
    const raw = sessionStorage.getItem(AUTH_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAuthUser;
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.role !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Display profile only. Changing this in DevTools does not change the server session. */
export function persistLoginSession(
  user: StoredAuthUser,
  _token?: string,
  _refreshToken?: string | null,
): void {
  setAuthUser(user);
}
