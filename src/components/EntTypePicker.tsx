'use client';

import React from 'react';
import type { EntTypeOption } from '@/lib/entPayment';

export default function EntTypePicker({
  types,
  value,
  onChange,
  loading = false,
}: {
  types: EntTypeOption[];
  value: string;
  onChange: (id: string) => void;
  loading?: boolean;
}) {
  return (
    <div>
      <label className="text-xs text-muted-foreground block mb-1.5 font-medium">ENT type</label>
      {loading && types.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">Loading ENT types…</p>
      ) : (
        <div className="grid grid-cols-1 gap-1.5">
          {types.map((type) => {
            const on = value === type.id;
            return (
              <button
                key={type.id}
                type="button"
                onClick={() => onChange(type.id)}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-all ${
                  on
                    ? 'bg-primary/15 border-primary/40 text-primary'
                    : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
                }`}
              >
                {type.label}
              </button>
            );
          })}
        </div>
      )}
      <p className="text-[10px] text-muted-foreground mt-1.5">Pick one before confirming payment.</p>
    </div>
  );
}
