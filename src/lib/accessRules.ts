import type { UserRole } from '@/lib/api/types';

export const ACCESS_ROLES: UserRole[] = [
  'Admin',
  'Manager',
  'Supervisor',
  'Finance',
  'Service',
  'Bartender',
  'Cashier',
];

export type AccessRuleGroup = 'Pages' | 'Floor & POS' | 'Menu' | 'Admin';

export interface AccessRuleDef {
  id: string;
  group: string;
  label: string;
  description: string;
}

export const ACCESS_RULE_GROUPS: AccessRuleGroup[] = ['Pages', 'Floor & POS', 'Menu', 'Admin'];

/** Fallback assignments until GET /access-rules returns. Ids match the API catalog. */
const FALLBACK_IDS = [
  'nav.floor', 'nav.split_merge', 'nav.reports', 'nav.audit', 'nav.bookings', 'nav.post_items',
  'nav.staff', 'nav.analytics', 'nav.admin_config', 'nav.zones', 'nav.dashboard', 'nav.close_shift',
  'nav.api_spec', 'nav.void_report', 'nav.kds', 'nav.stock', 'nav.roster', 'nav.notifications',
  'pos.send_items', 'pos.update_item', 'pos.void', 'pos.clear_order', 'pos.edit_floor', 'pos.add_table',
  'pos.delete_table', 'pos.comp', 'pos.discount', 'pos.split', 'pos.merge', 'pos.transfer',
  'pos.pay', 'pos.ent', 'pos.print_bill', 'pos.reprint', 'pos.reopen', 'pos.update_paid', 'pos.kds',
  'bookings.write', 'bookings.delete',
  'catalog.manage', 'catalog.availability', 'catalog.order_types', 'catalog.delete',
  'reports.print', 'shift.open', 'shift.close', 'shift.drawer',
  'stock.count', 'stock.manage', 'stock.delete', 'roster.manage', 'notifications.send',
  'staff.manage', 'staff.pin', 'staff.password', 'staff.delete',
  'zones.admin', 'printers.manage', 'printers.delete', 'config.save',
] as const;

const MANAGERS: UserRole[] = ['Admin', 'Manager', 'Supervisor'];
const MANAGERS_FINANCE: UserRole[] = [...MANAGERS, 'Finance'];
const FLOOR: UserRole[] = [...MANAGERS, 'Service', 'Bartender', 'Cashier'];
const REPORTS: UserRole[] = [...MANAGERS, 'Finance', 'Bartender', 'Cashier'];
const REOPEN: UserRole[] = [...MANAGERS, 'Finance', 'Cashier'];
const ALL_ROLES: UserRole[] = [...ACCESS_ROLES];

function defaultRoles(id: string): UserRole[] {
  switch (id) {
    case 'nav.floor':
    case 'nav.split_merge':
    case 'nav.bookings':
    case 'nav.kds':
    case 'pos.send_items':
    case 'pos.update_item':
    case 'pos.clear_order':
    case 'pos.split':
    case 'pos.merge':
    case 'pos.transfer':
    case 'pos.pay':
    case 'pos.ent':
    case 'pos.print_bill':
    case 'pos.reprint':
    case 'pos.kds':
    case 'pos.void':
    case 'bookings.write':
      return FLOOR;
    case 'nav.reports':
    case 'reports.print':
      return REPORTS;
    case 'nav.audit':
    case 'nav.analytics':
      return MANAGERS_FINANCE;
    case 'nav.post_items':
    case 'nav.zones':
    case 'nav.dashboard':
    case 'nav.close_shift':
    case 'pos.edit_floor':
    case 'pos.add_table':
    case 'pos.comp':
    case 'bookings.delete':
    case 'catalog.manage':
    case 'catalog.availability':
    case 'catalog.order_types':
    case 'stock.manage':
    case 'roster.manage':
    case 'notifications.send':
      return MANAGERS;
    case 'pos.discount':
      return FLOOR;
    case 'nav.staff':
    case 'nav.admin_config':
    case 'nav.api_spec':
    case 'pos.delete_table':
    case 'catalog.delete':
    case 'stock.delete':
    case 'staff.manage':
    case 'staff.pin':
    case 'staff.password':
    case 'staff.delete':
    case 'zones.admin':
    case 'printers.manage':
    case 'printers.delete':
    case 'config.save':
      return ['Admin'];
    case 'nav.void_report':
      return [...MANAGERS_FINANCE, 'Service', 'Bartender', 'Cashier'];
    case 'nav.stock':
    case 'nav.roster':
    case 'nav.notifications':
    case 'stock.count':
      return ALL_ROLES;
    case 'pos.reopen':
    case 'pos.update_paid':
      return REOPEN;
    case 'shift.open':
    case 'shift.close':
    case 'shift.drawer':
      return MANAGERS_FINANCE;
    default:
      return ['Admin'];
  }
}

