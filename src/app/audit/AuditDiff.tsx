'use client';

import React, { useMemo } from 'react';
import type { AuditLog } from '@/lib/api/types';
import {
  changedAuditKeys,
  flattenAudit,
  parseAuditJson,
  passwordResetTarget,
  paymentSnapshot,
  redactAuditValue,
} from '@/lib/auditDisplay';

const EDIT_KEYS = ['method', 'tip', 'closedAt', 'guestCount', 'covers', 'note', 'roomNumber', 'room'];

function JsonBlock({ title, value, highlight }: { title: string; value: unknown; highlight: Set<string> }) {
  const rows = flattenAudit(value);
  const entries = Object.entries(rows);
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">{title}</p>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">—</p>
      ) : (
        <dl className="rounded-lg border border-border bg-muted/10 p-2 space-y-1 max-h-64 overflow-auto">
          {entries.map(([key, text]) => {
            const on = highlight.has(key);
            return (
              <div key={key} className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 text-[11px] ${on ? 'bg-amber-500/10 -mx-1 px-1 rounded' : ''}`}>
                <dt className="text-muted-foreground truncate" title={key}>{key}</dt>
                <dd className={`font-medium break-all ${on ? 'text-amber-300' : 'text-foreground'}`}>{text}</dd>
              </div>
            );
          })}
        </dl>
      )}
    </div>
  );
}

export default function AuditDiff({ log }: { log: AuditLog }) {
  const before = useMemo(() => redactAuditValue(parseAuditJson(log.beforeJson)), [log.beforeJson]);
  const after = useMemo(() => redactAuditValue(parseAuditJson(log.afterJson)), [log.afterJson]);
  const changed = useMemo(() => changedAuditKeys(before, after), [before, after]);

  if (log.action === 'PASSWORD_RESET') {
    const target = passwordResetTarget(before);
    return (
      <div className="text-xs space-y-1">
        <p className="text-muted-foreground">Target staff (password is never stored here)</p>
        <p className="text-foreground">User {target.userId || '—'}</p>
        {target.email ? <p className="text-foreground">{target.email}</p> : null}
      </div>
    );
  }

  if (log.action === 'ORDER_REOPEN') {
    const pay = paymentSnapshot(before);
    return (
      <div className="space-y-3">
        <div className="text-xs rounded-lg border border-border bg-muted/10 p-2 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Removed payment</p>
          <p className="text-foreground">Method {pay.method || '—'}</p>
          <p className="text-foreground">Total {pay.total ? (pay.total.startsWith('$') ? pay.total : `$${pay.total}`) : '—'}</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <JsonBlock title="Before" value={before} highlight={changed} />
          <JsonBlock title="After" value={after} highlight={changed} />
        </div>
      </div>
    );
  }

  if (log.action === 'ORDER_EDIT') {
    const left = flattenAudit(before);
    const right = flattenAudit(after);
    const keys = EDIT_KEYS.filter((key) =>
      Object.keys(left).some((path) => path.toLowerCase().includes(key.toLowerCase()))
      || Object.keys(right).some((path) => path.toLowerCase().includes(key.toLowerCase())),
    );
    return (
      <div className="space-y-3">
        {keys.length > 0 ? (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-muted-foreground">
                <th className="text-left font-medium py-1">Field</th>
                <th className="text-left font-medium py-1">Before</th>
                <th className="text-left font-medium py-1">After</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const beforeVal = Object.entries(left).find(([path]) => path.toLowerCase().includes(key.toLowerCase()))?.[1] ?? '—';
                const afterVal = Object.entries(right).find(([path]) => path.toLowerCase().includes(key.toLowerCase()))?.[1] ?? '—';
                const on = beforeVal !== afterVal;
                return (
                  <tr key={key} className={on ? 'bg-amber-500/10' : ''}>
                    <td className="py-1 pr-2 text-muted-foreground">{key}</td>
                    <td className="py-1 pr-2">{beforeVal}</td>
                    <td className="py-1 font-medium text-foreground">{afterVal}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : null}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <JsonBlock title="Before" value={before} highlight={changed} />
          <JsonBlock title="After" value={after} highlight={changed} />
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <JsonBlock title="Before" value={before} highlight={changed} />
      <JsonBlock title="After" value={after} highlight={changed} />
    </div>
  );
}
