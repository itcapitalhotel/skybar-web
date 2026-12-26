import { NextResponse } from 'next/server';
import { SESSION_COOKIE, sessionMaxAge } from '@/lib/sessionCookie';

const REFRESH_COOKIE = 'skybar_refresh';

export const dynamic = 'force-dynamic';

function apiOrigin(): string {
  return (process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080').replace(/\/$/, '');
}

function publicMessage(status: number, raw: unknown): string {
  const message = raw && typeof raw === 'object' && 'message' in raw
    ? String((raw as { message?: unknown }).message ?? '')
    : '';
  const text = message.trim();
  if (!text || text.length > 180 || /exception|stack|jdbc|sql/i.test(text)) {
    if (status === 400 || status === 401) return 'Invalid credentials';
    if (status === 429) return 'Too many tries. Wait a minute, then press Sign in.';
    return 'Sign in failed';
  }
  return text;
}

function cookieBase(request: Request) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: new URL(request.url).protocol === 'https:',
    path: '/',
  };
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: 'Invalid credentials' }, { status: 400 });
  }
  const record = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const email = typeof record.email === 'string' ? record.email.trim() : '';
  const staffId = typeof record.staffId === 'string' ? record.staffId.trim() : '';
  const password = typeof record.password === 'string' ? record.password : '';
  if ((!email && !staffId) || email.length > 200 || staffId.length > 80 || !password || password.length > 100) {
    return NextResponse.json({ message: 'Invalid credentials' }, { status: 400 });
  }

  let upstream: Response;
  try {
    const forwarded = request.headers.get('x-forwarded-for')
      ?? request.headers.get('x-real-ip')
      ?? '';
    upstream = await fetch(`${apiOrigin()}/api/auth/login`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(forwarded ? { 'X-Forwarded-For': forwarded } : {}),
      },
      body: JSON.stringify({
        ...(staffId ? { staffId } : {}),
        ...(!staffId && email ? { email } : {}),
        password,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return NextResponse.json({ message: 'Sign in failed' }, { status: 503 });
  }

  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    return NextResponse.json(
      { message: publicMessage(upstream.status, payload) },
      { status: upstream.status },
    );
  }

  const token = payload && typeof payload === 'object'
    ? (payload as { token?: unknown; accessToken?: unknown }).token
      ?? (payload as { accessToken?: unknown }).accessToken
    : null;
  const refreshToken = payload && typeof payload === 'object'
    ? (payload as { refreshToken?: unknown }).refreshToken
    : null;
  const user = payload && typeof payload === 'object'
    ? (payload as { user?: unknown }).user ?? null
    : null;
  if (typeof token !== 'string' || token.split('.').length < 3) {
    return NextResponse.json({ message: 'Sign in failed' }, { status: 502 });
  }

  if (user && typeof user === 'object') {
    const record = user as Record<string, unknown>;
    delete record.token;
    delete record.refreshToken;
    delete record.password;
    delete record.pin;
  }

  const response = NextResponse.json(
    { user },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  response.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    ...cookieBase(request),
    maxAge: sessionMaxAge(token),
  });
  if (typeof refreshToken === 'string' && refreshToken.length > 20) {
    response.cookies.set({
      name: REFRESH_COOKIE,
      value: refreshToken,
      ...cookieBase(request),
      maxAge: 60 * 60 * 24 * 14,
    });
  }
  return response;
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

export async function DELETE(request: Request) {
  const token = cookieValue(request, SESSION_COOKIE);
  const refreshToken = cookieValue(request, REFRESH_COOKIE);
  if (token || refreshToken) {
    await fetch(`${apiOrigin()}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  }

  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.set({ name: SESSION_COOKIE, value: '', ...cookieBase(request), maxAge: 0 });
  response.cookies.set({ name: REFRESH_COOKIE, value: '', ...cookieBase(request), maxAge: 0 });
  response.cookies.set({
    name: 'refresh_token',
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    secure: new URL(request.url).protocol === 'https:',
    path: '/api/auth',
    maxAge: 0,
  });
  return response;
}
