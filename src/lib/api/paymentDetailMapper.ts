import type {
  AnalyticsTransactionDetail,
  AnalyticsTransactionMergeInfo,
  AnalyticsTransactionSplitPart,
  OrderDetailsPayment,
  OrderItem,
  OrderMergeRecord,
  OrderSplitSession,
  OrderTransferRecord,
} from './types';
import { visibleTableLabel } from '@/lib/tableName';
import { parseFreeFields } from '@/lib/orderFree';
import { parseOrderSetItems } from '@/lib/menuSet';
import { parseMenuCourse } from '@/lib/menuCourse';

function str(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    for (const key of ['name', 'staffName', 'displayName', 'id', 'staffId', 'userId'] as const) {
      const inner = o[key];
      if (inner != null && typeof inner !== 'object') {
        const s = String(inner).trim();
        if (s && s !== '[object Object]') return s;
      }
    }
    return undefined;
  }
  const s = String(v).trim();
  if (!s || s === '[object Object]') return undefined;
  return s;
}

function refId(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    return str(o.id ?? o.staffId ?? o.userId);
  }
  return str(v);
}

function refName(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    return str(o.name ?? o.staffName ?? o.displayName);
  }
  return str(v);
}

function refRole(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    return str(o.role ?? o.staffRole);
  }
  return str(v);
}

function num(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function coalesceStr(...vals: (string | undefined)[]): string | undefined {
  for (const v of vals) {
    if (v != null && String(v).trim() !== '') return String(v).trim();
  }
  return undefined;
}

function bool(v: unknown): boolean | undefined {
  if (v == null) return undefined;
  if (typeof v === 'boolean') return v;
  if (v === 'true' || v === 1) return true;
  if (v === 'false' || v === 0) return false;
  return undefined;
}

function mapItems(raw: unknown): OrderItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const o = row as Record<string, unknown>;
    const freeFields = parseFreeFields(o);
    return {
      id: String(o.id ?? ''),
      name: String(o.name ?? 'Item'),
      khmerName: str(o.khmerName ?? o.khmer_name),
      qty: num(o.qty ?? o.quantity ?? o.count) ?? 1,
      unitPrice: num(o.unitPrice ?? o.unit_price) ?? 0,
      status: (o.status as OrderItem['status']) ?? 'Served',
      notes: str(o.notes ?? o.note),
      size: str(o.size),
      menuItemId: str(o.menuItemId ?? o.menu_item_id),
      categoryId: str(o.categoryId ?? o.category_id),
      categoryType: (str(o.categoryType ?? o.category_type) as OrderItem['categoryType']) || undefined,
      discountAmount: freeFields.discountAmount,
      discountPercent: freeFields.discountPercent,
      free: freeFields.free,
      freeQty: (() => {
        const n = num(o.freeQty ?? o.free_qty ?? o.complimentaryQty ?? o.complimentary_qty);
        return n != null && n > 0 ? n : undefined;
      })(),
      voidedByStaffId: str(o.voidedByStaffId ?? o.voided_by_staff_id),
      voidedByStaffName: str(o.voidedByStaffName ?? o.voided_by_staff_name),
      voidedAt: str(o.voidedAt ?? o.voided_at),
      voidReason: str(o.voidReason ?? o.void_reason),
      setItems: parseOrderSetItems(o.setItems ?? o.set_items),
      isSet: o.isSet === true || o.is_set === true,
      course: parseMenuCourse(o.course),
    };
  });
}

function mapMerges(raw: unknown): OrderMergeRecord[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.map((row) => {
    const m = row as Record<string, unknown>;
    return {
      sourceTableId: str(m.sourceTableId ?? m.source_table_id),
      sourceTableLabel: str(m.sourceTableLabel ?? m.source_table_label),
      targetTableId: str(m.targetTableId ?? m.target_table_id),
      targetTableLabel: str(m.targetTableLabel ?? m.target_table_label),
      mergedAt: str(m.mergedAt ?? m.merged_at),
      time: str(m.time ?? m.mergedAt ?? m.merged_at),
      itemsMoved: num(m.itemsMoved ?? m.items_moved ?? m.itemCount ?? m.item_count),
      itemCount: num(m.itemCount ?? m.item_count ?? m.itemsMoved ?? m.items_moved),
      staffId: str(m.staffId ?? m.staff_id ?? m.mergedByStaffId ?? m.merged_by_staff_id),
      staffName: str(m.staffName ?? m.staff_name ?? m.mergedByName ?? m.merged_by_name),
      staffRole: str(m.staffRole ?? m.staff_role),
      mergedByStaffId: str(m.mergedByStaffId ?? m.merged_by_staff_id),
      mergedByName: str(m.mergedByName ?? m.merged_by_name),
    };
  });
}

