/** Cent-safe money helpers for receipt line totals. */
export function lineTotal(qty: number, unitPrice: number): number {
  const q = Number.isFinite(qty) ? qty : 0;
  const u = Number.isFinite(unitPrice) ? unitPrice : 0;
  return Math.round(q * u * 100) / 100;
}

export function formatMoney(amount: number, currencySymbol: string): string {
  const n = Number.isFinite(amount) ? amount : 0;
  const sign = n < 0 ? '-' : '';
  return `${sign}${currencySymbol}${Math.abs(n).toFixed(2)}`;
}

/** Guest change in Khmer riel. 1 USD = 4,000 riel. */
export const RIEL_PER_USD = 4000;

export function usdToRiel(usd: number): number {
  const n = Number.isFinite(usd) ? usd : 0;
  return Math.round(n * RIEL_PER_USD);
}

export function rielToUsd(riel: number): number {
  const n = Number.isFinite(riel) ? riel : 0;
  return Math.round((n / RIEL_PER_USD) * 100) / 100;
}

export function parseRielInput(raw: string): number {
  const n = Number(String(raw).replace(/[,\s៛]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function formatChangeRiel(usd: number): string {
  const n = Number.isFinite(usd) ? usd : 0;
  const riel = usdToRiel(Math.abs(n));
  const sign = n < 0 ? '-' : '';
  return `${sign}${riel.toLocaleString('en-US')} ៛`;
}
