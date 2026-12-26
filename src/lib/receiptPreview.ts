import type { PaymentMethod, ProcessPaymentResponse } from '@/lib/api/types';
import { humanTableName } from '@/lib/tableLabels';

export interface ReceiptLineItem {
  name: string;
  khmerName?: string;
  qty: number;
  unitPrice: number;
  size?: string;
  notes?: string;
  free?: boolean;
  discountPercent?: number;
}

export interface ReceiptPreviewData {
  paymentId?: string;
  orderId?: string;
  tableId?: string;
  tableLabel?: string;
  zoneLabel?: string;
  openedAt?: string;
  closedAt?: string;
  items: ReceiptLineItem[];
  subtotal: number;
  serviceCharge: number;
  vat: number;
  discount?: number;
  discountTotal?: number;
  discountFood?: number;
  discountDrink?: number;
  discountItems?: number;
  discountTotalPercent?: number;
  discountFoodPercent?: number;
  discountDrinkPercent?: number;
  discountTotalPercentAmount?: number;
  discountFoodPercentAmount?: number;
  discountDrinkPercentAmount?: number;
  total: number;
  deposit?: number;
  depositMethod?: string | null;
  amountDue?: number;
  bookingId?: string;
  guestName?: string;
  tip?: number;
  method: PaymentMethod;
  entType?: string | null;
  methodLabel?: string;
  cashTendered?: number | null;
  change?: number;
  roomNumber?: string | null;
  cardName?: string | null;
  cardNumber?: string | null;
  staffName?: string;
  tenders?: ReceiptTenderPreview[];
}

export interface ReceiptTenderPreview {
  method: PaymentMethod;
  entType?: string | null;
  methodLabel?: string;
  amount: number;
  cashTendered?: number | null;
  change?: number;
  cardName?: string | null;
  cardNumber?: string | null;
  roomNumber?: string | null;
  deposit?: boolean;
}

export type ReceiptPaperWidth = '58mm' | '80mm';

export const RECEIPT_PAPER_WIDTH_PX: Record<ReceiptPaperWidth, number> = {
  '58mm': 302,
  '80mm': 576,
};

function num(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function mapItems(raw: unknown): ReceiptLineItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const o = row as Record<string, unknown>;
    const discountPercent = num(o.discountPercent ?? o.discount_percent);
    const free = o.free === true
      || o.complimentary === true
      || o.isFree === true
      || o.is_free === true
      || (discountPercent != null && discountPercent >= 100);
    return {
      name: String(o.name ?? 'Item'),
      khmerName: o.khmerName != null || o.khmer_name != null
        ? String(o.khmerName ?? o.khmer_name)
        : undefined,
      qty: num(o.qty) ?? 1,
      unitPrice: num(o.unitPrice ?? o.unit_price) ?? 0,
      size: o.size != null ? String(o.size) : undefined,
      notes: o.notes != null ? String(o.notes) : undefined,
      free,
      discountPercent,
    };
  });
}

/** Map GET /api/receipts/{paymentId} (or payment response + items) into preview data. */
export function mapReceiptApiToPreview(raw: Record<string, unknown>): ReceiptPreviewData {
  const method = (raw.method as PaymentMethod) ?? 'card';
  return {
    paymentId: raw.paymentId != null ? String(raw.paymentId) : undefined,
    orderId: raw.orderId != null ? String(raw.orderId) : raw.order_id != null ? String(raw.order_id) : undefined,
    tableId: raw.tableId != null ? String(raw.tableId) : undefined,
    tableLabel: humanTableName(raw.tableLabel != null ? String(raw.tableLabel) : undefined),
    zoneLabel: raw.zoneLabel != null ? String(raw.zoneLabel) : undefined,
    openedAt: raw.openedAt != null ? String(raw.openedAt) : undefined,
    closedAt: raw.closedAt != null ? String(raw.closedAt) : undefined,
    items: mapItems(raw.items),
    subtotal: num(raw.subtotal) ?? 0,
    serviceCharge: num(raw.serviceCharge ?? raw.service_charge) ?? 0,
    vat: num(raw.vat) ?? 0,
    discount: num(raw.discount) ?? 0,
    discountTotal: num(raw.discountTotal ?? raw.discount_total) ?? 0,
    discountFood: num(raw.discountFood ?? raw.discount_food) ?? 0,
    discountDrink: num(raw.discountDrink ?? raw.discount_drink) ?? 0,
    discountItems: num(raw.discountItems ?? raw.discount_items) ?? 0,
    discountTotalPercent: num(raw.discountTotalPercent ?? raw.discount_total_percent) ?? 0,
    discountFoodPercent: num(raw.discountFoodPercent ?? raw.discount_food_percent) ?? 0,
    discountDrinkPercent: num(raw.discountDrinkPercent ?? raw.discount_drink_percent) ?? 0,
    discountTotalPercentAmount: num(raw.discountTotalPercentAmount ?? raw.discount_total_percent_amount) ?? 0,
    discountFoodPercentAmount: num(raw.discountFoodPercentAmount ?? raw.discount_food_percent_amount) ?? 0,
    discountDrinkPercentAmount: num(raw.discountDrinkPercentAmount ?? raw.discount_drink_percent_amount) ?? 0,
    total: num(raw.total) ?? 0,
    deposit: num(raw.deposit ?? raw.depositAmount ?? raw.deposit_amount),
    depositMethod: raw.depositMethod != null || raw.deposit_method != null
      ? String(raw.depositMethod ?? raw.deposit_method)
      : undefined,
    amountDue: num(raw.amountDue ?? raw.amount_due),
    bookingId: raw.bookingId != null || raw.booking_id != null
      ? String(raw.bookingId ?? raw.booking_id)
      : undefined,
    guestName: raw.guestName != null || raw.guest_name != null
      ? String(raw.guestName ?? raw.guest_name)
      : undefined,
    tip: num(raw.tip) ?? 0,
    method,
    entType: raw.entType != null || raw.ent_type != null ? String(raw.entType ?? raw.ent_type) : null,
    methodLabel: raw.methodLabel != null || raw.method_label != null ? String(raw.methodLabel ?? raw.method_label) : undefined,
    cashTendered: num(raw.cashTendered ?? raw.cash_tendered) ?? null,
    change: num(raw.change ?? raw.changeAmount ?? raw.change_amount) ?? 0,
    roomNumber: raw.roomNumber != null ? String(raw.roomNumber) : null,
    cardName: raw.cardName != null ? String(raw.cardName) : null,
    cardNumber: raw.cardNumber != null ? String(raw.cardNumber) : null,
    staffName: raw.staffName != null ? String(raw.staffName) : undefined,
    tenders: mapTenders(raw.tenders),
  };
}