function mapTransfers(raw: unknown): OrderTransferRecord[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.map((row) => {
    const t = row as Record<string, unknown>;
    return {
      sourceTableId: str(t.sourceTableId ?? t.source_table_id),
      sourceTableLabel: str(t.sourceTableLabel ?? t.source_table_label),
      targetTableId: str(t.targetTableId ?? t.target_table_id),
      targetTableLabel: str(t.targetTableLabel ?? t.target_table_label),
      transferredAt: str(t.transferredAt ?? t.transferred_at),
      time: str(t.time ?? t.transferredAt ?? t.transferred_at),
      staffId: str(t.staffId ?? t.staff_id),
      staffName: str(t.staffName ?? t.staff_name),
      staffRole: str(t.staffRole ?? t.staff_role),
      guests: num(t.guests),
    };
  });
}

function mapSplitSessions(raw: unknown): OrderSplitSession[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.map((row) => {
    const s = row as Record<string, unknown>;
    const paymentIdsRaw = s.paymentIds ?? s.payment_ids;
    const paymentIds = Array.isArray(paymentIdsRaw)
      ? paymentIdsRaw.map(id => String(id))
      : undefined;
    return {
      splitCount: num(s.splitCount ?? s.split_count ?? s.count),
      count: num(s.count ?? s.splitCount ?? s.split_count),
      total: num(s.total),
      paymentIds,
      splitAt: str(s.splitAt ?? s.split_at),
      time: str(s.time ?? s.splitAt ?? s.split_at ?? s.closedAt ?? s.closed_at),
      closedAt: str(s.closedAt ?? s.closed_at),
    };
  });
}

function legacyMergeToRecords(merge: AnalyticsTransactionMergeInfo | null | undefined): OrderMergeRecord[] | undefined {
  if (!merge) return undefined;
  return [{
    sourceTableId: merge.sourceTableId,
    sourceTableLabel: merge.sourceTableLabel,
    targetTableId: merge.targetTableId,
    targetTableLabel: merge.targetTableLabel,
    mergedAt: merge.mergedAt,
    time: merge.mergedAt,
    mergedByStaffId: merge.mergedByStaffId,
    mergedByName: merge.mergedByName,
    staffName: merge.mergedByName,
  }];
}

function mapPayments(raw: unknown): OrderDetailsPayment[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.map((row) => {
    const p = row as Record<string, unknown>;
    const split = (p.split ?? p.splitInfo) as Record<string, unknown> | undefined;
    const paidAt = str(p.paidAt ?? p.paid_at);
    const closedAt = str(p.closedAt ?? p.closed_at ?? p.timestamp);
    const time = closedAt ?? paidAt ?? str(p.time) ?? str(p.timestamp) ?? '';
    return {
      paymentId: String(p.paymentId ?? p.payment_id ?? p.id ?? ''),
      type: str(p.type),
      guestLabel: str(
        p.guestLabel
          ?? p.guest_label
          ?? split?.guestLabel
          ?? split?.guest_label,
      ),
      method: String(p.methodLabel ?? p.method_label ?? p.method ?? ''),
      methodLabel: str(p.methodLabel ?? p.method_label),
      entType: str(p.entType ?? p.ent_type) ?? null,
      amount: num(p.amount) ?? 0,
      time,
      paidAt,
      closedAt,
      staffId: coalesceStr(refId(p.staffId), refId(p.staff), str(p.staff_id)),
      staffName: coalesceStr(refName(p.staffName), refName(p.staff), str(p.staff_name)),
      staffRole: coalesceStr(refRole(p.staffRole), refRole(p.staff), str(p.staff_role)),
      cardName: str(p.cardName ?? p.card_name) ?? null,
      cardNumber: str(p.cardNumber ?? p.card_number) ?? null,
      tip: num(p.tip ?? p.tips) ?? null,
      change: num(p.change ?? p.changeAmount ?? p.change_amount) ?? null,
      cashTendered: num(p.cashTendered ?? p.cash_tendered) ?? null,
      roomNumber: str(p.roomNumber ?? p.room_number) ?? null,
      tenderGroupId: str(p.tenderGroupId ?? p.tender_group_id) ?? null,
      tableId: str(p.tableId ?? p.table_id) ?? null,
      zoneId: str(p.zoneId ?? p.zone_id) ?? null,
      zoneLabel: str(p.zoneLabel ?? p.zone_label) ?? null,
      covers: num(p.covers),
      orderId: str(p.orderId ?? p.order_id) ?? null,
      subtotal: num(p.subtotal) ?? null,
      serviceCharge: num(p.serviceCharge ?? p.service_charge) ?? null,
      vat: num(p.vat) ?? null,
      discount: num(p.discount) ?? null,
      discountTotal: num(p.discountTotal ?? p.discount_total) ?? null,
      discountFood: num(p.discountFood ?? p.discount_food) ?? null,
      discountDrink: num(p.discountDrink ?? p.discount_drink) ?? null,
      discountItems: num(p.discountItems ?? p.discount_items) ?? null,
      splitIndex: num(split?.splitIndex ?? split?.split_index) ?? null,
      splitCount: num(split?.splitCount ?? split?.split_count) ?? null,
      splitItemIds: Array.isArray(split?.itemIds ?? split?.item_ids)
        ? ((split?.itemIds ?? split?.item_ids) as unknown[]).map((id) => String(id))
        : null,
      deposit: num(p.deposit ?? p.depositAmount ?? p.deposit_amount) ?? null,
      depositMethod: str(p.depositMethod ?? p.deposit_method) ?? null,
      amountDue: num(p.amountDue ?? p.amount_due) ?? null,
    };
  });
}

