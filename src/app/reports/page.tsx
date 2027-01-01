'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import TopNav from '@/components/TopNav';
import LockModal from '@/components/LockModal';
import {
  Printer, FileSpreadsheet, Receipt, Users, ClipboardList,
  BarChart3, ArrowUpDown, RefreshCw, AlertCircle,
} from 'lucide-react';
import OrderDetailModal from '@/app/reports/OrderDetailModal';
import ReopenOrderDialog from '@/app/reports/ReopenOrderDialog';
import ReopenReasonDialog from '@/app/reports/ReopenReasonDialog';
import SkyBarShopReport from '@/app/reports/SkyBarShopReport';
import { buildMenuCategoryLookup, buildShopReportCsv, DEFAULT_REPORT_RATES, type ReportRates } from '@/app/reports/reportDocumentHelpers';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import DateRangePicker, { businessDateString, todayRange } from '@/components/DateRangePicker';
import { useAuthRole } from '@/hooks/useAuthUser';
import { canOpenFloor, hasAccess } from '@/lib/accessRules';
import { canViewAudit } from '@/lib/navRoles';
import { toast } from 'sonner';
import { analyticsApi, configApi, menuApi, menuCategoryApi, ordersApi, tablesApi, zonesApi } from '@/lib/api/client';
import { checkKey, tenderDisplayName } from '@/app/reports/reportDocumentHelpers';
import type { MenuCategoryLookup, ReportGridRow } from '@/app/reports/reportDocumentHelpers';
import {
  ensureStaffNameCache,
  finalizeStaffDisplay,
  isPlaceholderStaffLabel,
  pickStaffFields,
  registerStaffNames,
  resolveStaffDisplay,
} from '@/lib/staffDisplay';
import type {
  AnalyticsStaffPerformance,
  AnalyticsSummary,
  AnalyticsTransaction,
  AnalyticsTransactionDetail,
  OrderDetailsPayment,
  PaymentBreakdown,
  PrintItemSummaryLine,
  PrintItemSummaryResponse,
  TableData,
  ZoneData,
} from '@/lib/api/types';
import { soldCategoryBucket } from '@/lib/orderFree';
import { buildTableZoneLookup, resolveZoneFromFields } from '@/lib/zoneResolve';
import { visibleTableLabel } from '@/lib/tableName';

function openTableLabels(tables: TableData[]): string[] {
  return tables
    .filter((table) => table.status === 'occupied' || table.status === 'bill')
    .map((table) => visibleTableLabel(table.label) || 'Unnamed table');
}

function openTablesMessage(labels: string[], zoneLabel?: string): string {
  const shown = labels.slice(0, 8);
  const rest = labels.length - shown.length;
  const list = rest > 0 ? `${shown.join(', ')}, and ${rest} more` : shown.join(', ');
  const where = zoneLabel ? ` in ${zoneLabel}` : '';
  return `Close every open table${where} before today's long report. Still open: ${list}.`;
}

function zoneLongReportPrinter(zone: ZoneData | undefined) {
  const own = zone?.reportPrinter;
  if (own?.printerIp?.trim()) {
    return {
      name: own.name?.trim() || zone?.label || '',
      ip: own.printerIp.trim(),
      port: String(own.printerPort || 9100),
    };
  }
  return { name: '', ip: '', port: '9100' };
}

function printRequestPrinter(printer: { name: string; ip: string; port: string }) {
  const printerIp = printer.ip.trim();
  if (!printerIp) return {};
  return {
    printerName: printer.name.trim() || undefined,
    printerIp,
    printerPort: Number(printer.port) || 9100,
  };
}

function reportRangeIncludesBusinessToday(from: string, to: string): boolean {
  const today = businessDateString();
  return from <= today && to >= today;
}

function mergePrintSummaryLines(lines: PrintItemSummaryLine[]): Array<{ name: string; qty: number; freeQty: number }> {
  const merged = new Map<string, { name: string; qty: number; freeQty: number }>();
  for (const i of lines) {
    const name = String(i.name ?? '').replace(/\s*[·•]\s*FREE\s*$/i, '').trim() || 'Item';
    const prev = merged.get(name.toLowerCase());
    const qty = Number(i.qty) || 0;
    const freeQty = Number(i.freeQty) || 0;
    if (prev) {
      prev.qty += qty;
      prev.freeQty += freeQty;
    } else {
      merged.set(name.toLowerCase(), { name, qty, freeQty });
    }
  }
  return Array.from(merged.values());
}

