'use client';

import React, { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import ReceiptPreview from '@/components/ReceiptPreview';
import { paymentsApi } from '@/lib/api/client';
import {
  mapReceiptApiToPreview,
  SAMPLE_RECEIPT_PREVIEW,
  RECEIPT_PAPER_WIDTH_PX,
  type ReceiptPaperWidth,
  type ReceiptPreviewData,
} from '@/lib/receiptPreview';

interface ReceiptLayoutReviewerProps {
  receiptHeader: string;
  receiptFooter: string;
  currencySymbol: string;
}

type TicketKind = 'bill' | 'invoice' | 'kitchen' | 'cancel' | 'change-table' | 'change-food';

const TICKETS: { id: TicketKind; label: string; hint: string }[] = [
  { id: 'bill', label: 'Bill check', hint: 'Unpaid guest check with name, room, and signature' },
  { id: 'invoice', label: 'Paid receipt', hint: 'Commercial invoice after payment' },
  { id: 'kitchen', label: 'Kitchen', hint: 'Each category prints to its own printer IP. Food on the Kitchen printer is two slips (SERVICE and CHEF). Other categories print one slip.' },
  { id: 'cancel', label: 'Item cancel', hint: 'Void ticket for the kitchen' },
  { id: 'change-table', label: 'Change table', hint: 'From table to table only — no items' },
  { id: 'change-food', label: 'Change food', hint: 'Selected items moved to another table' },
];

const NOW = '2026-11-30 13:40  Service';

const FOOD_LINES = [
  { qty: 1, name: 'Grilled Sea Bass', khmer: 'ត្រីអាំង', size: 'Regular', note: 'No chili' },
  { qty: 2, name: 'Truffle Fries', note: 'No salt' },
];

const DRINK_LINES = [
  { qty: 2, name: 'Signature Sunset', khmer: 'ស៊ីហ្គណេច័រ', size: 'Single' },
];

function KitchenSlip({
  paperWidth,
  banner,
  bannerKhmer,
  role,
  station,
  lines,
  tableLine,
  swap,
  tableOnly,
}: {
  paperWidth: ReceiptPaperWidth;
  banner?: string;
  bannerKhmer?: string;
  role?: { english: string; khmer: string };
  station?: string;
  lines?: { qty: number; name: string; khmer?: string; size?: string; note?: string; reason?: string }[];
  tableLine?: string;
  swap?: { from: string; to: string };
  tableOnly?: boolean;
}) {
  const widthPx = RECEIPT_PAPER_WIDTH_PX[paperWidth];
  return (
    <div className="flex justify-center">
      <article
        className="bg-white text-black shadow-lg rounded-sm font-mono text-[12px] leading-snug"
        style={{ width: widthPx, maxWidth: '100%' }}
      >
        <div className="px-3 py-4 space-y-2">
          {role ? (
            <div className="text-center text-black pb-1">
              <p className="font-black text-2xl tracking-wide leading-none">{role.english}</p>
              <p className="mt-1 text-[13px] leading-tight">{role.khmer}</p>
            </div>
          ) : null}
          {banner === 'ITEM CANCEL' ? (
            <p className="text-center font-bold tracking-wide bg-black text-white py-2 text-lg leading-tight">
              ITEM
              <br />
              CANCEL
            </p>
          ) : null}
          {banner && banner !== 'ITEM CANCEL' ? (
            <div className="text-center leading-snug space-y-0.5">
              <p className="font-bold tracking-wide text-sm">{banner}</p>
              {bannerKhmer ? <p className="text-[12px]">{bannerKhmer}</p> : null}
            </div>
          ) : null}
          {station ? <p className="text-center font-bold text-sm">{station}</p> : null}
          {swap && tableOnly ? (
            <div className="text-center space-y-1">
              <p className="font-black text-2xl tracking-wide bg-black text-white py-2">{swap.from}</p>
              <p className="font-black text-xl leading-none">{'->'}</p>
              <p className="font-black text-2xl tracking-wide bg-black text-white py-2">{swap.to}</p>
              <p className="font-bold text-sm">ពី {swap.from}   ទៅ {swap.to}</p>
            </div>
          ) : swap ? (
            <div className="text-center font-bold leading-snug">
              <p>{swap.from}  {'->'}  {swap.to}</p>
              <p className="font-normal text-[12px]">ពី {swap.from}   ទៅ {swap.to}</p>
            </div>
          ) : (
            <p>{tableLine}</p>
          )}
          {tableOnly ? null : (
            <>
              <div className="flex justify-between font-bold">
                <span>CHK ID</span>
                <span>12</span>
              </div>
              <p>{NOW}</p>
            </>
          )}
          {lines && lines.length > 0 ? (
            <>
              <div className="border-t border-dashed border-gray-400" />
              {lines.map((line, index) => (
                <div key={`${line.name}-${index}`} className={`space-y-0.5 ${index > 0 ? 'border-t border-dashed border-gray-300 pt-2' : ''}`}>
                  <div className="flex justify-between gap-2 font-semibold">
                    <span className="break-words">{line.name}</span>
                    <span>x{line.qty}</span>
                  </div>
                  {line.khmer ? <p className="text-[11px]">{line.khmer}</p> : null}
                  {line.size ? <p className="text-[11px]">  Size: {line.size}</p> : null}
                  {line.note ? <p className="text-[11px]">  Note: {line.note}</p> : null}
                  {line.reason ? <p className="text-[11px]">  Reason: {line.reason}</p> : null}
                </div>
              ))}
            </>
          ) : null}
        </div>
      </article>
    </div>
  );
}

export function ReceiptLayoutReviewer({
  receiptHeader,
  receiptFooter,
  currencySymbol,
}: ReceiptLayoutReviewerProps) {
  const [paperWidth, setPaperWidth] = useState<ReceiptPaperWidth>('58mm');
  const [ticket, setTicket] = useState<TicketKind>('bill');
  const [paymentIdInput, setPaymentIdInput] = useState('');
  const [previewData, setPreviewData] = useState<ReceiptPreviewData>(SAMPLE_RECEIPT_PREVIEW);
  const [source, setSource] = useState<'sample' | 'api'>('sample');
  const [loading, setLoading] = useState(false);
  const guestTicket = ticket === 'bill' || ticket === 'invoice';
  const guestData: ReceiptPreviewData = ticket === 'bill'
    ? { ...previewData, paymentId: undefined, cashTendered: null, change: 0, tip: 0 }
    : previewData.paymentId
      ? previewData
      : { ...previewData, paymentId: 'preview-sample' };

  const loadPaymentReceipt = async () => {
    const id = paymentIdInput.trim();
    if (!id) {
      toast.error('Enter a payment ID from a completed order');
      return;
    }
    setLoading(true);
    try {
      const receipt = await paymentsApi.getReceipt(id);
      setPreviewData(mapReceiptApiToPreview(receipt as unknown as Record<string, unknown>));
      setSource('api');
      setTicket('invoice');
      toast.success('Receipt loaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load receipt');
    } finally {
      setLoading(false);
    }
  };

  const useSample = () => {
    setPreviewData(SAMPLE_RECEIPT_PREVIEW);
    setSource('sample');
    setPaymentIdInput('');
  };

  const selected = TICKETS.find((item) => item.id === ticket) ?? TICKETS[0];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
        <p className="text-xs text-muted-foreground leading-relaxed">
          Choose a ticket to review. Bill check and paid receipt include the same discount lines as print (total, food, drink, items, and %). Kitchen, cancel, and table-move tickets follow the kitchen tape.
        </p>
        <div className="flex flex-wrap gap-2">
          {TICKETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTicket(item.id)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                ticket === item.id
                  ? 'bg-primary/15 border-primary/40 text-primary'
                  : 'border-border text-muted-foreground hover:bg-muted/40 hover:text-foreground'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">{selected.hint}</p>
        <div className="flex flex-wrap items-end gap-3">
          {guestTicket ? (
            <>
              <div className="flex-1 min-w-[12rem]">
                <label className="block text-[10px] uppercase text-muted-foreground mb-1">Load real payment</label>
                <input
                  value={paymentIdInput}
                  onChange={(e) => setPaymentIdInput(e.target.value)}
                  placeholder="pay-001"
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm font-mono"
                />
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadPaymentReceipt()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-primary/30 text-primary hover:bg-primary/10 disabled:opacity-50"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                Load receipt
              </button>
              <button
                type="button"
                onClick={useSample}
                className="px-3 py-2 rounded-lg text-xs border border-border text-muted-foreground hover:text-foreground"
              >
                Sample data
              </button>
            </>
          ) : null}
          <div>
            <label className="block text-[10px] uppercase text-muted-foreground mb-1">Paper</label>
            <select
              value={paperWidth}
              onChange={(e) => setPaperWidth(e.target.value as ReceiptPaperWidth)}
              className="bg-background border border-border rounded-lg px-2 py-2 text-xs"
            >
              <option value="58mm">58mm (~302px)</option>
              <option value="80mm">80mm (~576px)</option>
            </select>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground">
          {guestTicket
            ? `Showing: ${source === 'sample' ? 'sample ticket' : `payment ${previewData.paymentId ?? '—'}`}${previewData.items.length === 0 && source === 'api' ? ' — API returned no items[]' : ''}`
            : 'Showing: sample kitchen tape'}
        </p>
      </div>

      <div className="p-4 rounded-xl bg-white/5 border border-border">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-4">{selected.label}</p>
        {guestTicket ? (
          <ReceiptPreview
            header={receiptHeader}
            footer={receiptFooter}
            currencySymbol={currencySymbol || '$'}
            data={guestData}
            paperWidth={paperWidth}
          />
        ) : null}
        {ticket === 'kitchen' ? (
          <div className="space-y-8">
            <div className="space-y-3">
              <p className="text-center text-xs font-semibold text-foreground">Food / Kitchen — two slips, same ticket</p>
              <div className="flex flex-col items-center justify-center gap-6 xl:flex-row xl:items-start">
                <div className="space-y-2">
                  <p className="text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Service</p>
                  <KitchenSlip
                    paperWidth={paperWidth}
                    role={{ english: 'SERVICE', khmer: 'សេវាកម្ម' }}
                    station="FOOD"
                    tableLine="Table  T3  MOON AREA"
                    lines={FOOD_LINES}
                  />
                </div>
                <div className="space-y-2">
                  <p className="text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Chef</p>
                  <KitchenSlip
                    paperWidth={paperWidth}
                    role={{ english: 'CHEF', khmer: 'ចុងភៅ' }}
                    station="FOOD"
                    tableLine="Table  T3  MOON AREA"
                    lines={FOOD_LINES}
                  />
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-center text-xs font-semibold text-foreground">Drink — one slip, no role header</p>
              <KitchenSlip
                paperWidth={paperWidth}
                station="COCKTAILS"
                tableLine="Table  T3  MOON AREA"
                lines={DRINK_LINES}
              />
            </div>
            <p className="text-center text-[11px] text-muted-foreground">
              Lounge Area and Sky Area also print one slip, with no SERVICE or CHEF header.
            </p>
          </div>
        ) : null}
        {ticket === 'cancel' ? (
          <KitchenSlip
            paperWidth={paperWidth}
            banner="ITEM CANCEL"
            station="KITCHEN"
            tableLine="Table  T3  MOON AREA"
            lines={[
              { qty: 1, name: 'Truffle Fries', reason: 'Guest changed mind' },
            ]}
          />
        ) : null}
        {ticket === 'change-table' ? (
          <KitchenSlip
            paperWidth={paperWidth}
            banner="CHANGE TABLE"
            bannerKhmer="ប្តូរតុ"
            swap={{ from: 'T3', to: 'T7' }}
            tableOnly
          />
        ) : null}
        {ticket === 'change-food' ? (
          <KitchenSlip
            paperWidth={paperWidth}
            banner="MOVE FOOD"
            bannerKhmer="ផ្ទេរអាហារ"
            station="COCKTAILS"
            swap={{ from: 'T3', to: 'S2' }}
            lines={[
              { qty: 1, name: 'Signature Sunset', khmer: 'ស៊ីហ្គណេច័រ', size: 'Single' },
            ]}
          />
        ) : null}
      </div>
    </div>
  );
}
