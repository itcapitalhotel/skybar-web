'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { auditApi } from '@/lib/api/client';
import type { AuditLog } from '@/lib/api/types';
import { auditActionLabel, auditBadgeClass, auditReason, formatAuditTime, isAuditForbidden } from '@/lib/auditDisplay';
import AuditDiff from '@/app/audit/AuditDiff';

export default function AuditHistoryPanel({
  orderId,
  timezone,
  refreshKey = 0,
}: {
  orderId?: string | null;
  timezone: string;
  refreshKey?: number;
}) {
  const [rows, setRows] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = orderId?.trim();
    if (!id) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await auditApi.forOrder(id);
      setRows(Array.isArray(data) ? data : []);
      setHidden(false);
    } catch (err) {
      if (isAuditForbidden(err)) {
        setHidden(true);
        setRows([]);
        return;
      }
      setRows([]);
      setError(err instanceof Error ? err.message : 'Could not load history');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (!orderId?.trim() || hidden) return null;

  return (
    <section className="rounded-xl border border-border bg-muted/10 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">History</p>
        {loading ? <p className="text-[10px] text-muted-foreground">Loading…</p> : null}
      </div>
      {error ? <p className="text-xs text-rose-400">{error}</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No audit events for this check.</p>
      ) : (
        <ol className="space-y-2">
          {rows.map((log) => {
            const open = openId === log.id;
            return (
              <li key={log.id} className="rounded-lg border border-border/60 bg-background/40">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : log.id)}
                  className="w-full text-left px-3 py-2"
                >
                  <p className="text-xs font-semibold text-foreground">
                    <span className={`inline-flex mr-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${auditBadgeClass(String(log.action))}`}>
                      {auditActionLabel(String(log.action))}
                    </span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatAuditTime(log.at, timezone)}
                    {log.staffName ? ` · ${log.staffName}` : ''}
                  </p>
                  {log.summary ? <p className="text-[11px] text-foreground/90 mt-0.5">{log.summary}</p> : null}
                  {auditReason(log) ? (
                    <p className="text-[11px] text-amber-300 mt-0.5">
                      {String(log.action) === 'ORDER_REOPEN' ? 'Reopen reason' : 'Reason'}: {auditReason(log)}
                    </p>
                  ) : null}
                </button>
                {open ? (
                  <div className="px-3 pb-3">
                    <AuditDiff log={log} timezone={timezone} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
