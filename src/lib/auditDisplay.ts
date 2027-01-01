import type { AuditLog } from '@/lib/api/types';

export const AUDIT_ACTION_GROUPS: Array<{ label: string; actions: string[] }> = [
  {
    label: 'Orders',
    actions: ['ORDER_ITEMS_ADD', 'ITEM_UPDATE', 'ITEM_VOID', 'ORDER_CLEAR', 'ORDER_DELETE', 'ORDER_EDIT', 'ORDER_REOPEN'],
  },
  {
    label: 'Payments',
    actions: ['PAYMENT', 'RECEIPT_PRINT'],
  },
  {
    label: 'Tables',
    actions: ['TABLE_CREATE', 'TABLE_UPDATE', 'TABLE_DELETE', 'TABLE_TRANSFER', 'TABLE_MERGE', 'TABLE_SPLIT', 'TABLE_STATUS', 'TABLE_LAYOUT'],
  },
  {
    label: 'Menu',
    actions: ['MENU_ITEM_CREATE', 'MENU_ITEM_UPDATE', 'MENU_ITEM_DELETE', 'CATEGORY_CREATE', 'CATEGORY_UPDATE', 'CATEGORY_DELETE', 'CATEGORY_PRINTERS'],
  },
  {
    label: 'Setup',
    actions: ['ZONE_CREATE', 'ZONE_UPDATE', 'ZONE_DELETE', 'PRINTER_CREATE', 'PRINTER_UPDATE', 'PRINTER_DELETE', 'ORDER_TYPE_CREATE', 'ORDER_TYPE_UPDATE', 'ORDER_TYPE_DELETE', 'CONFIG_UPDATE'],
  },
  {
    label: 'Staff',
    actions: ['STAFF_CREATE', 'STAFF_UPDATE', 'STAFF_DELETE', 'PIN_SET', 'PIN_DELETE', 'PASSWORD_RESET'],
  },
  {
    label: 'Bookings',
    actions: ['BOOKING_CREATE', 'BOOKING_UPDATE', 'BOOKING_DELETE'],
  },
  {
    label: 'Stock',
    actions: ['STOCK_CREATE', 'STOCK_UPDATE', 'STOCK_DELETE', 'STOCK_COUNT'],
  },
  {
    label: 'Shift',
    actions: ['SHIFT_OPEN', 'SHIFT_CLOSE', 'DRAWER_COUNT'],
  },
  {
    label: 'Roster',
    actions: ['ROSTER_CREATE', 'ROSTER_UPDATE', 'ROSTER_DELETE'],
  },
];

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  ORDER_ITEMS_ADD: 'Items added',
  ITEM_UPDATE: 'Item updated',
  ITEM_VOID: 'Item cancelled',
  ORDER_CLEAR: 'Order cleared',
  ORDER_DELETE: 'Order deleted',
  ORDER_EDIT: 'Order edited',
  ORDER_REOPEN: 'Order reopened',
  PAYMENT: 'Payment',
  RECEIPT_PRINT: 'Receipt printed',
  TABLE_CREATE: 'Table created',
  TABLE_UPDATE: 'Table updated',
  TABLE_DELETE: 'Table deleted',
  TABLE_TRANSFER: 'Table moved',
  TABLE_MERGE: 'Tables merged',
  TABLE_SPLIT: 'Table split',
  TABLE_STATUS: 'Table status',
  TABLE_LAYOUT: 'Floor layout',
  MENU_ITEM_CREATE: 'Menu item created',
  MENU_ITEM_UPDATE: 'Menu item updated',
  MENU_ITEM_DELETE: 'Menu item deleted',
  CATEGORY_CREATE: 'Category created',
  CATEGORY_UPDATE: 'Category updated',
  CATEGORY_DELETE: 'Category deleted',
  CATEGORY_PRINTERS: 'Category printers',
  ZONE_CREATE: 'Zone created',
  ZONE_UPDATE: 'Zone updated',
  ZONE_DELETE: 'Zone deleted',
  PRINTER_CREATE: 'Printer created',
  PRINTER_UPDATE: 'Printer updated',
  PRINTER_DELETE: 'Printer deleted',
  ORDER_TYPE_CREATE: 'Order type created',
  ORDER_TYPE_UPDATE: 'Order type updated',
  ORDER_TYPE_DELETE: 'Order type deleted',
  CONFIG_UPDATE: 'Config updated',
  STAFF_CREATE: 'Staff created',
  STAFF_UPDATE: 'Staff updated',
  STAFF_DELETE: 'Staff deleted',
  PIN_SET: 'PIN set',
  PIN_DELETE: 'PIN removed',
  PASSWORD_RESET: 'Password reset',
  BOOKING_CREATE: 'Booking created',
  BOOKING_UPDATE: 'Booking updated',
  BOOKING_DELETE: 'Booking deleted',
  STOCK_CREATE: 'Stock created',
  STOCK_UPDATE: 'Stock updated',
  STOCK_DELETE: 'Stock deleted',
  STOCK_COUNT: 'Stock counted',
  SHIFT_OPEN: 'Shift opened',
  SHIFT_CLOSE: 'Shift closed',
  DRAWER_COUNT: 'Drawer counted',
  ROSTER_CREATE: 'Roster created',
  ROSTER_UPDATE: 'Roster updated',
  ROSTER_DELETE: 'Roster deleted',
};

