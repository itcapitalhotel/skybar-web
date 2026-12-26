import type { AuditAction, AuditLog } from '@/lib/api/types';

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  ORDER_REOPEN: 'Reopened check',
  ORDER_EDIT: 'Edited report / paid check',
  PAYMENT: 'Payment / close table',
  ITEM_VOID: 'Voided item',
  ITEM_UPDATE: 'Item qty/notes changed',
  PASSWORD_RESET: 'Staff password reset',
};

export const AUDIT_ACTION_HINTS: Record<string, string> = {
  ORDER_REOPEN: 'Payments removed; order active again',
  ORDER_EDIT: 'Method, tip, closed time, guests, note, room',
  PAYMENT: 'Check closed',
  ITEM_VOID: 'Line cancelled',
  ITEM_UPDATE: 'Qty or notes changed',
  PASSWORD_RESET: 'No secret in payload',
};

export const AUDIT_ACTIONS: AuditAction[] = [
  'ORDER_REOPEN',
  'ORDER_EDIT',
  'PAYMENT',
  'ITEM_VOID',
  'ITEM_UPDATE',
  'PASSWORD_RESET',
];

const SECRET_KEY = /pin|password|passwd|cvv|cvc|secret|hash|token/i;

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] || action.replace(/_/g, ' ');
}

export function formatAuditTime(iso: string | undefined, timezone: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return date.toLocaleString('en-US', {
      timeZone: timezone || undefined,
      dateStyle: 'short',
      timeStyle: 'medium',
    });
  } catch {
    return date.toLocaleString();
  }
}

export function parseAuditJson(raw: string | null | undefined): unknown {
  if (raw == null || String(raw).trim() === '') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return String(raw);
  }
}

export function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = redactAuditValue(nested);
  }
  return out;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function flattenAudit(value: unknown, prefix = ''): Record<string, string> {
  const rows: Record<string, string> = {};
  if (value == null) return rows;
  if (Array.isArray(value) || !isPlainObject(value)) {
    rows[prefix || 'value'] = formatScalar(value);
    return rows;
  }
  for (const [key, nested] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(nested) || !isPlainObject(nested)) {
      rows[path] = formatScalar(nested);
    } else {
      Object.assign(rows, flattenAudit(nested, path));
    }
  }
  return rows;
}

function formatScalar(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function changedAuditKeys(before: unknown, after: unknown): Set<string> {
  const left = flattenAudit(before);
  const right = flattenAudit(after);
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  const changed = new Set<string>();
  for (const key of keys) {
    if ((left[key] ?? '') !== (right[key] ?? '')) changed.add(key);
  }
  return changed;
}

export function pickAuditFields(
  value: unknown,
  keys: string[],
): Array<{ key: string; value: string }> {
  if (!isPlainObject(value)) return [];
  const flat = flattenAudit(value);
  const rows: Array<{ key: string; value: string }> = [];
  for (const key of keys) {
    const match = Object.entries(flat).find(([path]) => path === key || path.endsWith(`.${key}`) || path.toLowerCase() === key.toLowerCase());
    if (match && match[1] && match[1] !== '—') {
      rows.push({ key: match[0], value: match[1] });
    }
  }
  for (const [path, text] of Object.entries(flat)) {
    if (keys.some((key) => path.toLowerCase().includes(key.toLowerCase())) && !rows.some((row) => row.key === path) && text && text !== '—') {
      rows.push({ key: path, value: text });
    }
  }
  return rows;
}

export function paymentSnapshot(before: unknown): { method?: string; total?: string } {
  const rows = pickAuditFields(before, ['method', 'methodLabel', 'total', 'amount', 'paidTotal']);
  const method = rows.find((row) => /method/i.test(row.key))?.value;
  const total = rows.find((row) => /total|amount/i.test(row.key))?.value;
  return { method, total };
}

export function passwordResetTarget(before: unknown): { userId?: string; email?: string } {
  const rows = pickAuditFields(before, ['userId', 'targetUserId', 'id', 'email', 'targetEmail']);
  return {
    userId: rows.find((row) => /userId|targetUserId|^id$/i.test(row.key))?.value,
    email: rows.find((row) => /email/i.test(row.key))?.value,
  };
}

export function isAuditForbidden(err: unknown): boolean {
  return err instanceof Error && /access denied|forbidden|403/i.test(err.message);
}

export function orderLinkLabel(log: AuditLog): string {
  const id = log.orderId?.trim();
  if (!id) return '—';
  const digits = id.replace(/\D/g, '');
  if (digits.length >= 3) return `#${digits.slice(-4)}`;
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}
