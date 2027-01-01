import type { UserRole } from '@/lib/api/types';
import { getAuthUser } from '@/lib/api/config';
import { accessAssignmentsLoaded, canOpenFloor, canOpenReports, hasAccess, ROUTE_ACCESS_RULE } from '@/lib/accessRules';

export const PUBLIC_PATHS = new Set(['/login']);

export const NAV_TABS = [
  { label: 'Floor Map', href: '/', ruleId: 'nav.floor', roles: ['Admin', 'Manager', 'Supervisor', 'Service', 'Bartender', 'Cashier'] as UserRole[] },
  { label: 'Split & Merge Bill', href: '/shift-cash-split-bill', ruleId: 'nav.split_merge', roles: ['Admin', 'Manager', 'Supervisor', 'Service', 'Bartender', 'Cashier'] as UserRole[] },
  { label: 'Reports', href: '/reports', ruleId: 'nav.reports', roles: ['Admin', 'Manager', 'Supervisor', 'Finance', 'Bartender', 'Cashier'] as UserRole[] },
  { label: 'Audit', href: '/audit', ruleId: 'nav.audit', roles: ['Admin', 'Manager', 'Supervisor', 'Finance'] as UserRole[] },
  { label: 'Table Bookings', href: '/table-bookings', ruleId: 'nav.bookings', roles: ['Admin', 'Manager', 'Supervisor', 'Service', 'Bartender', 'Cashier'] as UserRole[] },
  { label: 'Post Items', href: '/post-items', ruleId: 'nav.post_items', roles: ['Admin', 'Manager', 'Supervisor'] as UserRole[] },
  { label: 'Staff', href: '/staff-management', ruleId: 'nav.staff', roles: ['Admin'] as UserRole[] },
  { label: 'Analytics', href: '/analytics', ruleId: 'nav.analytics', roles: ['Admin', 'Manager', 'Supervisor', 'Finance'] as UserRole[] },
  { label: 'Admin Config', href: '/admin-config', ruleId: 'nav.admin_config', roles: ['Admin'] as UserRole[] },
] as const;

const ROUTE_ACCESS: Record<string, UserRole[]> = Object.fromEntries(
  NAV_TABS.map((tab) => [tab.href, [...tab.roles]]),
);

ROUTE_ACCESS['/user-management'] = ['Admin'];
ROUTE_ACCESS['/zone-management'] = ['Admin', 'Manager', 'Supervisor'];
ROUTE_ACCESS['/menu-categories'] = ['Admin', 'Manager', 'Supervisor'];
ROUTE_ACCESS['/manager-dashboard'] = ['Admin', 'Manager', 'Supervisor'];
ROUTE_ACCESS['/close-shift-report'] = ['Admin', 'Manager', 'Supervisor'];
ROUTE_ACCESS['/api-spec'] = ['Admin'];
ROUTE_ACCESS['/void-report'] = ['Admin', 'Manager', 'Supervisor', 'Finance', 'Service', 'Bartender', 'Cashier'];
ROUTE_ACCESS['/order-entry-kds'] = ['Admin', 'Manager', 'Supervisor', 'Service', 'Bartender', 'Cashier'];
ROUTE_ACCESS['/stock-management'] = ['Admin', 'Manager', 'Supervisor', 'Finance', 'Service', 'Bartender', 'Cashier'];
ROUTE_ACCESS['/weekly-roster'] = ['Admin', 'Manager', 'Supervisor', 'Finance', 'Service', 'Bartender', 'Cashier'];
ROUTE_ACCESS['/notifications'] = ['Admin', 'Manager', 'Supervisor', 'Finance', 'Service', 'Bartender', 'Cashier'];

const ROUTE_KEYS = Object.keys(ROUTE_ACCESS).sort((a, b) => b.length - a.length);

export function isUserRole(value: string | undefined): value is UserRole {
  return (
    value === 'Admin'
    || value === 'Manager'
    || value === 'Supervisor'
    || value === 'Finance'
    || value === 'Service'
    || value === 'Bartender'
    || value === 'Cashier'
  );
}

/** Floor ops, menu, stock, bookings. Deletes and venue settings stay Admin. */
export function isManagerLevel(role: UserRole): boolean {
  return role === 'Admin' || role === 'Manager' || role === 'Supervisor';
}

export function isFinanceLevel(role: UserRole): boolean {
  return isManagerLevel(role) || role === 'Finance';
}

/** GET /api/audit-logs — waiter/cashier must not see it. */
export function canViewAudit(role: UserRole): boolean {
  return hasAccess(role, 'nav.audit');
}

export function isServiceLevel(role: UserRole): boolean {
  return isManagerLevel(role) || role === 'Service' || role === 'Bartender' || role === 'Cashier';
}

export function canAccessRoute(
  pathname: string,
  role: UserRole,
  assignments?: Record<UserRole, string[]>,
): boolean {
  for (const path of ROUTE_KEYS) {
    const matches =
      path === '/'
        ? pathname === '/'
        : pathname === path || pathname.startsWith(`${path}/`);

    if (matches) {
      if (path === '/') return canOpenFloor(role, assignments);
      if (path === '/reports') return canOpenReports(role, assignments);
      const ruleId = ROUTE_ACCESS_RULE[path];
      if (ruleId) return hasAccess(role, ruleId, assignments);
      return ROUTE_ACCESS[path].includes(role);
    }
  }

  // Finance and Service only open the pages listed for them.
  if (role === 'Finance' || role === 'Service') return false;

  // Unknown routes — allow any other authenticated role (prevents redirect traps on new pages)
  return true;
}

/**
 * Display-only redirect. The middleware decides access from the server session.
 * A role edited in DevTools cannot open a page the server rejected.
 */
export function getAuthRedirect(pathname: string): string | null {
  if (typeof window === 'undefined') return null;
  const role = getAuthUser()?.role;
  if (!isUserRole(role)) return null;

  const isPublic = PUBLIC_PATHS.has(pathname);
  if (isPublic) return role === 'Finance' ? '/reports' : '/';
  if (role !== 'Admin' && !accessAssignmentsLoaded()) return null;
  if (!canAccessRoute(pathname, role)) return role === 'Finance' ? '/reports' : '/';
  return null;
}
