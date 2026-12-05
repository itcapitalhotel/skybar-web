import { NextResponse } from 'next/server';
import { SESSION_COOKIE, sessionMaxAge } from '@/lib/sessionCookie';

export const dynamic = 'force-dynamic';

const REFRESH_COOKIE = 'skybar_refresh';

function apiOrigin(): string {
  return (process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080').replace(/\/$/, '');
}

function cookieValue(request: Request, name: string): string | null {
  const raw = request.headers.get('cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

export async function POST(request: Request) {
  const refreshToken = cookieValue(request, REFRESH_COOKIE);
  if (!refreshToken) {
    return NextResponse.json({ message: 'Authentication required' }, { status: 401 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${apiOrigin()}/api/auth/refresh`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return NextResponse.json({ message: 'Authentication required' }, { status: 401 });
  }

  const payload = await upstream.json().catch(() => null);
  const token = payload && typeof payload === 'object'
    ? (payload as { token?: unknown }).token
    : null;
  const nextRefresh = payload && typeof payload === 'object'
    ? (payload as { refreshToken?: unknown }).refreshToken
    : null;
  if (!upstream.ok || typeof token !== 'string' || token.split('.').length < 3) {
    return NextResponse.json({ message: 'Authentication required' }, { status: 401 });
  }

  const secure = new URL(request.url).protocol === 'https:';
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: sessionMaxAge(token),
  });
  if (typeof nextRefresh === 'string' && nextRefresh.length > 20) {
    response.cookies.set({
      name: REFRESH_COOKIE,
      value: nextRefresh,
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
    });
  }
  return response;
}
