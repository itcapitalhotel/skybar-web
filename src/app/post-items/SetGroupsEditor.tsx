'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import type { ApiMenuItem, MenuCategory, MenuSetGroup } from '@/lib/api/types';
import BilingualItemName from '@/components/BilingualItemName';

export interface SetGroupDraft {
  key: string;
  label: string;
  /** Empty = every item included (fixed). */
  choose: string;
  items: SetGroupItemDraft[];
}

export interface SetGroupItemDraft {
  key: string;
  menuItemId: string;
  size: string;
  qty: string;
}

function newKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function emptySetGroup(label = ''): SetGroupDraft {
  return { key: newKey('grp'), label, choose: '', items: [] };
}

export function groupsFromApi(groups: MenuSetGroup[] | undefined): SetGroupDraft[] {
  if (!groups?.length) return [emptySetGroup('Main')];
  return groups.map((g, i) => ({
    key: newKey(`grp-${i}`),
    label: g.label,
    choose: g.fixed || g.choose == null ? '' : String(g.choose),
    items: g.items.map((item, j) => ({
      key: newKey(`gi-${i}-${j}`),
      menuItemId: item.menuItemId,
      size: item.size ?? '',
      qty: String(item.qty && item.qty > 0 ? item.qty : 1),
    })),
  }));
}

export function draftsToSetGroups(drafts: SetGroupDraft[]): MenuSetGroup[] {
  return drafts.map((g, index) => {
    const items = g.items
      .filter((item) => item.menuItemId)
      .map((item) => ({
        menuItemId: item.menuItemId,
        size: item.size.trim() || undefined,
        qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
      }));
    const chooseNum = Math.floor(Number(g.choose));
    const choose = Number.isFinite(chooseNum) && chooseNum > 0 ? chooseNum : undefined;
    return {
      groupNo: index + 1,
      label: g.label.trim() || `Group ${index + 1}`,
      choose,
      fixed: choose == null,
      items,
    };
  });
}

export function validateSetGroups(
  drafts: SetGroupDraft[],
  catalog: ApiMenuItem[],
): string | null {
  if (!drafts.length) return 'Add at least one SET group';
  const byId = new Map(catalog.map((item) => [item.id, item]));
  for (const group of drafts) {
    if (!group.items.length) return `Group "${group.label.trim() || 'untitled'}" needs at least one item`;
    const ids = group.items.map((item) => item.menuItemId);
    if (new Set(ids).size !== ids.length) return `Same item only once per group (${group.label.trim() || 'untitled'})`;
    const chooseNum = Math.floor(Number(group.choose));
    if (group.choose.trim() !== '') {
      if (!Number.isFinite(chooseNum) || chooseNum < 1) {
        return `Choose N must be at least 1 in "${group.label.trim() || 'untitled'}"`;
      }
      if (chooseNum > group.items.length) {
        return `Choose cannot exceed the number of items in "${group.label.trim() || 'untitled'}"`;
      }
    }
    for (const row of group.items) {
      const catalogItem = byId.get(row.menuItemId);
      if (!catalogItem) return 'A SET item is missing from the catalog';
      if (catalogItem.isSet) return 'A SET cannot contain a SET';
      const sizes = (catalogItem.sizes ?? []).filter((s) => s.label?.trim());
      if (sizes.length > 1 && !row.size.trim()) {
        return `Pick a size for ${catalogItem.name} in "${group.label.trim() || 'untitled'}"`;
      }
    }
  }
  return null;
}

