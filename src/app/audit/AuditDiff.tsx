'use client';

import React, { useMemo } from 'react';
import type { AuditLog } from '@/lib/api/types';
import type { AuditLineItem } from '@/lib/auditDisplay';
import {
  changedAuditKeys,
  flattenAudit,
  formatScalar,
  isParsedJsonObject,
  parseAuditJson,
  redactAuditValue,
} from '@/lib/auditDisplay';

function PrettyJson({ value }: { value: unknown }) {
  let text = '';
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  } catch {
    text = String(value);
  }
  return (
    <pre className="text-[11px] leading-snug text-foreground whitespace-pre-wrap break-all rounded-lg border border-border bg-muted/10 p-2 max-h-72 overflow-auto">
      {text || '—'}
    </pre>
  );
}

function FieldList({ value }: { value: unknown }) {
  if (value == null || value === '') {
    return <p className="text-xs text-muted-foreground">—</p>;
  }
  if (typeof value === 'string') {
    return <PrettyJson value={value} />;
  }
  if (Array.isArray(value) || !isParsedJsonObject(value)) {
    return <PrettyJson value={value} />;
  }
  const rows = flattenAudit(value);
  const entries = Object.entries(rows).filter(([, v]) => !v.startsWith('[') && !v.startsWith('{'));
  const nested = Object.entries(value).filter(([, v]) => Array.isArray(v) || isParsedJsonObject(v));
  return (
    <div className="space-y-2">
      {entries.length > 0 ? (
        <dl className="rounded-lg border border-border bg-muted/10 p-2 space-y-1">
          {entries.map(([key, text]) => (
            <div key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2 text-[11px]">
              <dt className="text-muted-foreground truncate" title={key}>{key}</dt>
              <dd className="font-medium text-foreground break-all">{text}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {nested.map(([key, nestedValue]) => (
        <div key={key}>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">{key}</p>
          <PrettyJson value={nestedValue} />
        </div>
      ))}
    </div>
  );
}

function ChangedFields({ before, after }: { before: Record<string, unknown>; after: Record<string, unknown> }) {
  const left = flattenAudit(before);
  const right = flattenAudit(after);
  const changed = [...changedAuditKeys(before, after)];
  if (changed.length === 0) {
    return <p className="text-xs text-muted-foreground">No field changes.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs min-w-[20rem]">
        <thead>
          <tr className="text-muted-foreground border-b border-border">
            <th className="text-left font-medium py-1.5 pr-2">Field</th>
            <th className="text-left font-medium py-1.5 pr-2">Before</th>
            <th className="text-left font-medium py-1.5">After</th>
          </tr>
        </thead>
        <tbody>
          {changed.map((key) => (
            <tr key={key} className="border-b border-border/40 bg-amber-500/5">
              <td className="py-1.5 pr-2 text-muted-foreground align-top">{key}</td>
              <td className="py-1.5 pr-2 align-top break-all">{left[key] ?? '—'}</td>
              <td className="py-1.5 align-top break-all font-medium text-foreground">{right[key] ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditItemTable({ items }: { items: AuditLineItem[] }) {
  if (!items.length) {
    return <p className="text-xs text-muted-foreground">No items.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs min-w-[22rem]">
        <thead>
          <tr className="text-muted-foreground border-b border-border">
            <th className="text-left font-medium py-1.5 pr-2">Item</th>
            <th className="text-right font-medium py-1.5 pr-2">Qty</th>
            <th className="text-right font-medium py-1.5 pr-2">Unit</th>
            <th className="text-left font-medium py-1.5">Notes</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const cancelled = Boolean(item.voidedAt);
            return (
              <tr key={item.id ?? `${item.name}-${i}`} className="border-b border-border/40">
                <td className="py-1.5 pr-2">
                  <span className={cancelled ? 'line-through text-muted-foreground' : 'text-foreground'}>
                    {item.name}
                    {item.size ? <span className="text-muted-foreground"> · {item.size}</span> : null}
                  </span>
                  {item.free ? (
                    <span className="ml-1 text-[10px] font-semibold text-emerald-400">FREE</span>
                  ) : null}
                  {cancelled ? (
                    <span className="ml-1 text-[10px] font-semibold text-rose-400">Cancelled</span>
                  ) : null}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{item.qty}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">${item.unitPrice.toFixed(2)}</td>
                <td className="py-1.5 text-muted-foreground">
                  {cancelled && item.voidReason ? item.voidReason : item.notes || '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function AuditDiff({ log }: { log: AuditLog }) {
  const before = useMemo(() => redactAuditValue(parseAuditJson(log.beforeJson)), [log.beforeJson]);
  const after = useMemo(() => redactAuditValue(parseAuditJson(log.afterJson)), [log.afterJson]);

  const bothObjects = isParsedJsonObject(before) && isParsedJsonObject(after);
  const onlyBefore = before != null && after == null;
  const onlyAfter = after != null && before == null;

  return (
    <div className="space-y-3">
      {bothObjects ? <ChangedFields before={before} after={after} /> : null}
      {onlyBefore ? (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Before</p>
          <FieldList value={before} />
        </div>
      ) : null}
      {onlyAfter ? (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">After</p>
          <FieldList value={after} />
        </div>
      ) : null}
      {!bothObjects && before != null && after != null ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Before</p>
            <PrettyJson value={before} />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">After</p>
            <PrettyJson value={after} />
          </div>
        </div>
      ) : null}
      {before == null && after == null ? (
        <p className="text-xs text-muted-foreground">No before/after data.</p>
      ) : null}
    </div>
  );
}

export function snapshotNumber(obj: Record<string, unknown> | null, keys: string[]): string | null {
  if (!obj) return null;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'number' && Number.isFinite(value)) return formatScalar(value);
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}
