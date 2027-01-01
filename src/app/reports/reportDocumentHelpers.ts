import { depositTenderLabel } from '@/lib/bookingDeposit';
import { lineTotal } from '@/lib/receiptMoney';
import { billedLineTotal, isFreeLine, lineFreeQty, soldCategoryBucket } from '@/lib/orderFree';
import { formatSetContents, setItemsSignature } from '@/lib/menuSet';
import { normalizeCategoryType } from '@/lib/menuCategory';
import { visibleTableLabel } from '@/lib/tableName';
import { entDisplayLabel, isEntMethod } from '@/lib/entPayment';
import type {
  AnalyticsSummary,
  AnalyticsTransactionDetail,
  ApiMenuItem,
  MenuCategory,
  MenuCategoryType,
  OrderDetailsPayment,
  OrderItem,
} from '@/lib/api/types';

function reportPersonName(name?: string | null): string {
  const text = String(name ?? '').trim();
  return text || '—';
}

export function formatReportMoney(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0;
  return `$${n.toFixed(2)}`;
}

export function shortOrderLabel(detail: AnalyticsTransactionDetail): string {
  const raw = detail.orderId ?? detail.paymentId ?? '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 3) return `#${digits.slice(-4)}`;
  return raw ? `#${raw.slice(0, 8)}` : '—';
}

export function paymentMethodDisplay(method: string, entType?: string | null): string {
  const m = method.trim().toLowerCase();
  if (m.includes('room')) return 'room_charge';
  if (m.includes('cash')) return 'cash';
  if (m.includes('card')) return 'card';
  if (m.includes('qr')) return 'qr';
  if (isEntMethod(method) || entType) return entDisplayLabel(method, entType);
  return method || '—';
}

/** Payment column label — includes card brand + txn when method is card. */
export function paymentMethodDetailLabel(
  method: string,
  cardName?: string | null,
  cardNumber?: string | null,
  entType?: string | null,
): string {
  const base = paymentMethodDisplay(method, entType);
  const m = (method || '').trim().toLowerCase();
  if (!m.includes('card') && base !== 'card') return base;
  const parts = [base === 'card' ? 'card' : base];
  const brand = cardName?.trim();
  const txn = cardNumber?.trim();
  if (brand) parts.push(brand);
  if (txn) parts.push(`Txn ${txn}`);
  return parts.join(' · ');
}

export function fmtReportDateTime(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: '2-digit',
      day: '2-digit',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export interface FinancialTotals {
  subtotal: number;
  serviceCharge: number;
  vat: number;
  tips: number;
  /** Dollar discounts that were applied (a percent left at 0 is not included). */
  discount: number;
  /** Bill before discount (subtotal, service, and VAT). */
  billTotal: number;
  /** Amount collected after those discounts. */
  grandTotal: number;
}

/** Venue % rates used to rebuild SC / VAT on reports. Cambodia VAT is 10% so tax exceeds 10% service. */
export interface ReportRates {
  serviceChargePercent: number;
  vatPercent: number;
}

export const DEFAULT_REPORT_RATES: ReportRates = {
  serviceChargePercent: 5,
  vatPercent: 10,
};

function paymentTenderAmount(payment: { amount?: number | null; total?: number | null }): number {
  return roundReportMoney(Number(payment.amount ?? payment.total ?? 0));
}

function billedNet(detail: AnalyticsTransactionDetail): number {
  let best = 0;
  for (const payment of detail.payments ?? []) {
    const sub = Number(payment.subtotal ?? 0);
    if (Number.isFinite(sub) && sub > best) best = sub;
  }
  if (best > 0) return roundReportMoney(best);
  return roundReportMoney(Number(detail.subtotal ?? 0));
}

export { isEntMethod } from '@/lib/entPayment';

/** ENT is listed on the report and left out of every money total. */
function entTenderAmount(detail: AnalyticsTransactionDetail): number {
  const slices = collectedTenders(detail);
  if (slices.length > 0) {
    return roundReportMoney(
      slices
        .filter((slice) => !slice.deposit && isEntMethod(slice.method))
        .reduce((sum, slice) => sum + slice.amount, 0),
    );
  }
  return isEntMethod(detail.method) ? collectedTotal(detail) : 0;
}

/** 1 when the check has no ENT. 0 when it is only ENT. A split keeps the non-ENT share. */
export function reportRevenueShare(detail: AnalyticsTransactionDetail): number {
  const collected = collectedTotal(detail);
  const ent = entTenderAmount(detail);
  if (ent <= 0) return 1;
  if (collected <= 0) return 0;
  return Math.max(0, collected - ent) / collected;
}

export interface CollectedTenderSlice {
  method: string;
  amount: number;
  deposit: boolean;
  cardName?: string | null;
  entType?: string | null;
}

function remainingCollected(payment: OrderDetailsPayment, deposit: number): number {
  const total = roundReportMoney(Number(payment.amount ?? 0));
  if (deposit <= 0) return Math.max(0, total);
  if (payment.tenderGroupId) return Math.max(0, total);
  const due = payment.amountDue;
  if (due != null && Number.isFinite(Number(due))) {
    const amountDue = roundReportMoney(Number(due));
    if (Math.abs(total - (amountDue + deposit)) <= 0.02) {
      return Math.max(0, amountDue);
    }
  }
  return roundReportMoney(Math.max(0, total - deposit));
}

/** Deposit (QR $20) + remaining tenders (Cash $88). Never counts the bill twice. */
export function collectedTenders(detail: AnalyticsTransactionDetail): CollectedTenderSlice[] {
  const fallback: OrderDetailsPayment = {
    paymentId: detail.paymentId,
    method: detail.method,
    amount: Number(detail.total ?? detail.amount ?? 0),
    time: detail.time ?? '',
    cardName: detail.cardName,
    entType: detail.entType,
    deposit: detail.deposit,
    depositMethod: detail.depositMethod,
    amountDue: detail.amountDue,
  };
  const payments = detail.payments?.length ? detail.payments : [fallback];
  const checkDeposit = roundReportMoney(Number(detail.deposit ?? 0));
  const slices: CollectedTenderSlice[] = [];
  let depositAdded = false;
  for (const payment of payments) {
    const ownDeposit = roundReportMoney(Number(payment.deposit ?? 0));
    const deposit = ownDeposit > 0 ? ownDeposit : (!depositAdded ? checkDeposit : 0);
    if (!depositAdded && deposit > 0) {
      slices.push({
        method: String(payment.depositMethod || detail.depositMethod || 'deposit'),
        amount: deposit,
        deposit: true,
      });
      depositAdded = true;
    }
    const remaining = remainingCollected(payment, ownDeposit > 0 || depositAdded ? deposit : 0);
    if (remaining > 0) {
      slices.push({
        method: String(payment.method || ''),
        amount: remaining,
        deposit: false,
        cardName: payment.cardName,
        entType: payment.entType,
      });
    }
  }
  return slices;
}

export function isDepositDetailLabel(name?: string | null): boolean {
  return /^\s*deposit\b/i.test(String(name ?? ''));
}

export function depositDetailLabel(method?: string | null): string {
  return depositTenderLabel(method);
}

/** Cash actually taken: deposit method + remaining tenders. */
export function collectedTotal(detail: AnalyticsTransactionDetail): number {
  const slices = collectedTenders(detail);
  if (slices.length > 0) {
    return roundReportMoney(slices.reduce((sum, slice) => sum + slice.amount, 0));
  }
  return roundReportMoney(Number(detail.total ?? detail.amount ?? 0));
}

export function settleCheckFinancials(
  detail: AnalyticsTransactionDetail,
  rates: ReportRates = DEFAULT_REPORT_RATES,
): {
  subtotal: number;
  serviceCharge: number;
  vat: number;
  discount: number;
  billTotal: number;
  grandTotal: number;
  collected: number;
} {
  const subtotal = billedNet(detail);
  const discount = discountAmount(detail);
  const collected = collectedTotal(detail);
  const scPct = Number(rates.serviceChargePercent);
  const vatPct = Number(rates.vatPercent);
  const serviceCharge = roundReportMoney(subtotal * (Number.isFinite(scPct) ? scPct : 5) / 100);
  const vat = roundReportMoney((subtotal + serviceCharge) * (Number.isFinite(vatPct) ? vatPct : 10) / 100);
  const billTotal = roundReportMoney(subtotal + serviceCharge + vat);
  const grandTotal = roundReportMoney(Math.max(0, billTotal - discount));
  return { subtotal, serviceCharge, vat, discount, billTotal, grandTotal, collected };
}

export interface CategoryTypeSalesTotals {
  food: number;
  drink: number;
  set: number;
  foodQty: number;
  drinkQty: number;
  setQty: number;
  freeQty: number;
}

export interface SoldItemRow {
  name: string;
  category: 'Food' | 'Drink' | 'SET';
  qty: number;
  freeQty: number;
  revenue: number;
  unitPrice?: number;
  isSet?: boolean;
  /** Per-SET composition (not multiplied by sold qty). */
  setContents?: string[];
}

/** Prefer GET /analytics/summary foodSales / drinkSales / freeQty over mixed line totals. */
export function applySummaryCategorySales(
  derived: CategoryTypeSalesTotals,
  summary?: Pick<AnalyticsSummary, 'foodSales' | 'drinkSales' | 'foodQty' | 'drinkQty' | 'freeQty'> | null,
): CategoryTypeSalesTotals {
  if (!summary) return derived;
  const derivedHasLines = derived.foodQty + derived.drinkQty + derived.setQty > 0;
  if (derivedHasLines) return derived;
  return {
    food: summary.foodSales ?? derived.food,
    drink: summary.drinkSales ?? derived.drink,
    set: derived.set,
    foodQty: Number(summary.foodQty) || derived.foodQty,
    drinkQty: Number(summary.drinkQty) || derived.drinkQty,
    setQty: derived.setQty,
    freeQty: Math.max(Number(summary.freeQty) || 0, derived.freeQty),
  };
}

export interface MenuCategoryLookup {
  categoryTypeById: Record<string, MenuCategoryType>;
  menuItemCategoryId: Record<string, string>;
  /** menu catalog id → food | drink */
  menuItemIdToType: Record<string, MenuCategoryType>;
  /** normalized item name → food | drink */
  menuNameToType: Record<string, MenuCategoryType>;
  menuItemIsSet: Record<string, true>;
  menuNameIsSet: Record<string, true>;
}

export function normalizeReportItemName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/u, '').trim().toLowerCase();
}