function mapTenders(raw: unknown): ReceiptTenderPreview[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.map((row) => {
    const o = row as Record<string, unknown>;
    return {
      method: (o.method as PaymentMethod) ?? 'card',
      entType: o.entType != null || o.ent_type != null ? String(o.entType ?? o.ent_type) : null,
      methodLabel: o.methodLabel != null || o.method_label != null ? String(o.methodLabel ?? o.method_label) : undefined,
      amount: num(o.amount) ?? 0,
      cashTendered: num(o.cashTendered ?? o.cash_tendered) ?? null,
      change: num(o.change) ?? 0,
      cardName: o.cardName != null ? String(o.cardName) : null,
      cardNumber: o.cardNumber != null ? String(o.cardNumber) : null,
      roomNumber: o.roomNumber != null ? String(o.roomNumber) : null,
      deposit: o.deposit === true || o.deposit === 'true' || o.deposit === 1,
    };
  });
}

export function mapProcessPaymentToPreview(res: ProcessPaymentResponse & { items?: unknown[] }): ReceiptPreviewData {
  return mapReceiptApiToPreview(res as unknown as Record<string, unknown>);
}

export interface ReceiptDiscountLine {
  key: string;
  label: string;
  amount: number;
}

/** Same discount kinds as bill check / POST payment: total, food, drink, items, and %. */
export function receiptDiscountLines(data: ReceiptPreviewData): ReceiptDiscountLine[] {
  const lines: ReceiptDiscountLine[] = [];
  const push = (key: string, label: string, amount?: number | null) => {
    const n = Number(amount) || 0;
    if (n > 0) lines.push({ key, label, amount: n });
  };
  push('total', 'បញ្ចុះតម្លៃ / Disc. Total', data.discountTotal);
  if ((data.discountTotalPercent ?? 0) >= 100) {
    push('totalPct', 'FREE', data.discountTotalPercentAmount);
  } else if ((data.discountTotalPercent ?? 0) > 0) {
    push('totalPct', `បញ្ចុះតម្លៃ / Disc. Total ${data.discountTotalPercent}%`, data.discountTotalPercentAmount);
  }
  push('food', 'បញ្ចុះអាហារ / Disc. Food', data.discountFood);
  if ((data.discountFoodPercent ?? 0) >= 100) {
    push('foodPct', 'FREE · Food', data.discountFoodPercentAmount);
  } else if ((data.discountFoodPercent ?? 0) > 0) {
    push('foodPct', `បញ្ចុះអាហារ / Disc. Food ${data.discountFoodPercent}%`, data.discountFoodPercentAmount);
  }
  push('drink', 'បញ្ចុះភេសជ្ជៈ / Disc. Drink', data.discountDrink);
  if ((data.discountDrinkPercent ?? 0) >= 100) {
    push('drinkPct', 'FREE · Drink', data.discountDrinkPercentAmount);
  } else if ((data.discountDrinkPercent ?? 0) > 0) {
    push('drinkPct', `បញ្ចុះភេសជ្ជៈ / Disc. Drink ${data.discountDrinkPercent}%`, data.discountDrinkPercentAmount);
  }
  push('items', 'បញ្ចុះមុខទំនិញ / Disc. Items', data.discountItems);
  if (lines.length === 0) push('discount', 'Discount', data.discount);
  return lines;
}

/** Demo ticket for Admin → Receipt Layout when no paymentId is loaded. */
export const SAMPLE_RECEIPT_PREVIEW: ReceiptPreviewData = {
  paymentId: 'preview-sample',
  orderId: '12',
  staffName: 'Service',
  tableLabel: 'VIP-03',
  zoneLabel: 'Edge Skyline',
  items: [
    { name: 'Signature Sunset', qty: 2, unitPrice: 22, size: 'Single' },
    { name: 'Truffle Fries', qty: 1, unitPrice: 18, notes: 'No salt' },
    { name: 'Don Julio 1942', qty: 1, unitPrice: 48, size: 'Double' },
  ],
  subtotal: 110,
  serviceCharge: 11,
  vat: 8.47,
  discountTotal: 10,
  discountFood: 5,
  discountDrinkPercent: 10,
  discountDrinkPercentAmount: 4.4,
  discountItems: 1.8,
  total: 108.27,
  deposit: 20,
  amountDue: 88.27,
  method: 'cash',
  cashTendered: 120,
  change: 11.73,
};
