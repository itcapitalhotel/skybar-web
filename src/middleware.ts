import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { canAccessRoute, isUserRole } from '@/lib/navRoles';
import { DEFAULT_ACCESS_ASSIGNMENTS, normalizeAssignments } from '@/lib/accessRules';
import type { UserRole } from '@/lib/api/types';
import { SESSION_COOKIE, readJwtExp, readJwtPayload, safeInternalPath } from '@/lib/sessionCookie';

/**
 * Server gate for pages and the API proxy.
 * The access token stays in an HttpOnly cookie. Page JavaScript never sees it.
 * Spring still authorizes every API call; this layer blocks unsigned-in pages
 * and checks the signed-in role with GET /api/auth/me before the page is sent.
 */

const PUBLIC_PAGES = new Set(['/login']);

function isPublicAsset(pathname: string): boolean {
  return /\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|txt|xml|map)$/i.test(pathname);
}

function isPublicApi(pathname: string, method: string): boolean {
  if (pathname === '/api/session' || pathname === '/api/session/refresh') return true;
  if (method === 'POST' && (
    pathname === '/api/auth/login'
    || pathname === '/api/auth/refresh'
    || pathname === '/api/auth/manager-pin/verify'
  )) return true;
  if (method === 'GET' && (pathname === '/api/staff' || pathname === '/api/health')) return true;
  return method === 'POST' && /^\/api\/staff\/[^/]+\/pin\/verify$/.test(pathname);
}

function apiOrigin(): string {
  return (process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080').replace(/\/$/, '');
}

function withSecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-XSS-Protection', '0');
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

function clearSession(response: NextResponse): NextResponse {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: '',
    path: '/',
    maxAge: 0,
    httpOnly: true,
    sameSite: 'lax',
  });
  return response;
}

function loginRedirect(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return clearSession(withSecurityHeaders(NextResponse.redirect(url)));
}

let accessCache: { at: number; assignments: Record<UserRole, string[]> } | null = null;

async function accessAssignmentsFromApi(token: string): Promise<Record<UserRole, string[]>> {
  if (accessCache && Date.now() - accessCache.at < 12_000) return accessCache.assignments;
  try {
    const res = await fetch(`${apiOrigin()}/api/access-rules`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return DEFAULT_ACCESS_ASSIGNMENTS;
    const body = await res.json() as {
      assignments?: Partial<Record<UserRole, string[]>>;
      rules?: { id?: string }[];
    };
    const ruleIds = Array.isArray(body.rules)
      ? body.rules.map((r) => (typeof r?.id === 'string' ? r.id.trim() : '')).filter(Boolean)
      : [];
    const assignments = normalizeAssignments(body.assignments, ruleIds.length ? ruleIds : undefined);
    accessCache = { at: Date.now(), assignments };
    return assignments;
  } catch {
    return accessCache?.assignments ?? DEFAULT_ACCESS_ASSIGNMENTS;
  }
}

async function roleFromApi(token: string): Promise<string | null | 'down'> {
  try {
    const res = await fetch(`${apiOrigin()}/api/auth/me`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) return 'down';
    const body = await res.json() as { role?: unknown };
    return typeof body.role === 'string' ? body.role : null;
  } catch {
    return 'down';
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();
  const isProd = process.env.NODE_ENV === 'production';

  if (pathname.includes('..') || pathname.includes('\\') || pathname.includes('\0')) {
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  }

  if (isProd && pathname.startsWith('/api/dev')) {
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  }
  if (isProd && (pathname === '/api-spec' || pathname.startsWith('/api-spec/'))) {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.search = '';
    return NextResponse.redirect(url);
  }

  if (pathname.startsWith('/api/')) {
    if (method === 'POST' && (pathname === '/api/auth/login' || pathname === '/api/auth/refresh')) {
      return NextResponse.json({ message: 'Sign in from the login screen' }, { status: 404 });
    }
    if (isPublicApi(pathname, method)) {
      return withSecurityHeaders(NextResponse.next());
    }
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    const headers = new Headers(request.headers);
    if (token && !headers.has('authorization')) {
      headers.set('authorization', `Bearer ${token}`);
    }
    return withSecurityHeaders(NextResponse.next({ request: { headers } }));
  }

  if (isPublicAsset(pathname) || PUBLIC_PAGES.has(pathname)) {
    return withSecurityHeaders(NextResponse.next());
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return loginRedirect(request);

  const exp = readJwtExp(token);
  if (exp != null && exp * 1000 <= Date.now()) return loginRedirect(request);

  let role = await roleFromApi(token);
  if (role === null) {
    const fromJwt = readJwtPayload(token)?.role;
    role = typeof fromJwt === 'string' ? fromJwt : null;
  }
  if (role === null) return loginRedirect(request);
  if (role !== 'down' && isUserRole(role)) {
    const assignments = await accessAssignmentsFromApi(token);
    if (!canAccessRoute(pathname, role, assignments)) {
      const url = request.nextUrl.clone();
      url.pathname = safeInternalPath(role === 'Finance' ? '/reports' : '/');
      url.search = '';
      return withSecurityHeaders(NextResponse.redirect(url));
    }
  }

  return withSecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