export function buildMenuCategoryLookup(
  categories: MenuCategory[],
  menuItems: ApiMenuItem[],
): MenuCategoryLookup {
  const categoryTypeById = Object.fromEntries(categories.map((c) => [c.id, c.categoryType]));
  const categoryTypeByLabel = Object.fromEntries(
    categories.map((c) => [c.label.trim().toLowerCase(), c.categoryType]),
  );
  const menuItemCategoryId: Record<string, string> = {};
  const menuItemIdToType: Record<string, MenuCategoryType> = {};
  const menuNameToType: Record<string, MenuCategoryType> = {};
  const menuItemIsSet: Record<string, true> = {};
  const menuNameIsSet: Record<string, true> = {};

  for (const m of menuItems) {
    menuItemCategoryId[m.id] = m.categoryId;
    const catKey = m.categoryId || m.category || '';
    let type =
      categoryTypeById[catKey]
      ?? categoryTypeByLabel[String(m.category ?? '').trim().toLowerCase()];
    if (type) {
      menuItemIdToType[m.id] = type;
      menuNameToType[normalizeReportItemName(m.name)] = type;
    }
    if (m.isSet || (m.setGroups?.length ?? 0) > 0) {
      menuItemIsSet[m.id] = true;
      const key = normalizeReportItemName(m.name);
      if (key) menuNameIsSet[key] = true;
    }
  }

  return {
    categoryTypeById,
    menuItemCategoryId,
    menuItemIdToType,
    menuNameToType,
    menuItemIsSet,
    menuNameIsSet,
  };
}

export interface ReportLineItemLike {
  id?: string;
  name: string;
  qty: number;
  unitPrice: number;
  status?: string;
  menuItemId?: string;
  categoryId?: string;
  categoryType?: MenuCategoryType;
  free?: boolean;
  freeQty?: number;
  discountPercent?: number;
  setItems?: OrderItem['setItems'];
  isSet?: boolean;
}

export function isReportSetLine(
  item: ReportLineItemLike,
  lookup?: MenuCategoryLookup,
): boolean {
  if (item.setItems?.length) return true;
  if (item.isSet === true) return true;
  const raw = item as unknown as Record<string, unknown>;
  if (raw.isSet === true || raw.is_set === true) return true;
  const menuItemId = String(item.menuItemId ?? raw.menuItemId ?? raw.menu_item_id ?? '').trim();
  if (menuItemId && lookup?.menuItemIsSet[menuItemId]) return true;
  return Boolean(lookup?.menuNameIsSet[normalizeReportItemName(item.name)]);
}

function resolveLineCategoryType(
  item: ReportLineItemLike,
  lookup: MenuCategoryLookup,
): MenuCategoryType | undefined {
  const raw = item as unknown as Record<string, unknown>;
  const fromApi = normalizeCategoryType(item.categoryType ?? raw.categoryType ?? raw.category_type);
  if (fromApi) return fromApi;

  const menuItemId = String(item.menuItemId ?? raw.menuItemId ?? raw.menu_item_id ?? '').trim();
  if (menuItemId && lookup.menuItemIdToType[menuItemId]) {
    return lookup.menuItemIdToType[menuItemId];
  }

  let categoryId = String(item.categoryId ?? raw.categoryId ?? raw.category_id ?? '').trim();
  if (!categoryId && menuItemId) {
    categoryId = lookup.menuItemCategoryId[menuItemId] ?? '';
  }
  if (categoryId && lookup.categoryTypeById[categoryId]) {
    return lookup.categoryTypeById[categoryId];
  }

  return lookup.menuNameToType[normalizeReportItemName(item.name)];
}

