'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ClipboardList, RefreshCw, Search } from 'lucide-react';
import TopNav from '@/components/TopNav';
import LockModal from '@/components/LockModal';
import DateRangePicker, {
  businessDateString,
  todayRange,
  yesterdayRange,
  type DateRangeValue,
} from '@/components/DateRangePicker';
import { auditApi, configApi, usersApi } from '@/lib/api/client';
import { useAuthRole } from '@/hooks/useAuthUser';
import { canViewAudit } from '@/lib/navRoles';
import type { AuditAction, AuditLog, AuditLogQuery } from '@/lib/api/types';
import {
  AUDIT_ACTION_HINTS,
  AUDIT_ACTIONS,
  auditActionLabel,
  formatAuditTime,
  isAuditForbidden,
  orderLinkLabel,
} from '@/lib/auditDisplay';
import AuditDiff from '@/app/audit/AuditDiff';
import VoidReportPanel from '@/app/audit/VoidReportPanel';
import OrderDetailModal from '@/app/reports/OrderDetailModal';

export default function AuditPage() {
  const role = useAuthRole();
  const allowed = canViewAudit(role);
  const [lockOpen, setLockOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [dateRange, setDateRange] = useState<DateRangeValue>(todayRange);
  const [timezone, setTimezone] = useState('Asia/Phnom_Penh');
  const [action, setAction] = useState<AuditAction | ''>('');
  const [staffId, setStaffId] = useState('');
  const [orderQuery, setOrderQuery] = useState('');
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [rows, setRows] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [forbidden, setForbidden] = useState(!allowed);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [detailPaymentId, setDetailPaymentId] = useState<string | null>(null);
  const [voidRefreshKey, setVoidRefreshKey] = useState(0);
  const [view, setView] = useState<'logs' | 'voids'>('logs');
  const showVoidReport = view === 'voids';

  useEffect(() => {
    let cancelled = false;
    configApi.get()
      .then((cfg) => {
        if (!cancelled && cfg?.timezone) setTimezone(String(cfg.timezone));
      })
      .catch(() => { /* keep default */ });
    if (allowed) {
      usersApi.list()
        .then((list) => {
          if (cancelled) return;
          setStaffOptions(
            (list ?? [])
              .map((user) => ({ id: user.id, name: user.name || user.id }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          );
        })
        .catch(() => { /* staff filter still works from log rows */ });
    }
    return () => { cancelled = true; };
  }, [allowed]);

  const load = useCallback(async () => {
    if (!allowed) {
      setForbidden(true);
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    const today = businessDateString();
    const yesterday = yesterdayRange().from;
    const params: AuditLogQuery = {
      from: dateRange.from,
      to: dateRange.to,
      timezone,
    };
    if (dateRange.from === dateRange.to && dateRange.from === today) params.range = 'today';
    else if (dateRange.from === dateRange.to && dateRange.from === yesterday) params.range = 'yesterday';
    if (action) params.action = action;
    if (staffId) params.staffId = staffId;
    const orderId = orderQuery.trim();
    if (orderId) params.orderId = orderId;
    try {
      const data = await auditApi.list(params);
      setRows(Array.isArray(data) ? data : []);
      setForbidden(false);
    } catch (err) {
      if (isAuditForbidden(err)) {
        setForbidden(true);
        setRows([]);
      } else {
        setRows([]);
        setError(err instanceof Error ? err.message : 'Could not load audit log');
      }
    } finally {
      setLoading(false);
    }
  }, [action, allowed, dateRange.from, dateRange.to, orderQuery, staffId, timezone]);

  useEffect(() => {
    if (view === 'voids') return;
    void load();
  }, [load, view]);

  const staffFilterOptions = useMemo(() => {
    const map = new Map(staffOptions.map((s) => [s.id, s]));
    for (const row of rows) {
      if (row.staffId && !map.has(row.staffId)) {
        map.set(row.staffId, { id: row.staffId, name: row.staffName || row.staffId });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, staffOptions]);

  if (locked) {
    return (
      <LockModal
        isOpen={lockOpen}
        onClose={() => { setLockOpen(false); setLocked(false); }}
        onUnlock={() => { setLockOpen(false); setLocked(false); }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <TopNav onLockTerminal={() => { setLockOpen(true); setLocked(true); }} />
      <LockModal isOpen={lockOpen} onClose={() => setLockOpen(false)} onUnlock={() => { setLockOpen(false); setLocked(false); }} />

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <ClipboardList size={22} className="text-primary" />
              Audit / Activity
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Who reopened, edited, voided, or paid a check. Times in {timezone} (business day 5:00 AM–5:00 AM).
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              <Link href="/reports" className="text-primary hover:underline">Reports</Link>
              {' · '}Audit
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (showVoidReport) setVoidRefreshKey((n) => n + 1);
              else void load();
            }}
            disabled={(loading && !showVoidReport) || forbidden}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {forbidden ? (
          <p className="text-sm text-muted-foreground rounded-xl border border-border p-6">
            You do not have access to the audit log.
          </p>
        ) : (
          <>
            <div className="glass-card rounded-xl border border-border p-4 space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <DateRangePicker value={dateRange} onChange={setDateRange} />
                <label className="flex flex-col gap-1 min-w-[10rem]">
                  <span className="text-xs text-muted-foreground font-medium">Staff</span>
                  <select
                    value={staffId}
                    onChange={(e) => setStaffId(e.target.value)}
                    className="field-input"
                  >
                    <option value="">All staff</option>
                    {staffFilterOptions.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 min-w-[12rem] flex-1">
                  <span className="text-xs text-muted-foreground font-medium">Order id</span>
                  <span className="relative">
                    <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={orderQuery}
                      onChange={(e) => setOrderQuery(e.target.value)}
                      placeholder="Search order id"
                      className="field-input pl-8 w-full"
                    />
                  </span>
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5 items-center">
                <ActionChip
                  label="All"
                  active={!showVoidReport && !action}
                  onClick={() => { setView('logs'); setAction(''); }}
                />
                {AUDIT_ACTIONS.map((id) => (
                  <ActionChip
                    key={id}
                    label={auditActionLabel(id)}
                    title={AUDIT_ACTION_HINTS[id]}
                    active={!showVoidReport && action === id}
                    onClick={() => { setView('logs'); setAction(id); }}
                  />
                ))}
                <ActionChip
                  label="Void report"
                  title="Cancelled items from GET /api/orders/voids"
                  active={showVoidReport}
                  onClick={() => setView('voids')}
                />
              </div>
            </div>

            {showVoidReport ? (
              <VoidReportPanel
                from={dateRange.from}
                to={dateRange.to}
                staffId={staffId || undefined}
                orderId={orderQuery}
                timezone={timezone}
                refreshKey={voidRefreshKey}
                onOrderClick={(id) => {
                  setDetailOrderId(id);
                  setDetailPaymentId(null);
                }}
              />
            ) : (
            <>
            {error ? (
              <p className="text-sm text-rose-400">{error}</p>
            ) : null}

            <div className="glass-card rounded-xl border border-border overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/20 text-muted-foreground">
                    <th className="text-left font-medium py-2.5 px-4">Time</th>
                    <th className="text-left font-medium py-2.5 px-3">Action</th>
                    <th className="text-left font-medium py-2.5 px-3">Staff</th>
                    <th className="text-left font-medium py-2.5 px-3">Table</th>
                    <th className="text-left font-medium py-2.5 px-3">Order</th>
                    <th className="text-left font-medium py-2.5 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">Loading audit events…</td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">No audit events for this date.</td>
                    </tr>
                  ) : rows.map((log) => {
                    const open = openId === log.id;
                    return (
                      <React.Fragment key={log.id}>
                        <tr
                          className="border-b border-border/40 hover:bg-muted/20 cursor-pointer"
                          onClick={() => setOpenId(open ? null : log.id)}
                        >
                          <td className="py-2.5 px-4 whitespace-nowrap tabular-nums">{formatAuditTime(log.at, timezone)}</td>
                          <td className="py-2.5 px-3">
                            <span className="font-medium text-foreground">{auditActionLabel(String(log.action))}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            {log.staffName || log.staffId || '—'}
                            {log.staffRole ? <span className="text-muted-foreground"> · {log.staffRole}</span> : null}
                          </td>
                          <td className="py-2.5 px-3">{log.tableLabel || '—'}</td>
                          <td className="py-2.5 px-3">
                            {log.orderId ? (
                              <button
                                type="button"
                                className="text-primary hover:underline font-medium"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailOrderId(log.orderId ?? null);
                                  setDetailPaymentId(null);
                                }}
                              >
                                {orderLinkLabel(log)}
                              </button>
                            ) : '—'}
                          </td>
                          <td className="py-2.5 px-4">
                            <span className="inline-flex items-start gap-1">
                              <span className="line-clamp-2">{log.summary}</span>
                              <ChevronDown size={12} className={`shrink-0 mt-0.5 text-muted-foreground ${open ? 'rotate-180' : ''}`} />
                            </span>
                          </td>
                        </tr>
                        {open ? (
                          <tr className="border-b border-border/40 bg-muted/10">
                            <td colSpan={6} className="px-4 py-3">
                              <AuditDiff log={log} />
                            </td>
                          </tr>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
            )}
          </>
        )}
      </main>

      {detailOrderId ? (
        <OrderDetailModal
          paymentId={detailPaymentId || detailOrderId}
          orderIdHint={detailOrderId}
          onClose={() => {
            setDetailOrderId(null);
            setDetailPaymentId(null);
          }}
        />
      ) : null}
    </div>
  );
}

function ActionChip({
  label,
  active,
  onClick,
  title,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
        active
          ? 'bg-primary/15 text-primary border-primary/30'
          : 'border-border text-muted-foreground hover:text-foreground'
      }`}
    >
      {label}
    </button>
  );
}
