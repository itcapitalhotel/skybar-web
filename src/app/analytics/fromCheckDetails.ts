import { findZone } from '@/lib/zoneResolve';
import { isEntMethod } from '@/lib/entPayment';
import type {
  AnalyticsRevenueSeriesPoint,
  AnalyticsTransactionDetail,
  PaymentBreakdown,
  ZoneData,
} from '@/lib/api/types';
import {
  aggregateFinancials,
  chargedTotal,
  paymentMethodBreakdown,
  paymentRowsFromApi,
  reportRevenueShare,
  uniqueChecks,
  type ReportRates,
} from '@/app/reports/reportDocumentHelpers';
import { billedLineTotal, isFreeLine } from '@/lib/orderFree';

export type AnalyticsBucket = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function checkNetAmount(detail: AnalyticsTransactionDetail, rates: ReportRates): number {
  const share = reportRevenueShare(detail);
  if (share <= 0) return 0;
  return roundMoney(chargedTotal(detail, rates) * share);
}

function partsInTz(date: Date, timezone: string) {
  const bits = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type: string) => Number(bits.find((part) => part.type === type)?.value ?? '0');
  return { y: read('year'), m: read('month'), d: read('day'), h: read('hour') };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function weekStartKey(y: number, m: number, d: number): string {
  const utc = Date.UTC(y, m - 1, d);
  const weekday = new Date(utc).getUTCDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  const start = new Date(utc);
  start.setUTCDate(start.getUTCDate() + mondayOffset);
  return `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-${pad(start.getUTCDate())}`;
}

/** Open time only — overtime past midnight stays on the night the check started. */
function checkStartDate(detail: AnalyticsTransactionDetail): Date | null {
  const raw = detail.openedAt ?? detail.time ?? detail.closedAt;
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** SkyBar business date: before 5:00 AM still belongs to the previous evening. */
export function businessYmd(date: Date, timezone: string): string {
  const { y, m, d, h } = partsInTz(date, timezone);
  if (h >= 5) return `${y}-${pad(m)}-${pad(d)}`;
  const previous = new Date(Date.UTC(y, m - 1, d));
  previous.setUTCDate(previous.getUTCDate() - 1);
  return `${previous.getUTCFullYear()}-${pad(previous.getUTCMonth() + 1)}-${pad(previous.getUTCDate())}`;
}

export function filterChecksByOpenedRange(
  details: AnalyticsTransactionDetail[],
  from: string,
  to: string,
  timezone: string,
): AnalyticsTransactionDetail[] {
  return uniqueChecks(details).filter((detail) => {
    const date = checkStartDate(detail);
    if (!date) return false;
    const ymd = businessYmd(date, timezone);
    return ymd >= from && ymd <= to;
  });
}

export function bucketKey(date: Date, granularity: AnalyticsBucket, timezone: string): string {
  if (granularity === 'hourly') {
    const { h } = partsInTz(date, timezone);
    return `${pad(h)}:00`;
  }
  const [y, m, d] = businessYmd(date, timezone).split('-').map(Number);
  if (granularity === 'daily') return `${y}-${pad(m)}-${pad(d)}`;
  if (granularity === 'weekly') return weekStartKey(y, m, d);
  if (granularity === 'monthly') return `${y}-${pad(m)}`;
  return String(y);
}

export function seriesFromChecks(
  details: AnalyticsTransactionDetail[],
  granularity: AnalyticsBucket,
  timezone: string,
  rates: ReportRates,
  zones: ZoneData[] = [],
): AnalyticsRevenueSeriesPoint[] {
  const buckets = new Map<string, {
    revenue: number;
    orders: number;
    byZone: Map<string, { zoneId: string; zone: string; revenue: number; orders: number }>;
  }>();

  for (const detail of uniqueChecks(details)) {
    const date = checkStartDate(detail);
    if (!date) continue;
    const key = bucketKey(date, granularity, timezone);
    const amount = checkNetAmount(detail, rates);
    const matched = findZone(zones, detail.zoneId) || findZone(zones, detail.zoneLabel);
    const zoneId = String(matched?.id || detail.zoneId || detail.zoneLabel || 'other');
    const zone = String(matched?.label || detail.zoneLabel || detail.zoneId || 'Other');
    const bucket = buckets.get(key) ?? { revenue: 0, orders: 0, byZone: new Map() };
    bucket.revenue = roundMoney(bucket.revenue + amount);
    bucket.orders += 1;
    const zoneRow = bucket.byZone.get(zoneId) ?? { zoneId, zone, revenue: 0, orders: 0 };
    zoneRow.revenue = roundMoney(zoneRow.revenue + amount);
    zoneRow.orders += 1;
    bucket.byZone.set(zoneId, zoneRow);
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bucket]) => ({
      key,
      label: key,
      revenue: bucket.revenue,
      orders: bucket.orders,
      byZone: [...bucket.byZone.values()],
    }));
}