type SetCountLine = {
  name: string;
  qty: number;
  freeQty: number;
  billed: number;
  menuItemId?: string;
  categoryId?: string;
  categoryType?: MenuCategoryType;
};

/** Count inner SET items (food vs drink). The SET itself is not counted. */
function explodeSetCountLines(
  item: ReportLineItemLike,
  lookup: MenuCategoryLookup | undefined,
): SetCountLine[] {
  const inners = item.setItems?.filter((row) => String(row.menuItemId || row.name || '').trim()) ?? [];
  const parentQty = Math.max(0, Number(item.qty) || 0);
  if (parentQty <= 0) return [];

  if (isReportSetLine(item, lookup)) {
    if (!inners.length) return [];
    const parentFree = lineFreeQty(item);
    return inners.map((row) => {
      const perSet = Math.max(1, Number(row.qty) || 1);
      const qty = perSet * parentQty;
      const name = String(row.name ?? '').replace(/\s*[·•]\s*FREE\s*$/i, '').trim()
        || String(row.menuItemId ?? '').trim()
        || 'Item';
      const line: SetCountLine = {
        name: row.size?.trim() ? `${name} (${row.size.trim()})` : name,
        qty,
        freeQty: perSet * parentFree,
        billed: 0,
        menuItemId: row.menuItemId,
        categoryId: row.categoryId,
        categoryType: row.categoryType,
      };
      if (lookup && !line.categoryType) {
        line.categoryType = resolveLineCategoryType({
          name: line.name,
          qty: line.qty,
          unitPrice: 0,
          menuItemId: line.menuItemId,
          categoryId: line.categoryId,
          categoryType: line.categoryType,
        }, lookup);
      }
      return line;
    });
  }

  if (!inners.length) {
    const name = String(item.name ?? '').replace(/\s*[·•]\s*FREE\s*$/i, '').trim() || 'Item';
    const line: SetCountLine = {
      name,
      qty: parentQty,
      freeQty: lineFreeQty(item),
      billed: billedLineTotal(item),
      menuItemId: item.menuItemId,
      categoryId: item.categoryId,
      categoryType: item.categoryType,
    };
    if (lookup && !line.categoryType) {
      line.categoryType = resolveLineCategoryType(item, lookup);
    }
    return [line];
  }

  return [];
}

const EMPTY_CATEGORY_SALES: CategoryTypeSalesTotals = {
  food: 0,
  drink: 0,
  set: 0,
  foodQty: 0,
  drinkQty: 0,
  setQty: 0,
  freeQty: 0,
};

/** Sum line-item sales (excludes voided and FREE money) by food vs drink. */
export function aggregateSalesFromLineItems(
  items: ReportLineItemLike[],
  lookup: MenuCategoryLookup | undefined,
): CategoryTypeSalesTotals {
  const totals = { ...EMPTY_CATEGORY_SALES };

  for (const item of items) {
    if (item.status === 'Voided') continue;
    const isSet = isReportSetLine(item, lookup);
    if (isSet) {
      const qty = Math.max(0, Number(item.qty) || 0);
      totals.setQty += qty;
      totals.set += billedLineTotal(item);
      totals.freeQty += lineFreeQty(item);
    }
    for (const line of explodeSetCountLines(item, lookup)) {
      const qty = Number(line.qty) || 0;
      const categoryType = line.categoryType
        ?? (lookup ? resolveLineCategoryType({
          name: line.name,
          qty: line.qty,
          unitPrice: 0,
          menuItemId: line.menuItemId,
          categoryId: line.categoryId,
        }, lookup) : undefined);
      if (!isSet) totals.freeQty += line.freeQty;
      if (categoryType === 'food') {
        totals.foodQty += qty;
        if (!isSet) totals.food += line.billed;
      } else if (categoryType === 'drink') {
        totals.drinkQty += qty;
        if (!isSet) totals.drink += line.billed;
      }
    }
  }

  return totals;
}

function paymentLevelCategorySales(detail: AnalyticsTransactionDetail): CategoryTypeSalesTotals {
  const raw = detail as unknown as Record<string, unknown>;
  const food = Number(raw.foodSubtotal ?? raw.food_subtotal ?? raw.foodSales ?? raw.food_sales ?? 0);
  const drink = Number(raw.drinkSubtotal ?? raw.drink_subtotal ?? raw.drinkSales ?? raw.drink_sales ?? 0);
  const foodQty = Number(raw.foodQty ?? raw.food_qty ?? 0);
  const drinkQty = Number(raw.drinkQty ?? raw.drink_qty ?? 0);
  const freeQty = Number(raw.freeQty ?? raw.free_qty ?? 0);
  return {
    food: Number.isFinite(food) ? food : 0,
    drink: Number.isFinite(drink) ? drink : 0,
    set: 0,
    foodQty: Number.isFinite(foodQty) ? foodQty : 0,
    drinkQty: Number.isFinite(drinkQty) ? drinkQty : 0,
    setQty: 0,
    freeQty: Number.isFinite(freeQty) ? freeQty : 0,
  };
}

/** Sum line-item sales (excludes voided) by menu category type food vs drink. */
export function aggregateSalesByCategoryType(
  details: AnalyticsTransactionDetail[],
  lookup: MenuCategoryLookup | undefined,
): CategoryTypeSalesTotals {
  const totals = { ...EMPTY_CATEGORY_SALES };

  for (const d of uniqueChecks(details)) {
    const share = reportRevenueShare(d);
    const fromLines = aggregateSalesFromLineItems(orderItems(d), lookup);
    // Qty is pieces sold — never scale by ENT/tender share (that was turning 12 into 1).
    totals.foodQty += fromLines.foodQty;
    totals.drinkQty += fromLines.drinkQty;
    totals.setQty += fromLines.setQty;
    totals.freeQty += fromLines.freeQty;
    if (share <= 0) continue;
    const fromPayment = paymentLevelCategorySales(d);
    if (fromLines.food > 0 || fromLines.drink > 0 || fromLines.set > 0) {
      totals.food += fromLines.food * share;
      totals.drink += fromLines.drink * share;
      totals.set += fromLines.set * share;
    } else if (fromPayment.food > 0 || fromPayment.drink > 0) {
      totals.food += fromPayment.food * share;
      totals.drink += fromPayment.drink * share;
    }
  }

  return totals;
}

