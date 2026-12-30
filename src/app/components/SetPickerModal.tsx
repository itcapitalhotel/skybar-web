'use client';

import React, { useMemo, useState } from 'react';
import { Check, Minus, Plus, X } from 'lucide-react';
import type { MenuItem, MenuSetGroup } from '@/lib/api/types';
import {
  setGroupIsFixed,
  setItemsForOrder,
  type SetChoicePick,
} from '@/lib/menuSet';
import BilingualItemName from '@/components/BilingualItemName';

function groupNoOf(group: MenuSetGroup, index: number): number {
  return group.groupNo != null && Number.isFinite(group.groupNo) ? group.groupNo : index + 1;
}

function itemKey(groupNo: number, menuItemId: string, size?: string): string {
  return `${groupNo}:${menuItemId}:${size ?? ''}`;
}

function groupLabel(group: MenuSetGroup, no: number): string {
  const text = group.label?.trim();
  if (!text || text.toLowerCase() === 'null') return `Group ${no}`;
  return text;
}

function optionLabel(option: MenuSetGroup['items'][number]): string {
  const qty = option.qty && option.qty > 1 ? ` x${option.qty}` : '';
  const size = option.size ? ` · ${option.size}` : '';
  return `${option.name || option.menuItemId}${size}${qty}`;
}

