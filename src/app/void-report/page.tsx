'use client';

import React, { useState } from 'react';
import TopNav from '@/components/TopNav';
import LockModal from '@/components/LockModal';
import DateRangePicker, { todayRange } from '@/components/DateRangePicker';
import VoidReportPanel from '@/app/audit/VoidReportPanel';
import { Ban, RefreshCw } from 'lucide-react';

export default function VoidReportPage() {
  const [lockOpen, setLockOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [dateRange, setDateRange] = useState(todayRange);
  const [refreshKey, setRefreshKey] = useState(0);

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
      <LockModal
        isOpen={lockOpen}
        onClose={() => setLockOpen(false)}
        onUnlock={() => { setLockOpen(false); setLocked(false); }}
      />

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Ban size={22} className="text-rose-400" />
              Void report
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Cancelled food and drink from open and paid orders — who voided each line, when, and why.
            </p>
          </div>
          <button
            onClick={() => setRefreshKey((n) => n + 1)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border text-xs font-medium text-muted-foreground hover:text-foreground transition-all"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>

        <div className="glass-card rounded-xl border border-border p-4">
          <DateRangePicker value={dateRange} onChange={setDateRange} />
        </div>

        <VoidReportPanel
          from={dateRange.from}
          to={dateRange.to}
          refreshKey={refreshKey}
          showStaffFilter
        />
      </main>
    </div>
  );
}
