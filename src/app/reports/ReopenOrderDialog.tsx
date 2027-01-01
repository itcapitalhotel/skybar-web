'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, RotateCcw, X } from 'lucide-react';
import { toast } from 'sonner';
import { configApi, ordersApi, orderTypesApi, paymentsApi } from '@/lib/api/client';
import { useAuthRole } from '@/hooks/useAuthUser';
import { hasAccess } from '@/lib/accessRules';
import { canViewAudit } from '@/lib/navRoles';
import AuditHistoryPanel from '@/app/audit/AuditHistoryPanel';
import type { EntType, OrderDetailsPayment, OrderDetailsResponse, OrderType, UpdateClosedOrderRequest } from '@/lib/api/types';
import EntTypePicker from '@/components/EntTypePicker';
import { entTypeFromLabel, FALLBACK_ENT_TYPES, isEntMethod, labelForEntType, normalizeEntTypes } from '@/lib/entPayment';

type PayMethod = 'cash' | 'card' | 'qr' | 'room' | 'ent';

interface FormState {
  paymentId: string;
  method: PayMethod;
  entType: string;
  cardName: string;
  cardNumber: string;
  cashTendered: string;
  roomNumber: string;
  tip: string;
  guestCount: string;
  orderTypeId: string;
  note: string;
  /** Local datetime-local value, yyyy-MM-ddTHH:mm */
  openedAt: string;
  closedAt: string;
}

const FALLBACK_ORDER_TYPES: OrderType[] = [
  { id: 'in-house', name: 'In House', sortOrder: 1, active: true },
  { id: 'walk-in', name: 'Walk In', sortOrder: 2, active: true },
];

const METHODS: { value: PayMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'qr', label: 'QR' },
  { value: 'room', label: 'Room' },
  { value: 'ent', label: 'ENT' },
];

function toMethod(raw?: string | null): PayMethod {
  const m = (raw ?? '').toLowerCase();
  if (m.includes('room')) return 'room';
  if (m.includes('card')) return 'card';
  if (m.includes('qr')) return 'qr';
  if (isEntMethod(raw)) return 'ent';
  return 'cash';
}

function moneyInput(n: number | null | undefined): string {
  if (n == null || Number.isNaN(Number(n))) return '';
  return Number(n).toFixed(2);
}

function sameMoney(a: string, b: string): boolean {
  const left = a.trim();
  const right = b.trim();
  if (left === right) return true;
  const na = left === '' ? null : Number(left);
  const nb = right === '' ? null : Number(right);
  if (na == null && nb == null) return true;
  if (na == null || nb == null || Number.isNaN(na) || Number.isNaN(nb)) return false;
  return Math.abs(na - nb) < 0.001;
}

function toDatetimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formFromDetail(detail: OrderDetailsResponse, paymentId: string, note: string): FormState {
  const payments = detail.payments ?? [];
  const payment = payments.find((p) => p.paymentId === paymentId) ?? payments[0];
  const closedSource = payment?.closedAt ?? payment?.paidAt ?? payment?.time ?? detail.closedAt;
  return {
    paymentId: payment?.paymentId ?? paymentId,
    method: toMethod(payment?.method ?? detail.method),
    entType: (payment?.entType ?? detail.entType ?? entTypeFromLabel(payment?.methodLabel ?? payment?.method ?? detail.methodLabel ?? detail.method)).trim(),
    cardName: (payment?.cardName ?? detail.cardName ?? '').trim(),
    cardNumber: (payment?.cardNumber ?? detail.cardNumber ?? '').trim(),
    cashTendered: moneyInput(payment?.cashTendered ?? detail.cashTendered),
    roomNumber: (payment?.roomNumber ?? detail.roomNumber ?? '').trim(),
    tip: moneyInput(payment?.tip ?? detail.tip),
    guestCount: detail.covers != null && detail.covers >= 0 ? String(detail.covers) : '',
    orderTypeId: detail.orderTypeId ?? '',
    note,
    openedAt: toDatetimeLocal(detail.openedAt),
    closedAt: toDatetimeLocal(closedSource),
  };
}

