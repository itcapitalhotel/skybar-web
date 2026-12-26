/** Discount first, then deposit. Never subtract deposit twice. */

export type DepositMethod = 'cash' | 'card' | 'qr';

export const DEPOSIT_METHODS: { id: DepositMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'qr', label: 'QR' },
];

export function money2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function parseDepositAmount(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? '').replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return money2(n);
}

/** After-discount total minus prepaid booking deposit. */
export function collectAmountDue(totalAfterDiscount: number, deposit = 0): number {
  return Math.max(0, money2(totalAfterDiscount) - money2(Math.max(0, deposit)));
}

/** Use remaining deposit on the first guest checks until it is gone. */
export function applyDepositAcrossShares(shares: number[], deposit = 0): number[] {
  let remaining = money2(Math.max(0, deposit));
  return shares.map((share) => {
    const bill = money2(Math.max(0, share));
    const take = Math.min(remaining, bill);
    remaining = money2(remaining - take);
    return money2(bill - take);
  });
}

export function depositMethodLabel(method?: string | null): string {
  const m = (method ?? '').trim().toLowerCase();
  if (m.includes('qr')) return 'QR';
  if (m.includes('cash')) return 'Cash';
  if (m.includes('card')) return 'Card';
  return '';
}

/** Paid receipt / shift line: QR (Deposit), Cash (Deposit), Card (Deposit). */
export function depositTenderLabel(method?: string | null): string {
  const name = depositMethodLabel(method);
  return name ? `${name} (Deposit)` : 'Deposit';
}

export function formatDepositBadge(depositAmount?: number, guestName?: string): string | null {
  const d = money2(depositAmount ?? 0);
  if (d <= 0) return null;
  const name = guestName?.trim();
  return name ? `${name} · Deposit $${d.toFixed(2)}` : `Deposit $${d.toFixed(2)}`;
}
