'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X, Eye, Clock, Users, MapPin, CreditCard, SplitSquareHorizontal, Merge, ArrowLeftRight,
  Loader2, AlertCircle, Receipt, Info,
} from 'lucide-react';
import { analyticsApi, configApi, ordersApi, paymentsApi } from '@/lib/api/client';
import { visibleTableLabel } from '@/lib/tableName';
import { entDisplayLabel, isEntMethod } from '@/lib/entPayment';
import { mergeOrderDetailLayers, normalizeOrderDetailResponse } from '@/lib/api/paymentDetailMapper';
import { aggregateSalesFromLineItems, checkPaymentLabel, collectedTenders, compactMethodName } from '@/app/reports/reportDocumentHelpers';
import { billedLineTotal, lineFreeQty } from '@/lib/orderFree';
import { formatSetContents, setItemsSignature } from '@/lib/menuSet';
import type { OrderSetItem } from '@/lib/api/types';
import { useAuthRole } from '@/hooks/useAuthUser';
import { canViewAudit } from '@/lib/navRoles';
import AuditHistoryPanel from '@/app/audit/AuditHistoryPanel';
import type {
  AnalyticsTransactionDetail,
  AnalyticsTransactionSplitPart,
  OrderMergeRecord,
  OrderDetailsPayment,
  OrderSplitSession,
  OrderItem,
  OrderTransferRecord,
} from '@/lib/api/types';
function cleanItemName(name?: string | null): string {
  return String(name ?? '').replace(/\s*[·•]\s*FREE\s*$/i, '').trim();
}

function mergeSameDetailItems(items: OrderItem[]) {
  const map = new Map<string, {
    key: string;
    qty: number;
    freeQty: number;
    name: string;
    khmerName?: string | null;
    size?: string;
    notes?: string;
    unitPrice: number;
    amount: number;
    status: string;
    whollyFree: boolean;
    voidReason?: string;
    voidedByStaffName?: string;
    voidedAt?: string;
    setItems: OrderSetItem[] | null;
  }>();

  for (const it of items) {
    const name = cleanItemName(it.name) || 'Item';
    const size = String(it.size ?? '').trim();
    const menuItemId = String(it.menuItemId ?? '').trim();
    const unitPrice = Number(it.unitPrice ?? 0);
    const note = String(it.notes ?? '').trim();
    const voided = it.status === 'Voided';
    const setSig = setItemsSignature(it.setItems);
    const key = voided
      ? `void:${it.id}`
      : menuItemId
        ? `mid:${menuItemId}|${size.toLowerCase()}|${unitPrice.toFixed(2)}|${note.toLowerCase()}|${setSig}`
        : `lbl:${name.toLowerCase()}|${size.toLowerCase()}|${unitPrice.toFixed(2)}|${note.toLowerCase()}|${setSig}`;
    const qty = Number(it.qty) || 0;
    const freeQty = lineFreeQty(it);
    const amount = billedLineTotal(it);
    const prev = map.get(key);
    if (prev) {
      prev.qty += qty;
      prev.freeQty += freeQty;
      prev.amount += amount;
      if (!prev.khmerName?.trim() && it.khmerName?.trim()) prev.khmerName = it.khmerName;
      if (it.status && it.status !== prev.status) prev.status = it.status;
    } else {
      map.set(key, {
        key,
        qty,
        freeQty,
        name,
        khmerName: it.khmerName,
        size: size || undefined,
        notes: note || undefined,
        unitPrice,
        amount,
        status: it.status || '—',
        whollyFree: false,
        voidReason: it.voidReason,
        voidedByStaffName: it.voidedByStaffName,
        voidedAt: it.voidedAt,
        setItems: it.setItems?.length ? it.setItems : null,
      });
    }
  }

  return Array.from(map.values()).map((row) => ({
    ...row,
    whollyFree: row.freeQty > 0 && row.freeQty >= row.qty,
  }));
}

function personName(value?: string | null): string {
  const name = value?.trim();
  return name || '—';
}

function fmtWhen(iso?: string): string {
  if (!iso) return '—';
  if (!iso.includes('T') && !iso.includes('-')) return iso;
  try {
    return new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'medium' });
  } catch {
    return iso;
  }
}

