'use client';

import React, { useMemo } from 'react';
import type { AuditLog } from '@/lib/api/types';
import type { AuditLineItem } from '@/lib/auditDisplay';
import {
  auditFieldLabel,
  auditValuesDiffer,
  changedAuditKeys,
  formatAuditScalar,
  isParsedJsonObject,
  looksLikeAuditJson,
  parseAuditJson,
  redactAuditValue,
} from '@/lib/auditDisplay';

function EmptyValue() {
  return <span className="text-muted-foreground">—</span>;
}

function ScalarText({ value, fieldKey, timezone }: { value: unknown; fieldKey?: string; timezone?: string }) {
  const text = formatAuditScalar(value, fieldKey, timezone);
  if (text === '—') return <EmptyValue />;
  return <span className="text-foreground">{text}</span>;
}

function objectColumns(rows: Record<string, unknown>[]): string[] {
  const keys: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!keys.includes(key) && !/(^id$|Id$|_id$)/.test(key)) keys.push(key);
    }
  }
  if (keys.length === 0) {
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!keys.includes(key)) keys.push(key);
      }
    }
  }
  return keys.slice(0, 8);
}

function AuditRecordTable({
  rows,
  timezone,
}: {
  rows: Record<string, unknown>[];
  timezone?: string;
}) {
  const columns = objectColumns(rows);
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-xs min-w-[18rem]">
        <thead>
          <tr className="text-muted-foreground border-b border-border bg-muted/20">
            {columns.map((key) => (
              <th key={key} className="text-left font-medium py-1.5 px-2 whitespace-nowrap">
                {auditFieldLabel(key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-border/40 last:border-0">
              {columns.map((key) => (
                <td key={key} className="py-1.5 px-2 align-top">
                  <AuditValue value={row[key]} fieldKey={key} timezone={timezone} compact />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuditValue({
  value,
  fieldKey,
  timezone,
  compact = false,
}: {
  value: unknown;
  fieldKey?: string;
  timezone?: string;
  compact?: boolean;
}) {
  if (value == null || value === '') return <EmptyValue />;

  if (typeof value === 'string' && looksLikeAuditJson(value)) {
    const parsed = parseAuditJson(value);
    if (parsed !== value) {
      return <AuditValue value={redactAuditValue(parsed)} fieldKey={fieldKey} timezone={timezone} compact={compact} />;
    }
    return <span className="text-muted-foreground">This detail could not be read.</span>;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">None</span>;
    if (value.every((row) => row == null || ['string', 'number', 'boolean'].includes(typeof row))) {
      return <span>{value.map((row) => formatAuditScalar(row, fieldKey, timezone)).join(', ')}</span>;
    }
    if (value.every((row) => isParsedJsonObject(row))) {
      return <AuditRecordTable rows={value as Record<string, unknown>[]} timezone={timezone} />;
    }
    return (
      <ul className="space-y-1.5">
        {value.map((row, index) => (
          <li key={index} className="rounded-md border border-border/60 p-2">
            <AuditValue value={row} fieldKey={fieldKey} timezone={timezone} />
          </li>
        ))}
      </ul>
    );
  }

  if (isParsedJsonObject(value)) {
    const entries = Object.entries(value).filter(([, nested]) => nested != null && nested !== '');
    if (entries.length === 0) return <span className="text-muted-foreground">None</span>;
    return (
      <dl className={`space-y-1.5 ${compact ? '' : 'rounded-lg border border-border bg-muted/10 p-2.5'}`}>
        {entries.map(([key, nested]) => {
          const nestedBlock = Array.isArray(nested) || isParsedJsonObject(nested);
          return (
            <div key={key} className={nestedBlock ? 'space-y-1' : 'grid grid-cols-[minmax(7rem,0.9fr)_minmax(0,1.3fr)] gap-2 text-xs'}>
              <dt className="text-muted-foreground">{auditFieldLabel(key)}</dt>
              <dd className="min-w-0 font-medium text-foreground">
                <AuditValue value={nested} fieldKey={key} timezone={timezone} compact={nestedBlock} />
              </dd>
            </div>
          );
        })}
      </dl>
    );
  }

  return <ScalarText value={value} fieldKey={fieldKey} timezone={timezone} />;
}

function FieldList({ value, timezone }: { value: unknown; timezone?: string }) {
  if (value == null || value === '') {
    return <p className="text-xs text-muted-foreground">—</p>;
  }
  return (
    <div className="text-xs">
      <AuditValue value={value} timezone={timezone} />
    </div>
  );
}

function ChangedFields({
  before,
  after,
  timezone,
}: {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  timezone?: string;
}) {
  const changed = [...changedAuditKeys(before, after)];
  if (changed.length === 0) {
    return <p className="text-xs text-muted-foreground">No field changes.</p>;
  }

  const scalarKeys = changed.filter((key) => {
    const left = before[key];
    const right = after[key];
    return !(Array.isArray(left) || Array.isArray(right) || isParsedJsonObject(left) || isParsedJsonObject(right));
  });
  const nestedKeys = changed.filter((key) => !scalarKeys.includes(key));

  return (
    <div className="space-y-3">
      {scalarKeys.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-xs min-w-[20rem]">
            <thead>
              <tr className="text-muted-foreground border-b border-border bg-muted/20">
                <th className="text-left font-medium py-2 px-2.5">Field</th>
                <th className="text-left font-medium py-2 px-2.5">Before</th>
                <th className="text-left font-medium py-2 px-2.5">After</th>
              </tr>
            </thead>
            <tbody>
              {scalarKeys.map((key) => (
                <tr key={key} className="border-b border-border/40 last:border-0">
                  <td className="py-2 px-2.5 text-muted-foreground align-top">{auditFieldLabel(key)}</td>
                  <td className="py-2 px-2.5 align-top">
                    <AuditValue value={before[key]} fieldKey={key} timezone={timezone} />
                  </td>
                  <td className="py-2 px-2.5 align-top font-medium">
                    <AuditValue value={after[key]} fieldKey={key} timezone={timezone} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {nestedKeys.map((key) => (
        <div key={key} className="space-y-2">
          <p className="text-[11px] font-semibold text-foreground">{auditFieldLabel(key)}</p>
          <div className="grid grid-cols-1 gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">Before</p>
              <FieldList value={before[key]} timezone={timezone} />
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">After</p>
              <FieldList value={after[key]} timezone={timezone} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function AuditItemTable({ items }: { items: AuditLineItem[] }) {
  if (!items.length) {
    return <p className="text-xs text-muted-foreground">No items.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-xs min-w-[22rem]">
        <thead>
          <tr className="text-muted-foreground border-b border-border bg-muted/20">
            <th className="text-left font-medium py-1.5 px-2">Item</th>
            <th className="text-right font-medium py-1.5 px-2">Qty</th>
            <th className="text-right font-medium py-1.5 px-2">Unit</th>
            <th className="text-left font-medium py-1.5 px-2">Notes</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const cancelled = Boolean(item.voidedAt);
            return (
              <tr key={item.id ?? `${item.name}-${i}`} className="border-b border-border/40 last:border-0">
                <td className="py-1.5 px-2">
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
                <td className="py-1.5 px-2 text-right tabular-nums">{item.qty}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">${item.unitPrice.toFixed(2)}</td>
                <td className="py-1.5 px-2 text-muted-foreground">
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

export default function AuditDiff({ log, timezone }: { log: AuditLog; timezone?: string }) {
  const before = useMemo(() => redactAuditValue(parseAuditJson(log.beforeJson)), [log.beforeJson]);
  const after = useMemo(() => redactAuditValue(parseAuditJson(log.afterJson)), [log.afterJson]);

  const bothObjects = isParsedJsonObject(before) && isParsedJsonObject(after);
  const onlyBefore = before != null && after == null;
  const onlyAfter = after != null && before == null;
  const samePayload = before != null && after != null && !auditValuesDiffer(before, after);

  return (
    <div className="space-y-3">
      {bothObjects ? <ChangedFields before={before} after={after} timezone={timezone} /> : null}
      {onlyBefore ? (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Previous record</p>
          <FieldList value={before} timezone={timezone} />
        </div>
      ) : null}
      {onlyAfter ? (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Recorded details</p>
          <FieldList value={after} timezone={timezone} />
        </div>
      ) : null}
      {!bothObjects && before != null && after != null && !samePayload ? (
        <div className="grid grid-cols-1 gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Before</p>
            <FieldList value={before} timezone={timezone} />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">After</p>
            <FieldList value={after} timezone={timezone} />
          </div>
        </div>
      ) : null}
      {samePayload && !bothObjects ? (
        <FieldList value={after} timezone={timezone} />
      ) : null}
      {before == null && after == null ? (
        <p className="text-xs text-muted-foreground">No extra details for this action.</p>
      ) : null}
    </div>
  );
}

export function snapshotNumber(obj: Record<string, unknown> | null, keys: string[]): string | null {
  if (!obj) return null;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'number' && Number.isFinite(value)) return formatAuditScalar(value, key);
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}