function buildPatch(
  form: FormState,
  base: FormState,
  split: boolean,
  amount: number,
  includeParty = true,
): UpdateClosedOrderRequest | 'empty' | string {
  const body: UpdateClosedOrderRequest = {};
  if (form.method !== base.method) body.method = form.method;

  if (form.method === 'ent') {
    const type = form.entType.trim();
    if (!type) return 'Select an ENT type: owner, hod, sale_marketing, photography, or jack';
    if (form.entType !== base.entType || body.method === 'ent') body.entType = type;
  }

  if (form.method === 'card') {
    if (form.cardName.trim() !== base.cardName.trim()) body.cardName = form.cardName.trim();
    if (form.cardNumber.trim() !== base.cardNumber.trim()) body.cardNumber = form.cardNumber.trim();
  }

  if (form.method === 'cash') {
    const next = form.cashTendered.trim();
    if (!sameMoney(next, base.cashTendered)) {
      const n = Number(next);
      if (!next || Number.isNaN(n)) return 'Enter the cash received.';
      if (n + 0.001 < amount) return `Cash received must cover $${amount.toFixed(2)}.`;
      body.cashTendered = Math.round(n * 100) / 100;
    } else if (body.method === 'cash') {
      const n = Number(next);
      if (!next || Number.isNaN(n) || n + 0.001 < amount) {
        return `Enter cash received of at least $${amount.toFixed(2)}.`;
      }
      body.cashTendered = Math.round(n * 100) / 100;
    }
  }

  if (form.method === 'room') {
    const room = form.roomNumber.trim();
    if (room !== base.roomNumber.trim()) body.roomNumber = room;
    else if (body.method === 'room' && !room) return 'Enter the room number.';
  }

  if (!sameMoney(form.tip, base.tip)) {
    const raw = form.tip.trim();
    const n = raw === '' ? 0 : Number(raw);
    if (Number.isNaN(n) || n < 0) return 'Tip must be zero or more.';
    body.tip = Math.round(n * 100) / 100;
  }

  if (includeParty) {
    const partyError = applyPartyFields(form, base, body);
    if (partyError) return partyError;

    const note = form.note.trim();
    if (note && note !== base.note.trim()) body.note = note;

    if (form.openedAt.trim() !== base.openedAt.trim()) {
      if (!form.openedAt.trim()) return 'Enter an opening time.';
      const opened = new Date(form.openedAt);
      if (Number.isNaN(opened.getTime())) return 'Opening time is not a valid date.';
      body.openedAt = opened.toISOString();
    }

    if (form.closedAt.trim() !== base.closedAt.trim()) {
      if (!form.closedAt.trim()) return 'Enter a closing time.';
      const closed = new Date(form.closedAt);
      if (Number.isNaN(closed.getTime())) return 'Closing time is not a valid date.';
      body.closedAt = closed.toISOString();
    }

    if (form.openedAt.trim() && form.closedAt.trim()) {
      const opened = new Date(form.openedAt);
      const closed = new Date(form.closedAt);
      if (!Number.isNaN(opened.getTime()) && !Number.isNaN(closed.getTime()) && opened.getTime() > closed.getTime()) {
        return 'Opening time must be before closing time.';
      }
    }
  }

  const changed = Object.keys(body);
  if (changed.length === 0) return 'empty';
  if (split) {
    if (!form.paymentId) return 'Choose which payment to correct.';
    body.paymentId = form.paymentId;
  }
  return body;
}

function applyPartyFields(
  form: FormState,
  base: FormState,
  body: UpdateClosedOrderRequest,
): string | null {
  if (form.guestCount.trim() !== base.guestCount.trim()) {
    const n = Number(form.guestCount.trim());
    if (!Number.isInteger(n) || n < 0) return 'Guest count must be 0 or more.';
    body.guestCount = n;
  }
  if (form.orderTypeId !== base.orderTypeId) {
    if (!form.orderTypeId) return 'Choose an order type.';
    body.orderTypeId = form.orderTypeId;
  }
  return null;
}

