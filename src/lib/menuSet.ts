import type { ApiMenuItem, MenuSetGroup, MenuSetGroupItem, OrderSetItem } from '@/lib/api/types';
import { parseMenuCourse } from '@/lib/menuCourse';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseSetGroupItem(raw: unknown): MenuSetGroupItem | null {
  const row = asRecord(raw);
  if (!row) return null;
  const menuItemId = String(row.menuItemId ?? row.menu_item_id ?? '').trim();
  if (!menuItemId) return null;
  const qty = Number(row.qty ?? 1);
  const size = String(row.size ?? '').trim();
  const name = String(row.name ?? '').trim();
  const khmer = String(row.khmerName ?? row.khmer_name ?? '').trim();
  return {
    menuItemId,
    name: name || undefined,
    khmerName: khmer || undefined,
    categoryId: row.categoryId != null || row.category_id != null
      ? String(row.categoryId ?? row.category_id)
      : undefined,
    image: row.image != null ? String(row.image) : undefined,
    size: size || undefined,
    qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
    available: row.available !== false,
  };
}

function truthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === 'true' || value === '1';
}

function falseyFlag(value: unknown): boolean {
  return value === false || value === 0 || value === 'false' || value === '0';
}

export function unwrapMenuItems(raw: unknown): ApiMenuItem[] {
  if (Array.isArray(raw)) return raw as ApiMenuItem[];
  const o = asRecord(raw);
  if (!o) return [];
  const nested = o.content ?? o.data ?? o.items ?? o.menu ?? o.results;
  return Array.isArray(nested) ? (nested as ApiMenuItem[]) : [];
}

export function parseSetGroups(raw: unknown): MenuSetGroup[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((row, index) => {
    const g = asRecord(row) ?? {};
    const items = Array.isArray(g.items)
      ? g.items.map(parseSetGroupItem).filter((item): item is MenuSetGroupItem => Boolean(item))
      : [];
    const chooseRaw = g.choose ?? g.chooseCount ?? g.choose_count;
    const chooseNum = Number(chooseRaw);
    const choose = Number.isFinite(chooseNum) && chooseNum > 0 ? Math.floor(chooseNum) : undefined;
    // Backend may send choose:1 together with fixed:true (included). Trust `fixed`.
    const fixed = truthyFlag(g.fixed) || (!falseyFlag(g.fixed) && choose == null);
    const groupNo = Number(g.groupNo ?? g.group_no ?? index + 1);
    const no = Number.isFinite(groupNo) ? groupNo : index + 1;
    const labelRaw = g.label ?? g.name;
    const labelText = labelRaw == null ? '' : String(labelRaw).trim();
    const label = !labelText || labelText.toLowerCase() === 'null' ? `Group ${no}` : labelText;
    return {
      groupNo: no,
      label,
      choose: fixed ? undefined : choose,
      fixed,
      items,
    };
  }).filter((g) => g.items.length > 0 || Boolean(g.label));
}

export function normalizeMenuItemSet(item: ApiMenuItem): ApiMenuItem {
  const raw = item as ApiMenuItem & {
    set_groups?: unknown;
    is_set?: unknown;
    pick_one_group?: unknown;
    pickOneGroup?: unknown;
  };
  const setGroups = parseSetGroups(raw.setGroups ?? raw.set_groups);
  const isSet = truthyFlag(raw.isSet) || truthyFlag(raw.is_set) || setGroups.length > 0;
  const pickRaw = raw.pickOneGroup ?? raw.pick_one_group;
  const pickOneGroup = !isSet ? null : (falseyFlag(pickRaw) ? false : true);
  return { ...item, isSet, setGroups, pickOneGroup, course: parseMenuCourse(item.course) };
}

export type SetChoicePick = {
  groupNo: number;
  menuItemId: string;
  qty: number;
  size?: string;
};

export function setGroupIsFixed(group: MenuSetGroup): boolean {
  return group.fixed === true || group.choose == null || group.choose < 1;
}

export function setDisplayLines(
  groups: MenuSetGroup[] | undefined,
  picks: SetChoicePick[] | undefined,
  selectedGroupNo?: number | null,
): Array<{ name: string; size?: string; qty: number }> {
  const lines: Array<{ name: string; size?: string; qty: number }> = [];
  const sorted = [...(groups ?? [])]
    .sort((a, b) => (a.groupNo ?? 0) - (b.groupNo ?? 0))
    .filter((group) => selectedGroupNo == null || group.groupNo === selectedGroupNo);
  for (const group of sorted) {
    if (setGroupIsFixed(group)) {
      for (const item of group.items) {
        lines.push({
          name: item.name || item.menuItemId,
          size: item.size,
          qty: item.qty && item.qty > 1 ? item.qty : 1,
        });
      }
      continue;
    }
    const no = group.groupNo ?? 0;
    for (const item of group.items) {
      const pick = (picks ?? []).find((row) => (
        row.groupNo === no
        && row.menuItemId === item.menuItemId
        && (!row.size || !item.size || row.size === item.size)
      ));
      if (!pick || pick.qty < 1) continue;
      lines.push({
        name: item.name || item.menuItemId,
        size: pick.size || item.size,
        qty: pick.qty,
      });
    }
  }
  return lines;
}