export const DEFAULT_ACCESS_ASSIGNMENTS: Record<UserRole, string[]> = Object.fromEntries(
  ACCESS_ROLES.map((role) => [
    role,
    role === 'Admin'
      ? [...FALLBACK_IDS]
      : FALLBACK_IDS.filter((id) => defaultRoles(id).includes(role)),
  ]),
) as Record<UserRole, string[]>;

/** Turning a child action on also ticks the page that action needs. */
export const ACCESS_PARENT_RULES: Record<string, string[]> = {
  'pos.send_items': ['nav.floor'],
  'pos.update_item': ['nav.floor'],
  'pos.void': ['nav.floor'],
  'pos.clear_order': ['nav.floor'],
  'pos.edit_floor': ['nav.floor'],
  'pos.add_table': ['nav.floor'],
  'pos.delete_table': ['nav.floor'],
  'pos.comp': ['nav.floor'],
  'pos.discount': ['nav.floor'],
  'pos.split': ['nav.floor', 'nav.split_merge'],
  'pos.merge': ['nav.floor', 'nav.split_merge'],
  'pos.transfer': ['nav.floor'],
  'pos.pay': ['nav.floor'],
  'pos.ent': ['nav.floor'],
  'pos.print_bill': ['nav.floor'],
  'pos.reprint': ['nav.reports'],
  'pos.reopen': ['nav.reports', 'nav.floor'],
  'pos.update_paid': ['nav.reports'],
  'pos.kds': ['nav.kds'],
  'bookings.write': ['nav.bookings'],
  'bookings.delete': ['nav.bookings'],
  'catalog.manage': ['nav.post_items'],
  'catalog.availability': ['nav.post_items'],
  'catalog.order_types': ['nav.post_items'],
  'catalog.delete': ['nav.post_items'],
  'reports.print': ['nav.reports'],
  'shift.open': ['nav.close_shift'],
  'shift.close': ['nav.close_shift'],
  'shift.drawer': ['nav.close_shift'],
  'stock.count': ['nav.stock'],
  'stock.manage': ['nav.stock'],
  'stock.delete': ['nav.stock'],
  'roster.manage': ['nav.roster'],
  'notifications.send': ['nav.notifications'],
  'staff.manage': ['nav.staff'],
  'staff.pin': ['nav.staff'],
  'staff.password': ['nav.staff'],
  'staff.delete': ['nav.staff'],
  'zones.admin': ['nav.zones'],
  'printers.manage': ['nav.admin_config'],
  'printers.delete': ['nav.admin_config'],
  'config.save': ['nav.admin_config'],
};

export function withParentRules(ids: string[]): string[] {
  const next = new Set(ids);
  for (const id of ids) {
    for (const parent of ACCESS_PARENT_RULES[id] ?? []) next.add(parent);
  }
  return [...next];
}

export function canOpenReports(role: UserRole | undefined, assignments?: Record<UserRole, string[]>): boolean {
  return hasAccess(role, 'nav.reports', assignments)
    || hasAccess(role, 'pos.reopen', assignments)
    || hasAccess(role, 'pos.update_paid', assignments)
    || hasAccess(role, 'pos.reprint', assignments);
}

