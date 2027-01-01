'use client';

import React, { useState } from 'react';
import { Loader2, RotateCcw, X } from 'lucide-react';

const PRESETS = ['Wrong item', 'Guest changed mind', 'Payment correction'];

export default function ReopenReasonDialog({
  tableLabel,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  tableLabel: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={busy ? undefined : onClose} aria-hidden />
      <div className="relative w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
              <RotateCcw size={16} className="text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground">Reopen {tableLabel}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Write why this paid order is reopening. The reason is saved in Audit.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="p-1 rounded-md hover:bg-muted text-muted-foreground" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <form
          className="px-5 py-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!trimmed || busy) return;
            onConfirm(trimmed);
          }}
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Reason</span>
            <textarea
              autoFocus
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this order reopening?"
              className="field-input w-full resize-none"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReason(preset)}
                className="px-2 py-1 rounded-lg border border-border bg-muted/40 text-[10px] text-muted-foreground hover:text-foreground hover:border-primary/40"
              >
                {preset}
              </button>
            ))}
          </div>
          {error ? <p className="text-sm text-rose-400">{error}</p> : null}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="flex-1 h-9 rounded-lg border border-border text-sm text-muted-foreground disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !trimmed}
              className="flex-1 h-9 rounded-lg bg-rose-600 text-white text-sm font-medium disabled:opacity-40 inline-flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : null}
              {busy ? 'Reopening…' : 'Reopen order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