export function setNeedsPicker(item: { isSet?: boolean; setGroups?: MenuSetGroup[] }): boolean {
  return item.isSet === true;
}

/** Choice-group picks only, per one SET. Do not multiply by line qty. */
export function setItemsForOrder(picks: SetChoicePick[]): SetChoicePick[] {
  return picks
    .filter((pick) => pick.qty > 0 && pick.menuItemId)
    .map((pick) => ({
      groupNo: pick.groupNo,
      menuItemId: pick.menuItemId,
      qty: pick.qty,
      ...(pick.size ? { size: pick.size } : {}),
    }));
}

export function setPickSignature(
  picks: SetChoicePick[] | undefined,
  setGroupNo?: number | null,
): string {
  const pickPart = !picks?.length
    ? ''
    : JSON.stringify(
      [...picks]
        .map((p) => `${p.groupNo}:${p.menuItemId}:${p.size ?? ''}:${p.qty}`)
        .sort(),
    );
  return `${setGroupNo ?? ''}|${pickPart}`;
}

export function parseOrderSetItems(raw: unknown): OrderSetItem[] | null {
  if (raw == null) return null;
  if (!Array.isArray(raw)) return null;
  const items: OrderSetItem[] = [];
  for (const row of raw) {
    const rec = asRecord(row);
    if (!rec) continue;
    const menuItemId = String(rec.menuItemId ?? rec.menu_item_id ?? rec.id ?? '').trim();
    const name = rec.name != null ? String(rec.name).trim() : '';
    if (!menuItemId && !name) continue;
    const qty = Number(rec.qty ?? 1);
    const categoryTypeRaw = String(rec.categoryType ?? rec.category_type ?? '').trim().toLowerCase();
    const groupNo = Number(rec.groupNo ?? rec.group_no);
    items.push({
      menuItemId,
      name: name || undefined,
      khmerName: rec.khmerName != null || rec.khmer_name != null
        ? String(rec.khmerName ?? rec.khmer_name).trim() || undefined
        : undefined,
      categoryId: rec.categoryId != null || rec.category_id != null
        ? String(rec.categoryId ?? rec.category_id)
        : undefined,
      categoryType: categoryTypeRaw === 'food' || categoryTypeRaw === 'drink' ? categoryTypeRaw : undefined,
      size: rec.size != null && String(rec.size).trim() ? String(rec.size) : undefined,
      qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
      groupNo: Number.isFinite(groupNo) ? groupNo : undefined,
      course: parseMenuCourse(rec.course),
    });
  }
  return items.length ? items : [];
}

export function setItemsSignature(setItems: OrderSetItem[] | null | undefined): string {
  if (!setItems?.length) return '';
  return [...setItems]
    .map((row) => `${row.menuItemId}:${row.size ?? ''}:${row.qty}:${row.groupNo ?? ''}`)
    .sort()
    .join('|');
}

/** Shown qty = setItems.qty × SET line qty. No prices. */
export function formatSetContents(
  setItems: OrderSetItem[] | null | undefined,
  lineQty = 1,
): string[] {
  if (!setItems?.length) return [];
  const multiplier = Number.isFinite(lineQty) && lineQty > 0 ? lineQty : 1;
  return setItems.map((row) => {
    const qty = (row.qty > 0 ? row.qty : 1) * multiplier;
    const size = row.size?.trim() ? ` · ${row.size.trim()}` : '';
    const name = (row.name || row.menuItemId || 'Item').trim();
    return `${qty}× ${name}${size}`;
  });
}

export function setGroupsPayload(groups: MenuSetGroup[]): MenuSetGroup[] {
  return groups.map((group, index) => {
    const items = group.items.map((item) => ({
      menuItemId: item.menuItemId,
      ...(item.size ? { size: item.size } : {}),
      ...(item.qty && item.qty !== 1 ? { qty: item.qty } : { qty: item.qty ?? 1 }),
    }));
    const choose = group.choose != null && group.choose > 0 && group.choose <= items.length
      ? group.choose
      : undefined;
    return {
      label: group.label.trim() || `Group ${index + 1}`,
      ...(choose != null ? { choose } : {}),
      items,
    };
  });
}
