'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Trash2, SplitSquareHorizontal, CreditCard, AlertTriangle, CheckCircle2, Clock, XCircle, Users, FileText, Minus, Plus, X, Printer } from 'lucide-react';
import { TableData, OrderItem, calcOrderTotal } from './floorData';
import { billedLineTotal, isFreeLine } from '@/lib/orderFree';
import { courseBadgeClass, courseLabel, parseMenuCourse } from '@/lib/menuCourse';
import type { UserRole } from '@/lib/api/types';
import { hasAccess } from '@/lib/accessRules';
import { applyVenueRates, loadVenueRates, DEFAULT_VENUE_RATES } from '@/lib/venueRates';
import { collectAmountDue, depositMethodLabel, formatDepositBadge } from '@/lib/bookingDeposit';
import { toast } from 'sonner';
import BilingualItemName from '@/components/BilingualItemName';
import { lookupStaffName } from '@/lib/staffDisplay';

interface OrderPanelProps {
  table: TableData | null;
  items: OrderItem[];
  role: UserRole;
  onVoidItem: (itemId: string, reason: string) => void | Promise<void>;
  onIncreaseItem?: (item: OrderItem, qty: number) => void | Promise<void>;
  onDecreaseItem?: (itemId: string, qty: number, reason: string) => void | Promise<void>;
  onUpdateNote?: (itemId: string, qty: number, notes: string) => void | Promise<void>;
  onOpenSplit: () => void;
  onOpenTransfer: () => void;
  onOpenPayment: () => void;
  onOpenBillCheck: () => void;
  onRequestManagerPin: (action: string, onApprove: () => void) => void;
  onClearTable: () => void | Promise<void>;
}

const DEFAULT_ITEM_STATUS = {
  label: 'Unknown',
  color: 'text-muted-foreground bg-muted/40 border-border',
  icon: <Clock size={10} />,
} as const;

