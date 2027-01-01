'use client';

import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { AuditLog } from '@/lib/api/types';
import {
  asAuditLineItems,
  auditActionLabel,
  auditBadgeClass,
  auditReason,
  dash,
  formatAuditTime,
  isParsedJsonObject,
  parseAuditJson,
  staffDisplayName,
} from '@/lib/auditDisplay';
import AuditDiff, { AuditItemTable, snapshotNumber } from '@/app/audit/AuditDiff';
import AuditHistoryPanel from '@/app/audit/AuditHistoryPanel';

export default function AuditDetailDrawer({
  log,
  timezone,
  onClose,
}: {
  log: AuditLog;
  timezone: string;
  onClose: () => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const before = useMemo(() => parseAuditJson(log.beforeJson), [log.beforeJson]);
  const after = useMemo(() => parseAuditJson(log.afterJson), [log.afterJson]);
  const beforeObj = isParsedJsonObject(before) ? before : null;
  const afterObj = isParsedJsonObject(after) ? after : null;
  const clearItems = asAuditLineItems(beforeObj?.items);
  const addedItems = asAuditLineItems(afterObj?.items);
  const voidItem = log.voidItem;
  const action = String(log.action ?? '');

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <aside className="relative w-full max-w-lg h-full bg-background border-l border-border flex flex-col shadow-2xl">
        <div className="flex items-start justify-between gap-3 px-4 py-4 border-b border-border">
          <div className="min-w-0">
            <span className={`inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full border ${auditBadgeClass(action)}`}>
              {auditActionLabel(action)}
            </span>
            <p className="text-sm font-semibold text-foreground mt-2">{dash(log.summary)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{formatAuditTime(log.at, timezone)}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt className="text-muted-foreground">Staff</dt>
              <dd className="text-foreground font-medium">{staffDisplayName(log)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Role</dt>
              <dd className="text-foreground">{dash(log.staffRole)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Table</dt>
              <dd className="text-foreground">{dash(log.tableLabel)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Order ID</dt>
              <dd className="text-foreground">{dash(log.orderId)}</dd>
            </div>
          </dl>

          {action === 'ITEM_VOID' && voidItem ? (
            <section className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-400">Cancelled item</p>
              <p className="text-sm font-semibold text-foreground">
                {voidItem.name}
                {voidItem.size ? <span className="text-muted-foreground font-normal"> · {voidItem.size}</span> : null}
              </p>
              <p className="text-xs text-muted-foreground">
                Qty {voidItem.qty} · ${Number(voidItem.unitPrice ?? 0).toFixed(2)}
              </p>
              <p className="text-xs text-foreground">
                Cancelled by {dash(voidItem.voidedByStaffName)} · {formatAuditTime(voidItem.voidedAt, timezone)}
              </p>
              <p className="text-xs text-rose-300">Reason: {dash(voidItem.voidReason)}</p>
            </section>
          ) : null}

          {action === 'ORDER_REOPEN' ? (
            <section className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-400">Reopen reason</p>
              <p className="text-sm text-foreground">{dash(auditReason(log))}</p>
            </section>
          ) : null}

          {(action === 'ORDER_CLEAR' || action === 'ORDER_DELETE') && beforeObj ? (
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Cleared order</p>
              <p className="text-xs text-foreground">
                Total {snapshotNumber(beforeObj, ['total']) != null ? `$${Number(beforeObj.total ?? 0).toFixed(2)}` : '—'}
                {' · '}Opened by {dash(beforeObj.openedBy)}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Opened {formatAuditTime(beforeObj.openedAt != null ? String(beforeObj.openedAt) : null, timezone)}
              </p>
              <AuditItemTable items={clearItems} />
            </section>
          ) : null}

          {action === 'ORDER_ITEMS_ADD' ? (
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Items added</p>
              <AuditItemTable items={addedItems} />
            </section>
          ) : null}

          <section className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">What changed</p>
            <AuditDiff log={log} timezone={timezone} />
          </section>

          {log.orderId ? (
            <div>
              {!showHistory ? (
                <button
                  type="button"
                  onClick={() => setShowHistory(true)}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  View full order history
                </button>
              ) : (
                <AuditHistoryPanel orderId={log.orderId} timezone={timezone} />
              )}
            </div>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