/** Sold-item list for reports / Excel. FREE stays in the list with $0 revenue. */
export function aggregateSoldItems(
  details: AnalyticsTransactionDetail[],
  lookup: MenuCategoryLookup | undefined,
): SoldItemRow[] {
  const map = new Map<string, SoldItemRow>();
  for (const d of uniqueChecks(details)) {
    const share = reportRevenueShare(d);
    for (const item of orderItems(d)) {
      if (item.status === 'Voided') continue;
      const isSet = isReportSetLine(item, lookup);
      if (isSet) {
        const qty = Math.max(0, Number(item.qty) || 0);
        if (qty > 0) {
          const setName = String(item.name ?? '').replace(/\s*[·•]\s*FREE\s*$/i, '').trim() || 'SET';
          const unitPrice = Number(item.unitPrice) || 0;
          const revenue = share > 0 ? billedLineTotal(item) * share : 0;
          const key = `SET|${setName.toLowerCase()}|${unitPrice.toFixed(2)}`;
          const prev = map.get(key);
          if (prev) {
            prev.qty += qty;
            prev.freeQty += lineFreeQty(item);
            prev.revenue += revenue;
          } else {
            map.set(key, {
              name: setName,
              category: 'SET',
              qty,
              freeQty: lineFreeQty(item),
              revenue,
              unitPrice,
              isSet: true,
              setContents: formatSetContents(item.setItems, 1),
            });
          }
        }
      }
      for (const line of explodeSetCountLines(item, lookup)) {
        const bucket = soldCategoryBucket(line.categoryType)
          ?? (lookup
            ? soldCategoryBucket(resolveLineCategoryType({
              name: line.name,
              qty: line.qty,
              unitPrice: 0,
              menuItemId: line.menuItemId,
              categoryId: line.categoryId,
            }, lookup))
            : null)
          ?? 'Food';
        const qty = Math.max(0, Number(line.qty) || 0);
        if (qty <= 0) continue;
        const revenue = share > 0 ? line.billed * share : 0;
        const itemName = String(line.name ?? '').replace(/\s*[·•]\s*FREE\s*$/i, '').trim() || 'Item';
        const key = `${bucket}|${itemName.toLowerCase()}`;
        const prev = map.get(key);
        if (prev) {
          prev.qty += qty;
          prev.freeQty += line.freeQty;
          prev.revenue += revenue;
        } else {
          map.set(key, {
            name: itemName,
            category: bucket,
            qty,
            freeQty: line.freeQty,
            revenue,
          });
        }
      }
    }
  }
  return [...map.values()]
    .map((row) => ({
      ...row,
      qty: Math.round(row.qty * 100) / 100,
      freeQty: Math.round(row.freeQty * 100) / 100,
      revenue: Math.round(row.revenue * 100) / 100,
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || b.qty - a.qty || a.name.localeCompare(b.name));
}

export function aggregateFinancials(
  details: AnalyticsTransactionDetail[],
  rates: ReportRates = DEFAULT_REPORT_RATES,
): FinancialTotals {
  let subtotal = 0;
  let serviceCharge = 0;
  let vat = 0;
  let tips = 0;
  let discount = 0;
  let billTotal = 0;
  let grandTotal = 0;
  for (const d of uniqueChecks(details)) {
    const share = reportRevenueShare(d);
    if (share <= 0) continue;
    const settled = settleCheckFinancials(d, rates);
    const raw = d as unknown as Record<string, unknown>;
    subtotal += settled.subtotal * share;
    serviceCharge += settled.serviceCharge * share;
    vat += settled.vat * share;
    tips += Number(d.tip ?? raw.tips ?? raw.tip ?? 0) * share;
    discount += settled.discount * share;
    billTotal += settled.billTotal * share;
    const taken = settled.collected > 0 ? settled.collected : settled.grandTotal;
    grandTotal += taken * share;
  }
  return {
    subtotal: roundReportMoney(subtotal),
    serviceCharge: roundReportMoney(serviceCharge),
    vat: roundReportMoney(vat),
    tips: roundReportMoney(tips),
    discount: roundReportMoney(discount),
    billTotal: roundReportMoney(billTotal),
    grandTotal: roundReportMoney(grandTotal),
  };
}

export interface PaymentBreakdownRow {
  method: string;
  orders: number;
  total: number;
  totalAfterDiscount: number;
}

function addBreakdownAmount(
  map: Map<string, { orders: number; total: number; totalAfterDiscount: number }>,
  key: string,
  amount: number,
) {
  if (!key || key === '—') return;
  const prev = map.get(key) ?? { orders: 0, total: 0, totalAfterDiscount: 0 };
  prev.orders += 1;
  prev.total += amount;
  prev.totalAfterDiscount += amount;
  map.set(key, prev);
}

function rowsFromBreakdownMap(
  map: Map<string, { orders: number; total: number; totalAfterDiscount: number }>,
): PaymentBreakdownRow[] {
  return Array.from(map.entries())
    .map(([method, v]) => ({
      method,
      orders: v.orders,
      total: roundReportMoney(v.total),
      totalAfterDiscount: roundReportMoney(v.totalAfterDiscount),
    }))
    .sort((a, b) => b.totalAfterDiscount - a.totalAfterDiscount);
}

export function paymentMethodBreakdown(details: AnalyticsTransactionDetail[]): PaymentBreakdownRow[] {
  const methods = new Map<string, { orders: number; total: number; totalAfterDiscount: number }>();
  for (const detail of uniqueChecks(details)) {
    for (const slice of collectedTenders(detail)) {
      const amount = roundReportMoney(slice.amount);
      const key = tenderDisplayName(slice.method, slice.cardName, slice.entType);
      addBreakdownAmount(methods, key, amount);
    }
  }
  return withEntTotalRow(rowsFromBreakdownMap(methods));
}

function isGenericEntLabel(name?: string | null): boolean {
  const n = (name ?? '').trim().toLowerCase();
  return n === 'ent' || n === 'entertainment' || n === 'total ent';
}

/** Keep the original ENT total row, then the ENT types. Totals still skip every ENT line. */
function withEntTotalRow(rows: PaymentBreakdownRow[]): PaymentBreakdownRow[] {
  const entRows = rows.filter((row) => isEntMethod(row.method));
  if (entRows.length === 0) return rows;
  const others = rows.filter((row) => !isEntMethod(row.method));
  const typed = entRows.filter((row) => !isGenericEntLabel(row.method));
  const generic = entRows.find((row) => isGenericEntLabel(row.method));
  const summed: PaymentBreakdownRow = {
    method: 'Total ENT',
    orders: typed.reduce((sum, row) => sum + row.orders, 0),
    total: roundReportMoney(typed.reduce((sum, row) => sum + row.total, 0)),
    totalAfterDiscount: roundReportMoney(typed.reduce((sum, row) => sum + row.totalAfterDiscount, 0)),
  };
  const entTotal: PaymentBreakdownRow = generic
    ? { ...generic, method: 'Total ENT' }
    : summed;
  return [...others, entTotal, ...typed.filter((row) => row !== generic)];
}

/** Prefer GET /api/analytics/payment-breakdown as-is. Do not regroup payment.total. */
export function paymentRowsFromApi(
  rows: { name: string; value: number; method?: string | null; cardName?: string | null; entType?: string | null }[],
  details: AnalyticsTransactionDetail[],
): PaymentBreakdownRow[] {
  const brands = rows.some((row) => (row.method ?? '').toLowerCase() === 'card' && row.cardName);
  const fromChecks = paymentMethodBreakdown(details);
  const counts = new Map(fromChecks.map((row) => [row.method, row.orders]));
  return withEntTotalRow(
    rows
      .filter((row) => {
        const genericCard = (row.method ?? '').toLowerCase() === 'card'
          && !row.cardName
          && /^card$/i.test(row.name);
        return !(brands && genericCard);
      })
      .map((row) => ({
        method: row.name,
        orders: counts.get(row.name) ?? counts.get(row.method ?? '') ?? 0,
        total: roundReportMoney(Number(row.value) || 0),
        totalAfterDiscount: roundReportMoney(Number(row.value) || 0),
      })),
  );
}

export interface ReportDiscountPart {
  type: string;
  amount: number;
}

export function discountParts(detail: {
  discount?: number | null;
  discountTotal?: number | null;
  discountFood?: number | null;
  discountDrink?: number | null;
  discountItems?: number | null;
  discountTotalPercent?: number | null;
  discountFoodPercent?: number | null;
  discountDrinkPercent?: number | null;
  discountTotalPercentAmount?: number | null;
  discountFoodPercentAmount?: number | null;
  discountDrinkPercentAmount?: number | null;
}): ReportDiscountPart[] {
  const parts: ReportDiscountPart[] = [];
  const push = (type: string, amount?: number | null) => {
    const n = Number(amount ?? 0);
    if (n > 0) parts.push({ type, amount: n });
  };
  push('Total', detail.discountTotal);
  if (Number(detail.discountTotalPercent ?? 0) > 0) {
    push(`Total ${Number(detail.discountTotalPercent)}%`, detail.discountTotalPercentAmount);
  }
  push('Food', detail.discountFood);
  if (Number(detail.discountFoodPercent ?? 0) > 0) {
    push(`Food ${Number(detail.discountFoodPercent)}%`, detail.discountFoodPercentAmount);
  }
  push('Drink', detail.discountDrink);
  if (Number(detail.discountDrinkPercent ?? 0) > 0) {
    push(`Drink ${Number(detail.discountDrinkPercent)}%`, detail.discountDrinkPercentAmount);
  }
  push('Disc. Items', detail.discountItems);
  if (parts.length === 0 && Number(detail.discount ?? 0) > 0) {
    parts.push({ type: 'Discount', amount: Number(detail.discount) });
  }
  return parts;
}

function roundReportMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Dollar amount taken off the check. A percent left at 0 is not counted. */
export function discountAmount(detail: Parameters<typeof discountParts>[0]): number {
  return roundReportMoney(discountParts(detail).reduce((sum, part) => sum + part.amount, 0));
}

/** Discount kinds across the report, including Disc. Items. Empty kinds are omitted. */
export function discountBreakdown(details: AnalyticsTransactionDetail[]): ReportDiscountPart[] {
  const totals = new Map<string, number>();
  for (const detail of uniqueChecks(details)) {
    const share = reportRevenueShare(detail);
    if (share <= 0) continue;
    for (const part of discountParts(detail)) {
      totals.set(part.type, roundReportMoney((totals.get(part.type) ?? 0) + part.amount * share));
    }
  }
  return Array.from(totals.entries()).map(([type, amount]) => ({ type, amount }));
}

/**
 * Amount collected after the discount — every tender on the check, including mixed cash+card.
 */
export function chargedTotal(
  detail: AnalyticsTransactionDetail,
  rates: ReportRates = DEFAULT_REPORT_RATES,
): number {
  const settled = settleCheckFinancials(detail, rates);
  if (settled.collected > 0) return settled.collected;
  return settled.grandTotal;
}

/** Bill before the discount (net + venue service + VAT on net+service). */
export function grossBillTotal(
  detail: AnalyticsTransactionDetail,
  rates: ReportRates = DEFAULT_REPORT_RATES,
): number {
  return settleCheckFinancials(detail, rates).billTotal;
}

export interface ReportGridRow {
  key: string;
  orderLabel: string;
  tableId: string;
  tableLabel: string;
  zoneLabel: string;
  orderTypeName: string;
  guests: number;
  itemName: string;
  qty: number;
  freeQty?: number;
  unitPrice: number;
  itemTotal: number;
  free?: boolean;
  subtotal: number;
  serviceCharge: number;
  vat: number;
  /** Bill before discount. */
  orderTotal: number;
  /** Amount collected after the discount. */
  totalAfterDiscount: number;
  tip: number;
  discountParts: ReportDiscountPart[];
  payment: string;
  deposit?: number;
  amountDue?: number;
  cardName: string;
  cardNumber: string;
  status: string;
  isSet?: boolean;
  /** SET inner items, qty already × line qty. */
  setContents?: string[];
  /** Person who opened the table. Blank when that person was not saved. */
  openedBy: string;
  openedAt: string;
  /** Person who took payment and closed the check. */
  closedBy: string;
  closedAt: string;
  paymentId: string;
  /** Sequential order id used by reopen and payment correction. */
  orderId: string;
  /** Share of this check that counts in totals. ENT-only checks are 0. */
  revenueShare: number;
  isOrderSummaryOnly?: boolean;
}

function orderItems(detail: AnalyticsTransactionDetail): OrderItem[] {
  if (detail.items?.length) return detail.items;
  return [];
}

/** Same menu line (id or name+size+price) → one report row with summed qty. */
function mergeLineItemsForReport(items: OrderItem[]): {
  key: string;
  itemName: string;
  qty: number;
  freeQty: number;
  unitPrice: number;
  itemTotal: number;
  free: boolean;
  isSet: boolean;
  setContents: string[];
}[] {
  const map = new Map<
    string,
    {
      key: string;
      itemName: string;
      qty: number;
      freeQty: number;
      unitPrice: number;
      itemTotal: number;
      free: boolean;
      setItems: OrderItem['setItems'];
    }
  >();

  for (const item of items) {
    if (item.status === 'Voided') continue;
    const raw = item as unknown as Record<string, unknown>;
    const menuItemId = String(item.menuItemId ?? raw.menuItemId ?? raw.menu_item_id ?? '').trim();
    const name = String(item.name ?? '').replace(/\s*[·•]\s*FREE\s*$/i, '').trim();
    const size = String(item.size ?? '').trim();
    const unitPrice = Number(item.unitPrice ?? 0);
    const displayName = size ? `${name} (${size})` : name;
    const setSig = setItemsSignature(item.setItems);
    const mergeKey = menuItemId
      ? `mid:${menuItemId}|${size.toLowerCase()}|${unitPrice.toFixed(2)}|${setSig}`
      : `lbl:${displayName.toLowerCase()}|${unitPrice.toFixed(2)}|${setSig}`;
    const qty = item.qty ?? 1;
    const freeQty = lineFreeQty(item);
    const addTotal = billedLineTotal(item);
    const prev = map.get(mergeKey);
    if (prev) {
      prev.qty += qty;
      prev.freeQty += freeQty;
      prev.itemTotal += addTotal;
    } else {
      map.set(mergeKey, {
        key: mergeKey,
        itemName: displayName,
        qty,
        freeQty,
        unitPrice,
        itemTotal: addTotal,
        free: false,
        setItems: item.setItems?.length ? item.setItems : null,
      });
    }
  }

  return Array.from(map.values()).map((row) => ({
    key: row.key,
    itemName: row.itemName,
    qty: row.qty,
    freeQty: row.freeQty,
    unitPrice: row.unitPrice,
    itemTotal: row.itemTotal,
    free: row.freeQty > 0 && row.freeQty >= row.qty,
    isSet: Boolean(row.setItems?.length),
    setContents: formatSetContents(row.setItems, row.qty),
  }));
}

function reportItemExportCell(name: string, isSet?: boolean, setContents?: string[]): string {
  const title = isSet ? `SET · ${name}` : name;
  if (!setContents?.length) return title;
  return [title, ...setContents.map((line) => `  ${line}`)].join('\n');
}

function compareOrderId(a: string, b: string): number {
  const left = a.trim();
  const right = b.trim();
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
}

/** One check per order. Cash + card on the same order must not become two order ids. */
export function checkKey(detail: {
  orderId?: string | null;
  paymentId?: string | null;
  tenderGroupId?: string | null;
  payments?: { tenderGroupId?: string | null }[] | null;
}): string {
  const orderId = (detail.orderId ?? '').trim();
  if (orderId) return `order:${orderId}`;
  const tender = (
    detail.tenderGroupId
    ?? detail.payments?.find((p) => p.tenderGroupId)?.tenderGroupId
    ?? ''
  ).trim();
  if (tender) return `tender:${tender}`;
  return `pay:${detail.paymentId ?? ''}`;
}

function soldQtyScore(detail: AnalyticsTransactionDetail): number {
  const qty = (detail.items ?? [])
    .filter((item) => item.status !== 'Voided')
    .reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
  return qty * 10 + (detail.items?.length ?? 0) + (Number(detail.subtotal ?? 0) > 0 ? 1 : 0);
}

function mergePaymentLists(
  primary: AnalyticsTransactionDetail['payments'],
  extra: AnalyticsTransactionDetail['payments'],
): AnalyticsTransactionDetail['payments'] {
  const merged = [...(primary ?? [])];
  const seen = new Set(merged.map((p) => p.paymentId).filter(Boolean));
  for (const payment of extra ?? []) {
    if (payment.paymentId && seen.has(payment.paymentId)) continue;
    if (payment.paymentId) seen.add(payment.paymentId);
    merged.push(payment);
  }
  return merged.length > 0 ? merged : undefined;
}

export function uniqueChecks(details: AnalyticsTransactionDetail[]): AnalyticsTransactionDetail[] {
  const map = new Map<string, AnalyticsTransactionDetail>();
  for (const detail of details) {
    const key = checkKey(detail);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, detail);
      continue;
    }
    const prevScore = soldQtyScore(prev);
    const nextScore = soldQtyScore(detail);
    const keep = nextScore > prevScore ? detail : prev;
    const other = keep === detail ? prev : detail;
    map.set(key, {
      ...keep,
      items: keep.items?.length ? keep.items : other.items,
      payments: mergePaymentLists(keep.payments, other.payments),
    });
  }
  return Array.from(map.values());
}

