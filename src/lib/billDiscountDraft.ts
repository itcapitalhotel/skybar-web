/** Discount and tip typed on Bill Check, kept per table until that table is paid. */

export type BillDiscountDraft = {
  kinds: string[];
  discountTotal: string;
  discountFood: string;
  discountDrink: string;
  discountTotalPercent: string;
  discountFoodPercent: string;
  discountDrinkPercent: string;
  itemDiscounts: Record<string, { amount: string; percent: string }>;
  tip: string;
};

const STORAGE_KEY = 'naknak-bill-discount-by-table';
const drafts = new Map<string, BillDiscountDraft>();

export type PendingBillDiscount = {
  kinds?: string[] | null;
  discountTotal?: number | null;
  discountFood?: number | null;
  discountDrink?: number | null;
  discountTotalPercent?: number | null;
  discountFoodPercent?: number | null;
  discountDrinkPercent?: number | null;
  itemDiscounts?: { itemId: string; amount?: number | null; percent?: number | null }[] | null;
  tip?: number | null;
};

function emptyDraft(): BillDiscountDraft {
  return {
    kinds: [],
    discountTotal: '',
    discountFood: '',
    discountDrink: '',
    discountTotalPercent: '',
    discountFoodPercent: '',
    discountDrinkPercent: '',
    itemDiscounts: {},
    tip: '',
  };
}

function cloneDraft(draft: BillDiscountDraft): BillDiscountDraft {
  return {
    kinds: [...draft.kinds],
    discountTotal: draft.discountTotal,
    discountFood: draft.discountFood,
    discountDrink: draft.discountDrink,
    discountTotalPercent: draft.discountTotalPercent,
    discountFoodPercent: draft.discountFoodPercent,
    discountDrinkPercent: draft.discountDrinkPercent,
    itemDiscounts: Object.fromEntries(
      Object.entries(draft.itemDiscounts).map(([id, line]) => [id, { amount: line.amount, percent: line.percent }]),
    ),
    tip: draft.tip ?? '',
  };
}

function sessionStore(): Storage | null {
  try {
    const local = (globalThis as { localStorage?: Storage }).localStorage;
    if (local) return local;
    const storage = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

function parseStore(raw: string | null): Record<string, BillDiscountDraft> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, BillDiscountDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readStored(): Record<string, BillDiscountDraft> {
  try {
    const local = parseStore(sessionStore()?.getItem(STORAGE_KEY) ?? null);
    if (Object.keys(local).length > 0) return local;
    const session = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    return parseStore(session?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return {};
  }
}

function writeStored(store: Record<string, BillDiscountDraft>) {
  try {
    sessionStore()?.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* the in-memory map still keeps this session */
  }
}

export function readBillDiscount(tableId: string): BillDiscountDraft | undefined {
  const id = tableId.trim();
  if (!id) return undefined;
  const cached = drafts.get(id);
  if (cached) return cloneDraft(cached);
  const stored = readStored()[id];
  if (!stored) return undefined;
  const draft = { ...emptyDraft(), ...stored, itemDiscounts: stored.itemDiscounts ?? {}, tip: stored.tip ?? '' };
  drafts.set(id, draft);
  return cloneDraft(draft);
}

export function writeBillDiscount(tableId: string, draft: BillDiscountDraft) {
  const id = tableId.trim();
  if (!id) return;
  const next = cloneDraft({ ...emptyDraft(), ...draft, tip: draft.tip ?? '' });
  if (!billDiscountHasValue(next)) {
    clearBillDiscount(id);
    return;
  }
  drafts.set(id, next);
  const store = readStored();
  for (const [key, value] of drafts) store[key] = cloneDraft(value);
  writeStored(store);
}

export function clearBillDiscount(tableId: string) {
  const id = tableId.trim();
  if (!id) return;
  drafts.delete(id);
  const store = readStored();
  delete store[id];
  for (const [key, value] of drafts) store[key] = cloneDraft(value);
  writeStored(store);
}

export function billDiscountHasValue(draft: BillDiscountDraft | undefined): boolean {
  if (!draft) return false;
  if (draft.kinds.length > 0) return true;
  if ((draft.tip ?? '').trim() !== '') return true;
  return Object.values(draft.itemDiscounts).some((line) => line.amount.trim() !== '' || line.percent.trim() !== '');
}

function moneyText(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Math.round(n * 100) / 100);
}

function inferKinds(pending: PendingBillDiscount): string[] {
  const kinds = (pending.kinds ?? []).map((kind) => String(kind).trim()).filter(Boolean);
  if (kinds.length > 0) return [...new Set(kinds)];
  const next: string[] = [];
  if (moneyText(pending.discountTotal) || moneyText(pending.discountTotalPercent)) next.push('total');
  if (moneyText(pending.discountFood) || moneyText(pending.discountFoodPercent)) next.push('food');
  if (moneyText(pending.discountDrink) || moneyText(pending.discountDrinkPercent)) next.push('drink');
  if ((pending.itemDiscounts ?? []).some((line) => moneyText(line.amount) || moneyText(line.percent))) next.push('items');
  return next;
}

export function draftFromPending(pending: PendingBillDiscount | null | undefined): BillDiscountDraft | undefined {
  if (!pending) return undefined;
  const itemDiscounts: BillDiscountDraft['itemDiscounts'] = {};
  for (const line of pending.itemDiscounts ?? []) {
    const id = String(line.itemId ?? '').trim();
    if (!id) continue;
    itemDiscounts[id] = { amount: moneyText(line.amount), percent: moneyText(line.percent) };
  }
  const draft: BillDiscountDraft = {
    kinds: inferKinds(pending),
    discountTotal: moneyText(pending.discountTotal),
    discountFood: moneyText(pending.discountFood),
    discountDrink: moneyText(pending.discountDrink),
    discountTotalPercent: moneyText(pending.discountTotalPercent),
    discountFoodPercent: moneyText(pending.discountFoodPercent),
    discountDrinkPercent: moneyText(pending.discountDrinkPercent),
    itemDiscounts,
    tip: moneyText(pending.tip),
  };
  return billDiscountHasValue(draft) ? draft : undefined;
}

export function pendingFromDraft(draft: BillDiscountDraft): PendingBillDiscount {
  const num = (raw: string) => {
    const n = parseFloat(raw);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  };
  const itemDiscounts = Object.entries(draft.itemDiscounts)
    .map(([itemId, line]) => ({
      itemId,
      amount: num(line.amount) || undefined,
      percent: num(line.percent) || undefined,
    }))
    .filter((line) => (line.amount ?? 0) > 0 || (line.percent ?? 0) > 0);
  return {
    kinds: draft.kinds,
    discountTotal: draft.kinds.includes('total') ? num(draft.discountTotal) : 0,
    discountFood: draft.kinds.includes('food') ? num(draft.discountFood) : 0,
    discountDrink: draft.kinds.includes('drink') ? num(draft.discountDrink) : 0,
    discountTotalPercent: draft.kinds.includes('total') ? num(draft.discountTotalPercent) : 0,
    discountFoodPercent: draft.kinds.includes('food') ? num(draft.discountFoodPercent) : 0,
    discountDrinkPercent: draft.kinds.includes('drink') ? num(draft.discountDrinkPercent) : 0,
    itemDiscounts,
    tip: num(draft.tip),
  };
}

export function hydrateBillDiscount(tableId: string, pending: PendingBillDiscount | null | undefined) {
  const draft = draftFromPending(pending);
  if (!draft) return;
  writeBillDiscount(tableId, draft);
}