export default function SetPickerModal({
  item,
  sizeIndex: initialSize,
  qty: initialQty = 1,
  note: initialNote = '',
  picks: initialPicks,
  setGroupNo: initialGroupNo,
  onClose,
  onConfirm,
}: {
  item: MenuItem;
  sizeIndex: number;
  qty?: number;
  note?: string;
  picks?: SetChoicePick[];
  setGroupNo?: number | null;
  onClose: () => void;
  onConfirm: (result: {
    picks: SetChoicePick[];
    sizeIndex: number;
    qty: number;
    note: string;
    setGroupNo?: number;
  }) => void;
}) {
  const pickOne = item.pickOneGroup !== false;
  const sizes = (item.sizes ?? []).filter((s) => s.label?.trim());
  const groups = [...(item.setGroups ?? [])].sort((a, b) => (a.groupNo ?? 0) - (b.groupNo ?? 0));
  const [sizeIndex, setSizeIndex] = useState(initialSize);
  const [qty, setQty] = useState(Math.max(1, initialQty));
  const [note, setNote] = useState(initialNote);
  const [selectedGroupNo, setSelectedGroupNo] = useState<number | null>(() => {
    if (initialGroupNo != null) return initialGroupNo;
    if (pickOne && groups.length === 1) return groupNoOf(groups[0], 0);
    if (!pickOne) return null;
    return null;
  });
  const [counts, setCounts] = useState<Record<string, number>>(() => {
    const next: Record<string, number> = {};
    for (const pick of initialPicks ?? []) {
      next[itemKey(pick.groupNo, pick.menuItemId, pick.size)] = pick.qty;
    }
    return next;
  });

  const selectGroup = (no: number) => {
    if (selectedGroupNo === no) return;
    setSelectedGroupNo(no);
    setCounts({});
  };

  const visibleGroups = useMemo(() => {
    return groups.map((group, index) => {
      const no = groupNoOf(group, index);
      const fixed = setGroupIsFixed(group);
      const choose = fixed ? 0 : Math.floor(group.choose ?? 0);
      const radio = !fixed && choose === 1;
      const picked = group.items.reduce((sum, row) => (
        sum + (counts[itemKey(no, row.menuItemId, row.size)] ?? 0)
      ), 0);
      const active = !pickOne || selectedGroupNo === no;
      const ok = fixed || (choose > 0 && picked === choose);
      return {
        group,
        no,
        label: groupLabel(group, no),
        fixed,
        choose,
        radio,
        picked,
        ok,
        active,
        unavailableFixed: fixed && group.items.some((row) => row.available === false),
      };
    });
  }, [counts, groups, pickOne, selectedGroupNo]);

  const selected = pickOne ? visibleGroups.find((g) => g.no === selectedGroupNo) : null;
  const canAdd = pickOne
    ? Boolean(selected && selected.ok)
    : visibleGroups.every((row) => row.ok);
  const price = sizes[sizeIndex]?.price ?? item.price;
  const sizeLabel = sizes[sizeIndex]?.label;

  const setCount = (key: string, value: number) => {
    setCounts((prev) => ({ ...prev, [key]: Math.max(0, value) }));
  };

  const confirm = () => {
    if (!canAdd) return;
    const source = pickOne ? visibleGroups.filter((row) => row.no === selectedGroupNo) : visibleGroups;
    const picks: SetChoicePick[] = [];
    for (const row of source) {
      if (row.fixed) continue;
      for (const option of row.group.items) {
        const n = counts[itemKey(row.no, option.menuItemId, option.size)] ?? 0;
        if (n < 1) continue;
        picks.push({
          groupNo: row.no,
          menuItemId: option.menuItemId,
          qty: n,
          ...(option.size ? { size: option.size } : {}),
        });
      }
    }
    onConfirm({
      picks: setItemsForOrder(picks),
      sizeIndex,
      qty,
      note: note.trim(),
      ...(pickOne && selectedGroupNo != null ? { setGroupNo: selectedGroupNo } : {}),
    });
  };

  const renderPicks = (row: (typeof visibleGroups)[number]) => {
    if (row.fixed) {
      return (
        <ul className="space-y-1 pl-1">
          {row.group.items.map((option) => (
            <li key={`${row.no}-${option.menuItemId}-${option.size ?? ''}`} className="text-xs text-muted-foreground">
              - {optionLabel(option)}
              {option.available === false ? ' (unavailable)' : ''}
            </li>
          ))}
        </ul>
      );
    }
    const remaining = Math.max(0, row.choose - row.picked);
    return (
      <div className="space-y-1.5">
        <p className={`text-[11px] font-semibold ${row.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
          Choose {row.choose} ({row.picked}/{row.choose})
        </p>
        {row.group.items.map((option) => {
          const key = itemKey(row.no, option.menuItemId, option.size);
          const n = counts[key] ?? 0;
          const disabled = option.available === false;
          return (
            <div
              key={key}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 ${
                disabled ? 'opacity-40 border-border/50' : n > 0 ? 'border-primary/35 bg-primary/10' : 'border-border'
              }`}
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (row.radio) {
                    const next: Record<string, number> = {};
                    for (const other of row.group.items) {
                      next[itemKey(row.no, other.menuItemId, other.size)] = 0;
                    }
                    next[key] = 1;
                    setCounts((prev) => ({ ...prev, ...next }));
                    return;
                  }
                  if (n < 1 && remaining > 0) setCount(key, 1);
                }}
                className="flex-1 min-w-0 text-left"
              >
                <span className="block text-xs font-medium text-foreground">{option.name || option.menuItemId}</span>
                <span className="block text-[10px] text-muted-foreground">
                  {option.size || ''}
                  {option.qty && option.qty > 1 ? `${option.size ? ' · ' : ''}x${option.qty}` : ''}
                </span>
              </button>
              {!row.radio ? (
                <div className="flex items-center gap-1">
                  <button type="button" disabled={disabled || n < 1} onClick={() => setCount(key, n - 1)} className="w-8 h-8 rounded-md border border-border flex items-center justify-center disabled:opacity-30">
                    <Minus size={14} />
                  </button>
                  <span className="w-6 text-center text-sm font-semibold tabular-nums">{n}</span>
                  <button type="button" disabled={disabled || remaining < 1} onClick={() => setCount(key, n + 1)} className="w-8 h-8 rounded-md border border-border flex items-center justify-center disabled:opacity-30">
                    <Plus size={14} />
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/65" onClick={onClose} />
      <div className="relative w-full max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-border bg-background shadow-2xl pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-border">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-foreground leading-snug">
              <BilingualItemName name={item.name} khmerName={item.khmerName} />
            </h3>
            <p className="text-sm font-semibold text-primary mt-1 tabular-nums">${price.toFixed(2)}</p>
            {pickOne ? <p className="text-xs text-muted-foreground mt-1">Choose one group</p> : null}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {sizes.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {sizes.map((size, idx) => (
                <button
                  key={`${size.label}-${idx}`}
                  type="button"
                  onClick={() => setSizeIndex(idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    sizeIndex === idx ? 'border-primary/40 bg-primary/15 text-primary' : 'border-border text-muted-foreground'
                  }`}
                >
                  {size.label} · ${size.price.toFixed(2)}
                </button>
              ))}
            </div>
          ) : sizeLabel ? (
            <p className="text-xs text-muted-foreground">{sizeLabel}</p>
          ) : null}

          {pickOne
            ? visibleGroups.map((row) => {
              const selectedCard = selectedGroupNo === row.no;
              return (
                <button
                  key={row.no}
                  type="button"
                  onClick={() => selectGroup(row.no)}
                  className={`w-full text-left rounded-xl border p-3 space-y-2 ${
                    selectedCard ? 'border-primary/50 bg-primary/10' : 'border-border bg-muted/10'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      selectedCard ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40'
                    }`}>
                      {selectedCard ? <Check size={12} /> : null}
                    </span>
                    <span className="text-sm font-semibold text-foreground">{row.label}</span>
                    <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">
                      {row.fixed ? 'Included' : `Choose ${row.choose}`}
                    </span>
                  </div>
                  {selectedCard ? renderPicks(row) : (
                    <ul className="space-y-0.5 pl-7">
                      {row.group.items.map((option) => (
                        <li key={`${row.no}-${option.menuItemId}`} className="text-xs text-muted-foreground">
                          - {optionLabel(option)}
                        </li>
                      ))}
                    </ul>
                  )}
                </button>
              );
            })
            : visibleGroups.map((row) => (
              <section key={row.no} className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{row.label}</p>
                  {row.fixed ? (
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Included</span>
                  ) : null}
                </div>
                {renderPicks(row)}
              </section>
            ))}

          <label className="block">
            <span className="text-[10px] font-medium text-muted-foreground">Notes</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional"
              className="mt-1 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm text-foreground"
            />
          </label>
        </div>

        <div className="p-4 border-t border-border space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Set qty</span>
            <div className="flex items-center gap-1 rounded-lg border border-border p-0.5">
              <button type="button" onClick={() => setQty((n) => Math.max(1, n - 1))} className="w-9 h-9 flex items-center justify-center">
                <Minus size={15} />
              </button>
              <span className="w-8 text-center text-sm font-semibold tabular-nums">{qty}</span>
              <button type="button" onClick={() => setQty((n) => n + 1)} className="w-9 h-9 flex items-center justify-center">
                <Plus size={15} />
              </button>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-medium btn-ghost">
              Cancel
            </button>
            <button
              type="button"
              disabled={!canAdd}
              onClick={confirm}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold btn-primary disabled:opacity-40"
            >
              Add to order
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
