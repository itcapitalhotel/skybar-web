'use client';

import React from 'react';
import type { ReceiptPaperWidth, ReceiptPreviewData } from '@/lib/receiptPreview';
import { RECEIPT_PAPER_WIDTH_PX } from '@/lib/receiptPreview';
import { formatChangeRiel, formatMoney, lineTotal } from '@/lib/receiptMoney';

export interface ReceiptPreviewProps {
  header: string;
  footer: string;
  currencySymbol: string;
  data: ReceiptPreviewData;
  paperWidth?: ReceiptPaperWidth;
  className?: string;
}

function formatWhen(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function tenderLabel(method?: string | null): string {
  const m = (method ?? '').trim().toLowerCase();
  if (m === 'ent' || m === 'entertainment') return 'ENT';
  if (m.includes('qr')) return 'QR';
  if (m.includes('room')) return 'Room';
  if (m.includes('cash')) return 'Cash';
  if (m.includes('card')) return 'Card';
  return method?.trim() || 'Payment';
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between gap-2 text-gray-800">
      <span>{label}</span>
      <span className="text-right">{value}</span>
    </p>
  );
}

export default function ReceiptPreview({
  header,
  footer,
  currencySymbol,
  data,
  paperWidth = '58mm',
  className = '',
}: ReceiptPreviewProps) {
  const widthPx = RECEIPT_PAPER_WIDTH_PX[paperWidth];
  const extraHeader = header
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/wyndham|legrand|skybar|monivong/i.test(l));
  const extraFooter = footer
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/thank you|skybar/i.test(l));
  const closed = formatWhen(data.closedAt) ?? formatWhen(data.openedAt);
  const discount = data.discount ?? 0;
  const billCheck = !data.paymentId;

  return (
    <div className={`flex justify-center ${className}`}>
      <article
        className="bg-white text-black shadow-lg rounded-sm font-mono text-[12px] leading-snug select-text"
        style={{ width: widthPx, maxWidth: '100%' }}
        aria-label="Receipt preview"
      >
        <div className="px-3 py-4 space-y-3">
          <header className="text-center border-b border-dashed border-gray-400 pb-3 space-y-1">
            <img
              src="/wyndham-grand-logo.png"
              alt="Wyndham Grand Phnom Penh Capital"
              className="mx-auto w-[92%] h-auto"
            />
            <p className="font-bold text-[13px] tracking-tight">LeGrand Skybar</p>
            <p className="text-gray-700 text-[10px]">ហោកហៀង កូអិលធីឌី / HOA KHEANG CO., LTD</p>
            <p className="text-gray-600 text-[10px]">ផ្លូវព្រះមុនីវង្ស (៩៣) លេខ ១០៣</p>
            <p className="text-gray-600 text-[10px]">103 Preah Monivong Blvd (93)</p>
            <p className="text-gray-600 text-[10px]">Phnom Penh 120210, Cambodia</p>
            <p className="text-gray-600 text-[10px]">+855 23 902 929</p>
            {extraHeader.map((line, i) => (
              <p key={`h-${i}`} className="text-gray-600 text-[10px]">{line}</p>
            ))}
          </header>

          <p className="text-center font-bold tracking-wide text-[12px]">
            {billCheck ? 'ប័ណ្ណគិតលុយ / BILL CHECK' : 'វិក្កយបត្រពាណិជ្ជកម្ម / COMMERCIAL INVOICE'}
          </p>

          <div className="text-[10px] text-gray-600 space-y-0.5 border-b border-dashed border-gray-300 pb-2">
            {closed ? <MetaRow label="កាលបរិច្ឆេទ / Date" value={closed} /> : null}
            {data.staffName ? <MetaRow label="អ្នកគិតលុយ / Cashier" value={data.staffName} /> : null}
            {data.orderId ? <MetaRow label="លេខវិក្កយបត្រ / Invoice" value={data.orderId} /> : null}
            {data.tableLabel ? (
              <MetaRow
                label="តុ / Table"
                value={`${data.tableLabel}${data.zoneLabel ? `  ${data.zoneLabel}` : ''}`}
              />
            ) : null}
          </div>

          <section className="text-[11px] leading-tight">
            <div className="grid grid-cols-[minmax(0,1fr)_3.4rem_1.6rem_3.4rem] gap-x-1 text-gray-500 border-b border-dashed border-gray-400 pb-0.5 mb-1">
              <span>Item</span>
              <span className="text-right">Price</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Total</span>
            </div>
            {data.items.length === 0 ? (
              <p className="text-gray-500 text-center py-2">No line items</p>
            ) : (
              data.items.map((item, idx) => {
                const total = lineTotal(item.qty, item.unitPrice);
                return (
                  <div key={`line-${idx}`} className="grid grid-cols-[minmax(0,1fr)_3.4rem_1.6rem_3.4rem] gap-x-1 items-start py-0.5">
                    <div className="min-w-0 pr-1">
                      <p className="text-gray-900 break-words [overflow-wrap:anywhere] line-clamp-2 leading-snug">
                        {item.name}
                      </p>
                      {item.size ? (
                        <p className="text-gray-500 text-[9px] pl-1 leading-tight">{item.size}</p>
                      ) : null}
                    </div>
                    <span className="tabular-nums text-right text-gray-900">{formatMoney(item.unitPrice, currencySymbol)}</span>
                    <span className="tabular-nums text-right text-gray-900">{item.qty}</span>
                    <span className="tabular-nums text-right text-gray-900">{formatMoney(total, currencySymbol)}</span>
                  </div>
                );
              })
            )}
          </section>

          <section className="border-t border-dashed border-gray-400 pt-2 space-y-1 text-gray-800">
            <div className="flex justify-between gap-2">
              <span>សរុបរង / Subtotal</span>
              <span className="tabular-nums">{formatMoney(data.subtotal, currencySymbol)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>សេវាកម្ម / Service</span>
              <span className="tabular-nums">{formatMoney(data.serviceCharge, currencySymbol)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>អាករ / VAT</span>
              <span className="tabular-nums">{formatMoney(data.vat, currencySymbol)}</span>
            </div>
            {(data.discountTotal ?? 0) > 0 ? (
              <div className="flex justify-between gap-2 text-emerald-700">
                <span>បញ្ចុះតម្លៃ / Disc. Total</span>
                <span className="tabular-nums">−{formatMoney(data.discountTotal ?? 0, currencySymbol)}</span>
              </div>
            ) : null}
            {(data.discountFood ?? 0) > 0 ? (
              <div className="flex justify-between gap-2 text-emerald-700">
                <span>បញ្ចុះអាហារ / Disc. Food</span>
                <span className="tabular-nums">−{formatMoney(data.discountFood ?? 0, currencySymbol)}</span>
              </div>
            ) : null}
            {(data.discountDrink ?? 0) > 0 ? (
              <div className="flex justify-between gap-2 text-emerald-700">
                <span>បញ្ចុះភេសជ្ជៈ / Disc. Drink</span>
                <span className="tabular-nums">−{formatMoney(data.discountDrink ?? 0, currencySymbol)}</span>
              </div>
            ) : null}
            {(data.discountItems ?? 0) > 0 ? (
              <div className="flex justify-between gap-2 text-emerald-700">
                <span>បញ្ចុះមុខទំនិញ / Disc. Items</span>
                <span className="tabular-nums">−{formatMoney(data.discountItems ?? 0, currencySymbol)}</span>
              </div>
            ) : null}
            {discount > 0 && !(data.discountTotal || data.discountFood || data.discountDrink || data.discountItems) ? (
              <div className="flex justify-between gap-2 text-emerald-700">
                <span>Discount</span>
                <span className="tabular-nums">−{formatMoney(discount, currencySymbol)}</span>
              </div>
            ) : null}
            <div className="flex justify-between gap-2 font-bold text-[12px] border-t border-dashed border-gray-400 pt-2 mt-1">
              <span>{billCheck ? 'សរុប / AMOUNT DUE (USD)' : 'សរុប / TOTAL (USD)'}</span>
              <span className="tabular-nums">{formatMoney(data.total, currencySymbol)}</span>
            </div>
            <div className="flex justify-between gap-2 font-bold text-[12px]">
              <span>សរុប / TOTAL (KHR)</span>
              <span className="tabular-nums">{formatChangeRiel(data.total)}</span>
            </div>
            {(data.tip ?? 0) > 0 ? (
              <div className="flex justify-between gap-2 text-[11px]">
                <span>ធីប / Tip</span>
                <span className="tabular-nums">{formatMoney(data.tip ?? 0, currencySymbol)}</span>
              </div>
            ) : null}
            {!billCheck ? (
              <div className="space-y-1 text-[11px] pt-1">
                {(data.tenders?.length
                  ? data.tenders
                  : [{ method: data.method, amount: data.total, cardName: data.cardName, roomNumber: data.roomNumber }]
                ).map((tender, index) => (
                  <div key={`${tender.method}-${index}`} className="flex justify-between gap-2">
                    <span>
                      {tenderLabel(tender.method)}
                      {tender.method === 'card' && tender.cardName ? ` ${tender.cardName}` : ''}
                      {tender.method === 'room' && tender.roomNumber ? ` ${tender.roomNumber}` : ''}
                    </span>
                    <span className="tabular-nums">{formatMoney(tender.amount, currencySymbol)}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {billCheck ? (
              <div className="pt-3 space-y-3 text-[11px] text-gray-800">
                <p>Name : <span className="tracking-[0.18em]">............................</span></p>
                <p>Room Number : <span className="tracking-[0.18em]">......................</span></p>
                <div className="space-y-1">
                  <p>Signature :</p>
                  <div className="border-b border-gray-500 h-10" />
                  <div className="border-b border-gray-500 h-8" />
                </div>
              </div>
            ) : null}
          </section>

          <footer className="text-center border-t border-dashed border-gray-400 pt-3 text-gray-600 text-[10px] space-y-0.5">
            <p>រួមបញ្ចូលអាករ / Incl. VAT</p>
            <p>Exchange Rate  $1 = KHR 4,000</p>
            <p className="pt-1">សូមអរគុណ សូមអញ្ជើញមកម្ដងទៀត</p>
            <p>Thank you, see you again soon!</p>
            {extraFooter.map((line, i) => (
              <p key={`f-${i}`}>{line}</p>
            ))}
          </footer>
        </div>
      </article>
    </div>
  );
}
