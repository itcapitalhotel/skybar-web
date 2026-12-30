'use client';

import { useEffect, useState } from 'react';
import { getAuthUser, persistLoginSession, type StoredAuthUser } from '@/lib/api/config';
import { accessRulesApi, authApi, clearResponseCache } from '@/lib/api/client';
import {
  normalizeAssignments,
  setLiveAccessAssignments,
  subscribeAccessRules,
} from '@/lib/accessRules';
import { registerStaffNames } from '@/lib/staffDisplay';
import type { UserRole } from '@/lib/api/types';
import { isUserRole } from '@/lib/navRoles';

let profileRequest: Promise<StoredAuthUser | null> | null = null;

function applyAccessRules(rules: { assignments?: unknown; rules?: { id?: string }[] }) {
  const ids = Array.isArray(rules.rules)
    ? rules.rules.map((r) => (typeof r?.id === 'string' ? r.id.trim() : '')).filter(Boolean)
    : undefined;
  setLiveAccessAssignments(
    normalizeAssignments(
      rules.assignments as Parameters<typeof normalizeAssignments>[0],
      ids,
    ),
    ids,
  );
}

/** One /auth/me for the whole app. The role comes from the server, not from storage. */
function loadProfile(): Promise<StoredAuthUser | null> {
  if (profileRequest) return profileRequest;
  profileRequest = authApi
    .me()
    .then((profile) => {
      persistLoginSession({
        id: profile.id,
        name: profile.name,
        role: profile.role,
        terminalId: profile.terminalId,
        avatar: profile.avatar,
      });
      registerStaffNames({ [profile.id]: profile.name });
      return accessRulesApi.get()
        .then((rules) => {
          applyAccessRules(rules);
          return getAuthUser();
        })
        .catch(() => getAuthUser());
    })
    .catch(() => {
      profileRequest = null;
      return getAuthUser();
    });
  return profileRequest;
}

/** Drop the cached profile and live rules so the next sign-in loads the new role. */
export function resetAuthSession(): void {
  profileRequest = null;
  setLiveAccessAssignments(null);
  clearResponseCache();
}

export function useAuthUser() {
  // Always null on server and first client paint — avoids nav/role hydration mismatch
  // (localStorage is read only after mount).
  const [user, setUser] = useState<StoredAuthUser | null>(null);
  const [, setAccessTick] = useState(0);

  useEffect(() => subscribeAccessRules(() => setAccessTick((n) => n + 1)), []);

  useEffect(() => {
    const stored = getAuthUser();
    if (stored) setUser(stored);
    let cancelled = false;
    const pull = () => {
      loadProfile().then((next) => {
        if (!cancelled && next) setUser(next);
      });
    };
    pull();
    const onFocus = () => {
      profileRequest = null;
      pull();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return user;
}

export function useAuthRole(): UserRole {
  const user = useAuthUser();
  return isUserRole(user?.role) ? user.role : 'Bartender';
}