export function paymentsFromChecks(
  details: AnalyticsTransactionDetail[],
  apiRows: PaymentBreakdown[] | undefined,
  colors: string[],
): { rows: PaymentBreakdown[]; countedTotal: number; entShown: boolean } {
  const checks = uniqueChecks(details);
  const paymentRows = apiRows?.length
    ? paymentRowsFromApi(apiRows, checks)
    : paymentMethodBreakdown(checks);
  const rows: PaymentBreakdown[] = paymentRows.map((row, i) => ({
    name: row.method,
    value: row.totalAfterDiscount,
    method: row.method,
    color: isEntMethod(row.method) ? '#fb7185' : colors[i % colors.length],
  }));
  const counted = rows.filter((row) => !isEntMethod(row.method) && !isEntMethod(row.name));
  return {
    rows,
    countedTotal: roundMoney(counted.reduce((sum, row) => sum + (Number(row.value) || 0), 0)),
    entShown: rows.some((row) => isEntMethod(row.method) || isEntMethod(row.name)),
  };
}

export function zonesFromChecks(
  details: AnalyticsTransactionDetail[],
  zones: ZoneData[],
  rates: ReportRates,
  fallbackColors: string[],
): Array<{ zoneId: string; zone: string; revenue: number; orders: number; tables: number; color: string }> {
  const map = new Map<string, { zoneId: string; zone: string; revenue: number; orders: number; tables: Set<string> }>();
  for (const detail of uniqueChecks(details)) {
    const matched = findZone(zones, detail.zoneId) || findZone(zones, detail.zoneLabel);
    const zoneId = String(matched?.id || detail.zoneId || detail.zoneLabel || 'other');
    const zone = matched?.label || detail.zoneLabel || detail.zoneId || 'Other';
    const row = map.get(zoneId) ?? { zoneId, zone, revenue: 0, orders: 0, tables: new Set<string>() };
    row.revenue = roundMoney(row.revenue + checkNetAmount(detail, rates));
    row.orders += 1;
    if (detail.tableId) row.tables.add(detail.tableId);
    map.set(zoneId, row);
  }
  return [...map.values()]
    .map((row, i) => ({
      zoneId: row.zoneId,
      zone: row.zone,
      revenue: row.revenue,
      orders: row.orders,
      tables: row.tables.size,
      color: (findZone(zones, row.zoneId) || findZone(zones, row.zone))?.color || fallbackColors[i % fallbackColors.length],
    }))
    .sort((a, b) => b.revenue - a.revenue || a.zone.localeCompare(b.zone));
}

export function itemsFromChecks(
  details: AnalyticsTransactionDetail[],
): Array<{ name: string; qty: number; revenue: number; category: string; freeQty: number }> {
  const map = new Map<string, { name: string; qty: number; revenue: number; category: string; freeQty: number }>();
  for (const detail of uniqueChecks(details)) {
    const share = reportRevenueShare(detail);
    for (const item of detail.items ?? []) {
      if (item.status === 'Voided') continue;
      const name = String(item.name || 'Item').trim();
      const category = String(item.categoryType || 'Other');
      const qty = Math.max(0, Number(item.qty) || 0);
      if (qty <= 0) continue;
      const freeQty = isFreeLine(item) ? qty : 0;
      const revenue = share > 0 ? billedLineTotal(item) * share : 0;
      const prev = map.get(name) ?? { name, qty: 0, revenue: 0, category, freeQty: 0 };
      prev.qty += qty;
      prev.revenue += revenue;
      prev.freeQty += freeQty;
      map.set(name, prev);
    }
  }
  return [...map.values()]
    .map((row) => ({
      ...row,
      qty: Math.round(row.qty * 100) / 100,
      freeQty: Math.round(row.freeQty * 100) / 100,
      revenue: roundMoney(row.revenue),
    }))
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
}

export function staffFromChecks(
  details: AnalyticsTransactionDetail[],
  rates: ReportRates,
): Array<{ name: string; role: string; orders: number; revenue: number; avgOrderValue: number; covers: number }> {
  const map = new Map<string, { name: string; role: string; orders: number; revenue: number; covers: number }>();
  for (const detail of uniqueChecks(details)) {
    const name = String(detail.cashierName || detail.staffName || 'Staff').trim() || 'Staff';
    const role = String(detail.staffRole || '');
    const row = map.get(name) ?? { name, role, orders: 0, revenue: 0, covers: 0 };
    row.orders += 1;
    row.revenue = roundMoney(row.revenue + checkNetAmount(detail, rates));
    row.covers += Number(detail.guestCount ?? detail.covers ?? 0) || 0;
    if (!row.role && role) row.role = role;
    map.set(name, row);
  }
  return [...map.values()]
    .map((row) => ({
      ...row,
      avgOrderValue: row.orders > 0 ? roundMoney(row.revenue / row.orders) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);
}

export function kpisFromChecks(details: AnalyticsTransactionDetail[], rates: ReportRates) {
  const checks = uniqueChecks(details);
  const financial = aggregateFinancials(checks, rates);
  const countedOrders = checks.filter((detail) => reportRevenueShare(detail) > 0).length;
  const covers = checks.reduce((sum, detail) => sum + (Number(detail.guestCount ?? detail.covers ?? 0) || 0), 0);
  return {
    totalRevenue: financial.grandTotal,
    totalOrders: checks.length,
    countedOrders,
    avgOrderValue: countedOrders > 0 ? roundMoney(financial.grandTotal / countedOrders) : 0,
    totalCovers: covers,
  };
}