function payName(method?: string | null, entType?: string | null, methodLabel?: string | null): string {
  if (isEntMethod(method) || entType || isEntMethod(methodLabel)) {
    return entDisplayLabel(methodLabel || method, entType);
  }
  const m = (method ?? '').trim().toLowerCase();
  if (m.includes('qr')) return 'QR';
  if (m.includes('room')) return 'Room';
  if (m.includes('cash')) return 'Cash';
  if (m.includes('card')) return 'Card';
  return method?.trim() || '—';
}

function paymentMethodLabel(txn: AnalyticsTransactionDetail): string {
  return checkPaymentLabel(txn);
}

function cardDetailSuffix(cardName?: string | null, cardNumber?: string | null): string {
  const parts: string[] = [];
  if (cardName?.trim()) parts.push(cardName.trim());
  if (cardNumber?.trim()) parts.push(`Txn ${cardNumber.trim()}`);
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

/** Row data from Reports list — used if detail APIs fail */
export interface OrderListSnapshot {
  amount: number;
  method: string;
  time: string;
  staff: string;
  tableLabel: string;
  cardName?: string | null;
  cardNumber?: string | null;
}

interface OrderDetailModalProps {
  paymentId: string;
  orderIdHint?: string;
  tableLabel?: string;
  listSnapshot?: OrderListSnapshot;
  onClose: () => void;
}

export default function OrderDetailModal({
  paymentId,
  orderIdHint,
  tableLabel,
  listSnapshot,
  onClose,
}: OrderDetailModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [txn, setTxn] = useState<AnalyticsTransactionDetail | null>(null);
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [timezone, setTimezone] = useState('Asia/Phnom_Penh');
  const role = useAuthRole();
  const showAudit = canViewAudit(role);

  useEffect(() => {
    if (!showAudit) return;
    let cancelled = false;
    configApi.get()
      .then((cfg) => {
        if (!cancelled && cfg?.timezone) setTimezone(String(cfg.timezone));
      })
      .catch(() => { /* keep default */ });
    return () => { cancelled = true; };
  }, [showAudit]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      setLoadNote(null);
      setTxn(null);

      let analyticsError: string | null = null;

      try {
        const detail = await analyticsApi.getTransaction(paymentId);
        if (cancelled) return;
        let merged = detail;
        if (detail.legacyPayment) {
          setLoadNote(
            'This is an older payment — item lines were not saved at checkout. Totals and staff still come from the payment record.',
          );
        }
        const oid = detail.orderId ?? orderIdHint;
        if (oid && !detail.legacyPayment) {
          try {
            const od = await ordersApi.getDetails(oid);
            if (!cancelled) {
              const overlay = normalizeOrderDetailResponse(od as unknown as Record<string, unknown>);
              merged = mergeOrderDetailLayers(detail, overlay, paymentId);
            }
          } catch {
            /* analytics payload is enough */
          }
        }
        if (listSnapshot?.staff && !merged.cashierName && !merged.staffName) {
          merged = { ...merged, cashierName: listSnapshot.staff, staffName: listSnapshot.staff };
        }
        setTxn(merged);
        return;
      } catch (err) {
        if (cancelled) return;
        analyticsError = err instanceof Error ? err.message : 'Failed to load payment detail';
      }

      if (orderIdHint) {
        try {
          const od = await ordersApi.getDetails(orderIdHint);
          if (cancelled) return;
          setTxn(normalizeOrderDetailResponse({ ...od, paymentId } as unknown as Record<string, unknown>));
          setLoadNote(null);
          return;
        } catch {
          /* receipt next */
        }
      }

      try {
        const receipt = await paymentsApi.getReceipt(paymentId);
        if (cancelled) return;
        setTxn(normalizeOrderDetailResponse({
          ...(receipt as unknown as Record<string, unknown>),
          paymentId,
          changeAmount: receipt.change ?? receipt.changeAmount,
        }));
        setLoadNote(null);
        return;
      } catch {
        /* list snapshot */
      }

      if (listSnapshot) {
        if (cancelled) return;
        setTxn({
          paymentId,
          tableId: '',
          tableLabel: listSnapshot.tableLabel || tableLabel || '—',
          method: listSnapshot.method,
          amount: listSnapshot.amount,
          total: listSnapshot.amount,
          time: listSnapshot.time,
          cashierName: listSnapshot.staff,
          staffName: listSnapshot.staff,
          cardName: listSnapshot.cardName,
          cardNumber: listSnapshot.cardNumber,
        });
        setLoadNote('Showing summary from the reports list.');
        return;
      }

      if (!cancelled) {
        setError(analyticsError ?? 'Payment detail could not be loaded.');
        setLoadNote(null);
      }
    })().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [paymentId, orderIdHint, tableLabel, listSnapshot]);

  const items = txn?.items ?? [];
  const detailLines = useMemo(() => mergeSameDetailItems(items), [items]);
  const soldMix = useMemo(() => aggregateSalesFromLineItems(items, undefined), [items]);
  const displayTotal = txn?.total ?? txn?.amount ?? 0;
  const tenderSlices = txn ? collectedTenders(txn) : [];
  const depositSlice = tenderSlices.find((slice) => slice.deposit);
  const remainingSlices = tenderSlices.filter((slice) => !slice.deposit);
  const amountDue = Number(txn?.amountDue)
    || remainingSlices.reduce((sum, slice) => sum + slice.amount, 0);
  const legacySplitParts = txn?.split;
  const mergeRecords = txn?.merges ?? [];
  const splitSessions = txn?.splits ?? [];
  const transferRecords = txn?.transfers ?? [];
  const showMergeHistory = txn?.hasMerge || mergeRecords.length > 0;
  const showSplitHistory =
    txn?.hasSplit || splitSessions.length > 0 || !!(legacySplitParts && legacySplitParts.length > 0);
  const showTransferHistory = txn?.hasTransfer || transferRecords.length > 0;
  const payments = txn?.payments ?? [];
  const shownTable = visibleTableLabel(txn?.tableLabel) || visibleTableLabel(tableLabel) || '—';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-6xl max-h-[94vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
              <Eye size={16} className="text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground">Order / Payment Detail</h2>
              <p className="text-sm text-muted-foreground">
                {shownTable}
                {txn?.orderId ? ` · Order ${txn.orderId}` : ''}
              </p>
              {(showMergeHistory || showSplitHistory || showTransferHistory) && (
                <div className="flex flex-wrap gap-1 mt-1">
                  {showTransferHistory && (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/25">
                      Table change
                    </span>
                  )}
                  {showMergeHistory && (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-400 border border-violet-500/25">
                      Merge
                    </span>
                  )}
                  {showSplitHistory && (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/25">
                      Split bill
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/40"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-sm">
          {loading && (
            <div className="flex flex-col items-center justify-center py-12 gap-2 text-muted-foreground">
              <Loader2 size={22} className="animate-spin text-primary" />
              Loading detail…
            </div>
          )}

          {txn?.legacyPayment && !loading && (
            <p className="text-[10px] text-sky-400/95 bg-sky-500/10 border border-sky-500/25 rounded-lg px-3 py-2 flex gap-2">
              <Info size={14} className="shrink-0 mt-0.5" />
              <span>Older payment — item lines were not saved at checkout. Newer payments keep full order history.</span>
            </p>
          )}

          {loadNote && !error && !txn?.legacyPayment && (
            <p className="text-[10px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
              {loadNote}
            </p>
          )}

          {error && !loading && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-400">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">{error}</p>
              </div>
            </div>
          )}

          {!loading && !error && txn && (
            <>
              <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2">
                <InfoChip
                  icon={<CreditCard size={12} />}
                  label="Payment"
                  value={paymentMethodLabel(txn)}
                />
                <InfoChip icon={<Clock size={12} />} label="Closed at" value={fmtWhen(txn.closedAt ?? txn.time)} />
                <InfoChip
                  icon={<Users size={12} />}
                  label="Opened by"
                  value={personName(txn.openedByStaffName)}
                />
                <InfoChip
                  icon={<Users size={12} />}
                  label="Closed by"
                  value={personName(txn.cashierName || txn.staffName)}
                />
                <InfoChip icon={<MapPin size={12} />} label="Table" value={shownTable} />
                {txn.status ? (
                  <InfoChip icon={<Receipt size={12} />} label="Status" value={txn.status} />
                ) : null}
                {txn.zoneLabel && (
                  <InfoChip icon={<MapPin size={12} />} label="Zone" value={txn.zoneLabel} />
                )}
                {txn.orderTypeName ? (
                  <InfoChip icon={<Receipt size={12} />} label="Order type" value={txn.orderTypeName} />
                ) : null}
                {(txn.guestCount != null || txn.covers != null) && (
                  <InfoChip
                    icon={<Users size={12} />}
                    label="Guests"
                    value={String(txn.guestCount ?? txn.covers)}
                  />
                )}
                {payments.length <= 1 && txn.cardNumber?.trim() && (
                  <InfoChip icon={<CreditCard size={12} />} label="Txn #" value={txn.cardNumber.trim()} />
                )}
              </section>

              {(txn.openedAt || txn.closedAt) && (
                <section className="rounded-xl border border-border bg-muted/10 p-3 space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Table session</p>
                  <p><span className="text-muted-foreground">Opened:</span> {fmtWhen(txn.openedAt)}</p>
                  <p><span className="text-muted-foreground">Closed:</span> {fmtWhen(txn.closedAt)}</p>
                  {txn.durationMinutes != null && (
                    <p><span className="text-muted-foreground">Duration:</span> {txn.durationMinutes} min</p>
                  )}
                </section>
              )}

              {(txn.subtotal != null || txn.serviceCharge != null || txn.vat != null || displayTotal > 0) && (
                <section className="rounded-xl border border-border bg-muted/10 p-3 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Totals</p>
                  <Line label="Subtotal" value={txn.subtotal} />
                  {(txn.foodSubtotal ?? 0) > 0 && <Line label="Food" value={txn.foodSubtotal} />}
                  {(txn.drinkSubtotal ?? 0) > 0 && <Line label="Drink" value={txn.drinkSubtotal} />}
                  {(soldMix.set > 0 || soldMix.setQty > 0) && (
                    <Line label={`SET (${Math.round(soldMix.setQty)})`} value={soldMix.set} />
                  )}
                  <Line label="Service charge" value={txn.serviceCharge} />
                  <Line label="VAT" value={txn.vat} />
                  {(txn.discountTotal ?? 0) > 0 && <Line label="Discount total" value={-(txn.discountTotal ?? 0)} />}
                  {(txn.discountTotalPercentAmount ?? 0) > 0 && (
                    <Line label={`Discount total ${txn.discountTotalPercent ?? 0}%`} value={-(txn.discountTotalPercentAmount ?? 0)} />
                  )}
                  {(txn.discountFood ?? 0) > 0 && <Line label="Discount food" value={-(txn.discountFood ?? 0)} />}
                  {(txn.discountFoodPercentAmount ?? 0) > 0 && (
                    <Line label={`Discount food ${txn.discountFoodPercent ?? 0}%`} value={-(txn.discountFoodPercentAmount ?? 0)} />
                  )}
                  {(txn.discountDrink ?? 0) > 0 && <Line label="Discount drink" value={-(txn.discountDrink ?? 0)} />}
                  {(txn.discountDrinkPercentAmount ?? 0) > 0 && (
                    <Line label={`Discount drink ${txn.discountDrinkPercent ?? 0}%`} value={-(txn.discountDrinkPercentAmount ?? 0)} />
                  )}
                  {(txn.discountItems ?? 0) > 0 && <Line label="Disc. Items" value={-(txn.discountItems ?? 0)} />}
                  {(txn.discount ?? 0) > 0
                    && !(txn.discountTotal || txn.discountFood || txn.discountDrink || txn.discountItems)
                    && <Line label="Discount" value={-(txn.discount ?? 0)} />}
                  <Line label="Total" value={displayTotal} bold />
                  {depositSlice ? (
                    <Line label={`Deposit ${compactMethodName(depositSlice.method)}`} value={-depositSlice.amount} />
                  ) : null}
                  {depositSlice ? (
                    <Line label="Amount due" value={amountDue} bold />
                  ) : null}
                  {(txn.tip ?? 0) > 0 && <Line label="Tip" value={txn.tip} />}
                </section>
              )}

              {(tenderSlices.length > 0 || payments.length > 0) && (
                <section className="rounded-xl border border-border bg-muted/10 p-3 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Tenders
                  </p>
                  <div className="space-y-1.5">
                    {(tenderSlices.length > 0 ? tenderSlices : payments.map((p) => ({
                      method: p.method,
                      amount: Number(p.amount) || 0,
                      deposit: false,
                      cardName: p.cardName,
                      entType: p.entType,
                    }))).map((slice, index) => {
                      const pay = payments.find((p) => (p.method || '').toLowerCase().includes((slice.method || '').toLowerCase().split(' ')[0]))
                        ?? payments[index];
                      const note = !slice.deposit && pay
                        ? [
                            (pay.cashTendered ?? 0) > 0 ? `handed $${Number(pay.cashTendered).toFixed(2)}` : '',
                            (pay.change ?? 0) > 0 ? `change $${Number(pay.change).toFixed(2)}` : '',
                            pay.roomNumber ? `room ${pay.roomNumber}` : '',
                          ].filter(Boolean).join(' · ')
                        : '';
                      return (
                        <div
                          key={`${slice.method}-${index}`}
                          className={`flex items-baseline justify-between gap-3 rounded-lg px-3 py-2 ${
                            slice.deposit
                              ? 'border border-amber-500/25 bg-amber-500/10'
                              : 'border border-border bg-background/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className={`font-medium ${slice.deposit ? 'text-amber-400' : 'text-foreground'}`}>
                              {compactMethodName(slice.method, { deposit: slice.deposit, cardName: slice.cardName, entType: slice.entType })}
                            </p>
                            {note ? <p className="text-[11px] text-muted-foreground">{note}</p> : null}
                          </div>
                          <span className="font-semibold tabular-nums shrink-0">${slice.amount.toFixed(2)}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {showTransferHistory && transferRecords.length === 0 && (
                <p className="text-[10px] text-violet-300/90 italic">Table change on this check; event details may be empty for older orders.</p>
              )}

              {showTransferHistory && transferRecords.length > 0 && (
                <section className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3 space-y-2">
                  <p className="flex items-center gap-1.5 text-violet-300 font-semibold">
                    <ArrowLeftRight size={12} /> Table changes ({transferRecords.length})
                  </p>
                  {transferRecords.map((tr, i) => (
                    <TransferRecordRow key={`xfer-${i}-${tr.time ?? tr.transferredAt ?? i}`} record={tr} />
                  ))}
                </section>
              )}

              {showMergeHistory && mergeRecords.length === 0 && (
                <p className="text-[10px] text-violet-400/90 italic">Merge recorded on this check; line-level history may be empty for older orders.</p>
              )}

              {showMergeHistory && mergeRecords.length > 0 && (
                <section className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3 space-y-2">
                  <p className="flex items-center gap-1.5 text-violet-400 font-semibold">
                    <Merge size={12} /> Table merges ({mergeRecords.length})
                  </p>
                  {mergeRecords.map((m, i) => (
                    <MergeRecordRow key={`merge-${i}-${m.time ?? m.mergedAt ?? i}`} record={m} />
                  ))}
                </section>
              )}

              {showSplitHistory && splitSessions.length === 0 && !(legacySplitParts?.length) && (
                <p className="text-[10px] text-cyan-400/90 italic">Split bill on this check; session details may be empty for older orders.</p>
              )}

              {showSplitHistory && splitSessions.length > 0 && (
                <section className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3 space-y-2">
                  <p className="flex items-center gap-1.5 text-cyan-400 font-semibold">
                    <SplitSquareHorizontal size={12} /> Split sessions ({splitSessions.length})
                  </p>
                  {splitSessions.map((s, i) => (
                    <SplitSessionRow
                      key={`split-sess-${i}-${s.time ?? i}`}
                      session={s}
                      payments={payments}
                      legacyParts={legacySplitParts}
                    />
                  ))}
                </section>
              )}

              {showSplitHistory && splitSessions.length === 0 && legacySplitParts && legacySplitParts.length > 0 && (
                <section className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3 space-y-2">
                  <p className="flex items-center gap-1.5 text-cyan-400 font-semibold">
                    <SplitSquareHorizontal size={12} /> Split bill ({legacySplitParts.length} parts)
                  </p>
                  {legacySplitParts.map((s, i) => (
                    <LegacySplitPartRow key={`split-legacy-${i}`} part={s} />
                  ))}
                </section>
              )}

              {detailLines.length > 0 ? (
                <section>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                    Line items ({detailLines.length})
                  </p>
                  <div className="rounded-xl border border-border overflow-x-auto">
                    <table className="w-full min-w-[42rem] text-sm">
                      <thead className="bg-muted/30 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Qty</th>
                          <th className="px-3 py-2 font-semibold">Free qty</th>
                          <th className="px-3 py-2 font-semibold">Item</th>
                          <th className="px-3 py-2 font-semibold">Size</th>
                          <th className="px-3 py-2 font-semibold">Note</th>
                          <th className="px-3 py-2 font-semibold text-right">Unit</th>
                          <th className="px-3 py-2 font-semibold text-right">Amount</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {detailLines.map((it) => (
                          <tr key={it.key}>
                            <td className="px-3 py-2 tabular-nums align-top">{it.qty}</td>
                            <td className="px-3 py-2 tabular-nums align-top">
                              {it.freeQty ? (
                                <span className="font-semibold text-emerald-500">{it.freeQty}</span>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2 align-top">
                              <p className="font-medium text-foreground">
                                {it.setItems?.length ? (
                                  <span className="mr-1.5 inline-flex align-middle text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border border-pink-500/30 bg-pink-500/10 text-pink-500">
                                    SET
                                  </span>
                                ) : null}
                                {it.name}
                                {it.whollyFree ? (
                                  <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-emerald-500">FREE</span>
                                ) : null}
                              </p>
                              {it.khmerName?.trim() ? (
                                <p className="text-sm text-primary">{it.khmerName}</p>
                              ) : null}
                              {it.setItems?.length ? (
                                <ul className="mt-1.5 pl-3 border-l border-border/70 space-y-0.5">
                                  {formatSetContents(it.setItems, it.qty).map((line, i) => (
                                    <li key={`${line}-${i}`} className="text-[11px] text-muted-foreground leading-snug">
                                      {line}
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                              {(it.voidReason || it.voidedByStaffName || it.voidedAt) ? (
                                <p className="text-xs text-rose-400">
                                  Void{it.voidReason ? `: ${it.voidReason}` : ''}
                                  {it.voidedByStaffName ? ` · ${it.voidedByStaffName}` : ''}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-3 py-2 align-top break-words">{it.size?.trim() || '—'}</td>
                            <td className="px-3 py-2 align-top break-words">{it.notes?.trim() || '—'}</td>
                            <td className="px-3 py-2 text-right tabular-nums align-top">${Number(it.unitPrice).toFixed(2)}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums align-top">
                              ${it.amount.toFixed(2)}
                            </td>
                            <td className="px-3 py-2 align-top">{it.status || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : !txn.legacyPayment ? (
                <p className="text-sm text-muted-foreground italic">No line items on this record.</p>
              ) : null}

              {txn.orderId ? (
                <p className="text-[11px] text-muted-foreground">Order {txn.orderId}</p>
              ) : null}

              {showAudit && (txn.orderId || orderIdHint) ? (
                <AuditHistoryPanel orderId={txn.orderId || orderIdHint} timezone={timezone} />
              ) : null}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-border bg-muted/10">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function transferTableLine(t: OrderTransferRecord): string {
  const from = visibleTableLabel(t.sourceTableLabel) || '—';
  const to = visibleTableLabel(t.targetTableLabel) || '—';
  return `${from} → ${to}`;
}

function TransferRecordRow({ record }: { record: OrderTransferRecord }) {
  const staff = record.staffName;
  return (
    <div className="rounded-lg border border-violet-500/20 bg-background/40 px-3 py-2 space-y-0.5">
      <p className="font-medium text-foreground">{transferTableLine(record)}</p>
      <p className="text-muted-foreground">{fmtWhen(record.time ?? record.transferredAt)}</p>
      {record.guests != null && record.guests > 0 && (
        <p className="text-muted-foreground">{record.guests} guest{record.guests === 1 ? '' : 's'}</p>
      )}
      {staff && (
        <p className="text-muted-foreground">
          By {staff}{record.staffRole ? ` · ${record.staffRole}` : ''}
        </p>
      )}
    </div>
  );
}

function mergeTableLine(m: OrderMergeRecord): string {
  const from = visibleTableLabel(m.sourceTableLabel) || '—';
  const to = visibleTableLabel(m.targetTableLabel) || '—';
  return `${from} → ${to}`;
}

function MergeRecordRow({ record }: { record: OrderMergeRecord }) {
  const moved = record.itemsMoved ?? record.itemCount;
  const staff = record.staffName ?? record.mergedByName;
  return (
    <div className="rounded-lg border border-violet-500/20 bg-background/40 px-3 py-2 space-y-0.5">
      <p className="font-medium text-foreground">{mergeTableLine(record)}</p>
      <p className="text-muted-foreground">{fmtWhen(record.time ?? record.mergedAt)}</p>
      {moved != null && moved > 0 && (
        <p className="text-muted-foreground">{moved} item{moved === 1 ? '' : 's'} moved</p>
      )}
      {staff && (
        <p className="text-muted-foreground">
          By {staff}{record.staffRole ? ` · ${record.staffRole}` : ''}
        </p>
      )}
    </div>
  );
}

function formatPayMethod(method?: string, entType?: string | null, methodLabel?: string | null): string {
  return payName(method, entType, methodLabel);
}

function SplitSessionRow({
  session,
  payments,
  legacyParts,
}: {
  session: OrderSplitSession;
  payments: OrderDetailsPayment[];
  legacyParts?: AnalyticsTransactionSplitPart[] | null;
}) {
  const count = session.splitCount ?? session.count;
  const ids = session.paymentIds ?? [];
  const partCount = ids.length || count || 0;

  return (
    <div className="rounded-lg border border-cyan-500/20 bg-background/40 px-3 py-2 space-y-2">
      <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
        <span className="font-medium text-foreground">
          {partCount > 0 ? `${partCount} payment${partCount === 1 ? '' : 's'}` : 'Split session'}
        </span>
        {session.total != null && (
          <span className="font-semibold tabular-nums">${session.total.toFixed(2)}</span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{fmtWhen(session.time ?? session.closedAt ?? session.splitAt)}</p>
      {ids.length > 0 ? (
        <ul className="space-y-1.5 pt-0.5">
          {ids.map((id, idx) => {
            const pay = payments.find(p => p.paymentId === id);
            const legacy = legacyParts?.[idx];
            const guest = pay?.guestLabel ?? legacy?.guestLabel ?? `Guest ${idx + 1}`;
            const method = formatPayMethod(
              pay?.method ?? legacy?.method,
              pay?.entType ?? legacy?.entType,
              pay?.methodLabel ?? legacy?.methodLabel,
            );
            const cardBits = cardDetailSuffix(
              pay?.cardName ?? legacy?.cardName,
              pay?.cardNumber ?? legacy?.cardNumber,
            );
            const amount = pay?.amount ?? legacy?.amount;
            return (
              <li
                key={id}
                title={id}
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md px-2 py-1.5 text-sm bg-muted/20 border border-transparent"
              >
                <span className="font-medium text-foreground min-w-[4.5rem]">{guest}</span>
                <span className="text-muted-foreground">{method}{cardBits}</span>
                {amount != null && (
                  <span className="font-semibold tabular-nums ml-auto">${Number(amount).toFixed(2)}</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : legacyParts && legacyParts.length > 0 ? (
        <ul className="space-y-1">
          {legacyParts.map((part, idx) => (
            <li key={`legacy-part-${idx}`} className="flex justify-between gap-2 text-sm">
              <span className="font-medium">{part.guestLabel}</span>
              <span className="text-muted-foreground">
                {formatPayMethod(part.method, part.entType, part.methodLabel)}{cardDetailSuffix(part.cardName, part.cardNumber)}
              </span>
              <span className="font-semibold tabular-nums">${Number(part.amount).toFixed(2)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function LegacySplitPartRow({ part }: { part: AnalyticsTransactionSplitPart }) {
  return (
    <div className="flex justify-between gap-2">
      <span>{part.guestLabel}</span>
      <span className="text-muted-foreground">
        {payName(part.method, part.entType, part.methodLabel)}{cardDetailSuffix(part.cardName, part.cardNumber)}
      </span>
      <span className="font-semibold">${Number(part.amount).toFixed(2)}</span>
    </div>
  );
}

function InfoChip({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/10 px-2.5 py-2 min-w-0">
      <p className="flex items-center gap-1 text-[10px] text-muted-foreground mb-0.5">{icon}{label}</p>
      <p className="text-foreground font-medium truncate" title={value}>{value}</p>
    </div>
  );
}

function Line({ label, value, bold }: { label: string; value?: number; bold?: boolean }) {
  if (value == null) return null;
  return (
    <div className={`flex justify-between ${bold ? 'font-bold text-foreground pt-1 border-t border-border/50' : 'text-muted-foreground'}`}>
      <span>{label}</span>
      <span className="tabular-nums">${Number(value).toFixed(2)}</span>
    </div>
  );
}