const SECRET_KEY = /pin|password|passwd|cvv|cvc|secret|hash|token/i;

export function auditActionLabel(action: string | null | undefined): string {
  const key = String(action ?? '').trim();
  if (!key) return '—';
  return AUDIT_ACTION_LABELS[key] || key;
}

export type AuditBadgeTone = 'red' | 'orange' | 'green' | 'blue';

export function auditBadgeTone(action: string | null | undefined): AuditBadgeTone {
  const key = String(action ?? '');
  if (key === 'ITEM_VOID' || key === 'ORDER_CLEAR' || key.endsWith('_DELETE')) return 'red';
  if (key === 'ORDER_REOPEN' || key === 'ORDER_EDIT' || key === 'PASSWORD_RESET' || key === 'PIN_SET') return 'orange';
  if (key.endsWith('_CREATE') || key === 'ORDER_ITEMS_ADD' || key === 'PAYMENT') return 'green';
  return 'blue';
}

export function auditBadgeClass(action: string | null | undefined): string {
  const tone = auditBadgeTone(action);
  if (tone === 'red') return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
  if (tone === 'orange') return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  if (tone === 'green') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  return 'bg-sky-500/10 text-sky-300 border-sky-500/25';
}

export function isDeleteOrCancelAction(action: string | null | undefined): boolean {
  const key = String(action ?? '');
  return key === 'ITEM_VOID' || key === 'ORDER_CLEAR' || key.endsWith('_DELETE');
}