function methodBaseName(method?: string | null, cardName?: string | null, entType?: string | null): string {
  const raw = (method ?? '').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('visa')) return 'Visa';
  if (lower.includes('amex') || lower.includes('american')) return 'Amex';
  if (lower.includes('master')) return 'Master';
  if (lower.includes('union')) return 'Union';
  if (lower.includes('card')) return cardName?.trim() || 'Card';
  if (lower.includes('cash')) return 'Cash';
  if (lower.includes('qr')) return 'QR';
  if (lower.includes('room')) return 'Room';
  if (isEntMethod(raw) || entType) return entDisplayLabel(raw, entType);
  const cleaned = raw.replace(/\(.*?\)/g, '').replace(/\$?\d+(?:\.\d+)?/g, '').trim();
  return cleaned || raw || '—';
}

/** One short token: QR, Cash, Visa, QR dep. Never includes amounts. */
export function compactMethodName(
  method?: string | null,
  opts?: { deposit?: boolean; cardName?: string | null; entType?: string | null },
): string {
  const raw = (method ?? '').trim();
  if (!raw) return '—';
  if (raw.includes('+') || raw.includes(',')) {
    return compactPaymentFromMixed(raw);
  }
  const deposit = Boolean(opts?.deposit) || /\bdeposit\b/i.test(raw);
  const base = methodBaseName(raw, opts?.cardName, opts?.entType);
  if (deposit && !/\bdep\b/i.test(base)) return `${base} dep`;
  return base;
}

