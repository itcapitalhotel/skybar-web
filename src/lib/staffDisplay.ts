import { getAuthUser } from '@/lib/api/config';
import { staffApi, usersApi } from '@/lib/api/client';

let nameById: Record<string, string> = {};
let staffListLoaded = false;
let staffListLoading: Promise<void> | null = null;

/** Staff user id for order/KDS API — backend expects id (e.g. u2), not display name. */
export function getStaffIdForOrder(): string {
  return getAuthUser()?.id || '';
}

export function getStaffNameForDisplay(): string {
  const user = getAuthUser();
  return user?.name ?? user?.id ?? 'Staff';
}

/** Staff ids are s19 or u2. A real name never uses that shape. */
export function looksLikeStaffId(value: string | undefined | null): boolean {
  const v = String(value ?? '').trim();
  return /^s\d+$/i.test(v) || /^u[\w-]+$/i.test(v);
}

/** Backend placeholder when staff join fails — treat as missing. */
export function isPlaceholderStaffLabel(value: string | undefined | null): boolean {
  const v = String(value ?? '').trim().toLowerCase();
  return !v || v === 'unknown' || v === 'n/a' || v === 'na' || v === '—' || v === '-';
}

function rememberStaffName(id: string | undefined | null, name: string | undefined | null): void {
  const key = String(id ?? '').trim();
  const label = String(name ?? '').trim();
  if (!key || !label || looksLikeStaffId(label) || isPlaceholderStaffLabel(label)) return;
  nameById[key] = label;
  nameById[key.toLowerCase()] = label;
}

function cachedStaffName(id: string | undefined | null): string {
  const key = String(id ?? '').trim();
  if (!key) return '';
  return nameById[key] || nameById[key.toLowerCase()] || '';
}

/** Load every staff id → name. A partial cache must not skip the staff list. */
export async function ensureStaffNameCache(options?: { force?: boolean }): Promise<void> {
  if (staffListLoaded && !options?.force) return;
  if (staffListLoading && !options?.force) {
    await staffListLoading;
    return;
  }

  const me = getAuthUser();
  rememberStaffName(me?.id, me?.name);

  staffListLoading = (async () => {
    let loaded = false;
    try {
      const list = await staffApi.list();
      const rows = Array.isArray(list) ? list : [];
      for (const row of rows) rememberStaffName(row?.id, row?.name);
      loaded = rows.length > 0;
    } catch {
      /* keep names already remembered */
    }

    if (!loaded) {
      try {
        const users = await usersApi.list();
        const rows = Array.isArray(users) ? users : [];
        for (const row of rows) rememberStaffName(row?.id, row?.name);
        loaded = rows.length > 0;
      } catch {
        /* floor roles may not be allowed to list users */
      }
    }

    staffListLoaded = loaded;
  })().finally(() => {
    staffListLoading = null;
  });

  await staffListLoading;
}

/** Person's name for a table staff id such as s19. Empty when the name is unknown. */
export async function lookupStaffName(staff: string | undefined | null): Promise<string> {
  const raw = String(staff ?? '').trim();
  if (!raw || isPlaceholderStaffLabel(raw)) return '';
  if (!looksLikeStaffId(raw)) return raw;
  const known = cachedStaffName(raw);
  if (known) return known;
  await ensureStaffNameCache();
  return cachedStaffName(raw);
}

function scalarOrFromStaffObject(
  v: unknown,
  pick: 'id' | 'name',
): string {
  if (v == null) return '';
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if (pick === 'id') {
      const id = o.id ?? o.staffId ?? o.userId;
      if (id != null && typeof id !== 'object') return String(id).trim();
      return '';
    }
    const name = o.name ?? o.staffName ?? o.displayName;
    if (name != null && typeof name !== 'object') return String(name).trim();
    return '';
  }
  const s = String(v).trim();
  if (!s || s === '[object Object]') return '';
  return s;
}

/** Normalize staff id/name from API JSON (camelCase or snake_case). */
export function pickStaffFields(raw: Record<string, unknown>): { staffId: string; staffName: string } {
  let staffId =
    scalarOrFromStaffObject(raw.staffId, 'id')
    || scalarOrFromStaffObject(raw.staff_id, 'id')
    || scalarOrFromStaffObject(raw.staff, 'id')
    || scalarOrFromStaffObject(raw.openedByStaffId, 'id')
    || scalarOrFromStaffObject(raw.openedBy, 'id')
    || scalarOrFromStaffObject(raw.cashierId, 'id')
    || scalarOrFromStaffObject(raw.cashier, 'id')
    || '';

  const staffLegacy = scalarOrFromStaffObject(raw.staff, 'name')
    || scalarOrFromStaffObject(raw.cashier, 'name');

  if (!staffId && staffLegacy && looksLikeStaffId(staffLegacy)) {
    staffId = staffLegacy;
  }

  let staffName =
    scalarOrFromStaffObject(raw.name, 'name')
    || scalarOrFromStaffObject(raw.staffName, 'name')
    || scalarOrFromStaffObject(raw.staff_name, 'name')
    || scalarOrFromStaffObject(raw.staff, 'name')
    || scalarOrFromStaffObject(raw.staffId, 'name')
    || scalarOrFromStaffObject(raw.openedByStaffName, 'name')
    || scalarOrFromStaffObject(raw.openedBy, 'name')
    || scalarOrFromStaffObject(raw.cashierName, 'name')
    || scalarOrFromStaffObject(raw.cashier, 'name')
    || '';

  if (!staffName && staffLegacy && !looksLikeStaffId(staffLegacy)) {
    staffName = staffLegacy;
  }
  if (looksLikeStaffId(staffName)) {
    if (!staffId) staffId = staffName;
    staffName = '';
  }

  if (staffId && isPlaceholderStaffLabel(staffId)) staffId = '';
  if (staffName === '[object Object]') staffName = '';

  return { staffId, staffName };
}

/** Final label for UI — never show backend placeholder strings. */
export function finalizeStaffDisplay(resolved: string, staffId?: string): string {
  if (resolved && resolved !== '—' && !isPlaceholderStaffLabel(resolved)) return resolved;
  const id = String(staffId ?? '').trim();
  const named = cachedStaffName(id);
  if (named) return named;
  if (id && !isPlaceholderStaffLabel(id)) return id;
  return 'Unassigned';
}

export function registerStaffNames(entries: Record<string, string>): void {
  for (const [id, name] of Object.entries(entries)) rememberStaffName(id, name);
}

/** Resolve staff label from API fields (staffId, staffName, or legacy staff string). */
export function resolveStaffDisplay(raw: Record<string, unknown>): string {
  const picked = pickStaffFields(raw);
  let id = picked.staffId;
  let explicit = String(raw.staffName ?? raw.staff_name ?? picked.staffName ?? '').trim();
  if (explicit === '[object Object]') explicit = picked.staffName;
  if (!explicit || explicit === '[object Object]') {
    explicit = scalarOrFromStaffObject(raw.staff, 'name') || scalarOrFromStaffObject(raw.staffId, 'name');
  }

  if (explicit && looksLikeStaffId(explicit)) {
    if (!id) id = explicit;
    explicit = '';
  }

  if (explicit && !isPlaceholderStaffLabel(explicit)) return explicit;

  const named = cachedStaffName(id);
  if (named) return named;

  // If staff is already a human name (not an id), use it
  if (
    id &&
    !looksLikeStaffId(id) &&
    !isPlaceholderStaffLabel(id) &&
    id !== 'Staff'
  ) {
    return id;
  }

  if (id && !isPlaceholderStaffLabel(id)) return cachedStaffName(id) || id;
  return '—';
}