/** Map analytics transaction detail, order details, or receipt JSON (camelCase + snake_case). */
export function normalizeOrderDetailResponse(raw: Record<string, unknown>): AnalyticsTransactionDetail {
  const payments = mapPayments(raw.payments);
  const primary = payments?.[0];
  const total = num(raw.total ?? raw.amount) ?? primary?.amount ?? 0;
  const paymentId = str(raw.paymentId ?? raw.payment_id ?? raw.id) ?? '';

  const orderId = str(raw.orderId ?? raw.order_id);
  const detail: AnalyticsTransactionDetail = {
    paymentId,
    orderId,
    tableSessionId: str(raw.tableSessionId ?? raw.table_session_id),
    shiftId: str(raw.shiftId ?? raw.shift_id),
    tableId: str(raw.tableId ?? raw.table_id) ?? '',
    tableLabel: visibleTableLabel(str(raw.tableLabel ?? raw.table_label)),
    status: str(raw.status),
    itemCount: num(raw.itemCount ?? raw.item_count),
    zoneId: str(raw.zoneId ?? raw.zone_id),
    zoneLabel: str(raw.zoneLabel ?? raw.zone_label),
    orderTypeId: str(raw.orderTypeId ?? raw.order_type_id),
    orderTypeName: str(raw.orderTypeName ?? raw.order_type_name),
    type: str(raw.type),
    method: str(raw.methodLabel ?? raw.method_label ?? raw.method ?? primary?.method) ?? '',
    methodLabel: str(raw.methodLabel ?? raw.method_label ?? primary?.methodLabel),
    entType: str(raw.entType ?? raw.ent_type) ?? primary?.entType ?? null,
    amount: total,
    total,
    subtotal: num(raw.subtotal),
    serviceCharge: num(raw.serviceCharge ?? raw.service_charge),
    vat: num(raw.vat),
    foodSubtotal: num(raw.foodSubtotal ?? raw.food_subtotal ?? raw.foodSales ?? raw.food_sales),
    drinkSubtotal: num(raw.drinkSubtotal ?? raw.drink_subtotal ?? raw.drinkSales ?? raw.drink_sales),
    discount: num(raw.discount),
    discountTotal: num(raw.discountTotal ?? raw.discount_total) ?? null,
    discountFood: num(raw.discountFood ?? raw.discount_food) ?? null,
    discountDrink: num(raw.discountDrink ?? raw.discount_drink) ?? null,
    discountItems: num(raw.discountItems ?? raw.discount_items) ?? null,
    discountTotalPercent: num(raw.discountTotalPercent ?? raw.discount_total_percent) ?? null,
    discountFoodPercent: num(raw.discountFoodPercent ?? raw.discount_food_percent) ?? null,
    discountDrinkPercent: num(raw.discountDrinkPercent ?? raw.discount_drink_percent) ?? null,
    discountTotalPercentAmount: num(raw.discountTotalPercentAmount ?? raw.discount_total_percent_amount) ?? null,
    discountFoodPercentAmount: num(raw.discountFoodPercentAmount ?? raw.discount_food_percent_amount) ?? null,
    discountDrinkPercentAmount: num(raw.discountDrinkPercentAmount ?? raw.discount_drink_percent_amount) ?? null,
    guestCount: num(raw.guestCount ?? raw.guest_count),
    covers: num(raw.covers ?? raw.guestCount ?? raw.guest_count),
    openedAt: str(raw.openedAt ?? raw.opened_at),
    closedAt: str(
      raw.closedAt
        ?? raw.closed_at
        ?? raw.completedAt
        ?? raw.completed_at
        ?? raw.timestamp,
    ),
    durationMinutes: num(raw.durationMinutes ?? raw.duration_minutes),
    staffId: coalesceStr(
      refId(raw.staffId),
      refId(raw.staff),
      str(raw.staff_id),
      primary?.staffId,
    ),
    staffName: coalesceStr(
      refName(raw.staffName),
      refName(raw.staff),
      refName(raw.staffId),
      str(raw.staff_name),
      primary?.staffName,
    ),
    staffRole: coalesceStr(
      refRole(raw.staffRole),
      refRole(raw.staff),
      refRole(raw.staffId),
      str(raw.staff_role),
      primary?.staffRole,
    ),
    openedByStaffId: coalesceStr(
      refId(raw.openedByStaffId),
      refId(raw.openedBy),
      refId(raw.opened_by),
      str(raw.opened_by_staff_id),
    ),
    openedByStaffName: coalesceStr(
      refName(raw.openedByStaffName),
      refName(raw.openedBy),
      refName(raw.opened_by),
      str(raw.opened_by_staff_name),
      str(raw.openedByName),
      str(raw.opened_by_name),
    ),
    openedByStaffRole: coalesceStr(
      refRole(raw.openedByStaffRole),
      refRole(raw.openedBy),
      str(raw.opened_by_staff_role),
    ),
    cashierId: coalesceStr(refId(raw.cashierId), refId(raw.cashier), str(raw.cashier_id), primary?.staffId),
    cashierName: coalesceStr(
      refName(raw.cashierName),
      refName(raw.cashier),
      str(raw.cashier_name),
      primary?.staffName,
    ),
    roomNumber: str(raw.roomNumber ?? raw.room_number) ?? null,
    cardName: str(raw.cardName ?? raw.card_name) ?? null,
    cardNumber: str(raw.cardNumber ?? raw.card_number) ?? null,
    tip: num(raw.tip ?? raw.tips) ?? primary?.tip ?? null,
    cashTendered: num(raw.cashTendered ?? raw.cash_tendered) ?? null,
    changeAmount: num(raw.changeAmount ?? raw.change_amount ?? raw.change),
    legacyPayment: bool(raw.legacyPayment ?? raw.legacy_payment),
    time: str(
      raw.time
        ?? raw.closedAt
        ?? raw.closed_at
        ?? raw.completedAt
        ?? raw.completed_at
        ?? raw.timestamp
        ?? primary?.closedAt
        ?? primary?.time,
    ),
    split: (raw.split as AnalyticsTransactionSplitPart[] | null) ?? null,
    merge: (raw.merge as AnalyticsTransactionMergeInfo | null) ?? null,
    merges: mapMerges(raw.merges) ?? legacyMergeToRecords(raw.merge as AnalyticsTransactionMergeInfo | null),
    splits: mapSplitSessions(raw.splits),
    transfers: mapTransfers(raw.transfers),
    hasMerge: bool(raw.hasMerge ?? raw.has_merge),
    hasSplit: bool(raw.hasSplit ?? raw.has_split),
    hasTransfer: bool(raw.hasTransfer ?? raw.has_transfer),
    items: mapItems(raw.items),
    payments,
    receiptUrl: str(raw.receiptUrl ?? raw.receipt_url),
    deposit: num(raw.deposit ?? raw.depositAmount ?? raw.deposit_amount) ?? primary?.deposit ?? undefined,
    depositMethod: str(raw.depositMethod ?? raw.deposit_method) ?? primary?.depositMethod ?? null,
    amountDue: num(raw.amountDue ?? raw.amount_due) ?? primary?.amountDue ?? undefined,
  };

  return detail;
}

