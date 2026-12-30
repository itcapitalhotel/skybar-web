'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import TopNav from '@/components/TopNav';
import LockModal from '@/components/LockModal';
import {
  TrendingUp, BarChart2, Users, Clock,
  RefreshCw, DollarSign, Repeat, Award, MapPin, CreditCard, Star, X, Search,
} from 'lucide-react';
import DateRangePicker, { type DateRangeValue } from '@/components/DateRangePicker';
import { analyticsApi, configApi, dashboardApi, zonesApi } from '@/lib/api/client';
import type {
  AnalyticsQueryParams,
  AnalyticsRevenueSeriesPoint,
  AnalyticsSoldItemsResponse,
  AnalyticsTransactionDetail,
  AnalyticsZoneRevenue,
  DashboardSummary,
  PaymentBreakdown,
  ZoneData,
} from '@/lib/api/types';
import { findZone } from '@/lib/zoneResolve';
import { isEntMethod } from '@/lib/entPayment';
import { DEFAULT_REPORT_RATES, type ReportRates } from '@/app/reports/reportDocumentHelpers';
import {
  filterChecksByOpenedRange,
  kpisFromChecks,
  paymentsFromChecks,
  seriesFromChecks,
  staffFromChecks,
  zonesFromChecks,
} from '@/app/analytics/fromCheckDetails';
import { soldCategoryBucket } from '@/lib/orderFree';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

// ─── Types ────────────────────────────────────────────────────────────────────
type RevenueGranularity = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';

interface RevenuePoint {
  key: string;
  /** Short axis tick under the bar */
  label: string;
  /** Fuller label for tooltips / peak copy */
  fullLabel: string;
  revenue: number;
  orders: number;
}