const ITEM_STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  Queued: { label: 'Queued', color: 'text-amber-400 bg-amber-500/15 border-amber-500/25', icon: <Clock size={10} /> },
  'In Prep': { label: 'In Prep', color: 'text-orange-400 bg-orange-500/15 border-orange-500/25', icon: <Clock size={10} /> },
  Ready: { label: 'Ready', color: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/25', icon: <CheckCircle2 size={10} /> },
  Served: { label: 'Served', color: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/25', icon: <CheckCircle2 size={10} /> },
  Voided: { label: 'Voided', color: 'text-rose-400 bg-rose-500/15 border-rose-500/25', icon: <XCircle size={10} /> },
};

function ModalPortal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

function itemStatusConfig(status: string | undefined) {
  if (!status) return DEFAULT_ITEM_STATUS;
  return ITEM_STATUS_CONFIG[status] ?? { ...DEFAULT_ITEM_STATUS, label: status };
}

export default function OrderPanel({
  table,
  items,
  role,
  onVoidItem,
  onIncreaseItem,
  onDecreaseItem,
  onUpdateNote,
  onOpenSplit,
  onOpenTransfer,
  onOpenPayment,
  onOpenBillCheck,
  onClearTable,
}: OrderPanelProps) {
  const [voidTarget, setVoidTarget] = useState<OrderItem | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const [increaseTarget, setIncreaseTarget] = useState<OrderItem | null>(null);
  const [increaseQty, setIncreaseQty] = useState('1');
  const [increaseSaving, setIncreaseSaving] = useState(false);
  const [decreaseTarget, setDecreaseTarget] = useState<OrderItem | null>(null);
  const [decreaseQty, setDecreaseQty] = useState('1');
  const [decreaseReason, setDecreaseReason] = useState('');
  const [decreaseSaving, setDecreaseSaving] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);
  const [rates, setRates] = useState(DEFAULT_VENUE_RATES);

  const [staffName, setStaffName] = useState('');

  useEffect(() => {
    void loadVenueRates().then(setRates);
  }, []);

  useEffect(() => {
    const staff = table?.staff?.trim() ?? '';
    if (!staff) {
      setStaffName('');
      return;
    }
    let cancelled = false;
    void lookupStaffName(staff).then((label) => {
      if (!cancelled) setStaffName(label);
    });
    return () => {
      cancelled = true;
    };
  }, [table?.id, table?.staff]);

  if (!table) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-6 py-12 lg:px-4 lg:py-8">
        <div className="w-14 h-14 rounded-2xl bg-muted/30 border border-border flex items-center justify-center mb-4 lg:mb-3 lg:h-10 lg:w-10 lg:rounded-xl">
          <FileText size={22} className="text-muted-foreground lg:h-4 lg:w-4" />
        </div>
        <p className="text-sm font-semibold text-foreground mb-2 lg:mb-1 lg:text-xs">No Table Selected</p>
        <p className="text-xs text-muted-foreground lg:text-[10px]">Tap a table on the floor map to view its order and checkout</p>
      </div>
    );
  }

  const activeItems = items.filter(i => i.status !== 'Voided');
  const subtotal = calcOrderTotal(items);
  const billed = applyVenueRates(subtotal, rates);
  const serviceCharge = billed.serviceCharge;
  const vat = billed.vat;
  const total = billed.total;
  const depositAmount = Number(table.depositAmount) || 0;
  const amountDue = collectAmountDue(total, depositAmount);
  const depositBadge = formatDepositBadge(depositAmount, table.guestName);
  const minSpendGap = table.minSpend ? Math.max(0, table.minSpend - subtotal) : 0;

  const canSplit = hasAccess(role, 'pos.split');
  const canPay = hasAccess(role, 'pos.pay');
  const canVoid = hasAccess(role, 'pos.void');
  const canUpdateItem = hasAccess(role, 'pos.update_item');
  const canSendItems = hasAccess(role, 'pos.send_items');
  const canClear = hasAccess(role, 'pos.clear_order');
  const canTransfer = hasAccess(role, 'pos.transfer');
  const canPrintBill = hasAccess(role, 'pos.print_bill');

  const closeVoidModal = () => {
    if (voiding) return;
    setVoidTarget(null);
    setVoidReason('');
  };

  const runVoid = async (itemId: string, reason: string, withManagerApproval: boolean) => {
    if (!canVoid) {
      toast.error('Void is not allowed');
      return;
    }
    setVoiding(true);
    try {
      await onVoidItem(itemId, reason);
      toast.success(withManagerApproval ? 'Item removed (manager approved)' : 'Item removed');
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove item');
    } finally {
      setVoiding(false);
    }
  };

  const submitVoid = () => {
    if (!voidTarget || voiding) return;
    const reason = voidReason.trim();
    if (!reason) return;
    const itemId = voidTarget.id;
    void runVoid(itemId, reason, false);
  };

  const closeIncreaseModal = () => {
    if (increaseSaving) return;
    setIncreaseTarget(null);
    setIncreaseQty('1');
  };

  const submitIncrease = async () => {
    if (!increaseTarget || increaseSaving || !onIncreaseItem) return;
    const qty = Number(increaseQty);
    if (!Number.isInteger(qty) || qty < 1) {
      toast.error('Enter a quantity of at least 1');
      return;
    }
    setIncreaseSaving(true);
    try {
      await onIncreaseItem(increaseTarget, qty);
      setIncreaseTarget(null);
      setIncreaseQty('1');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the extra quantity');
    } finally {
      setIncreaseSaving(false);
    }
  };

  const closeDecreaseModal = () => {
    if (decreaseSaving) return;
    setDecreaseTarget(null);
    setDecreaseQty('1');
    setDecreaseReason('');
  };

  const runDecrease = async (itemId: string, qty: number, reason: string) => {
    if (!onDecreaseItem) return;
    if (!canVoid) {
      toast.error('Void is not allowed');
      return;
    }
    setDecreaseSaving(true);
    try {
      await onDecreaseItem(itemId, qty, reason);
      toast.success(`Decreased by ${qty}`);
      setDecreaseTarget(null);
      setDecreaseQty('1');
      setDecreaseReason('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not decrease the quantity');
    } finally {
      setDecreaseSaving(false);
    }
  };

  const submitDecrease = () => {
    if (!decreaseTarget || decreaseSaving || !onDecreaseItem) return;
    const qty = Number(decreaseQty);
    const reason = decreaseReason.trim();
    if (!Number.isInteger(qty) || qty < 1 || qty > decreaseTarget.qty) {
      toast.error(`Enter a quantity from 1 to ${decreaseTarget.qty}`);
      return;
    }
    if (!reason) return;
    const itemId = decreaseTarget.id;
    void runDecrease(itemId, qty, reason);
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Panel Header */}
      <div className="px-4 py-3 border-b border-border flex-shrink-0 lg:px-2.5 lg:py-2">
        <div className="flex items-start justify-between gap-3 mb-2 lg:mb-1 lg:gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-foreground truncate lg:text-sm">{table.label}</h3>
            <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5 lg:gap-1.5 lg:text-[10px]">
              <span className="flex items-center gap-1"><Users size={12} className="lg:h-2.5 lg:w-2.5" />{table.guests} guests</span>
              {staffName ? (
                <>
                  <span>·</span>
                  <span className="truncate">Staff: {staffName}</span>
                </>
              ) : null}
            </div>
            {depositBadge ? (
              <p className="mt-1.5 inline-flex max-w-full truncate rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400 lg:mt-1 lg:px-1.5 lg:text-[10px]">
                {depositBadge}
              </p>
            ) : null}
          </div>
          <div className="flex gap-1.5 flex-shrink-0">
            {canTransfer ? (
            <button
              type="button"
              onClick={() => {
                const hasOpenCheck =
                  activeItems.length > 0 || table.status === 'occupied' || table.status === 'bill';
                if (!hasOpenCheck) {
                  toast.error('No open check on this table');
                  return;
                }
                onOpenTransfer();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground lg:h-7 lg:gap-1 lg:px-1.5 lg:text-[10px]"
              title="Move check to another table"
            >
              <ArrowLeftRight size={14} className="lg:h-3 lg:w-3" />
              <span>Move</span>
            </button>
            ) : null}
            {activeItems.length === 0 && canClear ? (
              <button
                onClick={() => { void onClearTable(); }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/20 lg:h-7 lg:gap-1 lg:px-1.5 lg:text-[10px]"
              >
                <Trash2 size={14} className="lg:h-3 lg:w-3" />
                Clear
              </button>
            ) : null}
          </div>
        </div>

        {/* Min Spend Warning */}
        {minSpendGap > 0 && (
          <div className="flex items-center gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-400 lg:gap-1.5 lg:p-1.5 lg:text-[10px]">
            <AlertTriangle size={11} />
            <span>${minSpendGap.toFixed(2)} below ${Number(table.minSpend).toFixed(2)} min spend</span>
          </div>
        )}
      </div>

      {/* Items List — scrolls so totals / Pay Now stay visible */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin px-3 py-2 space-y-1.5 lg:space-y-1 lg:px-2 lg:py-1.5">
        {activeItems.length === 0 ? (
          <div className="text-center py-8 lg:py-5">
            <p className="text-xs text-muted-foreground lg:text-[10px]">No items ordered yet</p>
          </div>
        ) : (
          activeItems.map(item => {
            const statusCfg = itemStatusConfig(item.status);
            return (
              <div
                key={item.id}
                className={`rounded-xl border border-border/80 bg-background/40 p-3 lg:rounded-lg lg:p-2 ${
                  item.status === 'Voided' ? 'opacity-40' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3 lg:gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium leading-snug text-foreground break-words lg:text-xs">
                      {item.status === 'Voided' || !onIncreaseItem || !canSendItems ? (
                        <span className="font-semibold text-muted-foreground text-tabular">{item.qty}× </span>
                      ) : null}
                      <BilingualItemName
                        name={item.name}
                        khmerName={item.khmerName}
                        khmerClassName="block leading-snug text-primary lg:text-[11px]"
                      />
                    </p>
                    {item.setItems?.length ? (
                      <ul className="mt-1 space-y-0.5 pl-3 border-l border-border/70 lg:mt-0.5 lg:pl-2">
                        {item.setItems.map((pick, i) => (
                          <li key={`${item.id}-set-${pick.menuItemId}-${i}`} className="text-[11px] text-muted-foreground lg:text-[10px]">
                            {(pick.qty * item.qty)}× {pick.name || pick.menuItemId}
                            {pick.size ? ` · ${pick.size}` : ''}
                            {courseLabel(parseMenuCourse(pick.course)) ? (
                              <span className={`ml-1 text-[9px] font-semibold uppercase tracking-wide px-1 py-px rounded border ${courseBadgeClass(parseMenuCourse(pick.course))}`}>
                                {courseLabel(parseMenuCourse(pick.course))}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 lg:mt-1 lg:gap-1">
                      {item.size ? (
                        <span className="rounded-md border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary lg:px-1 lg:py-px lg:text-[10px]">
                          {item.size}
                        </span>
                      ) : null}
                      {courseLabel(parseMenuCourse(item.course)) ? (
                        <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${courseBadgeClass(parseMenuCourse(item.course))}`}>
                          {courseLabel(parseMenuCourse(item.course))}
                        </span>
                      ) : null}
                      {isFreeLine(item) ? (
                        <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                          FREE
                        </span>
                      ) : null}
                      <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${statusCfg.color}`}>
                        {statusCfg.icon}
                        {statusCfg.label}
                      </span>
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground lg:text-xs">
                    ${billedLineTotal(item).toFixed(2)}
                  </span>
                </div>
                {item.status !== 'Voided' && onUpdateNote && canUpdateItem ? (
                  <NoteField
                    itemId={item.id}
                    saved={item.notes ?? ''}
                    draft={noteDrafts[item.id]}
                    saving={savingNoteId === item.id}
                    onDraft={(value) => setNoteDrafts((prev) => ({ ...prev, [item.id]: value }))}
                    onSave={async (value) => {
                      const next = value.trim();
                      if (next === (item.notes ?? '').trim()) return;
                      setSavingNoteId(item.id);
                      try {
                        await onUpdateNote(item.id, item.qty, next);
                        setNoteDrafts((prev) => {
                          const copy = { ...prev };
                          delete copy[item.id];
                          return copy;
                        });
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Could not save the note');
                      } finally {
                        setSavingNoteId(null);
                      }
                    }}
                  />
                ) : item.notes ? (
                  <p className="mt-2 text-xs italic text-amber-400 lg:mt-1 lg:text-[10px]">Note: {item.notes}</p>
                ) : null}
                {item.status !== 'Voided' && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 lg:mt-1.5 lg:gap-1">
                    {onIncreaseItem && onDecreaseItem && (canSendItems || canVoid) ? (
                      <div className="inline-flex items-center overflow-hidden rounded-lg border border-border">
                        {canVoid ? (
                        <button
                          type="button"
                          className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground lg:h-7 lg:w-7"
                          onClick={() => {
                            setDecreaseTarget(item);
                            setDecreaseQty('1');
                            setDecreaseReason('');
                          }}
                          aria-label="Decrease quantity"
                        >
                          <Minus size={16} className="lg:h-3 lg:w-3" />
                        </button>
                        ) : null}
                        <span className="w-8 text-center text-sm font-semibold tabular-nums lg:w-6 lg:text-xs">{item.qty}</span>
                        {canSendItems ? (
                        <button
                          type="button"
                          className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground lg:h-7 lg:w-7"
                          onClick={() => {
                            setIncreaseTarget(item);
                            setIncreaseQty('1');
                          }}
                          aria-label="Increase quantity"
                        >
                          <Plus size={16} className="lg:h-3 lg:w-3" />
                        </button>
                        ) : null}
                      </div>
                    ) : <span />}
                    {canVoid ? (
                    <button
                      type="button"
                      onClick={() => {
                        setVoidTarget(item);
                        setVoidReason('');
                      }}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-rose-500/10 hover:text-rose-400 lg:h-7 lg:gap-1 lg:px-1.5 lg:text-[10px]"
                      title="Remove item"
                    >
                      <XCircle size={15} className="lg:h-3 lg:w-3" />
                      Void
                    </button>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Totals + Pay Now — pinned footer (always visible on iPad) */}
      <div className="flex-shrink-0 border-t border-border bg-background/95 backdrop-blur-sm">
        <div className="px-4 py-2.5 space-y-1 lg:px-2.5 lg:py-1.5 lg:space-y-0.5">
          <div className="flex justify-between text-xs text-muted-foreground lg:text-[10px]">
            <span>Subtotal</span>
            <span className="text-tabular">${subtotal.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground lg:text-[10px]">
            <span>Service Charge ({rates.serviceChargePercent}%)</span>
            <span className="text-tabular">${serviceCharge.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground lg:text-[10px]">
            <span>VAT ({rates.vatPercent}%)</span>
            <span className="text-tabular">${vat.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-sm font-bold text-foreground pt-1.5 border-t border-border lg:pt-1 lg:text-xs">
            <span>Total</span>
            <span className="text-tabular text-primary">${total.toFixed(2)}</span>
          </div>
          {depositAmount > 0 ? (
            <>
              <div className="flex justify-between text-xs text-amber-400 lg:text-[10px]">
                <span>Deposit{depositMethodLabel(table.depositMethod) ? ` ${depositMethodLabel(table.depositMethod)}` : ''}</span>
                <span className="text-tabular">−${depositAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-foreground lg:text-xs">
                <span>Amount due</span>
                <span className="text-tabular text-primary">${amountDue.toFixed(2)}</span>
              </div>
            </>
          ) : null}
        </div>

        <div className="space-y-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1 lg:space-y-1.5 lg:px-2 lg:pb-2">
          <div className={`grid gap-2 lg:gap-1.5 ${canSplit && canPrintBill ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {canSplit && (
              <button
                onClick={onOpenSplit}
                disabled={activeItems.length === 0}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-muted/50 text-sm font-medium text-foreground transition-colors hover:border-primary/40 disabled:opacity-40 lg:h-8 lg:gap-1 lg:rounded-lg lg:text-xs"
              >
                <SplitSquareHorizontal size={16} className="lg:h-3.5 lg:w-3.5" />
                Split
              </button>
            )}
            {canPrintBill ? (
            <button
              type="button"
              disabled={activeItems.length === 0}
              onClick={onOpenBillCheck}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/15 text-sm font-medium text-amber-400 transition-colors hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40 lg:h-8 lg:gap-1 lg:rounded-lg lg:text-xs"
            >
              <Printer size={16} className="lg:h-3.5 lg:w-3.5" />
              Print bill
            </button>
            ) : null}
          </div>

          {canPay && (
            <button
              onClick={onOpenPayment}
              disabled={activeItems.length === 0}
              className="btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold disabled:cursor-not-allowed disabled:opacity-40 lg:h-9 lg:gap-1.5 lg:rounded-lg lg:text-sm"
            >
              <CreditCard size={18} className="lg:h-3.5 lg:w-3.5" />
              Pay ${amountDue.toFixed(2)}
            </button>
          )}
        </div>
      </div>

      {increaseTarget && (
        <ModalPortal>
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="modal-overlay absolute inset-0" onClick={closeIncreaseModal} />
          <form
            className="relative w-full max-w-sm glass-card-elevated rounded-2xl border border-border p-5 fade-in"
            onSubmit={(e) => {
              e.preventDefault();
              void submitIncrease();
            }}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Add quantity</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {increaseTarget.name}{increaseTarget.size ? ` · ${increaseTarget.size}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeIncreaseModal}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5" htmlFor="increase-qty">
              Quantity to send
            </label>
            <input
              id="increase-qty"
              autoFocus
              inputMode="numeric"
              value={increaseQty}
              onChange={(e) => setIncreaseQty(e.target.value.replace(/\D/g, '').slice(0, 3))}
              className="field-input w-full tabular-nums"
            />
            <p className="text-[11px] text-muted-foreground mt-2">
              This quantity prints to the kitchen.
            </p>
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={closeIncreaseModal}
                disabled={increaseSaving}
                className="flex-1 py-2.5 rounded-xl border border-border text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={increaseSaving || !increaseQty || Number(increaseQty) < 1}
                className="flex-1 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-semibold hover:bg-emerald-500/25 disabled:opacity-40"
              >
                {increaseSaving ? 'Confirming…' : 'CONFIRM'}
              </button>
            </div>
          </form>
        </div>
        </ModalPortal>
      )}

      {decreaseTarget && (
        <ModalPortal>
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="modal-overlay absolute inset-0" onClick={closeDecreaseModal} />
          <form
            className="relative w-full max-w-sm glass-card-elevated rounded-2xl border border-border p-5 fade-in"
            onSubmit={(e) => {
              e.preventDefault();
              submitDecrease();
            }}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Decrease quantity</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {decreaseTarget.qty}× {decreaseTarget.name}{decreaseTarget.size ? ` · ${decreaseTarget.size}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeDecreaseModal}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5" htmlFor="decrease-qty">
              Quantity to remove
            </label>
            <input
              id="decrease-qty"
              autoFocus
              inputMode="numeric"
              value={decreaseQty}
              onChange={(e) => setDecreaseQty(e.target.value.replace(/\D/g, '').slice(0, 3))}
              className="field-input w-full tabular-nums"
            />
            <label className="block text-xs font-medium text-muted-foreground mb-1.5 mt-3" htmlFor="decrease-reason">
              Reason
            </label>
            <textarea
              id="decrease-reason"
              rows={3}
              value={decreaseReason}
              onChange={(e) => setDecreaseReason(e.target.value)}
              placeholder="Why is this quantity being removed?"
              className="field-input w-full resize-none"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {['Guest changed mind', 'Wrong item', 'Item cancelled by guest'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDecreaseReason(preset)}
                  className="px-2 py-1 rounded-lg border border-border bg-muted/40 text-[10px] text-muted-foreground hover:text-foreground hover:border-primary/40"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={closeDecreaseModal}
                disabled={decreaseSaving}
                className="flex-1 py-2.5 rounded-xl border border-border text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={decreaseSaving || !decreaseReason.trim() || !decreaseQty || Number(decreaseQty) < 1}
                className="flex-1 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs font-semibold hover:bg-rose-500/25 disabled:opacity-40"
              >
                {decreaseSaving ? 'Saving…' : 'Decrease'}
              </button>
            </div>
          </form>
        </div>
        </ModalPortal>
      )}

      {voidTarget && (
        <ModalPortal>
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="modal-overlay absolute inset-0" onClick={closeVoidModal} />
          <form
            className="relative w-full max-w-sm glass-card-elevated rounded-2xl border border-border p-5 fade-in"
            onSubmit={(e) => {
              e.preventDefault();
              submitVoid();
            }}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Remove item</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {voidTarget.qty}× {voidTarget.name}{voidTarget.size ? ` · ${voidTarget.size}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeVoidModal}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5" htmlFor="void-reason">
              Reason
            </label>
            <textarea
              id="void-reason"
              autoFocus
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Why is this item being removed?"
              className="field-input w-full resize-none"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {['Guest changed mind', 'Wrong item', 'Item cancelled by guest'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setVoidReason(preset)}
                  className="px-2 py-1 rounded-lg border border-border bg-muted/40 text-[10px] text-muted-foreground hover:text-foreground hover:border-primary/40"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={closeVoidModal}
                disabled={voiding}
                className="flex-1 py-2.5 rounded-xl border border-border text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={voiding || !voidReason.trim()}
                className="flex-1 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs font-semibold hover:bg-rose-500/25 disabled:opacity-40"
              >
                {voiding ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </form>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}

function NoteField({
  itemId,
  saved,
  draft,
  saving,
  onDraft,
  onSave,
}: {
  itemId: string;
  saved: string;
  draft?: string;
  saving: boolean;
  onDraft: (value: string) => void;
  onSave: (value: string) => void | Promise<void>;
}) {
  const value = draft ?? saved;
  const latest = useRef(value);
  latest.current = value;
  return (
    <input
      type="text"
      value={value}
      disabled={saving}
      aria-label={`Note for item ${itemId}`}
      placeholder="Add a note"
      onChange={(e) => {
        latest.current = e.target.value;
        onDraft(e.target.value);
      }}
      onBlur={() => { void onSave(latest.current); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className="mt-2 w-full rounded-lg border border-border bg-muted/40 px-2.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none disabled:opacity-60 lg:mt-1.5 lg:px-2 lg:py-1 lg:text-[10px]"
    />
  );
}