/** Combine two detail payloads (analytics + orders/details) without dropping merge/split history. */
export function mergeOrderDetailLayers(
  base: AnalyticsTransactionDetail,
  overlay: AnalyticsTransactionDetail,
  paymentId: string,
): AnalyticsTransactionDetail {
  const merges = (overlay.merges?.length ? overlay.merges : base.merges) ?? [];
  const splits = (overlay.splits?.length ? overlay.splits : base.splits) ?? [];
  const transfers = (overlay.transfers?.length ? overlay.transfers : base.transfers) ?? [];
  const items = overlay.items?.length ? overlay.items : (base.items ?? []);
  const payments = overlay.payments?.length ? overlay.payments : base.payments;

  const orderOpenerId = coalesceStr(overlay.openedByStaffId, base.openedByStaffId);
  const orderOpenerName = coalesceStr(overlay.openedByStaffName, base.openedByStaffName);
  const orderOpenerRole = coalesceStr(overlay.openedByStaffRole, base.openedByStaffRole);

  const payStaffId = coalesceStr(
    overlay.cashierId,
    base.cashierId,
    overlay.staffId,
    base.staffId,
    primaryPaymentStaffId(overlay, paymentId),
    primaryPaymentStaffId(base, paymentId),
  );
  const payStaffName = coalesceStr(
    overlay.cashierName,
    base.cashierName,
    overlay.staffName,
    base.staffName,
    primaryPaymentStaffName(overlay, paymentId),
    primaryPaymentStaffName(base, paymentId),
  );
  const payStaffRole = coalesceStr(overlay.staffRole, base.staffRole, primaryPaymentStaffRole(overlay, paymentId), primaryPaymentStaffRole(base, paymentId));

  return {
    ...base,
    ...overlay,
    paymentId,
    items,
    payments,
    merges,
    splits,
    transfers,
    cardName: coalesceStr(overlay.cardName ?? undefined, base.cardName ?? undefined) ?? null,
    cardNumber: coalesceStr(overlay.cardNumber ?? undefined, base.cardNumber ?? undefined) ?? null,
    tip: overlay.tip ?? base.tip ?? null,
    discount: overlay.discount ?? base.discount,
    discountTotal: overlay.discountTotal ?? base.discountTotal ?? null,
    discountFood: overlay.discountFood ?? base.discountFood ?? null,
    discountDrink: overlay.discountDrink ?? base.discountDrink ?? null,
    discountItems: overlay.discountItems ?? base.discountItems ?? null,
    discountTotalPercent: overlay.discountTotalPercent ?? base.discountTotalPercent ?? null,
    discountFoodPercent: overlay.discountFoodPercent ?? base.discountFoodPercent ?? null,
    discountDrinkPercent: overlay.discountDrinkPercent ?? base.discountDrinkPercent ?? null,
    discountTotalPercentAmount: overlay.discountTotalPercentAmount ?? base.discountTotalPercentAmount ?? null,
    discountFoodPercentAmount: overlay.discountFoodPercentAmount ?? base.discountFoodPercentAmount ?? null,
    discountDrinkPercentAmount: overlay.discountDrinkPercentAmount ?? base.discountDrinkPercentAmount ?? null,
    merge: overlay.merge ?? base.merge,
    split: overlay.split ?? base.split,
    hasMerge: overlay.hasMerge ?? base.hasMerge ?? merges.length > 0,
    hasSplit:
      (overlay.hasSplit ?? base.hasSplit ?? splits.length > 0)
      || !!(overlay.split?.length || base.split?.length),
    hasTransfer: overlay.hasTransfer ?? base.hasTransfer ?? transfers.length > 0,
    openedByStaffId: orderOpenerId ?? base.openedByStaffId,
    openedByStaffName: orderOpenerName ?? base.openedByStaffName,
    openedByStaffRole: orderOpenerRole ?? base.openedByStaffRole,
    cashierId: payStaffId,
    cashierName: payStaffName,
    staffId: payStaffId,
    staffName: payStaffName,
    staffRole: payStaffRole ?? orderOpenerRole,
  };
}

function primaryPaymentStaffId(detail: AnalyticsTransactionDetail, paymentId: string): string | undefined {
  const p = detail.payments?.find(x => x.paymentId === paymentId) ?? detail.payments?.[0];
  return p?.staffId;
}

function primaryPaymentStaffName(detail: AnalyticsTransactionDetail, paymentId: string): string | undefined {
  const p = detail.payments?.find(x => x.paymentId === paymentId) ?? detail.payments?.[0];
  return p?.staffName;
}

function primaryPaymentStaffRole(detail: AnalyticsTransactionDetail, paymentId: string): string | undefined {
  const p = detail.payments?.find(x => x.paymentId === paymentId) ?? detail.payments?.[0];
  return p?.staffRole;
}
