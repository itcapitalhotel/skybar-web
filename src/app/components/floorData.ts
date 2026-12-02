export type TableStatus = 'available' | 'occupied' | 'reserved' | 'bill';
export type TableShape = 'circle' | 'rect' | 'cabana' | 'stool';
export type OrderItemStatus = 'Queued' | 'In Prep' | 'Ready' | 'Served' | 'Voided';

export interface TableData {
  id: string;
  label: string;
  /** Zone id from GET /zones (and table.zone) — not a display label */
  zone: string;
  status: TableStatus;
  guests: number;
  orderTypeId?: string;
  orderTypeName?: string;
  capacity: number;
  staff: string;
  seatedMinutes: number;
  minSpend?: number;
  orderTotal: number;
  shape: TableShape;
  /** Visual size multiplier. 1 is the default for that shape. */
  scale?: number;
  x: number;
  y: number;
  parentTableId?: string | null;
  splitIndex?: number | null;
  splitGroupId?: string | null;
}

export const MIN_TABLE_SCALE = 0.6;
export const MAX_TABLE_SCALE = 2.2;

export function clampTableScale(value: number | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(MAX_TABLE_SCALE, Math.max(MIN_TABLE_SCALE, Math.round(n * 100) / 100));
}

export type LayoutKind = 'wall' | 'room' | 'bar' | 'stage' | 'dance' | 'label' | 'circle';

export interface ZoneLayoutObject {
  id: string;
  kind: LayoutKind;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
  color?: string;
}

export interface ZoneMeta {
  id: string;
  label: string;
  color: string;
  accentColor: string;
  description: string;
  canvasWidth: number;
  canvasHeight: number;
  layout: ZoneLayoutObject[];
}

const LAYOUT_KINDS: LayoutKind[] = ['wall', 'room', 'bar', 'stage', 'dance', 'label', 'circle'];

export function parseZoneLayout(raw: unknown): ZoneLayoutObject[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { objects?: unknown }).objects)
      ? (raw as { objects: unknown[] }).objects
      : [];
  return list
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const o = row as Record<string, unknown>;
      const kind = String(o.kind ?? '') as LayoutKind;
      if (!LAYOUT_KINDS.includes(kind)) return null;
      const x = Number(o.x);
      const y = Number(o.y);
      const w = Number(o.w);
      const h = Number(o.h);
      if (![x, y, w, h].every(Number.isFinite)) return null;
      const item: ZoneLayoutObject = {
        id: String(o.id ?? `shape-${Math.random().toString(36).slice(2, 9)}`),
        kind,
        x,
        y,
        w: Math.max(8, w),
        h: Math.max(8, h),
      };
      if (typeof o.label === 'string' && o.label.trim()) item.label = o.label.trim();
      if (typeof o.color === 'string' && o.color.trim()) item.color = o.color.trim();
      return item;
    })
    .filter((row): row is ZoneLayoutObject => row != null);
}

export interface OrderItem {
  id: string;
  /** Catalog menu item id — required when posting to API */
  menuItemId?: string;
  categoryId?: string;
  name: string;
  khmerName?: string | null;
  qty: number;
  unitPrice: number;
  status: OrderItemStatus;
  notes?: string;
  size?: string;
}

export function formatTimer(minutes: number): string {
  if (minutes === 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
  return `${m}m`;
}

export function calcOrderTotal(items: OrderItem[]): number {
  return items.reduce((acc, i) => (i.status !== 'Voided' ? acc + i.unitPrice * i.qty : acc), 0);
}