export function formatAuditTime(iso: string | undefined | null, timezone: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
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

export function dash(value: unknown): string {
  if (value == null) return '—';
  const text = String(value).trim();
  return text || '—';
}

export function staffDisplayName(log: Pick<AuditLog, 'staffName' | 'staffId'>): string {
  const name = log.staffName?.trim();
  if (name) return name;
  if (log.staffId?.trim()) return log.staffId;
  return 'system';
}

/** Parse API JSON strings. Truncated payloads stay as raw text. */
export function parseAuditJson(raw: string | null | undefined): unknown {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function isParsedJsonObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (!isParsedJsonObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = redactAuditValue(nested);
  }
  return out;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return isParsedJsonObject(value);
}

const FIELD_LABELS: Record<string, string> = {
  paymentId: 'Payment',
  orderId: 'Order',
  tableId: 'Table',
  table: 'Table',
  tableLabel: 'Table',
  guestCount: 'Guests',
  covers: 'Guests',
  orderTypeId: 'Order type',
  orderTypeName: 'Order type',
  completedAt: 'Closed at',
  closedAt: 'Closed at',
  openedAt: 'Opened at',
  openedBy: 'Opened by',
  unitPrice: 'Unit price',
  cashTendered: 'Cash received',
  roomNumber: 'Room',
  entType: 'ENT type',
  methodLabel: 'Payment method',
  cardName: 'Card',
  cardNumber: 'Card number',
  discountTotalPercent: 'Bill discount %',
  discountFoodPercent: 'Food discount %',
  discountDrinkPercent: 'Drink discount %',
  discountItems: 'Item discounts',
  sourceOrderId: 'From order',
  sourceTable: 'From table',
  stockItemId: 'Stock item',
  userId: 'Staff',
  staffId: 'Staff',
  staffName: 'Staff',
  voidReason: 'Cancel reason',
  voidedAt: 'Cancelled at',
  voidedByStaffName: 'Cancelled by',
  khmerName: 'Khmer name',
  isActive: 'Active',
  sortOrder: 'Sort order',
  printerIp: 'Printer IP',
  printerPort: 'Printer port',
  serviceChargePercent: 'Service charge %',
  vatPercent: 'VAT %',
};

const RULE_LABELS: Record<string, string> = {
  'nav.floor': 'Floor Map',
  'nav.split_merge': 'Split & Merge Bill',
  'nav.reports': 'Reports',
  'nav.audit': 'Audit',
  'nav.bookings': 'Table Bookings',
  'nav.post_items': 'Post Items',
  'nav.staff': 'Staff',
  'nav.analytics': 'Analytics',
  'nav.admin_config': 'Admin Config',
  'nav.zones': 'Zone management',
  'nav.dashboard': 'Manager dashboard',
  'nav.close_shift': 'Close shift',
  'nav.api_spec': 'API spec',
  'nav.void_report': 'Void report',
  'nav.kds': 'Kitchen display',
  'nav.stock': 'Stock',
  'nav.roster': 'Weekly roster',
  'nav.notifications': 'Notifications',
  'pos.send_items': 'Send items',
  'pos.update_item': 'Update item',
  'pos.void': 'Void item',
  'pos.clear_order': 'Clear table',
  'pos.edit_floor': 'Edit floor',
  'pos.add_table': 'Add tables',
  'pos.delete_table': 'Delete table',
  'pos.comp': 'Complimentary',
  'pos.discount': 'Discount',
  'pos.split': 'Split bill',
  'pos.merge': 'Merge tables',
  'pos.transfer': 'Transfer tables',
  'pos.pay': 'Take payment',
  'pos.ent': 'ENT payment',
  'pos.print_bill': 'Print bill',
  'pos.reprint': 'Reprint receipt',
  'pos.reopen': 'Reopen order',
  'pos.update_paid': 'Update paid order',
  'pos.kds': 'Update kitchen tickets',
  'bookings.write': 'Manage bookings',
  'bookings.delete': 'Delete booking',
  'catalog.manage': 'Edit menu',
  'catalog.availability': 'Item availability',
  'catalog.order_types': 'Order types',
  'catalog.delete': 'Delete menu items',
  'reports.print': 'Print reports',
  'shift.open': 'Open shift',
  'shift.close': 'Close shift action',
  'shift.drawer': 'Count drawer',
  'stock.count': 'Count stock',
  'stock.manage': 'Manage stock',
  'stock.delete': 'Delete stock',
  'roster.manage': 'Manage roster',
  'notifications.send': 'Send notification',
  'staff.manage': 'Manage staff',
  'staff.pin': 'Staff PIN',
  'staff.password': 'Reset password',
  'staff.delete': 'Delete staff',
  'zones.admin': 'Create / delete zones',
  'printers.manage': 'Manage printers',
  'printers.delete': 'Remove printers',
  'config.save': 'Save venue settings',
};

const MONEY_KEY = /(^|[._])(total|amount|price|tip|discount|cash|float|variance|subtotal|vat|deposit|change)([A-Z]|$)|unitPrice|cashTendered|openingFloat/i;
const PERCENT_KEY = /percent|pct/i;
const DATE_KEY = /(At|Date|Time)$|closedAt|openedAt|voidedAt|completedAt|paidAt|seatedAt/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export function auditFieldLabel(key: string): string {
  const leaf = key.includes('.') ? key.slice(key.lastIndexOf('.') + 1) : key;
  if (FIELD_LABELS[leaf]) return FIELD_LABELS[leaf];
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  const spaced = leaf
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function looksLikeAuditJson(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  return (text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'));
}

function titleCaseToken(value: string): string {
  return value
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatMoney(value: number): string {
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatAuditScalar(
  value: unknown,
  key = '',
  timezone?: string,
): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (PERCENT_KEY.test(key)) return `${value}%`;
    if (MONEY_KEY.test(key)) return formatMoney(value);
    return String(value);
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return '—';
    if (RULE_LABELS[text]) return RULE_LABELS[text];
    if (DATE_KEY.test(key) || ISO_DATE.test(text)) {
      const formatted = formatAuditTime(text, timezone || 'Asia/Phnom_Penh');
      if (formatted !== text) return formatted;
    }
    if (/^(true|false)$/i.test(text)) return /^true$/i.test(text) ? 'Yes' : 'No';
    if (/^[A-Z][A-Z0-9_]+$/.test(text) && text.length > 2) return titleCaseToken(text);
    if (/^(cash|card|qr|room|ent)$/i.test(text)) return text.toUpperCase() === 'QR' || text.toLowerCase() === 'qr' ? 'QR' : titleCaseToken(text);
    const numeric = Number(text);
    if (text !== '' && Number.isFinite(numeric) && MONEY_KEY.test(key) && /^-?\d+(\.\d+)?$/.test(text)) {
      return formatMoney(numeric);
    }
    if (PERCENT_KEY.test(key) && Number.isFinite(numeric) && /^-?\d+(\.\d+)?$/.test(text)) {
      return `${numeric}%`;
    }
    return text;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return 'None';
    if (value.every((row) => row == null || ['string', 'number', 'boolean'].includes(typeof row))) {
      return value.map((row) => formatAuditScalar(row, key, timezone)).join(', ');
    }
    return `${value.length} ${value.length === 1 ? 'entry' : 'entries'}`;
  }
  if (isPlainObject(value)) {
    const name = value.name ?? value.label ?? value.tableLabel ?? value.table;
    if (typeof name === 'string' && name.trim()) return name.trim();
    return 'Details';
  }
  return String(value);
}

export function flattenAudit(value: unknown, prefix = ''): Record<string, string> {
  const rows: Record<string, string> = {};
  if (value == null) return rows;
  if (Array.isArray(value) || !isPlainObject(value)) {
    rows[prefix || 'value'] = formatAuditScalar(value, prefix);
    return rows;
  }
  for (const [key, nested] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(nested) || isPlainObject(nested)) {
      rows[path] = formatAuditScalar(nested, path);
    } else {
      rows[path] = formatAuditScalar(nested, path);
    }
  }
  return rows;
}

export function formatScalar(value: unknown): string {
  return formatAuditScalar(value);
}

export function auditValuesDiffer(before: unknown, after: unknown): boolean {
  if (before === after) return false;
  if (before == null && after == null) return false;
  try {
    return JSON.stringify(before) !== JSON.stringify(after);
  } catch {
    return String(before) !== String(after);
  }
}

export function changedAuditKeys(before: unknown, after: unknown): Set<string> {
  const left = isPlainObject(before) ? before : {};
  const right = isPlainObject(after) ? after : {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  const changed = new Set<string>();
  for (const key of keys) {
    if (auditValuesDiffer(left[key], right[key])) changed.add(key);
  }
  return changed;
}

export function isAuditForbidden(err: unknown): boolean {
  return err instanceof Error && /access denied|forbidden|403|permission/i.test(err.message);
}

/** Reopen reason lives on afterJson.reason. Void reason lives on voidItem.voidReason. */
export function auditReason(log: AuditLog): string {
  const voidReason = log.voidItem?.voidReason?.trim();
  if (voidReason) return voidReason;
  const after = parseAuditJson(log.afterJson);
  if (isParsedJsonObject(after) && typeof after.reason === 'string') {
    return after.reason.trim();
  }
  const summary = String(log.summary ?? '');
  const match = summary.match(/\bReason:\s*(.+)$/i);
  return match?.[1]?.trim() || '';
}

export function orderLinkLabel(log: AuditLog): string {
  const id = log.orderId?.trim();
  if (!id) return '—';
  const digits = id.replace(/\D/g, '');
  if (digits.length >= 3) return `#${digits.slice(-4)}`;
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

export type AuditLineItem = {
  id?: string;
  name: string;
  khmerName?: string | null;
  qty: number;
  unitPrice: number;
  notes?: string | null;
  size?: string | null;
  free?: boolean;
  voidedAt?: string | null;
  voidReason?: string | null;
};

export function asAuditLineItems(raw: unknown): AuditLineItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const rec = isPlainObject(row) ? row : {};
    return {
      id: rec.id != null ? String(rec.id) : undefined,
      name: String(rec.name ?? 'Item'),
      khmerName: rec.khmerName != null ? String(rec.khmerName) : null,
      qty: Number(rec.qty ?? 1) || 1,
      unitPrice: Number(rec.unitPrice ?? rec.unit_price ?? 0) || 0,
      notes: rec.notes != null ? String(rec.notes) : rec.note != null ? String(rec.note) : null,
      size: rec.size != null ? String(rec.size) : null,
      free: rec.free === true,
      voidedAt: rec.voidedAt != null ? String(rec.voidedAt) : rec.voided_at != null ? String(rec.voided_at) : null,
      voidReason: rec.voidReason != null ? String(rec.voidReason) : rec.void_reason != null ? String(rec.void_reason) : null,
    };
  });
}
