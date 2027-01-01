'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { toast } from 'sonner';
import { accessRulesApi } from '@/lib/api/client';
import type { UserRole } from '@/lib/api/types';
import {
  ACCESS_ROLES,
  normalizeAssignments,
  parseAccessRules,
  setLiveAccessAssignments,
  withParentRules,
  type AccessRuleDef,
} from '@/lib/accessRules';

export function StaffAccessRules() {
  const [rules, setRules] = useState<AccessRuleDef[]>([]);
  const [assignments, setAssignments] = useState<Record<UserRole, string[]> | null>(null);
  const [saved, setSaved] = useState<Record<UserRole, string[]> | null>(null);
  const [role, setRole] = useState<UserRole>('Manager');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const knownIds = useMemo(() => rules.map((r) => r.id), [rules]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await accessRulesApi.get();
      const catalog = parseAccessRules(data.rules);
      if (catalog.length === 0) {
        setRules([]);
        setAssignments(null);
        setSaved(null);
        setLoadError('The access-rules API returned no rules.');
        return;
      }
      const ids = catalog.map((r) => r.id);
      const next = normalizeAssignments(data.assignments, ids);
      setRules(catalog);
      setAssignments(next);
      setSaved(next);
      setLiveAccessAssignments(next, ids);
      setLoadError(null);
    } catch (err) {
      setRules([]);
      setAssignments(null);
      setSaved(null);
      setLoadError(err instanceof Error ? err.message : 'Could not load access rules');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const isAdmin = role === 'Admin';
  const selected = new Set((assignments?.[role] ?? []));
  const dirty = Boolean(assignments && saved && JSON.stringify(assignments) !== JSON.stringify(saved));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter((r) =>
      r.label.toLowerCase().includes(q)
      || r.description.toLowerCase().includes(q)
      || r.id.toLowerCase().includes(q)
      || r.group.toLowerCase().includes(q),
    );
  }, [query, rules]);

  const toggle = (ruleId: string) => {
    if (isAdmin || !assignments) return;
    setAssignments((prev) => {
      if (!prev) return prev;
      const current = new Set(prev[role] ?? []);
      if (current.has(ruleId)) current.delete(ruleId);
      else {
        current.add(ruleId);
        for (const id of withParentRules([ruleId])) current.add(id);
      }
      return { ...prev, [role]: [...current] };
    });
  };

  const setGroup = (group: string, on: boolean) => {
    if (isAdmin || !assignments) return;
    const ids = rules.filter((r) => r.group === group).map((r) => r.id);
    setAssignments((prev) => {
      if (!prev) return prev;
      const current = new Set(prev[role] ?? []);
      for (const id of ids) {
        if (on) current.add(id);
        else current.delete(id);
      }
      return { ...prev, [role]: on ? withParentRules([...current]) : [...current] };
    });
  };

  const handleSave = async () => {
    if (!assignments) return;
    setSaving(true);
    try {
      const ids = rules.map((r) => r.id);
      const payload: Record<UserRole, string[]> = { ...assignments };
      for (const r of ACCESS_ROLES) {
        if (r === 'Admin') continue;
        payload[r] = withParentRules((assignments[r] ?? []).filter((id) => ids.includes(id)));
      }
      payload.Admin = [...ids];
      const data = await accessRulesApi.save({ assignments: payload });
      const catalog = parseAccessRules(data.rules);
      const nextRules = catalog.length ? catalog : rules;
      const nextIds = nextRules.map((r) => r.id);
      const next = normalizeAssignments(data.assignments, nextIds);
      setRules(nextRules);
      setAssignments(next);
      setSaved(next);
      setLiveAccessAssignments(next, nextIds);
      toast.success('Access saved for all roles');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save access rules');
    } finally {
      setSaving(false);
    }
  };

  const grantedCount = (r: UserRole) => (assignments?.[r] ?? []).length;

  const groupsInOrder = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const rule of filtered) {
      const group = rule.group || 'Pages';
      if (!seen.has(group)) {
        ordered.push(group);
        seen.add(group);
      }
    }
    return ordered;
  }, [filtered]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Staff access</h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Choose a role, then tick the rules that role may use. Action rules also tick the page they need, such as Reports and Floor Map for Reopen order. Admin always has every rule.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => saved && setAssignments(saved)}
            disabled={!dirty}
            className="h-10 px-4 rounded-md border border-border text-sm disabled:opacity-40"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!dirty || saving || loading}
            className="h-10 px-4 rounded-md bg-foreground text-background text-sm font-medium disabled:opacity-40"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {loadError ? (
        <p className="text-sm text-rose-400 border border-rose-500/30 bg-rose-500/10 rounded-md px-4 py-3">
          {loadError}
        </p>
      ) : null}

      {rules.length > 0 && assignments ? (
        <>
          <div className="flex gap-1 overflow-x-auto border-b border-border">
            {ACCESS_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                className={`flex-shrink-0 px-4 py-3 text-sm -mb-px border-b-2 ${
                  role === r
                    ? 'border-foreground text-foreground font-medium'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {r}
                <span className="ml-2 text-[13px] text-muted-foreground tabular-nums">
                  {grantedCount(r)}/{knownIds.length}
                </span>
              </button>
            ))}
          </div>

          <div className="relative max-w-md">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search rules"
              className="w-full h-10 pl-10 pr-3 rounded-md border border-border bg-background text-sm"
            />
          </div>

          {isAdmin ? (
            <p className="text-sm text-muted-foreground">Admin always has every rule.</p>
          ) : null}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
            {groupsInOrder.map((group) => {
              const groupRules = filtered.filter((r) => r.group === group);
              if (groupRules.length === 0) return null;
              const allOn = groupRules.every((r) => selected.has(r.id));
              return (
                <section key={group}>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-foreground">{group}</h3>
                    <button
                      type="button"
                      disabled={isAdmin}
                      onClick={() => setGroup(group, !allOn)}
                      className="text-[13px] text-muted-foreground hover:text-foreground disabled:opacity-40"
                    >
                      {allOn ? 'Clear' : 'Select all'}
                    </button>
                  </div>
                  <div className="border border-border rounded-md divide-y divide-border">
                    {groupRules.map((rule) => {
                      const on = selected.has(rule.id);
                      return (
                        <button
                          key={rule.id}
                          type="button"
                          disabled={isAdmin}
                          onClick={() => toggle(rule.id)}
                          className="w-full flex items-start gap-3 px-4 py-3.5 text-left hover:bg-muted/30 disabled:cursor-default"
                        >
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                              on ? 'bg-foreground border-foreground text-background' : 'border-border'
                            }`}
                          >
                            {on ? <Check size={12} /> : null}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm text-foreground">{rule.label}</span>
                            {rule.description ? (
                              <span className="block text-[13px] text-muted-foreground mt-0.5">{rule.description}</span>
                            ) : null}
                            <span className="block text-[11px] text-muted-foreground/80 mt-1 font-mono">{rule.id}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      ) : loading ? (
        <p className="text-sm text-muted-foreground py-10">Loading rules…</p>
      ) : null}
    </div>
  );
}