export function canOpenFloor(role: UserRole | undefined, assignments?: Record<UserRole, string[]>): boolean {
  return hasAccess(role, 'nav.floor', assignments) || hasAccess(role, 'pos.reopen', assignments);
}

export const ROUTE_ACCESS_RULE: Record<string, string> = {
  '/': 'nav.floor',
  '/shift-cash-split-bill': 'nav.split_merge',
  '/reports': 'nav.reports',
  '/audit': 'nav.audit',
  '/table-bookings': 'nav.bookings',
  '/post-items': 'nav.post_items',
  '/staff-management': 'nav.staff',
  '/user-management': 'nav.staff',
  '/analytics': 'nav.analytics',
  '/admin-config': 'nav.admin_config',
  '/zone-management': 'nav.zones',
  '/menu-categories': 'nav.post_items',
  '/manager-dashboard': 'nav.dashboard',
  '/close-shift-report': 'nav.close_shift',
  '/api-spec': 'nav.api_spec',
  '/void-report': 'nav.void_report',
  '/order-entry-kds': 'nav.kds',
  '/stock-management': 'nav.stock',
  '/weekly-roster': 'nav.roster',
  '/notifications': 'nav.notifications',
};

let liveAssignments: Record<UserRole, string[]> | null = null;
let liveRuleIds: string[] = [...FALLBACK_IDS];
const accessListeners = new Set<() => void>();

function notifyAccessRules() {
  accessListeners.forEach((listener) => listener());
}

export function subscribeAccessRules(listener: () => void): () => void {
  accessListeners.add(listener);
  return () => {
    accessListeners.delete(listener);
  };
}

export function accessAssignmentsLoaded(): boolean {
  return liveAssignments != null;
}

export function setLiveAccessAssignments(
  next: Partial<Record<UserRole, string[]>> | null,
  ruleIds?: string[],
) {
  if (!next) {
    liveAssignments = null;
    liveRuleIds = [...FALLBACK_IDS];
    notifyAccessRules();
    return;
  }
  if (ruleIds?.length) liveRuleIds = [...ruleIds];
  const merged = {} as Record<UserRole, string[]>;
  for (const role of ACCESS_ROLES) {
    merged[role] = Array.isArray(next[role]) ? [...next[role]!] : [];
  }
  merged.Admin = [...liveRuleIds];
  liveAssignments = merged;
  notifyAccessRules();
}

export function getLiveAccessAssignments(): Record<UserRole, string[]> {
  return liveAssignments ?? DEFAULT_ACCESS_ASSIGNMENTS;
}

export function hasAccess(
  role: UserRole | undefined,
  ruleId: string,
  assignments?: Record<UserRole, string[]>,
): boolean {
  if (!role) return false;
  if (role === 'Admin') return true;
  const matrix = assignments ?? liveAssignments ?? DEFAULT_ACCESS_ASSIGNMENTS;
  return (matrix[role] ?? []).includes(ruleId);
}

export function parseAccessRules(raw: unknown): AccessRuleDef[] {
  if (!Array.isArray(raw)) return [];
  const out: AccessRuleDef[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id) continue;
    out.push({
      id,
      group: typeof rec.group === 'string' ? rec.group : '',
      label: typeof rec.label === 'string' && rec.label.trim() ? rec.label : id,
      description: typeof rec.description === 'string' ? rec.description : '',
    });
  }
  return out;
}

export function normalizeAssignments(
  incoming: Partial<Record<UserRole, string[]>> | undefined,
  knownIds?: string[],
): Record<UserRole, string[]> {
  const ids = knownIds?.length ? knownIds : [...FALLBACK_IDS];
  const known = new Set(ids);
  const out = {} as Record<UserRole, string[]>;
  for (const role of ACCESS_ROLES) {
    const list = incoming?.[role];
    out[role] = Array.isArray(list) ? list.filter((id) => known.has(id)) : [];
  }
  out.Admin = [...ids];
  return out;
}
