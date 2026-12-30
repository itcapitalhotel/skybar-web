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
  freeQty?: number | null;
};

export function isFreeLine(item: FreeLineLike | null | undefined): boolean {
  if (!item) return false;
  if (item.free === true || item.complimentary === true || item.isFree === true || item.freeItem === true) {
    return true;
  }
  return Number(item.discountPercent) >= 100;
}

export function clampFreeQty(qty: number, freeQty: number): number {
  const q = Math.max(1, Math.floor(Number(qty) || 1));
  const f = Math.floor(Number(freeQty) || 0);
  if (f <= 0) return 0;
  return Math.min(q, f);
}

/** POST /orders/{tableId}/items — partial FREE uses freeQty; whole line uses free:true. */
export function addItemFreePayload(
  qty: number,
  opts: { free?: boolean; freeQty?: number | null },
): { free?: boolean; freeQty?: number } {
  const q = Math.max(1, Math.floor(Number(qty) || 1));
  const hasFreeQty = opts.freeQty != null && Number.isFinite(Number(opts.freeQty));
  const fq = hasFreeQty
    ? clampFreeQty(q, Number(opts.freeQty))
    : opts.free
      ? q
      : 0;
  if (fq <= 0) return {};
  if (fq >= q) return { free: true };
  return { freeQty: fq };
}

/** Complimentary units on a check line. Split FREE rows use qty; mixed rows use freeQty. */
export function lineFreeQty(item: FreeLineLike | null | undefined): number {
  if (!item || item.status === 'Voided') return 0;
  const qty = Number(item.qty);
  const q = Number.isFinite(qty) && qty > 0 ? qty : 0;
  const explicit = Number(item.freeQty);
  if (Number.isFinite(explicit) && explicit > 0) {
    return q > 0 ? Math.min(q, explicit) : explicit;
  }
  if (isFreeLine(item)) return q;
  return 0;
}

export function billedLineTotal(item: FreeLineLike | null | undefined): number {
  if (!item || item.status === 'Voided') return 0;
  const qty = Number(item.qty);
  const price = Number(item.unitPrice);
  const q = Number.isFinite(qty) ? qty : 0;
  const p = Number.isFinite(price) ? price : 0;
  const paidQty = Math.max(0, q - lineFreeQty(item));
  return Math.round(paidQty * p * 100) / 100;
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
