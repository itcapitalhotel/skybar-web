'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardList, RefreshCw, Search } from 'lucide-react';
import TopNav from '@/components/TopNav';
import LockModal from '@/components/LockModal';
import DateRangePicker, {
  todayRange,
  type DateRangeValue,
} from '@/components/DateRangePicker';
import { auditApi, configApi, staffApi } from '@/lib/api/client';
import { useAuthRole } from '@/hooks/useAuthUser';
import { canViewAudit } from '@/lib/navRoles';
import type { AuditLog, AuditLogQuery } from '@/lib/api/types';
import {
  AUDIT_ACTION_GROUPS,
  auditActionLabel,
  auditBadgeClass,
  auditReason,
  dash,
  formatAuditTime,
  isAuditForbidden,
  staffDisplayName,
} from '@/lib/auditDisplay';
import AuditDetailDrawer from '@/app/audit/AuditDetailDrawer';

const PAGE_SIZES = [25, 50, 100];
const MERGE_CAP = 2000;

export default function AuditPage() {
  const role = useAuthRole();
  const allowed = canViewAudit(role);
  const [lockOpen, setLockOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [dateRange, setDateRange] = useState<DateRangeValue>(todayRange);
  const [timezone, setTimezone] = useState('Asia/Phnom_Penh');
  const [action, setAction] = useState('');
  const [staffId, setStaffId] = useState('');
  const [orderQuery, setOrderQuery] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [deletesOnly, setDeletesOnly] = useState(false);
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [rows, setRows] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [forbidden, setForbidden] = useState(!allowed);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [openLog, setOpenLog] = useState<AuditLog | null>(null);

  useEffect(() => {
    let cancelled = false;
    configApi.get()
      .then((cfg) => {
        if (!cancelled && cfg?.timezone) setTimezone(String(cfg.timezone));
      })
      .catch(() => { /* keep default */ });
    if (allowed) {
      staffApi.list()
        .then((list) => {
          if (cancelled) return;
          setStaffOptions(
            (list ?? [])
              .map((user) => ({ id: user.id, name: user.name || user.id }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          );
        })
        .catch(() => {
          /* staff filter still usable from loaded rows */
        });
    }
    return () => { cancelled = true; };
  }, [allowed]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim();
      setQ((prev) => {
        if (prev === next) return prev;
        setPage(1);
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    if (!allowed) {
      setForbidden(true);
      setRows([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setError(null);
    const params: AuditLogQuery = {
      from: dateRange.from,
      to: dateRange.to,
      timezone,
      page,
      pageSize,
    };
    if (action) params.action = action;
    if (staffId) params.staffId = staffId;
    const orderId = orderQuery.trim();
    if (orderId) params.orderId = orderId;
    if (q) params.q = q;
    if (deletesOnly) params.deletesOnly = true;
    try {
      const data = await auditApi.list(params);
      setRows(data.items);
      setTotal(data.total);
      setForbidden(false);
    } catch (err) {
      if (isAuditForbidden(err)) {
        setForbidden(true);
        setRows([]);
        setTotal(0);
      } else {
        setRows([]);
        setTotal(0);
        setError(err instanceof Error ? err.message : 'Could not load audit log');
      }
    } finally {
      setLoading(false);
    }
  }, [action, allowed, dateRange.from, dateRange.to, deletesOnly, orderQuery, page, pageSize, q, staffId, timezone]);

  useEffect(() => {
    void load();
  }, [load]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const fromRow = total === 0 ? 0 : ((safePage - 1) * pageSize) + 1;
  const toRow = Math.min(safePage * pageSize, total);
  const truncated = total >= MERGE_CAP && !action;

  const openDetail = async (log: AuditLog) => {
    setOpenLog(log);
    try {
      const full = await auditApi.get(log.id);
      setOpenLog(full);
    } catch {
      /* summary row is still useful */
    }
  };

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

      <main className="max-w-7xl mx-auto px-3 md:px-4 py-4 md:py-6 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-foreground flex items-center gap-2">
              <ClipboardList size={22} className="text-primary" />
              Audit Log
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Who did what, when, and what changed. Open a row for a readable record. Times in {timezone} (business day 5:00 AM–5:00 AM).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || forbidden}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {forbidden ? (
          <p className="text-sm text-muted-foreground rounded-xl border border-border p-6">
            You do not have permission
          </p>
        ) : (
          <>
            <div className="glass-card rounded-xl border border-border p-3 md:p-4 space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <DateRangePicker
                  value={dateRange}
                  onChange={(next) => { setDateRange(next); setPage(1); }}
                />
                <label className="flex flex-col gap-1 min-w-[11rem]">
                  <span className="text-xs text-muted-foreground font-medium">Action</span>
                  <select
                    value={action}
                    onChange={(e) => { setAction(e.target.value); setDeletesOnly(false); setPage(1); }}
                    className="field-input"
                  >
                    <option value="">All</option>
                    {AUDIT_ACTION_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.actions.map((id) => (
                          <option key={id} value={id}>{auditActionLabel(id)}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 min-w-[10rem]">
                  <span className="text-xs text-muted-foreground font-medium">Staff</span>
                  <select
                    value={staffId}
                    onChange={(e) => { setStaffId(e.target.value); setPage(1); }}
                    className="field-input"
                  >
                    <option value="">All staff</option>
                    {staffOptions.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 min-w-[9rem] flex-1">
                  <span className="text-xs text-muted-foreground font-medium">Order ID</span>
                  <input
                    value={orderQuery}
                    onChange={(e) => { setOrderQuery(e.target.value); setPage(1); }}
                    placeholder="Order id"
                    className="field-input w-full"
                  />
                </label>
                <label className="flex flex-col gap-1 min-w-[11rem] flex-1">
                  <span className="text-xs text-muted-foreground font-medium">Search</span>
                  <span className="relative">
                    <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Summary, staff, table"
                      className="field-input pl-8 w-full"
                    />
                  </span>
                </label>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => { setDeletesOnly((v) => !v); setPage(1); }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                    deletesOnly
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      : 'border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Deletes &amp; cancels
                </button>
              </div>
            </div>

            {truncated ? (
              <p className="text-xs text-amber-400">Too many results, choose a shorter date range or an action</p>
            ) : null}

            {error ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 flex items-center justify-between gap-3">
                <p className="text-sm text-rose-400">{error}</p>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="text-xs font-semibold text-rose-300 hover:underline"
                >
                  Retry
                </button>
              </div>
            ) : null}

            <div className="glass-card rounded-xl border border-border overflow-x-auto">
              <table className="w-full text-xs min-w-[44rem]">
                <thead>
                  <tr className="border-b border-border bg-muted/20 text-muted-foreground">
                    <th className="text-left font-medium py-2.5 px-3 md:px-4">Time</th>
                    <th className="text-left font-medium py-2.5 px-3">Staff</th>
                    <th className="text-left font-medium py-2.5 px-3">Action</th>
                    <th className="text-left font-medium py-2.5 px-3">Table</th>
                    <th className="text-left font-medium py-2.5 px-3">Order ID</th>
                    <th className="text-left font-medium py-2.5 px-3 md:px-4">What happened</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">Loading…</td>
                    </tr>
                  ) : !error && rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">No records for this date</td>
                    </tr>
                  ) : rows.map((log) => (
                    <tr
                      key={log.id}
                      className="border-b border-border/40 hover:bg-muted/20 cursor-pointer"
                      onClick={() => void openDetail(log)}
                    >
                      <td className="py-2.5 px-3 md:px-4 whitespace-nowrap tabular-nums">{formatAuditTime(log.at, timezone)}</td>
                      <td className="py-2.5 px-3">
                        <span className="text-foreground">{staffDisplayName(log)}</span>
                        {log.staffRole ? <span className="text-muted-foreground"> · {log.staffRole}</span> : null}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full border ${auditBadgeClass(String(log.action))}`}>
                          {auditActionLabel(String(log.action))}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">{dash(log.tableLabel)}</td>
                      <td className="py-2.5 px-3">{dash(log.orderId)}</td>
                      <td className="py-2.5 px-3 md:px-4">
                        <span className="line-clamp-2">{dash(log.summary)}</span>
                        {auditReason(log) ? (
                          <span className="block text-[11px] text-amber-300 mt-0.5">Reason: {auditReason(log)}</span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap text-xs text-muted-foreground">
              <span>
                {total === 0 ? '0 records' : `${fromRow}–${toRow} of ${total}`}
              </span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5">
                  <span>Rows</span>
                  <select
                    value={pageSize}
                    onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                    className="field-input py-1 px-2 text-xs"
                  >
                    {PAGE_SIZES.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-border disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span>Page {safePage} / {pageCount}</span>
                  <button
                    type="button"
                    disabled={safePage >= pageCount || loading}
                    onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                    className="p-1.5 rounded-lg border border-border disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {openLog ? (
        <AuditDetailDrawer log={openLog} timezone={timezone} onClose={() => setOpenLog(null)} />
      ) : null}
    </div>
  );
}