const REVENUE_VIEWS: { id: RevenueGranularity; label: string }[] = [
  { id: 'hourly', label: 'Hourly' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
];

interface TopItem {
  name: string;
  menuItemId?: string;
  size?: string;
  qty: number;
  revenue: number;
  category: string;
  freeQty?: number;
}

interface TableTurnover {
  zoneId?: string;
  zone: string;
  avgMinutes: number;
  turns: number;
  revenue: number;
  color: string;
}

interface StaffPerformance {
  name: string;
  role: string;
  orders: number;
  revenue: number;
  avgOrderValue: number;
  covers: number;
  avatar: string;
  color: string;
}

type DatePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

const DATE_PRESETS: { id: Exclude<DatePreset, 'custom'>; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
];

const EMPTY_DASHBOARD: DashboardSummary = {
  zoneRevenue: [],
  topItems: [],
  paymentBreakdown: [],
  hourlyData: [],
  activeTables: 0,
  awaitingBill: 0,
};

const DEFAULT_TIMEZONE = 'Asia/Bangkok';
const PAYMENT_COLORS = ['#06b6d4', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#64748b'];
const FALLBACK_ZONE_COLORS = ['#f59e0b', '#06b6d4', '#10b981', '#a855f7', '#ec4899', '#64748b'];

interface ZoneRevenueRow {
  zoneId: string;
  zone: string;
  revenue: number;
  orders: number;
  tables: number;
  color: string;
}

interface ZoneSeriesPoint {
  key: string;
  label: string;
  fullLabel?: string;
  revenue: number;
  orders: number;
  [zoneKey: string]: string | number | undefined;
}

function money(amount: number): string {
  const value = Number(amount);
  const safe = Number.isFinite(value) ? value : 0;
  return `$${safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function zoneSlug(zoneId: string): string {
  return `z_${String(zoneId).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
}

function toApiGranularity(g: RevenueGranularity): AnalyticsQueryParams['granularity'] {
  switch (g) {
    case 'hourly': return 'hour';
    case 'daily': return 'day';
    case 'weekly': return 'week';
    case 'monthly': return 'month';
    case 'yearly': return 'year';
  }
}

/** YYYY-MM-DD business date in a venue timezone. Before 5:00 AM it is still the previous night. */
function venueDateString(timezone: string, date = new Date()): string {
  const tz = timezone || DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? '0');
  let year = read('year');
  let month = read('month');
  let day = read('day');
  if (read('hour') < 5) {
    const previous = new Date(Date.UTC(year, month - 1, day));
    previous.setUTCDate(previous.getUTCDate() - 1);
    year = previous.getUTCFullYear();
    month = previous.getUTCMonth() + 1;
    day = previous.getUTCDate();
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addCalendarDays(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function venueTodayRange(timezone: string): DateRangeValue {
  const t = venueDateString(timezone);
  return { from: t, to: t };
}

function presetToRange(preset: Exclude<DatePreset, 'custom'>, timezone: string): DateRangeValue {
  const today = venueDateString(timezone);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'yesterday') {
    const y = addCalendarDays(today, -1);
    return { from: y, to: y };
  }
  if (preset === '7d') return { from: addCalendarDays(today, -6), to: today };
  return { from: addCalendarDays(today, -29), to: today };
}

/** Suggested window when switching granularity — still synced for Total + Zone */
function rangeForGranularity(g: RevenueGranularity, timezone: string): DateRangeValue {
  const today = venueDateString(timezone);
  if (g === 'hourly') return { from: today, to: today };
  if (g === 'daily') return { from: addCalendarDays(today, -13), to: today };
  if (g === 'weekly') return { from: addCalendarDays(today, -(7 * 11)), to: today };
  if (g === 'monthly') return { from: addCalendarDays(today, -364), to: today };
  return { from: addCalendarDays(today, -(365 * 4)), to: today };
}

function buildQuery(
  preset: DatePreset,
  from: string,
  to: string,
  timezone: string,
  extra?: Pick<AnalyticsQueryParams, 'zoneId' | 'granularity'>,
): AnalyticsQueryParams {
  return {
    range: preset === 'custom' ? 'custom' : preset,
    from,
    to,
    timezone: timezone || DEFAULT_TIMEZONE,
    ...extra,
  };
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function parseYmd(raw: string): { y: number; m: number; d: number } | null {
  const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function formatHourShort(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const h12 = h % 12 || 12;
  return `${h12}${h >= 12 ? 'p' : 'a'}`;
}

function formatHourFull(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const h12 = h % 12 || 12;
  return `${h12} ${h >= 12 ? 'PM' : 'AM'}`;
}

/**
 * Parse an hour-of-day (0–23) from API keys/labels.
 * IMPORTANT: do not use /^(\d{1,2})/ on ISO dates — that matches year `2026` → always 8pm.
 */
function parseHourOfDay(raw: string | number, timezone: string): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const h = Math.floor(raw);
    return h >= 0 && h <= 23 ? h : null;
  }

  const s = String(raw ?? '').trim();
  if (!s) return null;

  // "9 PM" / "9p" / "9pm"
  const ampm = s.match(/^(\d{1,2})\s*(am|pm|a|p)\.?$/i);
  if (ampm) {
    let h = Number(ampm[1]) % 12;
    if (/^pm?$/i.test(ampm[2])) h += 12;
    return h;
  }

  // Plain "21:00" / "9:00" (not a YYYY-MM-DD date)
  if (!/^\d{4}-\d{2}-\d{2}/.test(s) && !s.includes('T')) {
    const hhmm = s.match(/^(\d{1,2})(?::(\d{2}))?$/);
    if (hhmm) {
      const h = Number(hhmm[1]);
      if (h >= 0 && h <= 23) return h;
    }
  }

  // ISO / datetime → hour in venue timezone
  if (/^\d{4}-\d{2}-\d{2}/.test(s) || s.includes('T')) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      try {
        const hourPart = new Intl.DateTimeFormat('en-US', {
          timeZone: timezone || DEFAULT_TIMEZONE,
          hour: 'numeric',
          hourCycle: 'h23',
        }).formatToParts(d).find((p) => p.type === 'hour')?.value;
        const h = Number(hourPart);
        if (Number.isFinite(h) && h >= 0 && h <= 23) return h;
      } catch {
        /* fall through */
      }
    }
  }

  return null;
}

/** Compact professional axis ticks — keep tooltips readable via fullLabel. */
function formatAxisLabel(
  key: string,
  apiLabel: string,
  g: RevenueGranularity,
  timezone: string = DEFAULT_TIMEZONE,
): { key: string; label: string; fullLabel: string } {
  const k = String(key ?? '').trim();
  const api = String(apiLabel ?? '').trim();

  if (g === 'hourly') {
    const hour = parseHourOfDay(k, timezone) ?? parseHourOfDay(api, timezone);
    if (hour != null) {
      const normKey = `${String(hour).padStart(2, '0')}:00`;
      return { key: normKey, label: formatHourShort(hour), fullLabel: formatHourFull(hour) };
    }
    return { key: k || api, label: (api || k).slice(0, 4), fullLabel: api || k };
  }

  if (g === 'daily') {
    const ymd = parseYmd(k) || parseYmd(api);
    if (ymd) {
      const mon = MONTHS_SHORT[ymd.m - 1] ?? '';
      return { key: k || api, label: `${ymd.d}`, fullLabel: `${mon} ${ymd.d}` };
    }
    const named = api.match(/([A-Za-z]{3})\s+(\d{1,2})/);
    if (named) return { key: k || api, label: named[2], fullLabel: `${named[1]} ${named[2]}` };
    return { key: k || api, label: api.slice(0, 4) || k.slice(-2), fullLabel: api || k };
  }

  if (g === 'weekly') {
    const ymd = parseYmd(k);
    if (ymd) {
      const mon = MONTHS_SHORT[ymd.m - 1] ?? '';
      return { key: k || api, label: `${ymd.d} ${mon}`, fullLabel: `Week of ${mon} ${ymd.d}` };
    }
    const cleaned = api.replace(/^W\s*/i, '').trim();
    const named = cleaned.match(/([A-Za-z]{3})\s+(\d{1,2})/);
    if (named) return { key: k || api, label: `${named[2]} ${named[1]}`, fullLabel: `Week of ${named[1]} ${named[2]}` };
    return { key: k || api, label: cleaned.slice(0, 6) || k.slice(5, 10), fullLabel: cleaned || k };
  }

  if (g === 'monthly') {
    const ym = k.match(/^(\d{4})-(\d{2})/) || api.match(/^(\d{4})-(\d{2})/);
    if (ym) {
      const mon = MONTHS_SHORT[Number(ym[2]) - 1] ?? ym[2];
      return { key: k || api, label: mon, fullLabel: `${mon} ${ym[1]}` };
    }
    const named = api.match(/([A-Za-z]{3})/);
    if (named) return { key: k || api, label: named[1], fullLabel: api };
    return { key: k || api, label: api.slice(0, 3) || k.slice(5, 7), fullLabel: api || k };
  }

  // yearly
  const y = k.match(/^(\d{4})/) || api.match(/^(\d{4})/);
  if (y) return { key: k || api, label: y[1].slice(2), fullLabel: y[1] }; // '26'
  return { key: k || api, label: (api || k).slice(0, 4), fullLabel: api || k };
}

function formatMoneyTick(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (Math.abs(value) >= 1000) {
    const thousands = value / 1000;
    return `$${thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1)}k`;
  }
  return `$${Math.round(value)}`;
}

function mapSeriesToChart(
  rows: AnalyticsRevenueSeriesPoint[],
  g: RevenueGranularity,
  timezone: string = DEFAULT_TIMEZONE,
): RevenuePoint[] {
  const points = (rows ?? []).map((row) => {
    const rawKey = String(row.key ?? '');
    const { key, label, fullLabel } = formatAxisLabel(
      rawKey,
      String(row.label ?? rawKey),
      g,
      timezone,
    );
    return {
      key,
      label,
      fullLabel,
      revenue: Number(row.revenue) || 0,
      orders: Number(row.orders) || 0,
    };
  });

  if (g !== 'hourly') return points;

  // Normalize ISO keys → HH:00 and merge any duplicates after TZ conversion
  const merged = new Map<string, RevenuePoint>();
  for (const p of points) {
    const prev = merged.get(p.key);
    if (!prev) {
      merged.set(p.key, p);
    } else {
      merged.set(p.key, {
        ...prev,
        revenue: prev.revenue + p.revenue,
        orders: prev.orders + p.orders,
      });
    }
  }
  return [...merged.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function axisTickInterval(count: number): number | 'preserveStartEnd' {
  if (count <= 8) return 0;
  if (count <= 14) return 1;
  if (count <= 24) return Math.ceil(count / 10) - 1;
  return Math.ceil(count / 8) - 1;
}

function colorizePayments(rows: PaymentBreakdown[] | undefined): PaymentBreakdown[] {
  const list = rows ?? [];
  const hasEntTypes = list.some((p) => Boolean(p.entType));
  return list
    .filter((p) => !(hasEntTypes && (p.method ?? '').toLowerCase() === 'ent' && !p.entType))
    .map((p, i) => ({
      name: String(p.name || 'Other'),
      value: Number(p.value) || 0,
      color: p.color || PAYMENT_COLORS[i % PAYMENT_COLORS.length],
      method: p.method,
      entType: p.entType ?? null,
      cardName: p.cardName ?? null,
    }))
    .sort((a, b) => b.value - a.value);
}

function mapZoneRevenueRows(
  apiRows: AnalyticsZoneRevenue[] | undefined,
  zones: ZoneData[],
): ZoneRevenueRow[] {
  const rows = (apiRows ?? []).map((z, i) => {
    const matched = findZone(zones, z.zoneId) || findZone(zones, z.zone);
    return {
      zoneId: String(z.zoneId || matched?.id || z.zone),
      zone: matched?.label || z.zone || z.zoneId,
      revenue: Number(z.revenue) || 0,
      orders: Number(z.orders) || 0,
      tables: Number(z.tablesWithSales) || 0,
      color: matched?.color || FALLBACK_ZONE_COLORS[i % FALLBACK_ZONE_COLORS.length],
    };
  });
  return rows.sort((a, b) => b.revenue - a.revenue || a.zone.localeCompare(b.zone));
}

function mapZoneSeries(
  rows: AnalyticsRevenueSeriesPoint[],
  zoneKeys: Array<{ zoneId: string; zone: string; key: string; color: string }>,
  selectedZoneId: string,
  g: RevenueGranularity,
  timezone: string = DEFAULT_TIMEZONE,
): ZoneSeriesPoint[] {
  if (selectedZoneId !== 'all') {
    return mapSeriesToChart(rows, g, timezone).map((p) => ({ ...p }));
  }

  return (rows ?? []).map((row) => {
    const rawKey = String(row.key ?? '');
    const { key, label, fullLabel } = formatAxisLabel(
      rawKey,
      String(row.label ?? rawKey),
      g,
      timezone,
    );
    const point: ZoneSeriesPoint = {
      key,
      label,
      fullLabel,
      revenue: Number(row.revenue) || 0,
      orders: Number(row.orders) || 0,
    };
    for (const z of zoneKeys) point[z.key] = 0;
    for (const bz of row.byZone ?? []) {
      const match = zoneKeys.find((z) => z.zoneId === bz.zoneId)
        || zoneKeys.find((z) => z.zone === bz.zone);
      const slug = match?.key || zoneSlug(bz.zoneId || bz.zone);
      if (!(slug in point)) point[slug] = 0;
      point[slug] = (Number(point[slug]) || 0) + (Number(bz.revenue) || 0);
    }
    return point;
  });
}

function granularityCopy(g: RevenueGranularity): { title: string; subtitle: string; peakLabel: string } {
  switch (g) {
    case 'hourly':
      return { title: 'Hourly Revenue', subtitle: 'Sales by hour of day', peakLabel: 'Peak Hour' };
    case 'daily':
      return { title: 'Daily Revenue', subtitle: 'Sales by day', peakLabel: 'Peak Day' };
    case 'weekly':
      return { title: 'Weekly Revenue', subtitle: 'Sales by week', peakLabel: 'Peak Week' };
    case 'monthly':
      return { title: 'Monthly Revenue', subtitle: 'Sales by month', peakLabel: 'Peak Month' };
    case 'yearly':
      return { title: 'Yearly Revenue', subtitle: 'Sales by year', peakLabel: 'Peak Year' };
  }
}

const CATEGORY_COLORS: Record<string, string> = {
  Cocktails: '#f59e0b',
  Food: '#10b981',
  food: '#10b981',
  Drink: '#f59e0b',
  drink: '#f59e0b',
  SET: '#06b6d4',
  set: '#06b6d4',
  Bottles: '#a855f7',
  Beer: '#06b6d4',
  Spirits: '#f59e0b',
  Wine: '#a855f7',
  Hookah: '#ec4899',
  Bites: '#10b981',
};

function mapTopSoldItem(i: {
  name: string;
  menuItemId?: string;
  size?: string | null;
  qty?: number;
  revenue?: number;
  category?: string;
  freeQty?: number;
}): TopItem {
  const size = String(i.size ?? '').trim();
  return {
    name: i.name,
    menuItemId: i.menuItemId,
    size: size || undefined,
    qty: Number(i.qty) || 0,
    revenue: Number(i.revenue) || 0,
    category: i.category || 'Other',
    freeQty: Number(i.freeQty) || 0,
  };
}

function categoryLabel(category: string): string {
  return soldCategoryBucket(category) ?? category;
}

function TopSoldItemRow({ item, rank, maxQty }: { item: TopItem; rank: number; maxQty: number }) {
  const pct = maxQty > 0 ? (item.qty / maxQty) * 100 : 0;
  const catColor = CATEGORY_COLORS[item.category] ?? CATEGORY_COLORS[categoryLabel(item.category)] ?? '#64748b';
  const label = categoryLabel(item.category);
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs font-bold text-muted-foreground w-4 text-right">{rank}</span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-medium text-foreground truncate pr-2">
            {item.name}
            {item.size ? <span className="text-muted-foreground font-normal"> · {item.size}</span> : null}
          </span>
          <div className="flex items-center gap-2 flex-shrink-0">
            <span
              className="text-[10px] px-1.5 py-0.5 rounded-md font-medium"
              style={{ background: `${catColor}15`, color: catColor }}
            >
              {label}
            </span>
            <span className="text-xs font-semibold text-foreground">
              {item.qty}
              {item.freeQty ? <span className="text-[10px] text-emerald-400 font-medium"> · FREE {item.freeQty}</span> : null}
            </span>
          </div>
        </div>
        <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: catColor }} />
        </div>
      </div>
      <span className="text-xs text-muted-foreground w-16 text-right">{money(item.revenue)}</span>
    </div>
  );
}

function RevenueTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ value: number; name: string; payload: RevenuePoint }>;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload as RevenuePoint | undefined;
  const revenue = payload.find((p) => p.name === 'revenue')?.value ?? row?.revenue ?? 0;
  const orders = payload.find((p) => p.name === 'orders')?.value ?? row?.orders ?? 0;
  return (
    <div
      className="rounded-xl px-3.5 py-3 text-xs shadow-2xl min-w-[140px]"
      style={{ background: 'var(--card)', border: '1px solid rgba(6,182,212,0.25)' }}
    >
      <p className="text-foreground mb-2 font-semibold tracking-wide">{row?.fullLabel || row?.label || ''}</p>
      <div className="space-y-1">
        <p className="flex items-center justify-between gap-4">
          <span className="text-cyan-400/80">Revenue</span>
          <span className="font-semibold text-cyan-300">
            ${Number(revenue).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </p>
        <p className="flex items-center justify-between gap-4">
          <span className="text-amber-400/80">Orders</span>
          <span className="font-semibold text-amber-300">{orders}</span>
        </p>
      </div>
    </div>
  );
}

function MoneyTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value: number; name: string; color: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl px-3 py-2.5 text-xs shadow-2xl" style={{ background: 'var(--card)', border: '1px solid rgba(100,116,139,0.2)' }}>
      <p className="text-foreground mb-1 font-semibold">{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color }} className="font-medium">
          {p.name === 'revenue'
            ? `Revenue $${Number(p.value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : `${p.name} ${money(Number(p.value))}`}
        </p>
      ))}
    </div>
  );
}

function ZoneHourlyTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value: number; name: string; color: string; payload?: ZoneSeriesPoint }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const full = payload[0]?.payload?.fullLabel || label;
  return (
    <div className="rounded-xl border border-border px-3 py-2.5 text-xs shadow-xl" style={{ background: 'var(--card)' }}>
      <p className="mb-1.5 font-semibold text-foreground">{full}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}:</span>
          <span className="font-medium text-foreground">{money(Number(p.value))}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function AnalyticsPage() {
  const [isLocked, setIsLocked] = useState(false);
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [preset, setPreset] = useState<DatePreset>('today');
  const [pickerRange, setPickerRange] = useState<DateRangeValue>(() => venueTodayRange(DEFAULT_TIMEZONE));
  const [granularity, setGranularity] = useState<RevenueGranularity>('hourly');
  const [zoneGranularity, setZoneGranularity] = useState<RevenueGranularity>('hourly');
  const [loading, setLoading] = useState(false);
  const [zoneLoading, setZoneLoading] = useState(false);

  const [totalRevenue, setTotalRevenue] = useState(0);
  const [foodSales, setFoodSales] = useState(0);
  const [drinkSales, setDrinkSales] = useState(0);
  const [foodQty, setFoodQty] = useState(0);
  const [drinkQty, setDrinkQty] = useState(0);
  const [freeQty, setFreeQty] = useState(0);
  const [totalOrders, setTotalOrders] = useState(0);
  const [avgOrderValue, setAvgOrderValue] = useState(0);
  const [totalCovers, setTotalCovers] = useState(0);
  const [topItems, setTopItems] = useState<TopItem[]>([]);
  const [soldItemCount, setSoldItemCount] = useState(0);
  const [itemsModalOpen, setItemsModalOpen] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [itemCategoryFilter, setItemCategoryFilter] = useState<'all' | 'Food' | 'Drink' | 'SET'>('all');
  const [soldItemsLoading, setSoldItemsLoading] = useState(false);
  const [soldItemsError, setSoldItemsError] = useState<string | null>(null);
  const [soldItemsData, setSoldItemsData] = useState<AnalyticsSoldItemsResponse | null>(null);
  const itemSearchRef = useRef<HTMLInputElement>(null);
  const soldItemsQueryKey = useRef<string>('');
  const [turnover, setTurnover] = useState<TableTurnover[]>([]);
  const [staffPerf, setStaffPerf] = useState<StaffPerformance[]>([]);
  const [dashboard, setDashboard] = useState<DashboardSummary>(EMPTY_DASHBOARD);
  const [dashError, setDashError] = useState<string | null>(null);
  const [zoneRevenue, setZoneRevenue] = useState<ZoneRevenueRow[]>([]);
  const [zoneOptions, setZoneOptions] = useState<Array<{ zoneId: string; zone: string; color: string }>>([]);
  const [paymentBreakdown, setPaymentBreakdown] = useState<PaymentBreakdown[]>([]);
  const [paymentCountedTotal, setPaymentCountedTotal] = useState(0);
  const [entShown, setEntShown] = useState(false);
  const [checks, setChecks] = useState<AnalyticsTransactionDetail[]>([]);
  const [venueRates, setVenueRates] = useState<ReportRates>(DEFAULT_REPORT_RATES);
  const [apiChartData, setApiChartData] = useState<RevenuePoint[]>([]);
  const [apiZoneSeriesRaw, setApiZoneSeriesRaw] = useState<AnalyticsRevenueSeriesPoint[]>([]);
  const [selectedZone, setSelectedZone] = useState<string>('all');
  const zonesRef = useRef<ZoneData[]>([]);
  const checksRef = useRef<AnalyticsTransactionDetail[]>([]);
  checksRef.current = checks;

  const viewCopy = granularityCopy(granularity);
  const zoneViewCopy = granularityCopy(zoneGranularity);
  const chartFromChecks = checks.length > 0
    ? mapSeriesToChart(seriesFromChecks(checks, granularity, timezone, venueRates, zonesRef.current), granularity, timezone)
    : apiChartData;
  const zoneSeriesFromChecks = checks.length > 0
    ? seriesFromChecks(checks, zoneGranularity, timezone, venueRates, zonesRef.current)
    : apiZoneSeriesRaw;
  const zoneSeriesRaw = selectedZone === 'all' || checks.length === 0
    ? zoneSeriesFromChecks
    : zoneSeriesFromChecks
      .map((point) => {
        const zone = point.byZone?.find((row) => row.zoneId === selectedZone);
        return {
          ...point,
          revenue: zone?.revenue ?? 0,
          orders: zone?.orders ?? 0,
          byZone: zone ? [zone] : [],
        };
      })
      .filter((point) => point.revenue > 0 || point.orders > 0);

  const chartData = chartFromChecks;
  const peakPoint = chartData.length > 0
    ? chartData.reduce((a, h) => (h.revenue > a.revenue ? h : a), chartData[0])
    : { key: '-', label: '—', fullLabel: '—', revenue: 0, orders: 0 };

  const zoneSeriesKeys = zoneRevenue.map((z) => ({
    zoneId: z.zoneId,
    zone: z.zone,
    key: zoneSlug(z.zoneId || z.zone),
    color: z.color,
  }));

  const selectedZoneMeta =
    selectedZone === 'all'
      ? undefined
      : zoneRevenue.find((z) => z.zoneId === selectedZone)
        || zoneOptions.find((z) => z.zoneId === selectedZone);

  const zoneChartData = mapZoneSeries(
    zoneSeriesRaw,
    zoneSeriesKeys,
    selectedZone,
    zoneGranularity,
    timezone,
  );

  const zonePeak = zoneChartData.length > 0
    ? zoneChartData.reduce((a, h) => (h.revenue > a.revenue ? h : a), zoneChartData[0])
    : { key: '-', label: '—', fullLabel: '—', revenue: 0, orders: 0 };

  const zoneListTotal = zoneRevenue.reduce((s, z) => s + z.revenue, 0);
  const selectedZoneTotal =
    selectedZone === 'all'
      ? zoneListTotal
      : (selectedZoneMeta
        ? zoneRevenue.find((z) => z.zoneId === selectedZone)?.revenue ?? 0
        : 0);
  const selectedZoneOrders =
    selectedZone === 'all'
      ? zoneRevenue.reduce((s, z) => s + z.orders, 0)
      : zoneRevenue.find((z) => z.zoneId === selectedZone)?.orders ?? 0;
  const totalPayments = paymentCountedTotal;
  const piePayments = paymentBreakdown.filter((p) => !isEntMethod(p.method) && !isEntMethod(p.name) && Number(p.value) > 0);
  const maxZoneRevenue = Math.max(1, ...zoneRevenue.map((z) => z.revenue));
  const selectedZoneColor =
    selectedZone === 'all'
      ? '#06b6d4'
      : selectedZoneMeta?.color || '#06b6d4';
  const selectedZoneLabel =
    selectedZone === 'all' ? 'All Zones' : selectedZoneMeta?.zone || selectedZone;
  const soldRangeFrom = soldItemsData?.from || pickerRange.from;
  const soldRangeTo = soldItemsData?.to || pickerRange.to;
  const soldRangeLabel = soldRangeFrom === soldRangeTo ? soldRangeFrom : `${soldRangeFrom} – ${soldRangeTo}`;
  const previewItems = topItems;
  const previewMaxQty = topItems[0]?.qty || 1;
  const showSeeAll = soldItemCount > topItems.length;
  const soldItemsRows = useMemo(() => {
    const pieces = (soldItemsData?.items ?? []).map(mapTopSoldItem);
    const sets = (soldItemsData?.sets ?? []).map((row) => mapTopSoldItem({ ...row, category: 'SET' }));
    return [...pieces, ...sets];
  }, [soldItemsData]);
  const filteredSoldItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return soldItemsRows
      .map((item, index) => ({ item, rank: index + 1 }))
      .filter(({ item }) => {
        const isSet = String(item.category).toUpperCase() === 'SET';
        if (itemCategoryFilter === 'SET') {
          if (!isSet) return false;
        } else if (itemCategoryFilter !== 'all') {
          if (isSet) return false;
          if (soldCategoryBucket(item.category) !== itemCategoryFilter) return false;
        }
        if (!q) return true;
        const name = item.name.toLowerCase();
        const size = String(item.size ?? '').toLowerCase();
        const category = String(item.category ?? '').toLowerCase();
        const free = item.freeQty ? 'free complimentary' : '';
        return name.includes(q) || size.includes(q) || category.includes(q) || free.includes(q);
      });
  }, [itemSearch, itemCategoryFilter, soldItemsRows]);

  const applySummaryPanels = (data: Awaited<ReturnType<typeof analyticsApi.summary>>, zones: ZoneData[]) => {
    setTotalRevenue(Number(data.totalRevenue) || 0);
    setTotalOrders(Number(data.totalOrders) || 0);
    setAvgOrderValue(Number(data.avgOrderValue) || 0);
    setTotalCovers(Number(data.totalCovers) || 0);
    setFoodSales(Number(data.foodSales) || 0);
    setDrinkSales(Number(data.drinkSales) || 0);
    setFoodQty(Number(data.foodQty) || 0);
    setDrinkQty(Number(data.drinkQty) || 0);
    setFreeQty(Number(data.freeQty) || 0);
    setSoldItemCount(Number(data.soldItemCount) || (data.topItems ?? []).length);

    setTopItems((data.topItems ?? []).map(mapTopSoldItem));

    setTurnover((data.tableTurnover ?? []).map((t) => {
      const matched = findZone(zones, t.zoneId) || findZone(zones, t.zone);
      return {
        zoneId: t.zoneId || matched?.id,
        zone: matched?.label || t.zone,
        avgMinutes: Number(t.avgMinutes) || 0,
        turns: Number(t.turns) || 0,
        revenue: Number(t.revenue) || 0,
        color: matched?.color || '#06b6d4',
      };
    }));

    setStaffPerf((data.staffPerformance ?? []).map((s) => ({
      name: s.name,
      role: s.role,
      orders: s.orders,
      revenue: Number(s.revenue) || 0,
      avgOrderValue: Number(s.avgOrderValue) || 0,
      covers: s.covers,
      avatar: '',
      color: '#f59e0b',
    })));

    const pay = paymentsFromChecks([], colorizePayments(data.paymentBreakdown), PAYMENT_COLORS);
    setPaymentBreakdown(pay.rows);
    setPaymentCountedTotal(pay.countedTotal);
    setEntShown(pay.entShown);
    setTotalRevenue(Math.max(0, (Number(data.totalRevenue) || 0) - (
      pay.rows
        .filter((row) => isEntMethod(row.method) || isEntMethod(row.name))
        .reduce((sum, row) => sum + (Number(row.value) || 0), 0)
    )));

    const zRows = mapZoneRevenueRows(data.zoneRevenue, zones);
    setZoneRevenue(zRows);
    setZoneOptions(zRows.map((z) => ({ zoneId: z.zoneId, zone: z.zone, color: z.color })));
    setSelectedZone((prev) => {
      if (prev === 'all') return prev;
      if (zRows.some((z) => z.zoneId === prev)) return prev;
      return 'all';
    });
  };

  const loadZones = async () => {
    if (zonesRef.current.length > 0) return zonesRef.current;
    const zones = await zonesApi.list().catch(() => [] as ZoneData[]);
    zonesRef.current = zones ?? [];
    return zonesRef.current;
  };

  const fetchDashboard = useCallback(async () => {
    try {
      const data = await dashboardApi.full();
      setDashboard(data);
      setDashError(null);
    } catch (err) {
      setDashError(err instanceof Error ? err.message : 'Failed to load live floor data');
      setDashboard(EMPTY_DASHBOARD);
    }
  }, []);

  /** Same check-details source as Reports, so totals match and ENT is shown but not counted. */
  const fetchTotalAnalytics = async (
    nextPreset: DatePreset,
    from: string,
    to: string,
    nextGranularity: RevenueGranularity,
    tz: string,
    rates: ReportRates = venueRates,
  ) => {
    setLoading(true);
    try {
      const query = buildQuery(nextPreset, from, to, tz);
      const seriesQuery = buildQuery(nextPreset, from, to, tz, {
        granularity: toApiGranularity(nextGranularity),
      });
      const fetchTo = addCalendarDays(to, 1);
      const reportQuery = { range: 'custom' as const, from, to: fetchTo, timezone: tz };

      const [zones, details, breakdown, summary, series, zr] = await Promise.all([
        loadZones(),
        analyticsApi.checkDetails(reportQuery).catch(() => [] as AnalyticsTransactionDetail[]),
        analyticsApi.paymentBreakdown(reportQuery).catch(() => [] as PaymentBreakdown[]),
        analyticsApi.summary(query).catch(() => null),
        analyticsApi.revenueSeries(seriesQuery).catch(() => [] as AnalyticsRevenueSeriesPoint[]),
        analyticsApi.zoneRevenue(query).catch(() => [] as AnalyticsZoneRevenue[]),
      ]);
      setSoldItemsData(null);
      soldItemsQueryKey.current = '';

      const scoped = filterChecksByOpenedRange(details, from, to, tz);
      if (scoped.length > 0) {
        setChecks(scoped);
        const kpis = kpisFromChecks(scoped, rates);
        setTotalRevenue(kpis.totalRevenue);
        setTotalOrders(kpis.totalOrders);
        setAvgOrderValue(kpis.avgOrderValue);
        setTotalCovers(kpis.totalCovers);

        const pay = paymentsFromChecks(scoped, undefined, PAYMENT_COLORS);
        setPaymentBreakdown(pay.rows);
        setPaymentCountedTotal(pay.countedTotal);
        setEntShown(pay.entShown);

        const zRows = zonesFromChecks(scoped, zones, rates, FALLBACK_ZONE_COLORS);
        setZoneRevenue(zRows);
        setZoneOptions(zRows.map((z) => ({ zoneId: z.zoneId, zone: z.zone, color: z.color })));
        setSelectedZone((prev) => {
          if (prev === 'all') return prev;
          if (zRows.some((z) => z.zoneId === prev)) return prev;
          return 'all';
        });

        setTopItems((summary?.topItems ?? []).map(mapTopSoldItem));
        setSoldItemCount(Number(summary?.soldItemCount) || (summary?.topItems ?? []).length);
        if (summary) {
          setFoodSales(Number(summary.foodSales) || 0);
          setDrinkSales(Number(summary.drinkSales) || 0);
          setFoodQty(Number(summary.foodQty) || 0);
          setDrinkQty(Number(summary.drinkQty) || 0);
          setFreeQty(Number(summary.freeQty) || 0);
        }
        setStaffPerf(staffFromChecks(scoped, rates).map((s) => ({
          ...s,
          avatar: '',
          color: '#f59e0b',
        })));

        setTurnover((summary?.tableTurnover ?? []).map((t) => {
          const matched = findZone(zones, t.zoneId) || findZone(zones, t.zone);
          const zoneId = t.zoneId || matched?.id;
          const fromChecks = zRows.find((z) => z.zoneId === zoneId || z.zone === (matched?.label || t.zone));
          return {
            zoneId,
            zone: matched?.label || t.zone,
            avgMinutes: Number(t.avgMinutes) || 0,
            turns: Number(t.turns) || 0,
            revenue: fromChecks?.revenue ?? 0,
            color: matched?.color || '#06b6d4',
          };
        }));
        setApiChartData([]);
        setApiZoneSeriesRaw([]);
        return;
      }

      setChecks([]);
      let seriesRows = series ?? [];
      if (seriesRows.length === 0 && nextGranularity === 'hourly' && summary) {
        seriesRows = (summary.hourlyRevenue ?? []).map((h) => ({
          key: String(h.hour),
          label: String(h.hour),
          revenue: Number(h.revenue) || 0,
          orders: Number(h.orders) || 0,
          byZone: [],
        }));
      }
      setApiChartData(mapSeriesToChart(seriesRows, nextGranularity, tz));
      if (summary) applySummaryPanels(summary, zones);
      if (breakdown.length) {
        const pay = paymentsFromChecks([], breakdown, PAYMENT_COLORS);
        setPaymentBreakdown(pay.rows);
        setPaymentCountedTotal(pay.countedTotal);
        setEntShown(pay.entShown);
      }
      if (!(summary?.zoneRevenue?.length) && zr.length) {
        const zRows = mapZoneRevenueRows(zr, zones);
        setZoneRevenue(zRows);
        setZoneOptions(zRows.map((z) => ({ zoneId: z.zoneId, zone: z.zone, color: z.color })));
      }
    } catch {
      setChecks([]);
      setApiChartData([]);
      setApiZoneSeriesRaw([]);
      setTopItems([]);
      setSoldItemCount(0);
      setSoldItemsData(null);
      setTurnover([]);
      setStaffPerf([]);
      setPaymentBreakdown([]);
      setPaymentCountedTotal(0);
      setEntShown(false);
      setZoneRevenue([]);
      setTotalRevenue(0);
      setTotalOrders(0);
      setAvgOrderValue(0);
      setTotalCovers(0);
    } finally {
      setLoading(false);
    }
  };

  /** Zone time series — same from/to/timezone as Total. Unused when check details loaded. */
  const fetchZoneAnalytics = async (
    nextPreset: DatePreset,
    from: string,
    to: string,
    nextZoneGranularity: RevenueGranularity,
    tz: string,
    zoneId: string,
  ) => {
    if (checksRef.current.length > 0) {
      setZoneLoading(false);
      return;
    }
    setZoneLoading(true);
    try {
      const seriesQuery = buildQuery(nextPreset, from, to, tz, {
        granularity: toApiGranularity(nextZoneGranularity),
        ...(zoneId !== 'all' ? { zoneId } : {}),
      });
      const series = await analyticsApi.revenueSeries(seriesQuery).catch(() => [] as AnalyticsRevenueSeriesPoint[]);
      setApiZoneSeriesRaw(series ?? []);
    } catch {
      setApiZoneSeriesRaw([]);
    } finally {
      setZoneLoading(false);
    }
  };

  const refreshAll = () => {
    void fetchTotalAnalytics(preset, pickerRange.from, pickerRange.to, granularity, timezone);
    void fetchZoneAnalytics(preset, pickerRange.from, pickerRange.to, zoneGranularity, timezone, selectedZone);
    void fetchDashboard();
  };

  const openSoldItems = async () => {
    const from = pickerRange.from;
    const to = pickerRange.to;
    if (!from || !to) return;
    setItemSearch('');
    setItemCategoryFilter('all');
    setItemsModalOpen(true);
    const params: AnalyticsQueryParams = {
      ...buildQuery(preset, from, to, timezone),
      ...(selectedZone !== 'all' ? { zoneId: selectedZone } : {}),
    };
    const key = JSON.stringify(params);
    if (soldItemsData && soldItemsQueryKey.current === key) return;
    setSoldItemsLoading(true);
    setSoldItemsError(null);
    try {
      const result = await analyticsApi.soldItems(params);
      soldItemsQueryKey.current = key;
      setSoldItemsData(result);
      if (typeof result.itemCount === 'number') setSoldItemCount(result.itemCount);
    } catch (err) {
      setSoldItemsError(err instanceof Error ? err.message : 'Could not load sold items');
    } finally {
      setSoldItemsLoading(false);
    }
  };

  const applyPreset = (id: Exclude<DatePreset, 'custom'>) => {
    const next = presetToRange(id, timezone);
    setPreset(id);
    setPickerRange(next);
    void fetchTotalAnalytics(id, next.from, next.to, granularity, timezone);
    void fetchZoneAnalytics(id, next.from, next.to, zoneGranularity, timezone, selectedZone);
  };

  const applyCustomRange = (next: DateRangeValue) => {
    setPreset('custom');
    setPickerRange(next);
    void fetchTotalAnalytics('custom', next.from, next.to, granularity, timezone);
    void fetchZoneAnalytics('custom', next.from, next.to, zoneGranularity, timezone, selectedZone);
  };

  /** Changing Total granularity also syncs the shared date window for Zone. */
  const applyGranularity = (next: RevenueGranularity) => {
    setGranularity(next);
    const nextRange = rangeForGranularity(next, timezone);
    setPreset('custom');
    setPickerRange(nextRange);
    void fetchTotalAnalytics('custom', nextRange.from, nextRange.to, next, timezone);
    void fetchZoneAnalytics('custom', nextRange.from, nextRange.to, zoneGranularity, timezone, selectedZone);
  };

  /** Changing Zone granularity also syncs the shared date window for Total. */
  const applyZoneGranularity = (next: RevenueGranularity) => {
    setZoneGranularity(next);
    const nextRange = rangeForGranularity(next, timezone);
    setPreset('custom');
    setPickerRange(nextRange);
    void fetchTotalAnalytics('custom', nextRange.from, nextRange.to, granularity, timezone);
    void fetchZoneAnalytics('custom', nextRange.from, nextRange.to, next, timezone, selectedZone);
  };

  const handleSelectZone = (zoneId: string) => {
    setSelectedZone(zoneId);
    void fetchZoneAnalytics(preset, pickerRange.from, pickerRange.to, zoneGranularity, timezone, zoneId);
  };

  useEffect(() => {
    if (!itemsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setItemsModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const focusTimer = window.setTimeout(() => itemSearchRef.current?.focus(), 50);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(focusTimer);
    };
  }, [itemsModalOpen]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let tz = DEFAULT_TIMEZONE;
      let rates = DEFAULT_REPORT_RATES;
      try {
        const cfg = await configApi.get();
        if (cfg?.timezone) tz = String(cfg.timezone);
        const sc = Number(cfg?.serviceCharge);
        const vat = Number(cfg?.vatRate);
        rates = {
          serviceChargePercent: Number.isFinite(sc) ? sc : DEFAULT_REPORT_RATES.serviceChargePercent,
          vatPercent: Number.isFinite(vat) ? vat : DEFAULT_REPORT_RATES.vatPercent,
        };
      } catch {
        /* keep default */
      }
      if (cancelled) return;
      setTimezone(tz);
      setVenueRates(rates);
      const today = venueTodayRange(tz);
      setPickerRange(today);
      void fetchTotalAnalytics('today', today.from, today.to, 'hourly', tz, rates);
      void fetchZoneAnalytics('today', today.from, today.to, 'hourly', tz, 'all');
      void fetchDashboard();
    })();
    return () => { cancelled = true; };
    // Initial load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: 'DM Sans, sans-serif' }}>
      <TopNav onLockTerminal={() => setIsLocked(true)} />
      {isLocked && (
        <LockModal
          isOpen={isLocked}
          onClose={() => setIsLocked(false)}
          onUnlock={() => setIsLocked(false)}
        />
      )}

      <div className="max-w-screen-xl mx-auto px-3 md:px-6 py-4 md:py-6 space-y-5">
        {/* Header + date range */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 md:gap-3">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center"
              style={{ background: 'rgba(6,182,212,0.15)', border: '1px solid rgba(6,182,212,0.3)' }}
            >
              <BarChart2 size={14} style={{ color: '#06b6d4' }} />
            </div>
            <div>
              <h1 className="text-sm md:text-base font-bold text-foreground">Analytics</h1>
              <p className="text-[10px] md:text-xs text-muted-foreground">
                Live floor · Revenue · Zones · Payments · Staff · {timezone}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <div className="flex items-center gap-1 p-1 rounded-xl border border-border bg-muted/20">
              {DATE_PRESETS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => applyPreset(r.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    preset === r.id
                      ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <DateRangePicker
              value={pickerRange}
              onChange={applyCustomRange}
              className={preset === 'custom' ? 'border-cyan-500/40 bg-cyan-500/10' : ''}
            />

            <button
              type="button"
              onClick={refreshAll}
              className={`p-2 rounded-xl border border-border bg-muted/20 text-muted-foreground hover:text-foreground transition-all ${loading ? 'animate-spin' : ''}`}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        {dashError ? (
          <p className="text-sm text-rose-400 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2">
            {dashError}
          </p>
        ) : null}

        {/* KPI Cards — from summary totals */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {[
            { label: 'Total Revenue', value: money(totalRevenue), sub: `${totalOrders} closed checks · ENT excluded`, icon: <DollarSign size={16} />, color: '#06b6d4' },
            { label: 'Food', value: money(foodSales), sub: `${foodQty} sold · excludes FREE $`, icon: <TrendingUp size={16} />, color: '#10b981' },
            { label: 'Drink', value: money(drinkSales), sub: `${drinkQty} sold · excludes FREE $`, icon: <TrendingUp size={16} />, color: '#f59e0b' },
            { label: 'Free items', value: String(freeQty), sub: 'qty counted, $0 sales', icon: <Users size={16} />, color: '#a855f7' },
            { label: 'Active Tables', value: String(dashboard.activeTables ?? 0), sub: 'open now', icon: <MapPin size={16} />, color: '#ec4899' },
            { label: 'Awaiting Bill', value: String(dashboard.awaitingBill ?? 0), sub: 'ready to close', icon: <CreditCard size={16} />, color: '#64748b' },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-2xl p-4" style={{ background: `${kpi.color}08`, border: `1px solid ${kpi.color}20` }}>
              <div className="flex items-center gap-2 mb-2" style={{ color: kpi.color }}>
                {kpi.icon}
                <span className="text-xs text-muted-foreground">{kpi.label}</span>
              </div>
              <p className="text-xl md:text-2xl font-bold text-foreground">{kpi.value}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">{kpi.sub}</p>
            </div>
          ))}
        </div>

        {/* Revenue Chart */}
        <div className="rounded-2xl p-5" style={{ background: 'var(--card)', border: '1px solid rgba(6,182,212,0.15)' }}>
          <div className="flex flex-col gap-4 mb-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-foreground">{viewCopy.title}</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {viewCopy.subtitle}
                  {` · ${pickerRange.from === pickerRange.to ? pickerRange.from : `${pickerRange.from} → ${pickerRange.to}`}`}
                  {peakPoint.revenue > 0 ? ` · peak ${peakPoint.fullLabel || peakPoint.label} · ${money(peakPoint.revenue)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground shrink-0">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: '#22d3ee' }} />
                  Revenue
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl border border-border bg-muted/20 w-fit">
              {REVENUE_VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => applyGranularity(v.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    granularity === v.id
                      ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
          {chartData.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">No sales in this date range.</p>
          ) : (
            <ResponsiveContainer width="100%" height={360}>
              <BarChart data={chartData} margin={{ top: 12, right: 12, left: 4, bottom: 8 }} barCategoryGap="22%">
                <defs>
                  <linearGradient id="hourlyBarFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#67e8f9" stopOpacity={0.95} />
                    <stop offset="100%" stopColor="#0e7490" stopOpacity={0.9} />
                  </linearGradient>
                  <linearGradient id="hourlyBarPeak" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ecfeff" stopOpacity={1} />
                    <stop offset="45%" stopColor="#22d3ee" stopOpacity={1} />
                    <stop offset="100%" stopColor="#0891b2" stopOpacity={1} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(100,116,139,0.14)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 10, fontWeight: 500 }}
                  axisLine={false}
                  tickLine={false}
                  interval={axisTickInterval(chartData.length)}
                  minTickGap={12}
                  height={28}
                  tickMargin={8}
                />
                <YAxis
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                  tickFormatter={formatMoneyTick}
                />
                <Tooltip content={<RevenueTooltip />} cursor={{ fill: 'rgba(6,182,212,0.07)' }} />
                <Bar
                  dataKey="revenue"
                  name="revenue"
                  radius={[8, 8, 2, 2]}
                  maxBarSize={48}
                >
                  {chartData.map((row) => (
                    <Cell
                      key={row.key}
                      fill={row.key === peakPoint.key ? 'url(#hourlyBarPeak)' : 'url(#hourlyBarFill)'}
                      opacity={row.revenue === 0 ? 0.2 : 1}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Revenue by Zone + Zone time series */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <div
            className="lg:col-span-2 rounded-2xl p-5"
            style={{ background: 'var(--card)', border: '1px solid rgba(245,158,11,0.15)' }}
          >
            <div className="flex items-center gap-2 mb-4">
              <MapPin size={15} style={{ color: '#f59e0b' }} />
              <div>
                <h2 className="text-sm font-bold text-foreground">Revenue by Zone</h2>
                <p className="text-[10px] text-muted-foreground">
                  {zoneOptions.length} floor zones
                  {` · ${pickerRange.from === pickerRange.to
                    ? pickerRange.from
                    : `${pickerRange.from} → ${pickerRange.to}`}`}
                  {zoneListTotal > 0 ? ` · ${money(zoneListTotal)}` : ''}
                  {loading ? ' · loading…' : ''}
                </p>
              </div>
            </div>
            {zoneRevenue.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No floor zones found. Check Zone Management.</p>
            ) : (
              <div className="space-y-3">
                {zoneRevenue.map((z) => (
                  <button
                    key={z.zoneId}
                    type="button"
                    onClick={() => handleSelectZone(z.zoneId)}
                    className={`w-full text-left rounded-xl p-1 -m-1 transition-colors ${
                      selectedZone === z.zoneId ? 'bg-muted/30' : 'hover:bg-muted/15'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1 px-1">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: z.color }} />
                        <span className="text-xs md:text-sm text-foreground font-medium">{z.zone}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs md:text-sm font-semibold text-foreground">
                          {money(z.revenue)}
                        </span>
                        <span className="text-xs text-muted-foreground ml-1.5 hidden sm:inline">
                          {z.orders} orders
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 bg-muted/40 rounded-full overflow-hidden mx-1">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${(z.revenue / maxZoneRevenue) * 100}%`,
                          background: z.color,
                        }}
                      />
                    </div>
                  </button>
                ))}
                <div className="pt-3 border-t border-border grid grid-cols-2 gap-2">
                  {zoneRevenue.map((z) => (
                    <div key={`${z.zoneId}-meta`} className="p-2.5 rounded-lg bg-muted/20 border border-border/50">
                      <p className="text-xs text-muted-foreground truncate">{z.zone}</p>
                      <p className="text-xs md:text-sm font-semibold text-foreground">{z.tables} tables with sales</p>
                      <p className="text-xs" style={{ color: z.color }}>{z.orders} orders</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div
            className="lg:col-span-3 rounded-2xl p-5"
            style={{ background: 'var(--card)', border: '1px solid rgba(6,182,212,0.15)' }}
          >
            <div className="flex flex-col gap-3 mb-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <TrendingUp size={15} className="text-muted-foreground" />
                  <div>
                    <h2 className="text-sm font-bold text-foreground">
                      {selectedZone === 'all'
                        ? zoneViewCopy.title.replace('Revenue', 'Revenue by Zone')
                        : `${selectedZoneLabel} · ${zoneViewCopy.title}`}
                    </h2>
                    <p className="text-[10px] text-muted-foreground">
                      {zoneViewCopy.subtitle}
                      {` · ${pickerRange.from === pickerRange.to ? pickerRange.from : `${pickerRange.from} → ${pickerRange.to}`}`}
                      {` · ${selectedZoneOrders} orders`}
                      {selectedZoneTotal > 0 ? ` · ${money(selectedZoneTotal)}` : ''}
                      {zonePeak.revenue > 0 ? ` · peak ${zonePeak.fullLabel || zonePeak.label}` : ''}
                      {zoneLoading ? ' · loading…' : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl border border-border bg-muted/20">
                  <button
                    type="button"
                    onClick={() => handleSelectZone('all')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      selectedZone === 'all'
                        ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    All Zones
                  </button>
                  {zoneOptions.map((z) => (
                    <button
                      key={z.zoneId}
                      type="button"
                      onClick={() => handleSelectZone(z.zoneId)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        selectedZone === z.zoneId
                          ? 'border'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                      style={
                        selectedZone === z.zoneId
                          ? { background: `${z.color}22`, color: z.color, borderColor: `${z.color}55` }
                          : undefined
                      }
                    >
                      {z.zone}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl border border-border bg-muted/20">
                  {REVENUE_VIEWS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => applyZoneGranularity(v.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        zoneGranularity === v.id
                          ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {zoneChartData.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {selectedZone === 'all'
                  ? 'No zone sales in this date range.'
                  : `No paid orders in ${selectedZoneLabel} for this date range.`}
              </p>
            ) : selectedZone === 'all' ? (
              <>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    key={`all-zones-${zoneGranularity}-${pickerRange.from}-${pickerRange.to}`}
                    data={zoneChartData}
                    barSize={zoneGranularity === 'hourly' ? 7 : 14}
                    barGap={2}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 10, fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                      interval={axisTickInterval(zoneChartData.length)}
                      minTickGap={12}
                      height={28}
                      tickMargin={8}
                    />
                    <YAxis
                      tick={{ fill: '#6b7280', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={formatMoneyTick}
                      width={42}
                    />
                    <Tooltip content={<ZoneHourlyTooltip />} />
                    {zoneSeriesKeys.map((s) => (
                      <Bar
                        key={s.key}
                        dataKey={s.key}
                        name={s.zone}
                        fill={s.color}
                        radius={[2, 2, 0, 0]}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
                <div className="flex flex-wrap gap-3 mt-2">
                  {zoneSeriesKeys.map((l) => {
                    const total = zoneRevenue.find((z) => z.zoneId === l.zoneId)?.revenue ?? 0;
                    return (
                      <button
                        key={l.key}
                        type="button"
                        onClick={() => handleSelectZone(l.zoneId)}
                        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <span className="w-2 h-2 rounded-sm" style={{ background: l.color }} />
                        {l.zone}
                        <span className="text-foreground/70">{money(total)}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart
                  key={`zone-${selectedZone}-${zoneGranularity}-${pickerRange.from}-${pickerRange.to}`}
                  data={zoneChartData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                  barCategoryGap="22%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(100,116,139,0.14)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 10, fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                    interval={axisTickInterval(zoneChartData.length)}
                    minTickGap={12}
                    height={28}
                    tickMargin={8}
                  />
                  <YAxis
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={42}
                    tickFormatter={formatMoneyTick}
                  />
                  <Tooltip content={<RevenueTooltip />} />
                  <Bar dataKey="revenue" name="revenue" fill={selectedZoneColor} radius={[6, 6, 2, 2]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Top Items + Payment Methods + Table Turnover */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-2xl p-5" style={{ background: 'var(--card)', border: '1px solid rgba(16,185,129,0.15)' }}>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2 min-w-0">
                <Award size={15} style={{ color: '#10b981' }} />
                <h2 className="text-sm font-bold text-foreground">Top Items Sold</h2>
              </div>
              {showSeeAll ? (
                <button
                  type="button"
                  onClick={() => void openSoldItems()}
                  className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 whitespace-nowrap"
                >
                  See all · {soldItemCount}
                </button>
              ) : null}
            </div>
            <div className="space-y-2.5">
              {topItems.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No items in this date range.</p>
              ) : null}
              {previewItems.map((item, i) => (
                <TopSoldItemRow
                  key={`top-item-${i}-${item.category}-${item.name}`}
                  item={item}
                  rank={i + 1}
                  maxQty={previewMaxQty}
                />
              ))}
            </div>
          </div>

          <div className="rounded-2xl p-5" style={{ background: 'var(--card)', border: '1px solid rgba(6,182,212,0.15)' }}>
            <div className="flex items-center gap-2 mb-4">
              <CreditCard size={15} style={{ color: '#06b6d4' }} />
              <div>
                <h2 className="text-sm font-bold text-foreground">Payment Methods</h2>
                <p className="text-[10px] text-muted-foreground">Same checks as Reports · ENT shown, not in total</p>
              </div>
            </div>
            {paymentBreakdown.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <>
                {piePayments.length > 0 ? (
                <ResponsiveContainer width="100%" height={160}>
                  <PieChart>
                    <Pie
                      data={piePayments}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {piePayments.map((entry, index) => (
                        <Cell key={`pay-${entry.name}-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: number) => [money(Number(value)), '']}
                      contentStyle={{
                        background: 'var(--card)',
                        border: '1px solid rgba(100,116,139,0.2)',
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                ) : null}
                <div className="space-y-2 mt-2">
                  {paymentBreakdown.map((p, i) => {
                    const ent = isEntMethod(p.method) || isEntMethod(p.name);
                    return (
                    <div key={`${p.method ?? p.name}-${p.entType ?? ''}-${i}`} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />
                        <span className="text-xs text-muted-foreground">{p.name}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-semibold text-foreground">
                          {money(Number(p.value))}
                        </span>
                        <span className="text-xs text-muted-foreground ml-1.5">
                          {ent
                            ? 'shown only'
                            : totalPayments > 0 ? `${Math.round((Number(p.value) / totalPayments) * 100)}%` : '0%'}
                        </span>
                      </div>
                    </div>
                    );
                  })}
                </div>
                {entShown ? (
                  <p className="text-[10px] text-muted-foreground mt-3">
                    ENT is shown above and is not included in the total ({money(totalPayments)}).
                  </p>
                ) : null}
              </>
            )}
          </div>

          <div className="rounded-2xl p-5" style={{ background: 'var(--card)', border: '1px solid rgba(168,85,247,0.15)' }}>
            <div className="flex items-center gap-2 mb-4">
              <Repeat size={15} style={{ color: '#a855f7' }} />
              <h2 className="text-sm font-bold text-foreground">Table Turnover Rate</h2>
            </div>
            <div className="space-y-3">
              {turnover.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No turnover data in this date range.</p>
              ) : null}
              {turnover.map((zone) => (
                <div
                  key={zone.zoneId || zone.zone}
                  className="rounded-xl p-3.5"
                  style={{ background: `${zone.color}08`, border: `1px solid ${zone.color}20` }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-foreground">{zone.zone}</span>
                    <span className="text-xs font-bold" style={{ color: zone.color }}>{zone.turns}x turns</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <p className="text-[10px] text-muted-foreground">Avg Stay</p>
                      <p className="text-xs font-semibold text-foreground">{zone.avgMinutes}m</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground">Revenue</p>
                      <p className="text-xs font-semibold text-foreground">{money(zone.revenue)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground">Rev/Turn</p>
                      <p className="text-xs font-semibold text-foreground">
                        {zone.turns > 0 ? money(zone.revenue / zone.turns) : money(0)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Staff Performance */}
        <div className="rounded-2xl p-5" style={{ background: 'var(--card)', border: '1px solid rgba(245,158,11,0.15)' }}>
          <div className="flex items-center gap-2 mb-4">
            <Users size={15} style={{ color: '#f59e0b' }} />
            <h2 className="text-sm font-bold text-foreground">Staff Performance</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border/30">
                  {['Staff', 'Role', 'Orders', 'Revenue', 'Avg Order', 'Covers'].map((h) => (
                    <th key={h} className="text-left pb-3 pr-4 text-muted-foreground font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20">
                {staffPerf.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                      No staff performance in this date range.
                    </td>
                  </tr>
                ) : null}
                {staffPerf.map((s, i) => (
                  <tr key={`staff-row-${i}-${s.name}`} className="hover:bg-muted/10 transition-colors">
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2.5">
                        {i === 0 && <Star size={14} className="text-amber-400" />}
                        {i === 1 && <Star size={14} className="text-slate-400" />}
                        {i === 2 && <Star size={14} className="text-amber-700" />}
                        {i > 2 && (
                          <span
                            className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold"
                            style={{ background: `${s.color}15`, color: s.color }}
                          >
                            {s.avatar || i + 1}
                          </span>
                        )}
                        <span className="font-semibold text-foreground">{s.name}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className="px-2 py-0.5 rounded-md text-[10px] font-medium"
                        style={{ background: `${s.color}12`, color: s.color }}
                      >
                        {s.role}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-semibold text-foreground">{s.orders}</td>
                    <td className="py-3 pr-4 font-semibold text-foreground">{money(s.revenue)}</td>
                    <td className="py-3 pr-4 text-muted-foreground">{money(s.avgOrderValue)}</td>
                    <td className="py-3 pr-4 text-muted-foreground">{s.covers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {staffPerf.length > 0 ? (
            <div className="mt-5 pt-4 border-t border-border/30">
              <p className="text-xs text-muted-foreground mb-3">Revenue by Staff Member</p>
              <ResponsiveContainer width="100%" height={140}>
                <BarChart data={staffPerf} layout="vertical" barSize={14}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(100,116,139,0.1)" horizontal={false} />
                  <XAxis type="number" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={formatMoneyTick} />
                  <YAxis type="category" dataKey="name" tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} axisLine={false} tickLine={false} width={80} />
                  <Tooltip content={<MoneyTooltip />} />
                  <Bar dataKey="revenue" name="revenue" radius={[0, 4, 4, 0]}>
                    {staffPerf.map((s, i) => (
                      <Cell key={i} fill={s.color} opacity={0.8} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : null}
        </div>
      </div>

      {itemsModalOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sold-items-title"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/70"
            aria-label="Close sold items"
            onClick={() => {
              setItemsModalOpen(false);
              setItemSearch('');
              setItemCategoryFilter('all');
            }}
          />
          <div className="relative w-full max-w-6xl h-[92vh] flex flex-col rounded-2xl border border-emerald-500/20 bg-card shadow-2xl overflow-hidden">
            <div className="flex flex-col gap-3 p-5 sm:p-6 pb-4 border-b border-border/50">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="sold-items-title" className="text-lg font-bold text-foreground">
                    Items sold {soldRangeLabel}
                  </h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {soldItemsData?.itemCount ?? soldItemCount} item{(soldItemsData?.itemCount ?? soldItemCount) === 1 ? '' : 's'}
                    {itemSearch.trim() || itemCategoryFilter !== 'all'
                      ? ` · showing ${filteredSoldItems.length}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setItemsModalOpen(false);
                    setItemSearch('');
                    setItemCategoryFilter('all');
                  }}
                  className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/40"
                  aria-label="Close"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs sm:text-sm">
                <span className="text-muted-foreground">
                  Food <span className="font-semibold text-foreground">{soldItemsData?.foodQty ?? '—'}</span>
                  {' '}
                  <span className="font-semibold text-foreground">{money(Number(soldItemsData?.foodSales) || 0)}</span>
                </span>
                <span className="text-muted-foreground">
                  Drink <span className="font-semibold text-foreground">{soldItemsData?.drinkQty ?? '—'}</span>
                  {' '}
                  <span className="font-semibold text-foreground">{money(Number(soldItemsData?.drinkSales) || 0)}</span>
                </span>
                <span className="text-muted-foreground">
                  SET <span className="font-semibold text-foreground">{soldItemsData?.setQty ?? (soldItemsData?.sets ?? []).reduce((s, r) => s + (Number(r.qty) || 0), 0)}</span>
                  {' '}
                  <span className="font-semibold text-foreground">{money(Number(soldItemsData?.setSales) || 0)}</span>
                </span>
                <span className="text-muted-foreground">
                  Free <span className="font-semibold text-emerald-400">{soldItemsData?.freeQty ?? 0}</span>
                </span>
                <span className="text-muted-foreground">
                  Total qty <span className="font-semibold text-foreground">{soldItemsData?.totalQty ?? '—'}</span>
                </span>
                <span className="text-muted-foreground">
                  Total sales{' '}
                  <span className="font-semibold text-foreground">
                    {money(
                      (Number(soldItemsData?.foodSales) || 0)
                      + (Number(soldItemsData?.drinkSales) || 0)
                      + (Number(soldItemsData?.setSales) || 0),
                    )}
                  </span>
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <input
                    ref={itemSearchRef}
                    type="search"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="Search by name, size, category, or FREE…"
                    className="w-full h-11 pl-10 pr-10 rounded-xl border border-border bg-muted/20 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30"
                  />
                  {itemSearch ? (
                    <button
                      type="button"
                      onClick={() => {
                        setItemSearch('');
                        itemSearchRef.current?.focus();
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground"
                      aria-label="Clear search"
                    >
                      <X size={14} />
                    </button>
                  ) : null}
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl border border-border bg-muted/20 self-start">
                  {([
                    { id: 'all' as const, label: 'All' },
                    { id: 'Food' as const, label: 'Food' },
                    { id: 'Drink' as const, label: 'Drink' },
                    { id: 'SET' as const, label: 'SET' },
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setItemCategoryFilter(opt.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        itemCategoryFilter === opt.id
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex-1 overflow-auto">
              {soldItemsLoading ? (
                <p className="py-16 text-center text-sm text-muted-foreground">Loading sold items…</p>
              ) : soldItemsError ? (
                <p className="py-16 text-center text-sm text-rose-400">{soldItemsError}</p>
              ) : filteredSoldItems.length === 0 ? (
                <p className="py-16 text-center text-sm text-muted-foreground">
                  {soldItemsRows.length === 0 ? 'No items in this date range.' : 'No items match that filter.'}
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-card z-10">
                    <tr className="text-[11px] uppercase tracking-wide text-muted-foreground border-b border-border/60">
                      <th className="text-right font-semibold py-3 pl-5 sm:pl-6 pr-3 w-12">#</th>
                      <th className="text-left font-semibold py-3 px-3">Item</th>
                      <th className="text-left font-semibold py-3 px-3 w-28">Size</th>
                      <th className="text-left font-semibold py-3 px-3 w-28">Category</th>
                      <th className="text-right font-semibold py-3 px-3 w-20">Qty</th>
                      <th className="text-right font-semibold py-3 px-3 w-24">FREE</th>
                      <th className="text-right font-semibold py-3 pr-5 sm:pr-6 pl-3 w-28">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSoldItems.map(({ item, rank }) => {
                      const label = categoryLabel(item.category);
                      const catColor = CATEGORY_COLORS[item.category] ?? CATEGORY_COLORS[label] ?? '#64748b';
                      return (
                        <tr
                          key={`all-item-${rank}-${item.menuItemId ?? item.name}-${item.size ?? ''}-${item.category}`}
                          className="border-b border-border/30 hover:bg-muted/15"
                        >
                          <td className="py-3 pl-5 sm:pl-6 pr-3 text-right text-muted-foreground font-semibold">{rank}</td>
                          <td className="py-3 px-3 font-medium text-foreground">{item.name}</td>
                          <td className="py-3 px-3 text-muted-foreground">{item.size || '—'}</td>
                          <td className="py-3 px-3">
                            <span
                              className="text-[11px] px-1.5 py-0.5 rounded-md font-medium"
                              style={{ background: `${catColor}15`, color: catColor }}
                            >
                              {label}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-foreground">{item.qty}</td>
                          <td className="py-3 px-3 text-right">
                            {item.freeQty ? (
                              <span className="text-emerald-400 font-medium">FREE {item.freeQty}</span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="py-3 pr-5 sm:pr-6 pl-3 text-right text-muted-foreground">{money(item.revenue)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
