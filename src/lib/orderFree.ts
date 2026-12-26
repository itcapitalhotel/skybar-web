/** Complimentary / 100% discount lines from the order and payment APIs. */

export type FreeLineLike = {
  free?: boolean | null;
  complimentary?: boolean | null;
  isFree?: boolean | null;
  freeItem?: boolean | null;
  discountPercent?: number | null;
  status?: string | null;
  qty?: number | null;
  unitPrice?: number | null;
};

export function isFreeLine(item: FreeLineLike | null | undefined): boolean {
  if (!item) return false;
  if (item.free === true || item.complimentary === true || item.isFree === true || item.freeItem === true) {
    return true;
  }
  return Number(item.discountPercent) >= 100;
}

export function billedLineTotal(item: FreeLineLike | null | undefined): number {
  if (!item || item.status === 'Voided' || isFreeLine(item)) return 0;
  const qty = Number(item.qty);
  const price = Number(item.unitPrice);
  const q = Number.isFinite(qty) ? qty : 0;
  const p = Number.isFinite(price) ? price : 0;
  return Math.round(q * p * 100) / 100;
}

export function parseFreeFields(raw: Record<string, unknown>): {
  free: boolean;
  discountPercent?: number;
  discountAmount?: number;
} {
  const discountPercent = Number(raw.discountPercent ?? raw.discount_percent);
  const discountAmount = Number(raw.discountAmount ?? raw.discount_amount);
  const free = isFreeLine({
    free: raw.free === true,
    complimentary: raw.complimentary === true,
    isFree: raw.isFree === true || raw.is_free === true,
    freeItem: raw.freeItem === true || raw.free_item === true,
    discountPercent: Number.isFinite(discountPercent) ? discountPercent : undefined,
  });
  return {
    free,
    ...(Number.isFinite(discountPercent) ? { discountPercent } : {}),
    ...(Number.isFinite(discountAmount) ? { discountAmount } : {}),
  };
}

/** Item-summary print uses "Food" | "Drink". Analytics uses "food" | "drink". */
export function soldCategoryBucket(raw: string | null | undefined): 'Food' | 'Drink' | null {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'food') return 'Food';
  if (value === 'drink' || value === 'beverage' || value === 'beverages') return 'Drink';
  return null;
}