function methodDisplay(method?: string | null, entType?: string | null, methodLabel?: string | null): string {
  if (isEntMethod(method) || entType || isEntMethod(methodLabel)) {
    return methodLabel?.trim() || labelForEntType(entType);
  }
  const m = (method ?? '').trim().toLowerCase();
  if (m.includes('qr')) return 'QR';
  if (m.includes('room')) return 'Room';
  if (m.includes('cash')) return 'Cash';
  if (m.includes('card')) return 'Card';
  return method?.trim() || 'Payment';
}

function paymentLabel(payment: OrderDetailsPayment, index: number): string {
  const guest = payment.guestLabel?.trim();
  const method = methodDisplay(payment.method, payment.entType, payment.methodLabel);
  const amount = Number(payment.amount ?? 0).toFixed(2);
  return guest ? `${guest} · ${method} · $${amount}` : `Payment ${index + 1} · ${method} · $${amount}`;
}

export default function ReopenOrderDialog({
  orderId,
  orderLabel,
  tableLabel,
  paymentId,
  onClose,
  onChanged,
  onReopened,
}: {
  orderId: string;
  orderLabel: string;
  tableLabel: string;
  paymentId: string;
  onClose: () => void;
  onChanged: () => void;
  onReopened?: (tableId: string) => void;
}) {
  const [detail, setDetail] = useState<OrderDetailsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [forms, setForms] = useState<FormState[]>([]);
  const [baselines, setBaselines] = useState<FormState[]>([]);
  const [saving, setSaving] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [error, setError] = useState('');
  const [orderTypes, setOrderTypes] = useState<OrderType[]>(FALLBACK_ORDER_TYPES);
  const [entTypes, setEntTypes] = useState<EntType[]>(FALLBACK_ENT_TYPES);
  const [historyKey, setHistoryKey] = useState(0);
  const [timezone, setTimezone] = useState('Asia/Phnom_Penh');
  const role = useAuthRole();
  const showAudit = canViewAudit(role);
  const canReopen = hasAccess(role, 'pos.reopen');
  const canUpdatePaid = hasAccess(role, 'pos.update_paid');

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
    orderTypesApi.list()
      .then((list) => {
        if (cancelled) return;
        const active = list.filter((type) => type.active !== false && type.name?.trim());
        if (active.length > 0) setOrderTypes(active);
      })
      .catch(() => { /* keep In House and Walk In */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    paymentsApi.entTypes()
      .then((list) => {
        if (!cancelled) setEntTypes(normalizeEntTypes(list));
      })
      .catch(() => {
        if (!cancelled) setEntTypes(FALLBACK_ENT_TYPES);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    ordersApi.getDetails(orderId)
      .then((loaded) => {
        if (cancelled) return;
        const rows = loaded.payments?.length ? loaded.payments : [];
        const next = rows.length
          ? rows.map((payment) => formFromDetail(loaded, payment.paymentId, ''))
          : [formFromDetail(loaded, paymentId, '')];
        setDetail(loaded);
        setForms(next);
        setBaselines(next.map((row) => ({ ...row })));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not load this order.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, paymentId]);

  const payments = detail?.payments ?? [];

  const patchPayment = (index: number, partial: Partial<FormState>) => {
    setForms((current) => current.map((row, i) => (i === index ? { ...row, ...partial } : row)));
    setError('');
  };

  const patchShared = (partial: Partial<FormState>) => {
    setForms((current) => current.map((row) => ({ ...row, ...partial })));
    setError('');
  };

  const savePayment = async () => {
    if (!forms.length || !baselines.length || saving || reopening) return;
    setSaving(true);
    setError('');
    try {
      let partySent = false;
      let saved = 0;
      for (let i = 0; i < forms.length; i += 1) {
        const amount = Number(payments[i]?.amount ?? detail?.total ?? 0);
        const patch = buildPatch(forms[i], baselines[i], forms.length > 1, amount, !partySent);
        if (patch === 'empty') continue;
        if (typeof patch === 'string') {
          setError(patch);
          setSaving(false);
          return;
        }
        await ordersApi.updateClosed(orderId, patch);
        if (patch.guestCount != null || patch.orderTypeId || patch.note || patch.closedAt || patch.openedAt) partySent = true;
        saved += 1;
      }
      if (saved === 0) {
        setError('Change a field before saving. Only the fields you edit are sent.');
        return;
      }
      toast.success(`Payment updated on ${tableLabel}. The order stays closed.`);
      const loaded = await ordersApi.getDetails(orderId);
      const rows = loaded.payments?.length ? loaded.payments : [];
      const next = rows.length
        ? rows.map((payment) => formFromDetail(loaded, payment.paymentId, forms[0]?.note ?? ''))
        : [formFromDetail(loaded, paymentId, forms[0]?.note ?? '')];
      setDetail(loaded);
      setForms(next);
      setBaselines(next.map((row) => ({ ...row })));
      setHistoryKey((n) => n + 1);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the payment.');
    } finally {
      setSaving(false);
    }
  };

  const reopenOrder = async () => {
    const reason = reopenReason.trim();
    if (!reason) {
      setError('Write a reason to reopen this order.');
      return;
    }
    if (reopening || saving) return;
    const form = forms[0];
    const baseline = baselines[0];
    const party: UpdateClosedOrderRequest = {};
    if (form && baseline && canUpdatePaid) {
      const partyError = applyPartyFields(form, baseline, party);
      if (partyError) {
        setError(partyError);
        return;
      }
    }
    setReopening(true);
    setError('');
    try {
      if (canUpdatePaid && Object.keys(party).length > 0) {
        await ordersApi.updateClosed(orderId, party);
      }
      const reopened = await ordersApi.reopen(orderId, { reason });
      toast.success(`${tableLabel} is occupied again. Change the items, then pay once.`);
      setHistoryKey((n) => n + 1);
      onChanged();
      onReopened?.((reopened.tableId || detail?.tableId || '').trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reopen this order.');
    } finally {
      setReopening(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-lg max-h-[90vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
              <RotateCcw size={16} className="text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground truncate">Update {orderLabel}</h2>
              <p className="text-xs text-muted-foreground truncate">{tableLabel}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-muted text-muted-foreground" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 size={16} className="animate-spin" />
              Loading order…
            </div>
          ) : loadError ? (
            <p className="text-sm text-rose-400">{loadError}</p>
          ) : forms.length > 0 ? (
            <>
              {canReopen ? (
                <section className="space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reopen to change items</h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      The order goes back to active, {tableLabel} is occupied again, and the old payment is removed so it is not charged twice.
                      Change the items on the floor, then pay again. Write a reason. It is saved in Audit.
                    </p>
                  </div>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground">Reason</span>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={reopenReason}
                      onChange={(e) => { setReopenReason(e.target.value); setError(''); }}
                      placeholder="Why is this order reopening?"
                      className="field-input w-full resize-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => { void reopenOrder(); }}
                    disabled={reopening || saving || !reopenReason.trim()}
                    className="w-full h-9 rounded-lg bg-rose-600 text-white text-sm font-medium disabled:opacity-60"
                  >
                    {reopening ? 'Reopening…' : 'Reopen order'}
                  </button>
                </section>
              ) : null}

              {canUpdatePaid ? (
                <section className={`space-y-3 ${canReopen ? 'border-t border-border pt-4' : ''}`}>
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Correct payment</h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      The order stays closed. Every payment on this check is listed here.
                    </p>
                  </div>

                  {forms.map((form, index) => {
                    const amount = Number(payments[index]?.amount ?? detail?.total ?? 0);
                    return (
                      <div key={form.paymentId || index} className="rounded-xl border border-border bg-muted/10 p-3 space-y-3">
                        <p className="text-xs font-semibold text-foreground">
                          {payments[index] ? paymentLabel(payments[index], index) : `${methodDisplay(form.method)} · $${amount.toFixed(2)}`}
                        </p>
                        <label className="block space-y-1">
                          <span className="text-xs text-muted-foreground">Method</span>
                          <select
                            className="field-input w-full"
                            value={form.method}
                            onChange={(e) => patchPayment(index, { method: e.target.value as PayMethod })}
                          >
                            {METHODS.map((method) => (
                              <option key={method.value} value={method.value}>{method.label}</option>
                            ))}
                          </select>
                        </label>
                        {form.method === 'ent' ? (
                          <EntTypePicker
                            types={entTypes}
                            value={form.entType}
                            onChange={(id) => patchPayment(index, { entType: id })}
                          />
                        ) : null}
                        {form.method === 'card' ? (
                          <div className="grid grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="text-xs text-muted-foreground">Card name</span>
                              <input
                                className="field-input w-full"
                                value={form.cardName}
                                onChange={(e) => patchPayment(index, { cardName: e.target.value })}
                                placeholder="Visa"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-xs text-muted-foreground">Card number</span>
                              <input
                                className="field-input w-full"
                                value={form.cardNumber}
                                onChange={(e) => patchPayment(index, { cardNumber: e.target.value })}
                                placeholder="123456"
                              />
                            </label>
                          </div>
                        ) : null}
                        {form.method === 'cash' ? (
                          <label className="block space-y-1">
                            <span className="text-xs text-muted-foreground">Cash received</span>
                            <input
                              className="field-input w-full"
                              inputMode="decimal"
                              value={form.cashTendered}
                              onChange={(e) => patchPayment(index, { cashTendered: e.target.value })}
                              placeholder={amount.toFixed(2)}
                            />
                          </label>
                        ) : null}
                        {form.method === 'room' ? (
                          <label className="block space-y-1">
                            <span className="text-xs text-muted-foreground">Room number</span>
                            <input
                              className="field-input w-full"
                              value={form.roomNumber}
                              onChange={(e) => patchPayment(index, { roomNumber: e.target.value })}
                            />
                          </label>
                        ) : null}
                        <label className="block space-y-1">
                          <span className="text-xs text-muted-foreground">Tip</span>
                          <input
                            className="field-input w-full"
                            inputMode="decimal"
                            value={form.tip}
                            onChange={(e) => patchPayment(index, { tip: e.target.value })}
                          />
                        </label>
                      </div>
                    );
                  })}

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs text-muted-foreground">Opening time</span>
                      <input
                        type="datetime-local"
                        className="field-input w-full"
                        value={forms[0].openedAt}
                        onChange={(e) => patchShared({ openedAt: e.target.value })}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs text-muted-foreground">Closing time</span>
                      <input
                        type="datetime-local"
                        className="field-input w-full"
                        value={forms[0].closedAt}
                        onChange={(e) => patchShared({ closedAt: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs text-muted-foreground">Guests</span>
                    <input
                      className="field-input w-full"
                      inputMode="numeric"
                      value={forms[0].guestCount}
                      onChange={(e) => patchShared({ guestCount: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-muted-foreground">Order type</span>
                    <select
                      className="field-input w-full"
                      value={forms[0].orderTypeId}
                      onChange={(e) => patchShared({ orderTypeId: e.target.value })}
                    >
                      {!forms[0].orderTypeId ? <option value="">Choose a type</option> : null}
                      {orderTypes.map((type) => (
                        <option key={type.id} value={type.id}>{type.name}</option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-muted-foreground">Note</span>
                    <input
                      className="field-input w-full"
                      value={forms[0].note}
                      onChange={(e) => patchShared({ note: e.target.value })}
                      placeholder="Corrected method"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => { void savePayment(); }}
                    disabled={saving || reopening}
                    className="w-full h-9 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : 'Save payment correction'}
                  </button>
                </section>
              ) : null}

              {showAudit ? (
                <section className="space-y-3 border-t border-border pt-4">
                  <p className="text-[11px] text-muted-foreground">Edits and reopens are written to the manager audit log, including the reopen reason.</p>
                  <AuditHistoryPanel orderId={orderId} timezone={timezone} refreshKey={historyKey} />
                </section>
              ) : null}
            </>
          ) : null}

          {error ? <p className="text-sm text-rose-400">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}