function compactPaymentFromMixed(raw: string): string {
  const parts = raw
    .split(/\s*[+,]\s*/)
    .map((part) => compactMethodName(part))
    .filter((part) => part && part !== '—');
  return [...new Set(parts)].join(' + ') || '—';
}

export function tenderDisplayName(method?: string | null, cardName?: string | null, entType?: string | null): string {
  return compactMethodName(method, { cardName, entType });
}

/** Grid / chip: QR dep + Cash. Amounts live in Total / Deposit / Due. */
export function checkPaymentLabel(detail: AnalyticsTransactionDetail): string {
  const slices = collectedTenders(detail);
  if (slices.length > 0) {
    const names = slices.map((slice) => compactMethodName(slice.method, {
      deposit: slice.deposit,
      cardName: slice.cardName,
      entType: slice.entType,
    }));
    return names.filter(Boolean).join(' + ') || '—';
  }
  return compactMethodName(detail.method, {
    cardName: detail.cardName,
    entType: detail.entType,
  });
}

export function buildReportGridRows(
  details: AnalyticsTransactionDetail[],
  rates: ReportRates = DEFAULT_REPORT_RATES,
): ReportGridRow[] {
  const ordered = uniqueChecks(details).sort((a, b) => compareOrderId(a.orderId ?? '', b.orderId ?? ''));
  const rows: ReportGridRow[] = [];
  for (const d of ordered) {
    const items = orderItems(d);
    const settled = settleCheckFinancials(d, rates);
    const subtotal = settled.subtotal;
    const serviceCharge = settled.serviceCharge;
    const vat = settled.vat;
    const orderTotal = settled.billTotal;
    const totalAfterDiscount = settled.collected > 0 ? settled.collected : settled.grandTotal;
    const guests = (() => {
      const n = Number(d.guestCount ?? d.covers);
      return Number.isFinite(n) ? Math.max(0, n) : 1;
    })();
    const raw = d as unknown as Record<string, unknown>;
    const zoneLabel = String(
      d.zoneLabel ?? raw.zone_label ?? raw.zone ?? '',
    ).trim() || '—';
    const orderTypeName = String(
      d.orderTypeName ?? raw.order_type_name ?? '',
    ).trim() || '—';
    const base = {
      orderLabel: shortOrderLabel(d),
      tableId: String(d.tableId ?? '').trim(),
      tableLabel: visibleTableLabel(d.tableLabel) || '—',
      zoneLabel,
      orderTypeName,
      guests,
      subtotal: subtotal || orderTotal,
      serviceCharge,
      vat,
      orderTotal,
      totalAfterDiscount,
      tip: Number(d.tip ?? 0) || 0,
      discountParts: discountParts(d),
      payment: checkPaymentLabel(d),
      deposit: Number(d.deposit) > 0 ? roundReportMoney(Number(d.deposit)) : undefined,
      amountDue: d.amountDue != null && Number.isFinite(Number(d.amountDue))
        ? roundReportMoney(Number(d.amountDue))
        : undefined,
      cardName: (d.payments ?? []).map((p) => p.cardName?.trim()).filter(Boolean).join(', ')
        || d.cardName?.trim()
        || '',
      cardNumber: (d.payments ?? []).map((p) => p.cardNumber?.trim()).filter(Boolean).join(', ')
        || d.cardNumber?.trim()
        || '',
      status: 'DONE',
      openedBy: reportPersonName(d.openedByStaffName),
      openedAt: fmtReportDateTime(d.openedAt),
      closedBy: reportPersonName(d.cashierName || d.staffName),
      closedAt: fmtReportDateTime(d.closedAt ?? d.time),
      paymentId: d.paymentId,
      orderId: d.orderId ?? '',
      revenueShare: reportRevenueShare(d),
    };

    if (items.length === 0) {
      rows.push({
        key: `${d.paymentId}-summary`,
        ...base,
        itemName: '(No line items in API)',
        qty: 0,
        freeQty: 0,
        unitPrice: 0,
        itemTotal: 0,
        free: false,
        isOrderSummaryOnly: true,
      });
      continue;
    }

    const mergedLines = mergeLineItemsForReport(items);
    if (mergedLines.length === 0) {
      rows.push({
        key: `${d.paymentId}-summary`,
        ...base,
        itemName: items.some((i) => i.status === 'Voided')
          ? '(All items voided)'
          : '(No billable line items)',
        qty: 0,
        freeQty: 0,
        unitPrice: 0,
        itemTotal: 0,
        free: false,
        isOrderSummaryOnly: true,
      });
      continue;
    }
    mergedLines.forEach((line, idx) => {
      const isLast = idx === mergedLines.length - 1;
      rows.push({
        key: `${d.paymentId}-${line.key}`,
        ...base,
        itemName: line.itemName,
        isSet: line.isSet,
        setContents: line.setContents,
        qty: line.qty,
        freeQty: line.freeQty,
        unitPrice: line.unitPrice,
        itemTotal: line.itemTotal,
        free: line.free,
        subtotal: isLast ? base.subtotal : 0,
        serviceCharge: isLast ? base.serviceCharge : 0,
        vat: isLast ? base.vat : 0,
        orderTotal: isLast ? base.orderTotal : 0,
        totalAfterDiscount: isLast ? base.totalAfterDiscount : 0,
        tip: isLast ? base.tip : 0,
        discountParts: isLast ? base.discountParts : [],
        payment: isLast ? base.payment : '',
        cardName: isLast ? base.cardName : '',
        cardNumber: isLast ? base.cardNumber : '',
        status: isLast ? base.status : '',
        openedBy: isLast ? base.openedBy : '',
        openedAt: isLast ? base.openedAt : '',
        closedBy: isLast ? base.closedBy : '',
        closedAt: isLast ? base.closedAt : '',
      });
    });
  }
  return rows;
}