export default function SetGroupsEditor({
  groups,
  onChange,
  catalog,
  categories,
  hideItemId,
}: {
  groups: SetGroupDraft[];
  onChange: (next: SetGroupDraft[]) => void;
  catalog: ApiMenuItem[];
  categories: MenuCategory[];
  hideItemId?: string;
}) {
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerCategory, setPickerCategory] = useState('All');

  const pickable = useMemo(
    () => catalog.filter((item) => item.id !== hideItemId && item.isSet !== true),
    [catalog, hideItemId],
  );

  const pickerGroup = groups.find((g) => g.key === pickerFor) ?? null;
  const takenIds = new Set(pickerGroup?.items.map((i) => i.menuItemId) ?? []);

  const pickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return pickable.filter((item) => {
      if (pickerCategory !== 'All' && item.categoryId !== pickerCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q)
        || (item.khmerName ?? '').toLowerCase().includes(q)
      );
    });
  }, [pickable, pickerCategory, pickerSearch]);

  const catalogById = useMemo(
    () => Object.fromEntries(catalog.map((item) => [item.id, item])),
    [catalog],
  );

  const updateGroup = (key: string, patch: Partial<SetGroupDraft>) => {
    onChange(groups.map((g) => (g.key === key ? { ...g, ...patch } : g)));
  };

  const addItemToGroup = (groupKey: string, item: ApiMenuItem) => {
    const sizes = (item.sizes ?? []).filter((s) => s.label?.trim());
    const size = sizes.length === 1 ? sizes[0].label : '';
    onChange(groups.map((g) => {
      if (g.key !== groupKey) return g;
      if (g.items.some((row) => row.menuItemId === item.id)) return g;
      return {
        ...g,
        items: [...g.items, { key: newKey('gi'), menuItemId: item.id, size, qty: '1' }],
      };
    }));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-muted-foreground">SET groups</label>
        <button
          type="button"
          onClick={() => onChange([...groups, emptySetGroup(`Group ${groups.length + 1}`)])}
          className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 font-medium"
        >
          <Plus size={12} /> Add group
        </button>
      </div>
      <p className="text-[10px] text-muted-foreground">
        Leave Choose empty to include every item. Choose N lets the guest pick N from the list.
      </p>

      {groups.map((group, index) => (
        <div key={group.key} className="rounded-xl border border-border bg-muted/10 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-muted-foreground w-4">{index + 1}</span>
            <input
              value={group.label}
              onChange={(e) => updateGroup(group.key, { label: e.target.value })}
              placeholder="Group label (e.g. Drinks)"
              className="flex-1 bg-input border border-border rounded-lg px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:border-primary"
            />
            <input
              value={group.choose}
              onChange={(e) => updateGroup(group.key, { choose: e.target.value.replace(/\D/g, '').slice(0, 2) })}
              placeholder="All"
              title="Choose N. Empty = all items included."
              className="w-16 bg-input border border-border rounded-lg px-2 py-1.5 text-sm text-foreground text-center focus:outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => onChange(groups.filter((g) => g.key !== group.key))}
              disabled={groups.length <= 1}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-400 disabled:opacity-30"
              aria-label="Remove group"
            >
              <Trash2 size={14} />
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground pl-6">
            {group.choose.trim()
              ? (Number(group.choose) === group.items.length
                ? 'All items are included, the guest has nothing to choose'
                : `Choose ${group.choose} from this group`)
              : 'Included — every item is part of the SET'}
          </p>
          <div className="space-y-1.5 pl-6">
            {group.items.map((row) => {
              const catalogItem = catalogById[row.menuItemId];
              const sizes = (catalogItem?.sizes ?? []).filter((s) => s.label?.trim());
              return (
                <div key={row.key} className="flex items-center gap-1.5">
                  <div className="flex-1 min-w-0 text-xs text-foreground truncate">
                    {catalogItem ? (
                      <BilingualItemName name={catalogItem.name} khmerName={catalogItem.khmerName} />
                    ) : row.menuItemId}
                  </div>
                  {sizes.length > 1 ? (
                    <select
                      value={row.size}
                      onChange={(e) => updateGroup(group.key, {
                        items: group.items.map((it) => (it.key === row.key ? { ...it, size: e.target.value } : it)),
                      })}
                      className="w-24 bg-input border border-border rounded-lg px-1.5 py-1 text-[11px] text-foreground"
                    >
                      <option value="">Size</option>
                      {sizes.map((s) => (
                        <option key={s.label} value={s.label}>{s.label}</option>
                      ))}
                    </select>
                  ) : null}
                  <input
                    value={row.qty}
                    onChange={(e) => updateGroup(group.key, {
                      items: group.items.map((it) => (
                        it.key === row.key ? { ...it, qty: e.target.value.replace(/\D/g, '').slice(0, 2) } : it
                      )),
                    })}
                    className="w-10 bg-input border border-border rounded-lg px-1 py-1 text-[11px] text-center text-foreground"
                    title="Qty per SET"
                  />
                  <button
                    type="button"
                    onClick={() => updateGroup(group.key, { items: group.items.filter((it) => it.key !== row.key) })}
                    className="p-1 rounded text-muted-foreground hover:text-rose-400"
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => { setPickerFor(group.key); setPickerSearch(''); setPickerCategory('All'); }}
              className="text-[11px] font-semibold text-primary hover:text-primary/80"
            >
              + Add item from menu
            </button>
          </div>
        </div>
      ))}

      {pickerFor && pickerGroup ? (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => setPickerFor(null)} />
          <div className="relative w-full max-w-lg max-h-[80vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-border bg-background shadow-2xl">
            <div className="flex items-center justify-between p-3 border-b border-border">
              <p className="text-sm font-semibold text-foreground">
                Add to {pickerGroup.label.trim() || 'group'}
              </p>
              <button type="button" onClick={() => setPickerFor(null)} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground">
                <X size={16} />
              </button>
            </div>
            <div className="p-3 space-y-2 border-b border-border">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Search menu…"
                  className="w-full pl-8 pr-3 py-2 rounded-lg bg-input border border-border text-sm"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
                <button
                  type="button"
                  onClick={() => setPickerCategory('All')}
                  className={`flex-shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                    pickerCategory === 'All' ? 'border-primary/40 text-primary bg-primary/10' : 'border-border text-muted-foreground'
                  }`}
                >
                  All
                </button>
                {categories.filter((c) => c.isActive !== false).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setPickerCategory(cat.id)}
                    className={`flex-shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                      pickerCategory === cat.id ? 'border-primary/40 text-primary bg-primary/10' : 'border-border text-muted-foreground'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {pickerItems.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-8">No items in this category.</p>
              ) : pickerItems.map((item) => {
                const taken = takenIds.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={taken}
                    onClick={() => addItemToGroup(pickerFor, item)}
                    className="w-full text-left px-3 py-2 rounded-lg border border-border hover:bg-muted/40 disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <p className="text-sm font-medium text-foreground truncate">
                      <BilingualItemName name={item.name} khmerName={item.khmerName} />
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {taken ? 'Already in this group' : (item.sizes ?? []).map((s) => s.label).filter(Boolean).join(' · ') || '—'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