function ItemSummaryPrintPreview({
  result,
  fallbackFrom,
  fallbackTo,
}: {
  result: PrintItemSummaryResponse;
  fallbackFrom: string;
  fallbackTo: string;
}) {
  const period =
    result.from && result.to
      ? result.from === result.to
        ? result.from
        : `${result.from} – ${result.to}`
      : result.businessDate
        ? result.businessDate
        : fallbackFrom === fallbackTo
          ? fallbackFrom
          : `${fallbackFrom} – ${fallbackTo}`;
  const food = mergePrintSummaryLines((result.items ?? []).filter((i) => soldCategoryBucket(i.category) === 'Food'));
  const drink = mergePrintSummaryLines((result.items ?? []).filter((i) => soldCategoryBucket(i.category) === 'Drink'));
  const sets = mergePrintSummaryLines(result.sets ?? []);
  const freeFood = mergePrintSummaryLines((result.freeItems ?? []).filter((i) => soldCategoryBucket(i.category) !== 'Drink'));
  const freeDrink = mergePrintSummaryLines((result.freeItems ?? []).filter((i) => soldCategoryBucket(i.category) === 'Drink'));
  const foodQty = Number(result.foodQty ?? food.reduce((s, r) => s + r.qty, 0));
  const drinkQty = Number(result.drinkQty ?? drink.reduce((s, r) => s + r.qty, 0));
  const freeFoodQty = Number(result.freeFoodQty ?? freeFood.reduce((s, r) => s + (r.qty || r.freeQty), 0));
  const freeDrinkQty = Number(result.freeDrinkQty ?? freeDrink.reduce((s, r) => s + (r.qty || r.freeQty), 0));
  const freeQty = Number(result.freeQty ?? (freeFoodQty + freeDrinkQty));
  const setQty = Number(result.setQty ?? sets.reduce((s, r) => s + r.qty, 0));
  const totalSold = Number.isFinite(Number(result.totalQty))
    ? Number(result.totalQty)
    : foodQty + drinkQty;

  return (
    <div className="glass-card rounded-xl border border-border p-4 print:hidden">
      <h2 className="text-sm font-semibold text-foreground mb-1">Item summary · {period}</h2>
      <p className="text-xs text-muted-foreground mb-3">
        Matches the kitchen printer: SET inners in Food/Drink qty, SET money is not on this ticket.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {([
          ['FOOD', food] as const,
          ['DRINK', drink] as const,
          ['SET', sets] as const,
        ]).map(([label, rows]) => (
          <div key={label}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">{label}</p>
            {rows.length === 0 ? (
              <p className="text-xs text-muted-foreground">No {label.toLowerCase()} sold.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((row) => (
                  <React.Fragment key={`${label}-${row.name}`}>
                    {label !== 'SET' ? (
                      <li className="flex justify-between gap-3">
                        <span className="truncate text-foreground">{row.name}</span>
                        <span className="tabular-nums text-muted-foreground shrink-0">
                          {row.qty}
                          {row.freeQty ? <span className="text-emerald-400"> · {row.freeQty} FREE</span> : null}
                        </span>
                      </li>
                    ) : (
                      <>
                        {row.qty > 0 ? (
                          <li className="flex justify-between gap-3">
                            <span className="truncate text-foreground">{row.name}</span>
                            <span className="tabular-nums text-muted-foreground shrink-0">{row.qty}</span>
                          </li>
                        ) : null}
                        {row.freeQty > 0 ? (
                          <li className="flex justify-between gap-3 text-emerald-400">
                            <span className="truncate">FREE: {row.name}</span>
                            <span className="tabular-nums shrink-0">{row.freeQty}</span>
                          </li>
                        ) : null}
                      </>
                    )}
                  </React.Fragment>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {freeFood.length > 0 || freeDrink.length > 0 ? (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {([
            ['FREE FOOD', freeFood] as const,
            ['FREE DRINK', freeDrink] as const,
          ]).map(([label, rows]) => (
            <div key={label}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">{label}</p>
              {rows.length === 0 ? (
                <p className="text-xs text-muted-foreground">No {label.toLowerCase()}.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {rows.map((row) => (
                    <li key={`${label}-${row.name}`} className="flex justify-between gap-3">
                      <span className="truncate text-foreground">{row.name}</span>
                      <span className="tabular-nums text-emerald-400 shrink-0">{row.qty || row.freeQty}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex justify-between gap-3 text-sm font-medium">
                <span className="text-foreground">{label === 'FREE FOOD' ? 'Total free food' : 'Total free drink'}</span>
                <span className="tabular-nums text-emerald-400">
                  {label === 'FREE FOOD' ? freeFoodQty : freeDrinkQty}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-4 pt-3 border-t border-border/60 text-sm space-y-1">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Food</span>
          <span className="tabular-nums text-foreground">{foodQty}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Drink</span>
          <span className="tabular-nums text-foreground">{drinkQty}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Free food</span>
          <span className="tabular-nums text-foreground">{freeFoodQty}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Free drink</span>
          <span className="tabular-nums text-foreground">{freeDrinkQty}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Free items</span>
          <span className="tabular-nums text-foreground">{freeQty}</span>
        </div>
        <div className="flex justify-between gap-3 font-medium">
          <span className="text-foreground">Total sold</span>
          <span className="tabular-nums text-foreground">{totalSold}</span>
        </div>
        {sets.length > 0 || setQty > 0 ? (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">SET total</span>
            <span className="tabular-nums text-foreground">{setQty}</span>
          </div>
        ) : null}
      </div>
      <p className="text-[10px] text-muted-foreground mt-2">
        SET insides are counted in Food and Drink. Total sold is Food + Drink, not SET.
      </p>
    </div>
  );
}

async function mapPool<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await run(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

interface StaffReportRow {
  name: string;
  role: string;
  revenue: number;
  orders: number;
  covers: number;
  avgOrderValue: number;
}

interface OrderReportRow {
  id: string;
  paymentId: string;
  orderId?: string;
  openedAt: string;
  closedAt: string;
  closedAtIso: string;
  tableLabel: string;
  staff: string;
  method: string;
  amount: number;
  foodSubtotal?: number;
  drinkSubtotal?: number;
  cardName?: string | null;
  cardNumber?: string | null;
  cashTendered?: number | null;
  changeAmount?: number | null;
  roomNumber?: string | null;
  tenderGroupId?: string | null;
}

type SortKey = 'name' | 'revenue' | 'orders' | 'covers';
function fmtDateTime(iso?: string): string {
  if (!iso) return '—';
  if (!iso.includes('T') && !iso.includes('-')) return iso;
  try {
    return new Date(iso).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

function formatDate(d: string) {
  return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function staffRow(s: AnalyticsStaffPerformance): StaffReportRow {
  const fields = pickStaffFields(s as unknown as Record<string, unknown>);
  const resolved = resolveStaffDisplay({
    staffName: fields.staffName,
    staffId: fields.staffId || s.staffId,
    staff: fields.staffId || s.staffId,
  });
  const name = finalizeStaffDisplay(resolved, fields.staffId || s.staffId);
  return {
    name,
    role: s.role,
    revenue: Number(s.revenue ?? 0),
    orders: s.orders,
    covers: s.covers,
    avgOrderValue: Number(s.avgOrderValue ?? 0),
  };
}

function normalizeOrderRow(tx: AnalyticsTransaction): OrderReportRow {
  const fields = pickStaffFields(tx as unknown as Record<string, unknown>);
  const resolved = resolveStaffDisplay({
    staffName: fields.staffName || tx.staffName,
    staffId: fields.staffId || tx.staffId,
    staff: fields.staffId || tx.staffId,
  });
  const staff = finalizeStaffDisplay(resolved, fields.staffId || tx.staffId);
  const raw = tx as unknown as Record<string, unknown>;
  const closedAtIso = String(
    tx.closedAt ?? raw.closed_at ?? tx.time ?? raw.timestamp ?? '',
  );
  const openedAtIso = String(tx.openedAt ?? raw.opened_at ?? '');
  const paymentId = String(tx.paymentId ?? raw.payment_id ?? tx.id ?? '').trim();
  const orderId = String(tx.orderId ?? raw.order_id ?? '').trim() || undefined;
  const foodRaw = raw.foodSubtotal ?? raw.food_subtotal;
  const drinkRaw = raw.drinkSubtotal ?? raw.drink_subtotal;
  const foodSubtotal = foodRaw != null ? Number(foodRaw) : tx.foodSubtotal;
  const drinkSubtotal = drinkRaw != null ? Number(drinkRaw) : tx.drinkSubtotal;
  return {
    id: paymentId || tx.id,
    paymentId: paymentId || tx.id,
    orderId,
    openedAt: fmtDateTime(openedAtIso),
    closedAt: fmtDateTime(closedAtIso),
    closedAtIso,
    tableLabel: visibleTableLabel(tx.tableLabel) || '—',
    staff,
    method: tenderDisplayName(tx.method, tx.cardName, tx.entType),
    amount: Number(tx.amount ?? 0),
    foodSubtotal: Number.isFinite(foodSubtotal) ? foodSubtotal : undefined,
    drinkSubtotal: Number.isFinite(drinkSubtotal) ? drinkSubtotal : undefined,
    cardName: (tx.cardName ?? raw.card_name ?? null) as string | null,
    cardNumber: (tx.cardNumber ?? raw.card_number ?? null) as string | null,
    cashTendered: numOrNull(raw.cashTendered ?? raw.cash_tendered ?? tx.cashTendered),
    changeAmount: numOrNull(raw.changeAmount ?? raw.change_amount ?? tx.changeAmount),
    roomNumber: (tx.roomNumber ?? raw.room_number ?? null) as string | null,
    tenderGroupId: (tx.tenderGroupId ?? raw.tender_group_id ?? null) as string | null,
  };
}

function numOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function mergeTenders(
  existing: OrderDetailsPayment[] | undefined,
  rows: AnalyticsTransaction[],
): OrderDetailsPayment[] {
  const merged = [...(existing ?? [])];
  const seen = new Set(merged.map((payment) => payment.paymentId).filter(Boolean));
  for (const tx of rows) {
    const paymentId = tx.paymentId || tx.id;
    if (!paymentId || seen.has(paymentId)) continue;
    seen.add(paymentId);
    merged.push({
      paymentId,
      method: tx.methodLabel ?? tx.method,
      methodLabel: tx.methodLabel,
      entType: tx.entType ?? null,
      amount: Number(tx.amount ?? 0),
      time: tx.closedAt || tx.time || '',
      staffId: tx.staffId,
      staffName: tx.staffName,
      cardName: tx.cardName,
      cardNumber: tx.cardNumber,
      cashTendered: tx.cashTendered,
      change: tx.changeAmount,
      roomNumber: tx.roomNumber,
      tenderGroupId: tx.tenderGroupId,
      orderId: tx.orderId,
    });
  }
  return merged;
}

export default function ReportsPage() {
  const router = useRouter();
  const role = useAuthRole();
  const showAudit = canViewAudit(role);
  const canPrintReports = hasAccess(role, 'reports.print');
  const canReopen = hasAccess(role, 'pos.reopen');
  const canUpdatePaid = hasAccess(role, 'pos.update_paid');
  const canReprint = hasAccess(role, 'pos.reprint');
  const canUseFloor = canOpenFloor(role);
  const [lockOpen, setLockOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);

  const [dateRange, setDateRange] = useState(todayRange);
  const dateFrom = dateRange.from;
  const dateTo = dateRange.to;
  const [cashierFilter, setCashierFilter] = useState('All');
  const [sortKey, setSortKey] = useState<SortKey>('revenue');
  const [sortAsc, setSortAsc] = useState(false);

  const [staffRows, setStaffRows] = useState<StaffReportRow[]>([]);
  const [orderRows, setOrderRows] = useState<OrderReportRow[]>([]);
  const [orderDetails, setOrderDetails] = useState<AnalyticsTransactionDetail[]>([]);
  const [paymentBreakdown, setPaymentBreakdown] = useState<PaymentBreakdown[]>([]);
  const [menuLookup, setMenuLookup] = useState<MenuCategoryLookup | undefined>(undefined);
  const [reportGeneratedAt, setReportGeneratedAt] = useState<number | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailRow, setDetailRow] = useState<OrderReportRow | null>(null);
  const [updateRow, setUpdateRow] = useState<ReportGridRow | null>(null);
  const [reopenRow, setReopenRow] = useState<ReportGridRow | null>(null);
  const [reopenError, setReopenError] = useState('');
  const [reopeningOrderId, setReopeningOrderId] = useState('');
  const [zones, setZones] = useState<ZoneData[]>([]);
  const [printZoneId, setPrintZoneId] = useState('');
  const [reportPrinter, setReportPrinter] = useState({ name: '', ip: '', port: '9100' });
  const [venueTimezone, setVenueTimezone] = useState('Asia/Bangkok');
  const [venueRates, setVenueRates] = useState<ReportRates>(DEFAULT_REPORT_RATES);
  const [printingLong, setPrintingLong] = useState(false);
  const [printingItems, setPrintingItems] = useState(false);
  const [lastItemSummary, setLastItemSummary] = useState<PrintItemSummaryResponse | null>(null);
  const [summaryMix, setSummaryMix] = useState<Pick<AnalyticsSummary, 'foodSales' | 'drinkSales' | 'foodQty' | 'drinkQty' | 'freeQty'> | null>(null);
  const reportGen = useRef(0);

  const loadReport = useCallback(async () => {
    const gen = ++reportGen.current;
    const current = () => gen === reportGen.current;
    setLoading(true);
    setFetchError(false);
    try {
      await ensureStaffNameCache();
      if (!current()) return;
      const params = {
        range: 'custom' as const,
        from: dateFrom,
        to: dateTo,
        ...(printZoneId ? { zoneId: printZoneId } : {}),
      };
      const [analytics, breakdown] = await Promise.all([
        analyticsApi.summary(params),
        analyticsApi.paymentBreakdown(params).catch(() => [] as PaymentBreakdown[]),
      ]);
      setPaymentBreakdown(breakdown);
      setSummaryMix({
        foodSales: analytics.foodSales,
        drinkSales: analytics.drinkSales,
        foodQty: analytics.foodQty,
        drinkQty: analytics.drinkQty,
        freeQty: analytics.freeQty,
      });
      const perf = analytics.staffPerformance ?? [];
      registerStaffNames(
        Object.fromEntries(
          perf
            .map((p) => {
              const { staffId, staffName } = pickStaffFields(p as unknown as Record<string, unknown>);
              return [staffId, staffName] as const;
            })
            .filter(([id, n]) => Boolean(id) && !isPlaceholderStaffLabel(n)),
        ),
      );
      let transactions: AnalyticsTransaction[] = [];
      try {
        transactions = await analyticsApi.transactions(params);
      } catch {
        /* backend may not have /analytics/transactions yet */
      }
      registerStaffNames(
        Object.fromEntries(
          transactions
            .map((tx) => {
              const { staffId, staffName } = pickStaffFields(tx as unknown as Record<string, unknown>);
              return [staffId, staffName || tx.staffName] as const;
            })
            .filter(([id, n]) => Boolean(id) && !isPlaceholderStaffLabel(n)),
        ),
      );
      const groups = new Map<string, AnalyticsTransaction[]>();
      for (const tx of transactions) {
        const key = checkKey({
          orderId: tx.orderId,
          paymentId: tx.paymentId || tx.id,
          tenderGroupId: tx.tenderGroupId,
        });
        const bucket = groups.get(key) ?? [];
        bucket.push(tx);
        groups.set(key, bucket);
      }
      const orders = Array.from(groups.values()).map((rows) => {
        const primary = normalizeOrderRow(rows[0]);
        const amount = rows.reduce((sum, tx) => sum + Number(tx.amount ?? 0), 0);
        return {
          ...primary,
          amount,
          method: rows.map((tx) => tenderDisplayName(tx.method, tx.cardName, tx.entType)).filter((name) => name && name !== '—').join(' + ') || tenderDisplayName(primary.method, primary.cardName),
        };
      });
      setStaffRows(perf.map(staffRow));
      setOrderRows(orders);
      setReportGeneratedAt(Date.now());
      setLoading(false);

      setLoadingDetails(true);
      const [categories, menuItems, tables, zoneList, batch] = await Promise.all([
        menuCategoryApi.list().catch(() => []),
        menuApi.list().catch(() => []),
        tablesApi.list().catch(() => [] as TableData[]),
        zonesApi.list().catch(() => [] as ZoneData[]),
        analyticsApi.checkDetails(params).catch(() => null),
      ]);
      if (!current()) return;
      if (zoneList.length) setZones(zoneList);
      if (categories.length || menuItems.length) {
        setMenuLookup(buildMenuCategoryLookup(categories, menuItems));
      }
      if (batch) {
        setOrderDetails(batch);
        setLoadingDetails(false);
        return;
      }
      const zoneLookup = buildTableZoneLookup(tables, zoneList);

      const details = await mapPool(orders, 4, async (o) => {
          const siblings = groups.get(checkKey({
            orderId: o.orderId,
            paymentId: o.paymentId,
            tenderGroupId: o.tenderGroupId,
          })) ?? [];
          try {
            let detail: AnalyticsTransactionDetail;
            try {
              detail = await analyticsApi.getTransaction(o.paymentId);
            } catch (err) {
              if (!o.orderId) throw err;
              detail = await ordersApi.getDetails(o.orderId) as unknown as AnalyticsTransactionDetail;
            }
            const withTenders = {
              ...detail,
              paymentId: detail.paymentId || o.paymentId,
              payments: mergeTenders(detail.payments, siblings),
            };
            const raw = detail as unknown as Record<string, unknown>;
            const zoneLabel = resolveZoneFromFields(
              {
                zoneId: detail.zoneId ?? (raw.zone_id as string | undefined),
                zoneLabel: detail.zoneLabel ?? (raw.zone_label as string | undefined),
                zone: raw.zone as string | undefined,
                tableId: detail.tableId,
                tableLabel: visibleTableLabel(detail.tableLabel) || visibleTableLabel(o.tableLabel),
              },
              zoneLookup,
              zoneList,
            ).zone;
            return {
              ...withTenders,
              orderId: detail.orderId || o.orderId,
              tableLabel: visibleTableLabel(detail.tableLabel) || visibleTableLabel(o.tableLabel),
              zoneLabel: zoneLabel !== 'Other' ? zoneLabel : detail.zoneLabel || zoneLabel,
            };
          } catch {
            const zoneLabel = resolveZoneFromFields(
              {
                tableLabel: o.tableLabel,
              },
              zoneLookup,
              zoneList,
            ).zone;
            return {
              paymentId: o.paymentId,
              orderId: o.orderId,
              tableId: '',
              tableLabel: visibleTableLabel(o.tableLabel),
              zoneLabel: zoneLabel !== 'Other' ? zoneLabel : undefined,
              method: o.method,
              amount: o.amount,
              total: o.amount,
              foodSubtotal: o.foodSubtotal,
              drinkSubtotal: o.drinkSubtotal,
              openedAt: o.openedAt,
              closedAt: o.closedAtIso,
              time: o.closedAtIso,
              staffName: o.staff,
              cardName: o.cardName,
              cardNumber: o.cardNumber,
              items: [],
              payments: mergeTenders(undefined, siblings),
            } satisfies AnalyticsTransactionDetail;
          }
      });
      if (!current()) return;
      setOrderDetails(details);
      setLoadingDetails(false);
    } catch {
      if (!current()) return;
      setFetchError(true);
      setStaffRows([]);
      setOrderRows([]);
      setOrderDetails([]);
      setPaymentBreakdown([]);
      setMenuLookup(undefined);
      setLoadingDetails(false);
    } finally {
      if (current()) {
        setLoading(false);
        setLoadingDetails(false);
      }
    }
  }, [dateFrom, dateTo, printZoneId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const loadPrinterSettings = useCallback(async () => {
    try {
      const [config, zoneList] = await Promise.all([
        configApi.get(),
        zonesApi.list(),
      ]);
      setReportPrinter({
        name: config.reportPrinterName ?? '',
        ip: config.reportPrinterIp ?? '',
        port: String(config.reportPrinterPort ?? 9100),
      });
      setZones(zoneList);
      if (config.timezone) {
        setVenueTimezone(config.timezone);
      }
      const sc = Number(config.serviceCharge);
      const vat = Number(config.vatRate);
      setVenueRates({
        serviceChargePercent: Number.isFinite(sc) ? sc : DEFAULT_REPORT_RATES.serviceChargePercent,
        vatPercent: Number.isFinite(vat) ? vat : DEFAULT_REPORT_RATES.vatPercent,
      });
    } catch {
      /* print stays blocked until a printer IP is saved */
    }
  }, []);

  useEffect(() => {
    void loadPrinterSettings();
    const onFocus = () => { void loadPrinterSettings(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadPrinterSettings]);

  const cashiers = useMemo(
    () => ['All', ...Array.from(new Set([...staffRows.map((r) => r.name), ...orderRows.map((r) => r.staff)]))],
    [staffRows, orderRows],
  );

  const filteredStaff = useMemo(() => {
    return staffRows
      .filter((r) => cashierFilter === 'All' || r.name === cashierFilter)
      .sort((a, b) => {
        let av = 0;
        let bv = 0;
        if (sortKey === 'name') {
          return sortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
        }
        if (sortKey === 'revenue') { av = a.revenue; bv = b.revenue; }
        else if (sortKey === 'orders') { av = a.orders; bv = b.orders; }
        else if (sortKey === 'covers') { av = a.covers; bv = b.covers; }
        return sortAsc ? av - bv : bv - av;
      });
  }, [staffRows, cashierFilter, sortKey, sortAsc]);

  const filteredOrderDetails = useMemo(() => {
    const staffByPayment = new Map(orderRows.map((o) => [o.paymentId, o.staff]));
    const selectedZone = zones.find((zone) => zone.id === printZoneId);
    return orderDetails.filter((d) => {
      if (printZoneId) {
        const zoneId = d.zoneId?.trim() || '';
        const zoneLabel = d.zoneLabel?.trim() || '';
        if (zoneId && zoneId !== printZoneId) return false;
        if (!zoneId && selectedZone && zoneLabel && zoneLabel !== selectedZone.label) return false;
      }
      if (cashierFilter === 'All') return true;
      const staff = staffByPayment.get(d.paymentId) ?? d.staffName ?? '';
      return staff === cashierFilter;
    });
  }, [orderDetails, orderRows, cashierFilter, printZoneId, zones]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(v => !v);
    else { setSortKey(key); setSortAsc(false); }
  };

  const handleExcel = () => {
    const csv = buildShopReportCsv(
      filteredOrderDetails,
      dateFrom,
      dateTo,
      new Date(reportGeneratedAt ?? Date.now()),
      menuLookup,
      paymentBreakdown,
      venueRates,
      summaryMix,
    );
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skybar-report-${dateFrom}-to-${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => window.print();

  const selectedPrintZone = zones.find((zone) => zone.id === printZoneId);
  const activeReportPrinter = printZoneId
    ? zoneLongReportPrinter(selectedPrintZone)
    : reportPrinter;

  const handlePrintLongReport = async () => {
    if (printingLong) return;
    const printerIp = activeReportPrinter.ip.trim();
    if (!printerIp && !printZoneId) {
      toast.error('Add the long report printer IP in Admin Config first.');
      return;
    }
    setPrintingLong(true);
    try {
      if (reportRangeIncludesBusinessToday(dateFrom, dateTo)) {
        let tables: TableData[];
        try {
          tables = await tablesApi.list(printZoneId || undefined);
        } catch {
          toast.error("Could not check open tables, so today's long report was not printed.");
          return;
        }
        const scoped = printZoneId
          ? tables.filter((table) => table.zone === printZoneId || table.zone === selectedPrintZone?.label)
          : tables;
        const openLabels = openTableLabels(scoped);
        if (openLabels.length > 0) {
          toast.error(openTablesMessage(openLabels, selectedPrintZone?.label));
          return;
        }
      }
      const result = await analyticsApi.printLongReport({
        ...printRequestPrinter(activeReportPrinter),
        range: 'custom',
        from: dateFrom,
        to: dateTo,
        timezone: venueTimezone,
        ...(printZoneId ? { zoneId: printZoneId } : {}),
      });
      if (result.printed) {
        const sentTo = result.printerIp
          ? ` · ${result.printerIp}${result.printerPort ? `:${result.printerPort}` : ''}`
          : '';
        toast.success((result.message || 'Long report sent to printer') + sentTo);
      } else {
        toast.error(result.message || 'The long report did not print');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not print the long report');
    } finally {
      setPrintingLong(false);
    }
  };

  const handlePrintItemSummary = async () => {
    if (printingItems) return;
    const printerIp = activeReportPrinter.ip.trim();
    if (!printerIp && !printZoneId) {
      toast.error('Add the long report printer IP in Admin Config first.');
      return;
    }
    setPrintingItems(true);
    try {
      const result = await analyticsApi.printItemSummary({
        ...printRequestPrinter(activeReportPrinter),
        range: 'custom',
        from: dateFrom,
        to: dateTo,
        timezone: venueTimezone,
        ...(printZoneId ? { zoneId: printZoneId } : {}),
      });
      if (result.printed) {
        setLastItemSummary(result);
        const qty = Number(result.totalQty);
        const free = Number(result.freeQty);
        const period =
          result.from && result.to
            ? result.from === result.to
              ? result.from
              : `${result.from} – ${result.to}`
            : dateFrom === dateTo
              ? dateFrom
              : `${dateFrom} – ${dateTo}`;
        const setQty = Number(result.setQty ?? (result.sets ?? []).reduce((s, row) => s + (Number(row.qty) || 0), 0));
        const sentTo = result.printerIp
          ? ` · ${result.printerIp}${result.printerPort ? `:${result.printerPort}` : ''}`
          : '';
        toast.success(
          Number.isFinite(qty)
            ? `Item summary printed · ${qty} sold${Number.isFinite(setQty) && setQty > 0 ? ` · ${setQty} SET` : ''}${Number.isFinite(free) && free > 0 ? ` · ${free} FREE` : ''} · ${period}${sentTo}`
            : `Item summary printed · ${period}${sentTo}`,
        );
      } else {
        toast.error(result.message || 'The item summary did not print');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not print the item summary');
    } finally {
      setPrintingItems(false);
    }
  };

  const goToReopenedTable = (tableId: string) => {
    if (canUseFloor && tableId) {
      router.push(`/?table=${encodeURIComponent(tableId)}`);
      return;
    }
    toast.message(tableId
      ? 'Order reopened. Open Floor Map and select the table.'
      : 'Order reopened. Select the table on Floor Map.');
  };

  const handleQuickReopen = (row: ReportGridRow) => {
    if (!row.orderId || reopeningOrderId) return;
    setReopenError('');
    setReopenRow(row);
  };

  const confirmQuickReopen = async (reason: string) => {
    const row = reopenRow;
    if (!row?.orderId || reopeningOrderId) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setReopenError('Write a reason to reopen this order.');
      return;
    }
    setReopeningOrderId(row.orderId);
    setReopenError('');
    try {
      const reopened = await ordersApi.reopen(row.orderId, { reason: trimmed });
      toast.success(`${row.tableLabel} is occupied again. Change the items, then pay once.`);
      setReopenRow(null);
      void loadReport();
      goToReopenedTable((reopened.tableId || row.tableId || '').trim());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not reopen this order.';
      setReopenError(message);
      toast.error(message);
    } finally {
      setReopeningOrderId('');
    }
  };

  if (locked) {
    return <LockModal isOpen={lockOpen} onClose={() => { setLockOpen(false); setLocked(false); }} onUnlock={() => { setLockOpen(false); setLocked(false); }} />;
  }

  return (
    <div className="min-h-screen bg-background">
      <TopNav onLockTerminal={() => { setLockOpen(true); setLocked(true); }} />
      <LockModal isOpen={lockOpen} onClose={() => setLockOpen(false)} onUnlock={() => { setLockOpen(false); setLocked(false); }} />

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">

        {/* Header */}
        <div className="flex items-start justify-between gap-4 print:hidden">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <BarChart3 size={22} className="text-primary" />
              NAKNAK POS Shop Report
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Summary, payment breakdown, and line-item detail — print or export for accounting.
              {showAudit ? (
                <>
                  {' '}
                  <Link href="/audit" className="text-primary hover:underline">Audit / Activity</Link>
                </>
              ) : null}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {activeReportPrinter.ip
                ? `Long report prints to ${activeReportPrinter.name ? `${activeReportPrinter.name} · ` : ''}${activeReportPrinter.ip}:${activeReportPrinter.port || 9100}${selectedPrintZone ? ` · ${selectedPrintZone.label}` : ''}`
                : printZoneId
                  ? 'This zone will use its own report printer, then its receipt printer.'
                  : 'Long report printer is not set. Add the printer IP in Admin Config.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              onClick={() => { void loadPrinterSettings(); void loadReport(); }}
              disabled={loading}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border text-xs font-medium text-muted-foreground hover:text-foreground transition-all disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            {canPrintReports ? (
            <button
              onClick={handlePrint}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:border-primary/40 transition-all"
            >
              <Printer size={14} />
              Print
            </button>
            ) : null}
            {canPrintReports ? (
            <>
            <button
              onClick={() => void handlePrintLongReport()}
              disabled={printingLong}
              title={
                activeReportPrinter.ip
                  ? reportRangeIncludesBusinessToday(dateFrom, dateTo)
                    ? `Sends the long tape to ${activeReportPrinter.ip}:${activeReportPrinter.port || 9100}. Close every table first when printing today.`
                    : `Sends the long tape to ${activeReportPrinter.ip}:${activeReportPrinter.port || 9100}. Open tables today do not block this date.`
                  : printZoneId
                    ? 'Prints this zone on its own long-report printer'
                    : 'Set the printer IP in Admin Config'
              }
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-500/25 text-xs font-semibold transition-all disabled:opacity-50"
            >
              <Receipt size={14} />
              {printingLong ? 'Printing…' : 'Print long report'}
            </button>
            <button
              onClick={() => void handlePrintItemSummary()}
              disabled={printingItems}
              title={
                activeReportPrinter.ip
                  ? `Item quantities for ${dateFrom === dateTo ? dateFrom : `${dateFrom} – ${dateTo}`} to ${activeReportPrinter.ip}:${activeReportPrinter.port || 9100}`
                  : printZoneId
                    ? 'Prints this zone on its own long-report printer'
                    : 'Set the printer IP in Admin Config'
              }
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-xs font-semibold transition-all disabled:opacity-50"
            >
              <ClipboardList size={14} />
              {printingItems ? 'Printing…' : 'Summary item sold'}
            </button>
            </>
            ) : null}
            <button
              onClick={handleExcel}
              disabled={loading || loadingDetails}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25 text-xs font-semibold transition-all disabled:opacity-50"
            >
              <FileSpreadsheet size={14} />
              Export Excel / CSV
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="glass-card rounded-xl border border-border p-4 print:hidden">
          <div className="flex flex-wrap items-end gap-3">
            <DateRangePicker value={dateRange} onChange={setDateRange} />
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground font-medium">Zone</label>
              <select
                value={printZoneId}
                onChange={e => {
                  setPrintZoneId(e.target.value);
                  setLastItemSummary(null);
                }}
                className="field-input w-auto min-w-[9rem]"
              >
                <option value="">All zones</option>
                {zones.map(z => <option key={z.id} value={z.id}>{z.label}</option>)}
              </select>
            </div>
            {/* Cashier Filter */}
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground font-medium">Cashier</label>
              <select
                value={cashierFilter}
                onChange={e => setCashierFilter(e.target.value)}
                className="field-input w-auto min-w-[9rem]"
              >
                {cashiers.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
        </div>

        {fetchError && (
          <div className="flex items-center gap-3 p-4 rounded-xl bg-rose-500/10 border border-rose-500/25">
            <AlertCircle size={18} className="text-rose-400 shrink-0" />
            <p className="text-sm text-rose-400">Could not load report data. Please try again or contact support.</p>
          </div>
        )}

        {lastItemSummary && (lastItemSummary.items?.length || lastItemSummary.sets?.length || lastItemSummary.freeItems?.length) ? (
          <ItemSummaryPrintPreview result={lastItemSummary} fallbackFrom={dateFrom} fallbackTo={dateTo} />
        ) : null}

        <SkyBarShopReport
          dateFrom={dateFrom}
          dateTo={dateTo}
          generatedAt={reportGeneratedAt}
          orderDetails={filteredOrderDetails}
          paymentBreakdown={paymentBreakdown}
          menuLookup={menuLookup}
          summaryMix={summaryMix}
          rates={venueRates}
          loading={loading || loadingDetails}
          onViewOrder={(paymentId) => {
            const row = orderRows.find((o) => o.paymentId === paymentId);
            if (row) setDetailRow(row);
          }}
          onReopenOrder={canReopen ? (row) => { void handleQuickReopen(row); } : undefined}
          onCorrectPayment={canUpdatePaid ? (row) => setUpdateRow(row) : undefined}
          canReprint={canReprint}
          reopeningOrderId={reopeningOrderId}
        />

        {/* Staff performance (screen only) */}
        <div className="glass-card rounded-xl border border-border overflow-hidden print:hidden">
          <div className="px-5 py-3 border-b border-border flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Receipt size={14} className="text-primary" />
              Staff Performance — {filteredStaff.length} {filteredStaff.length === 1 ? 'staff' : 'staff'}
            </h2>
            <span className="text-xs text-muted-foreground">{formatDate(dateFrom)} – {formatDate(dateTo)} · 5:00 AM–5:00 AM</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/20">
                  <th className="text-left py-2.5 px-4 text-muted-foreground font-medium">
                    <button onClick={() => handleSort('name')} className="flex items-center gap-1 hover:text-foreground transition-colors">
                      Staff <ArrowUpDown size={10} />
                    </button>
                  </th>
                  <th className="text-left py-2.5 px-3 text-muted-foreground font-medium">Role</th>
                  <th className="text-right py-2.5 px-3 text-muted-foreground font-medium">
                    <button onClick={() => handleSort('revenue')} className="flex items-center gap-1 ml-auto hover:text-foreground transition-colors">
                      Revenue <ArrowUpDown size={10} />
                    </button>
                  </th>
                  <th className="text-right py-2.5 px-3 text-muted-foreground font-medium">
                    <button onClick={() => handleSort('orders')} className="flex items-center gap-1 ml-auto hover:text-foreground transition-colors">
                      Orders <ArrowUpDown size={10} />
                    </button>
                  </th>
                  <th className="text-right py-2.5 px-4 text-muted-foreground font-medium">
                    <button onClick={() => handleSort('covers')} className="flex items-center gap-1 ml-auto hover:text-foreground transition-colors">
                      Covers <ArrowUpDown size={10} />
                    </button>
                  </th>
                  <th className="text-right py-2.5 px-4 text-muted-foreground font-medium">Avg Order</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-muted-foreground">Loading report data…</td>
                  </tr>
                ) : filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-muted-foreground">
                      No staff data for the selected date range.
                    </td>
                  </tr>
                ) : filteredStaff.map((r) => (
                  <tr key={r.name} className="border-b border-border/40 hover:bg-muted/20 transition-colors">
                    <td className="py-2.5 px-4 font-medium text-foreground">{r.name}</td>
                    <td className="py-2.5 px-3 text-muted-foreground">{r.role}</td>
                    <td className="text-right py-2.5 px-3 font-semibold text-primary">${r.revenue.toLocaleString()}</td>
                    <td className="text-right py-2.5 px-3 text-muted-foreground">{r.orders}</td>
                    <td className="text-right py-2.5 px-4 text-muted-foreground">{r.covers}</td>
                    <td className="text-right py-2.5 px-4 text-foreground">${r.avgOrderValue.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </main>

      {detailRow && (
        <OrderDetailModal
          paymentId={detailRow.paymentId}
          orderIdHint={detailRow.orderId}
          tableLabel={detailRow.tableLabel}
          listSnapshot={{
            amount: detailRow.amount,
            method: detailRow.method,
            time: detailRow.closedAt,
            staff: detailRow.staff,
            tableLabel: detailRow.tableLabel,
            cardName: detailRow.cardName,
            cardNumber: detailRow.cardNumber,
          }}
          onClose={() => setDetailRow(null)}
        />
      )}

      {updateRow?.orderId ? (
        <ReopenOrderDialog
          orderId={updateRow.orderId}
          orderLabel={updateRow.orderLabel}
          tableLabel={updateRow.tableLabel}
          paymentId={updateRow.paymentId}
          onClose={() => setUpdateRow(null)}
          onChanged={() => { void loadReport(); }}
          onReopened={(tableId) => {
            setUpdateRow(null);
            goToReopenedTable(tableId);
          }}
        />
      ) : null}

      {reopenRow?.orderId ? (
        <ReopenReasonDialog
          tableLabel={reopenRow.tableLabel}
          busy={Boolean(reopeningOrderId)}
          error={reopenError}
          onClose={() => {
            if (reopeningOrderId) return;
            setReopenRow(null);
            setReopenError('');
          }}
          onConfirm={(reason) => { void confirmQuickReopen(reason); }}
        />
      ) : null}

      <style jsx global>{`
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          .print\\:hidden { display: none !important; }
          body { background: white !important; color: black !important; }
          main { max-width: none !important; padding: 0 !important; }
          .skybar-shop-report {
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
          }
          .skybar-shop-report table { width: 100%; border-collapse: collapse; }
          .skybar-shop-report thead { display: table-header-group; }
          .skybar-shop-report tr { break-inside: avoid; page-break-inside: avoid; }
          .report-detail-table { min-width: 0 !important; }
          .report-detail-table th,
          .report-detail-table td {
            font-size: 7px !important;
            line-height: 1.15 !important;
            padding: 1px 3px !important;
            white-space: normal !important;
          }
        }
      `}</style>
    </div>
  );
}
