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
    const storage = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

function readStored(): Record<string, BillDiscountDraft> {
  try {
    const raw = sessionStore()?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BillDiscountDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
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
