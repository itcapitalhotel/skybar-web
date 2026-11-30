'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, ArrowLeftRight, Check, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { TableData } from '@/app/components/floorData';
import { tablesApi, zonesApi } from '@/lib/api/client';
import type { ZoneData } from '@/lib/api/types';
import { findZone } from '@/lib/zoneResolve';
import { getAuthUser } from '@/lib/api/config';
import { visibleTableLabel } from '@/lib/tableName';

interface TransferTableModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceTable: TableData;
  tables: TableData[];
  zones?: ZoneData[];
  onTransferred?: (targetTableId: string) => void;
}

export default function TransferTableModal({
  isOpen,
  onClose,
  sourceTable,
  tables,
  zones: zonesProp,
  onTransferred,
}: TransferTableModalProps) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [zones, setZones] = useState<ZoneData[]>(zonesProp ?? []);

  useEffect(() => {
    if (zonesProp && zonesProp.length > 0) {
      setZones(zonesProp);
      return;
    }
    if (!isOpen) return;
    let cancelled = false;
    zonesApi.list()
      .then((list) => {
        if (!cancelled) setZones(list);
      })
      .catch(() => {
        if (!cancelled) setZones([]);
      });
    return () => { cancelled = true; };
  }, [zonesProp, isOpen]);

  const zoneLabel = (zoneKey: string) => findZone(zones, zoneKey)?.label || 'Zone';

  const tableName = (table: TableData) => visibleTableLabel(table.label) || 'Table';

  const destinations = useMemo(
    () =>
      tables.filter(
        t =>
          t.id !== sourceTable.id
          && (t.status === 'available' || t.status === 'reserved'),
      ),
    [tables, sourceTable.id],
  );

  const zoneGroups = useMemo(() => {
    const byId = new Map<string, { id: string; label: string; color?: string; tables: TableData[] }>();
    for (const table of destinations) {
      const match = findZone(zones, table.zone);
      const id = match?.id ?? (table.zone || 'other');
      const bucket = byId.get(id) ?? {
        id,
        label: match?.label || zoneLabel(table.zone),
        color: match?.color,
        tables: [],
      };
      bucket.tables.push(table);
      byId.set(id, bucket);
    }
    const order = zones.map((zone) => zone.id);
    return [...byId.values()]
      .map((group) => ({
        ...group,
        tables: [...group.tables].sort((a, b) =>
          tableName(a).localeCompare(tableName(b), undefined, { numeric: true, sensitivity: 'base' }),
        ),
      }))
      .sort((a, b) => {
        const ai = order.indexOf(a.id);
        const bi = order.indexOf(b.id);
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      });
  }, [destinations, zones]);

  const sourceZoneId = findZone(zones, sourceTable.zone)?.id ?? sourceTable.zone;

  useEffect(() => {
    if (!isOpen) {
      setTargetId(null);
      setZoneId(null);
      return;
    }
    setZoneId((current) => {
      if (current && zoneGroups.some((group) => group.id === current)) return current;
      const preferred = zoneGroups.find((group) => group.id === sourceZoneId) ?? zoneGroups[0];
      return preferred?.id ?? null;
    });
  }, [isOpen, sourceZoneId, zoneGroups]);

  const activeZone = zoneGroups.find((group) => group.id === zoneId) ?? zoneGroups[0];
  const zoneTables = activeZone?.tables ?? [];
  const targetTable = zoneTables.find((table) => table.id === targetId);

  const handleConfirm = async () => {
    if (!targetId) {
      toast.error('Select a destination table');
      return;
    }
    const staffId = getAuthUser()?.id;
    if (!staffId) {
      toast.error('Sign in again to move this check');
      return;
    }

    setSubmitting(true);
    try {
      await tablesApi.transfer({
        sourceTableId: sourceTable.id,
        targetTableId: targetId,
        staffId,
      });
      toast.success(`Check moved to ${targetTable ? tableName(targetTable) : 'the new table'}`);
      onTransferred?.(targetId);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to change table';
      toast.error(
        msg.toLowerCase().includes('active order') || msg.includes('400')
          ? 'Target table is not empty — pick an available table or use Merge tables.'
          : msg,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 modal-overlay flex items-center justify-center p-4">
      <div className="glass-card-elevated rounded-2xl border border-border w-full max-w-5xl slide-up max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-500/30 flex items-center justify-center">
              <ArrowLeftRight size={16} className="text-violet-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-foreground">Change table</h3>
              <p className="text-xs text-muted-foreground">
                From <span className="text-foreground font-medium">{tableName(sourceTable)}</span>
                <span> · {zoneLabel(sourceTable.zone)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden flex flex-col gap-4 p-5">
          <div className="shrink-0">
            <p className="text-sm font-semibold text-foreground mb-2">Choose a zone</p>
            {zoneGroups.length === 0 ? (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-400">
                <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
                <span>No empty tables. Free a table first, or merge into a table that already has a check.</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {zoneGroups.map((group) => {
                  const on = activeZone?.id === group.id;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => {
                        setZoneId(group.id);
                        setTargetId(null);
                      }}
                      className={`rounded-full border px-3.5 py-2 text-sm font-semibold transition-all ${
                        on
                          ? 'bg-primary/15 border-primary/50 text-primary'
                          : 'border-border text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                      }`}
                    >
                      {group.color ? (
                        <span
                          className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full"
                          style={{ background: group.color }}
                        />
                      ) : null}
                      {group.label}
                      <span className={`ml-1.5 tabular-nums ${on ? 'text-primary' : 'text-muted-foreground'}`}>
                        {group.tables.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {activeZone && (
            <div className="flex-1 min-h-0 flex flex-col">
              <p className="shrink-0 text-sm font-semibold text-foreground mb-3">
                Tables in {activeZone.label}
              </p>
              <div className="flex-1 min-h-[16rem] overflow-y-auto scrollbar-thin pr-1">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {zoneTables.map((table) => {
                    const on = targetId === table.id;
                    const reserved = table.status === 'reserved';
                    return (
                      <button
                        key={table.id}
                        type="button"
                        onClick={() => setTargetId(table.id)}
                        className={`relative min-h-[6.5rem] rounded-2xl border px-3 py-3 text-center transition-all ${
                          on
                            ? 'bg-primary/20 border-primary text-primary shadow-[0_0_0_3px_rgba(56,189,248,0.35)]'
                            : 'border-border bg-muted/25 text-foreground hover:bg-muted/45 hover:border-primary/40'
                        }`}
                      >
                        <p className="text-2xl font-bold leading-none tracking-tight">{tableName(table)}</p>
                        <span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${
                          reserved ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                        >
                          {reserved ? 'Reserved' : 'Free'}
                        </span>
                        {on && (
                          <Check size={16} className="absolute top-2 right-2 text-primary" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="p-5 border-t border-border flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-border text-sm text-muted-foreground hover:bg-muted/30"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting || !targetId || destinations.length === 0}
            className="flex-1 btn-primary rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            {submitting ? 'Moving…' : targetTable ? `Move to ${tableName(targetTable)}` : 'Move check'}
          </button>
        </div>
      </div>
    </div>
  );
}
