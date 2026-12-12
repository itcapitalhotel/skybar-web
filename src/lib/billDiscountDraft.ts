/** Discount typed on Bill Check, reused when the same table is paid. */

export type BillDiscountDraft = {
  kinds: string[];
  discountTotal: string;
  discountFood: string;
  discountDrink: string;
  discountTotalPercent: string;
  discountFoodPercent: string;
  discountDrinkPercent: string;
  itemDiscounts: Record<string, { amount: string; percent: string }>;
};

const drafts = new Map<string, BillDiscountDraft>();

export function readBillDiscount(tableId: string): BillDiscountDraft | undefined {
  return drafts.get(tableId);
}

export function writeBillDiscount(tableId: string, draft: BillDiscountDraft) {
  drafts.set(tableId, draft);
}

export function clearBillDiscount(tableId: string) {
  drafts.delete(tableId);
}

export function billDiscountHasValue(draft: BillDiscountDraft | undefined): boolean {
  if (!draft) return false;
  if (draft.kinds.length > 0) return true;
  return Object.values(draft.itemDiscounts).some((line) => line.amount.trim() !== '' || line.percent.trim() !== '');
}