export function gridColumnTotals(rows: ReportGridRow[]) {
  return rows.reduce(
    (acc, r) => {
      const share = r.revenueShare ?? 1;
      if (r.subtotal > 0 || r.isOrderSummaryOnly) acc.subtotal += r.subtotal * share;
      if (r.serviceCharge > 0 || r.isOrderSummaryOnly) acc.serviceCharge += r.serviceCharge * share;
      if (r.vat > 0 || r.isOrderSummaryOnly) acc.vat += r.vat * share;
      if (r.orderTotal > 0 || r.isOrderSummaryOnly) acc.orderTotal += r.orderTotal * share;
      if (r.totalAfterDiscount > 0 || r.isOrderSummaryOnly) acc.totalAfterDiscount += r.totalAfterDiscount * share;
      acc.tip += r.tip * share;
      acc.discount += r.discountParts.reduce((s, p) => s + p.amount, 0) * share;
      return acc;
    },
    { subtotal: 0, serviceCharge: 0, vat: 0, orderTotal: 0, totalAfterDiscount: 0, tip: 0, discount: 0 },
  );
}

function csvCell(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvRow(cells: (string | number)[]): string {
  return cells.map(csvCell).join(',');
}

function moneyCsv(n: number): string {
  return (Number.isFinite(n) ? n : 0).toFixed(2);
}

/** CSV export matching on-screen / print SkyBar Shop Report layout. */
export function buildShopReportCsv(
  orderDetails: AnalyticsTransactionDetail[],
  dateFrom: string,
  dateTo: string,
  generatedAt: Date,
  menuLookup?: MenuCategoryLookup,
  paymentBreakdown?: { name: string; value: number; method?: string | null; cardName?: string | null; entType?: string | null }[],
  rates: ReportRates = DEFAULT_REPORT_RATES,
  summaryMix?: Pick<AnalyticsSummary, 'foodSales' | 'drinkSales' | 'foodQty' | 'drinkQty' | 'freeQty'> | null,
): string {
  const lines: string[] = [];
  const checks = uniqueChecks(orderDetails);
  const financial = aggregateFinancials(checks, rates);
  const discountLines = discountBreakdown(checks);
  const paymentRows = paymentBreakdown?.length
    ? paymentRowsFromApi(paymentBreakdown, checks)
    : paymentMethodBreakdown(checks);
  const gridRows = buildReportGridRows(checks, rates);
  const colTotals = gridColumnTotals(gridRows);
  const totalOrders = checks.length;
  const totalGuests = checks.reduce(
    (s, d) => {
      const n = Number(d.guestCount ?? d.covers);
      return s + (Number.isFinite(n) ? Math.max(0, n) : 1);
    },
    0,
  );
  const generatedLabel = generatedAt.toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });

  lines.push(csvRow(['NAKNAK POS Report']));
  lines.push(csvRow([`Date Range: ${dateFrom} to ${dateTo}`]));
  lines.push(csvRow([`Generated on: ${generatedLabel}`]));
  lines.push('');

  lines.push(csvRow(['Summary']));
  lines.push(csvRow(['Total Orders', totalOrders]));
  lines.push(csvRow(['Total Guests', totalGuests]));
  const categorySales = applySummaryCategorySales(
    aggregateSalesByCategoryType(orderDetails, menuLookup),
    summaryMix,
  );
  lines.push(csvRow(['Total Food Sales', moneyCsv(categorySales.food)]));
  lines.push(csvRow(['Food qty', Math.round(categorySales.foodQty)]));
  lines.push(csvRow(['Total Drink Sales', moneyCsv(categorySales.drink)]));
  lines.push(csvRow(['Drink qty', Math.round(categorySales.drinkQty)]));
  lines.push(csvRow(['SET sales', moneyCsv(categorySales.set)]));
  lines.push(csvRow(['SET qty', Math.round(categorySales.setQty)]));
  lines.push(csvRow(['Free items', Math.round(categorySales.freeQty)]));
  lines.push('');

  const soldItems = aggregateSoldItems(orderDetails, menuLookup);
  lines.push(csvRow(['Items sold']));
  lines.push(csvRow(['Category', 'Item', 'Qty', 'Free qty', 'Price', 'Amount']));
  for (const row of soldItems.filter((i) => i.category === 'Food')) {
    lines.push(csvRow(['Food', row.name, row.qty, row.freeQty, '', moneyCsv(row.revenue)]));
  }
  lines.push(csvRow(['Food total', '', Math.round(categorySales.foodQty), soldItems.filter((i) => i.category === 'Food').reduce((s, i) => s + i.freeQty, 0), '', moneyCsv(categorySales.food)]));
  lines.push('');
  for (const row of soldItems.filter((i) => i.category === 'Drink')) {
    lines.push(csvRow(['Drink', row.name, row.qty, row.freeQty, '', moneyCsv(row.revenue)]));
  }
  lines.push(csvRow(['Drink total', '', Math.round(categorySales.drinkQty), soldItems.filter((i) => i.category === 'Drink').reduce((s, i) => s + i.freeQty, 0), '', moneyCsv(categorySales.drink)]));
  lines.push('');
  for (const row of soldItems.filter((i) => i.category === 'SET')) {
    lines.push(csvRow(['SET', reportItemExportCell(row.name, true, row.setContents), row.qty, row.freeQty, row.unitPrice != null ? moneyCsv(row.unitPrice) : '', moneyCsv(row.revenue)]));
  }
  lines.push(csvRow(['SET total', '', Math.round(categorySales.setQty), soldItems.filter((i) => i.category === 'SET').reduce((s, i) => s + i.freeQty, 0), '', moneyCsv(categorySales.set)]));
  lines.push('');

  lines.push(csvRow(['Financial Summary']));
  lines.push(csvRow(['Label', 'Amount']));
  lines.push(csvRow(['Food', moneyCsv(categorySales.food)]));
  lines.push(csvRow(['Drink', moneyCsv(categorySales.drink)]));
  lines.push(csvRow(['SET', moneyCsv(categorySales.set)]));
  lines.push(csvRow(['Net Sales', moneyCsv(financial.subtotal)]));
  lines.push(csvRow(['Service Charge', moneyCsv(financial.serviceCharge)]));
  lines.push(csvRow(['Tax Collected', moneyCsv(financial.vat)]));
  lines.push(csvRow(['Total Revenue', moneyCsv(financial.billTotal)]));
  lines.push(csvRow(['Discount', moneyCsv(financial.discount)]));
  for (const line of discountLines) {
    lines.push(csvRow([line.type, moneyCsv(line.amount)]));
  }
  lines.push(csvRow(['Total after discount', moneyCsv(financial.grandTotal)]));
  lines.push(csvRow(['Tips', moneyCsv(financial.tips)]));
  lines.push('');

  lines.push(csvRow(['Payment Method Breakdown']));
  lines.push(csvRow(['Payment Method', 'Tenders', 'Amount taken']));
  let payOrders = 0;
  let payTotal = 0;
  let entShown = false;
  for (const r of paymentRows) {
    lines.push(csvRow([r.method, r.orders, moneyCsv(r.totalAfterDiscount)]));
    if (isEntMethod(r.method)) {
      entShown = true;
      continue;
    }
    payOrders += r.orders;
    payTotal += r.totalAfterDiscount;
  }
  if (paymentRows.length > 0) {
    lines.push(csvRow(['TOTAL', payOrders, moneyCsv(payTotal)]));
    if (entShown) lines.push(csvRow(['ENT is shown above and is not included in TOTAL']));
  }
  lines.push('');

  lines.push(csvRow(['Transaction Details']));
  lines.push(
    csvRow([
      'Order ID',
      'Table',
      'Zone',
      'Order Type',
      'Guests',
      'Items',
      'Qty',
      'Free qty',
      'Price',
      'Item Total',
      'FREE',
      'Subtotal',
      'Service Charge',
      'VAT',
      'Total',
      'Total after discount',
      'Tip',
      'Discount Type',
      'Discount Amount',
      'Payment',
      'Deposit',
      'Amount due',
      'Card Name',
      'Txn',
      'Status',
      'Opened by',
      'Opening Time',
      'Closed by',
      'Closing Time',
    ]),
  );

  for (const row of gridRows) {
    const showFin =
      row.isOrderSummaryOnly || Boolean(row.payment && row.status);
    lines.push(
      csvRow([
        row.orderLabel,
        row.tableLabel,
        row.zoneLabel,
        row.orderTypeName,
        row.guests,
        reportItemExportCell(row.itemName, row.isSet, row.setContents),
        row.qty || '',
        row.freeQty ? row.freeQty : '',
        row.qty ? moneyCsv(row.unitPrice) : '',
        row.qty ? moneyCsv(row.itemTotal) : '',
        row.free ? 'FREE' : '',
        showFin ? moneyCsv(row.subtotal) : '',
        showFin ? moneyCsv(row.serviceCharge) : '',
        showFin ? moneyCsv(row.vat) : '',
        showFin ? moneyCsv(row.orderTotal) : '',
        showFin ? moneyCsv(row.totalAfterDiscount) : '',
        showFin ? moneyCsv(row.tip) : '',
        row.discountParts.map((p) => p.type).join('\n'),
        row.discountParts.map((p) => moneyCsv(p.amount)).join('\n'),
        row.payment,
        row.deposit != null ? moneyCsv(row.deposit) : '',
        row.amountDue != null ? moneyCsv(row.amountDue) : '',
        row.cardName,
        row.cardNumber,
        row.status,
        row.openedBy,
        row.openedAt,
        row.closedBy,
        row.closedAt,
      ]),
    );
  }

  if (gridRows.length > 0) {
    lines.push(
      csvRow([
        'TOTALS:',
        '',
        '',
        '',
        '',
        '',
        '',
        moneyCsv(colTotals.subtotal),
        moneyCsv(colTotals.serviceCharge),
        moneyCsv(colTotals.vat),
        moneyCsv(colTotals.orderTotal),
        moneyCsv(colTotals.totalAfterDiscount),
        moneyCsv(colTotals.tip),
        '',
        moneyCsv(colTotals.discount),
        '',
        '',
        '',
        '',
        '',
        '',
      ]),
    );
  }

  return lines.join('\r\n');
}
