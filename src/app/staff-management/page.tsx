'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Plus, Search, Shield, Edit2, Trash2, X, CheckCircle2,
  KeyRound, Users, UserCheck, UserX, Clock
} from 'lucide-react';
import { staffApi, usersApi } from '@/lib/api/client';
import { useAuthRole } from '@/hooks/useAuthUser';
import { hasAccess } from '@/lib/accessRules';
import type { StaffUser, UserRole, CreateUserRequest, UpdateUserRequest } from '@/lib/api/types';

const ROLE_CONFIG: Record<UserRole, { color: string; bg: string; border: string; icon: string; label: string }> = {
  Admin:     { color: '#b45309', bg: 'rgba(245,158,11,0.12)',  border: 'rgba(245,158,11,0.35)',  icon: '👑', label: 'Admin' },
  Manager:   { color: '#7c3aed', bg: 'rgba(168,85,247,0.12)', border: 'rgba(168,85,247,0.35)', icon: '🎯', label: 'Manager' },
  Supervisor:{ color: '#4f46e5', bg: 'rgba(129,140,248,0.12)', border: 'rgba(129,140,248,0.35)', icon: '📋', label: 'Supervisor' },
  Finance:   { color: '#047857', bg: 'rgba(52,211,153,0.12)', border: 'rgba(52,211,153,0.35)', icon: '💰', label: 'Finance' },
  Service:   { color: '#0369a1', bg: 'rgba(56,189,248,0.12)', border: 'rgba(56,189,248,0.35)', icon: '🛎️', label: 'Service' },
  Bartender: { color: '#0e7490', bg: 'rgba(6,182,212,0.12)',  border: 'rgba(6,182,212,0.35)',  icon: '🍸', label: 'Bartender' },
  Cashier:   { color: '#047857', bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.35)', icon: '💳', label: 'Cashier' },
};

const STATUS_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  active:   { label: 'Active',   color: 'text-emerald-400', dot: 'bg-emerald-400' },
  inactive: { label: 'Inactive', color: 'text-slate-500',   dot: 'bg-slate-500'   },
  on_shift: { label: 'On Shift', color: 'text-cyan-400',    dot: 'bg-cyan-400'    },
};

const ROLES: UserRole[] = ['Admin', 'Manager', 'Supervisor', 'Finance', 'Service', 'Bartender', 'Cashier'];

interface StaffFormData {
  name: string;
  email: string;
  role: UserRole;
  terminalId: string;
  pin: string;
  confirmPin: string;
}

const EMPTY_FORM: StaffFormData = {
  name: '', email: '', role: 'Bartender', terminalId: '', pin: '', confirmPin: ''
};

function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

const fieldClass = 'w-full px-3 py-3 rounded-xl text-base bg-muted/20 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-amber-500/50';

function formatLastActive(value?: string) {
  if (!value || value === '—') return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function StaffManagementPage() {
  const staffRole = useAuthRole();
  const canDelete = hasAccess(staffRole, 'staff.delete');
  const canManage = hasAccess(staffRole, 'staff.manage');
  const canPin = hasAccess(staffRole, 'staff.pin');
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState<UserRole | 'All'>('All');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [form, setForm] = useState<StaffFormData>(EMPTY_FORM);
  const [pinStep, setPinStep] = useState<'account' | 'pin'>('account');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [pinError, setPinError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    usersApi.list()
      .then(data => { if (!cancelled) { setStaff(data); setLoadError(null); } })
      .catch(err => { if (!cancelled) { setStaff([]); setLoadError(err.message ?? 'Failed to load staff'); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const openCreate = () => {
    setEditingUser(null);
    setForm(EMPTY_FORM);
    setPinStep('account');
    setPinError('');
    setDrawerOpen(true);
  };

  const openEdit = (user: StaffUser) => {
    setEditingUser(user);
    setForm({
      name: user.name,
      email: user.email,
      role: user.role,
      terminalId: user.terminalId === '—' ? '' : user.terminalId,
      pin: '',
      confirmPin: '',
    });
    setPinStep('account');
    setPinError('');
    setDrawerOpen(true);
  };

  const openSetPin = (user: StaffUser) => {
    setEditingUser(user);
    setForm({
      name: user.name,
      email: user.email,
      role: user.role,
      terminalId: user.terminalId === '—' ? '' : user.terminalId,
      pin: '',
      confirmPin: '',
    });
    setPinStep('pin');
    setPinError('');
    setDrawerOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.email.trim()) {
      showToast('Name and email are required', 'error');
      return;
    }

    const pinEntered = form.pin.length > 0 || form.confirmPin.length > 0;
    if (editingUser && pinEntered && !canPin) {
      showToast('Staff PIN is not allowed', 'error');
      return;
    }
    // New staff always need a login PIN. Existing staff only validate when a PIN is typed.
    if (!editingUser || pinEntered) {
      if (!isValidPin(form.pin)) {
        setPinError('PIN must be 4 to 6 digits');
        setPinStep('pin');
        return;
      }
      if (form.pin !== form.confirmPin) {
        setPinError('PINs do not match');
        setPinStep('pin');
        return;
      }
    }

    setSaving(true);
    try {
      if (editingUser) {
        const payload: UpdateUserRequest = {
          name: form.name,
          email: form.email,
          role: form.role,
          terminalId: form.terminalId || undefined,
        };
        const updated = await usersApi.update(editingUser.id, payload);
        if (isValidPin(form.pin)) {
          // setPin syncs StaffPin + passwordHash so login works with this PIN
          await staffApi.setPin(editingUser.id, { pin: form.pin });
        }
        setStaff(prev => prev.map(u => u.id === editingUser.id
          ? { ...updated, hasPin: isValidPin(form.pin) ? true : updated.hasPin }
          : u
        ));
        showToast(isValidPin(form.pin) ? `${form.name} updated · PIN set` : `${form.name} updated`);
      } else {
        // Create with PIN as password so StaffPin and passwordHash stay aligned
        const payload: CreateUserRequest = {
          name: form.name,
          email: form.email,
          role: form.role,
          terminalId: form.terminalId || undefined,
          password: form.pin,
        };
        const created = await usersApi.create(payload);
        // Belt-and-suspenders: ensure StaffPin matches even on older API builds
        try {
          await staffApi.setPin(created.id, { pin: form.pin });
        } catch {
          /* create already syncs StaffPin on fixed API */
        }
        setStaff(prev => [{ ...created, hasPin: true }, ...prev]);
        showToast(`${form.name} created — they can log in with their PIN`);
      }
      setDrawerOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Save failed';
      showToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const user = staff.find(u => u.id === id);
    try { await usersApi.delete(id); } catch {}
    setStaff(prev => prev.filter(u => u.id !== id));
    setDeleteConfirm(null);
    showToast(`${user?.name} removed`);
  };

  const filtered = staff.filter(u => {
    const matchSearch = u.name.toLowerCase().includes(search.toLowerCase()) || u.email.toLowerCase().includes(search.toLowerCase());
    const matchRole = filterRole === 'All' || u.role === filterRole;
    return matchSearch && matchRole;
  });

  const stats = {
    total: staff.length,
    onShift: staff.filter(u => u.status === 'on_shift').length,
    active: staff.filter(u => u.status === 'active').length,
    inactive: staff.filter(u => u.status === 'inactive').length,
  };

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: 'DM Sans, sans-serif' }}>
      {/* Toast */}
      {toast && (
        <div className={`fixed top-4 right-4 md:top-6 md:right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-medium shadow-2xl transition-all ${
          toast.type === 'success' ?'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' :'bg-rose-500/15 border-rose-500/30 text-rose-400'
        }`}>
          <CheckCircle2 size={16} />
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div style={{ background: 'var(--card)', borderBottom: '1px solid rgba(100,116,139,0.15)', backdropFilter: 'blur(20px)' }} className="sticky top-0 z-30">
        <div className="max-w-screen-xl mx-auto px-3 md:px-6 py-3 md:py-4 flex items-center gap-3 md:gap-4">
          <Link href="/" className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors flex-shrink-0">
            <ArrowLeft size={16} />
            <span className="text-sm hidden sm:inline">Back to Floor</span>
          </Link>
          <div className="w-px h-5 bg-border hidden sm:block" />
          <div className="flex items-center gap-2 md:gap-3">
            <div className="w-7 md:w-8 h-7 md:h-8 rounded-xl flex items-center justify-center" style={{ background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.3)' }}>
              <Shield size={14} style={{ color: '#f59e0b' }} />
            </div>
            <div>
              <h1 className="text-xs md:text-sm font-bold text-foreground">Staff Management</h1>
              <p className="text-[10px] text-muted-foreground hidden sm:block">Accounts · Roles · PIN Setup</p>
            </div>
          </div>
          <div className="ml-auto">
            {canManage ? (
            <button
              onClick={openCreate}
              className="flex items-center gap-1.5 md:gap-2 px-3 md:px-4 py-2 rounded-xl text-xs md:text-sm font-semibold transition-all"
              style={{ background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.35)', color: '#f59e0b' }}
            >
              <Plus size={14} />
              <span className="hidden sm:inline">Add Staff</span>
              <span className="sm:hidden">Add</span>
            </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="max-w-screen-xl mx-auto px-3 md:px-6 py-4 md:py-6 space-y-4 md:space-y-6">
        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: 'Total Staff', value: stats.total, icon: <Users size={16} />, color: '#b45309' },
            { label: 'On Shift', value: stats.onShift, icon: <Clock size={16} />, color: '#0e7490' },
            { label: 'Active', value: stats.active, icon: <UserCheck size={16} />, color: '#047857' },
            { label: 'Inactive', value: stats.inactive, icon: <UserX size={16} />, color: '#475569' },
          ].map(stat => (
            <div key={stat.label} className="rounded-2xl p-4" style={{ background: `${stat.color}08`, border: `1px solid ${stat.color}20` }}>
              <div className="flex items-center gap-2 mb-2" style={{ color: stat.color }}>{stat.icon}<span className="text-xs font-medium text-muted-foreground">{stat.label}</span></div>
              <p className="text-2xl font-bold text-foreground">{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search staff by name or email…"
              className="w-full pl-9 pr-4 py-2.5 rounded-xl text-sm bg-muted/30 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-amber-500/50"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            {(['All', ...ROLES] as const).map(r => (
              <button
                key={r}
                onClick={() => setFilterRole(r)}
                className={`px-3 py-2 rounded-xl text-xs font-medium transition-all border ${
                  filterRole === r
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' :'bg-muted/30 text-muted-foreground border-border hover:border-amber-500/30'
                }`}
              >
                {r === 'All' ? 'All Roles' : r}
              </button>
            ))}
          </div>
        </div>

        {/* Staff Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-8 h-8 rounded-full border-2 border-amber-500/30 border-t-amber-500 animate-spin" />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map(user => {
              const rc = ROLE_CONFIG[user.role];
              const sc = STATUS_CONFIG[user.status] ?? STATUS_CONFIG.inactive;
              return (
                <div key={user.id} className="rounded-2xl p-4 md:p-5 flex flex-col gap-4 transition-all hover:scale-[1.01]" style={{ background: 'var(--card)', border: `1px solid ${rc.color}20` }}>
                  <div className="flex items-start gap-3">
                    {/* Avatar */}
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center text-sm font-bold flex-shrink-0" style={{ background: rc.bg, border: `1px solid ${rc.border}`, color: rc.color }}>
                      {user.avatar}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-foreground truncate">{user.name}</h3>
                        <span className="flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full" style={{ background: rc.bg, border: `1px solid ${rc.border}`, color: rc.color }}>
                          <span>{rc.icon}</span>{rc.label}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">{user.email}</p>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className={`w-1.5 h-1.5 rounded-full ${sc.dot}`} />
                        <span className={`text-[10px] font-medium ${sc.color}`}>{sc.label}</span>
                        {user.terminalId !== '—' && (
                          <span className="text-[10px] text-muted-foreground ml-1">· {user.terminalId}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Meta */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(100,116,139,0.08)', border: '1px solid rgba(100,116,139,0.12)' }}>
                      <p className="text-[10px] text-muted-foreground">Last Active</p>
                      <p className="text-xs font-medium text-foreground leading-snug">{formatLastActive(user.lastActive)}</p>
                    </div>
                    <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(100,116,139,0.08)', border: '1px solid rgba(100,116,139,0.12)' }}>
                      <p className="text-[10px] text-muted-foreground">Shifts / Week</p>
                      <p className="text-xs font-medium text-foreground">{user.shiftsThisWeek}</p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-1 border-t border-border/30">
                    {canManage ? (
                    <button
                      onClick={() => openEdit(user)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium transition-all"
                      style={{ background: `${rc.color}10`, border: `1px solid ${rc.color}25`, color: rc.color }}
                    >
                      <Edit2 size={12} /> Edit
                    </button>
                    ) : null}
                    {canPin ? (
                    <button
                      onClick={() => openSetPin(user)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium transition-all bg-amber-500/10 border border-amber-500/25 text-amber-400 hover:bg-amber-500/20"
                    >
                      <KeyRound size={12} /> {user.hasPin ? 'Reset PIN' : 'Set PIN'}
                    </button>
                    ) : null}
                    {canDelete && (
                      <button
                        onClick={() => setDeleteConfirm(user.id)}
                        className="flex items-center justify-center p-2 rounded-xl text-xs font-medium transition-all bg-rose-500/10 border border-rose-500/25 text-rose-400 hover:bg-rose-500/20"
                        title="Remove staff"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Confirm */}
      {canDelete && deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)' }}>
          <div className="rounded-2xl p-6 w-full max-w-sm" style={{ background: 'var(--card)', border: '1px solid rgba(239,68,68,0.3)' }}>
            <h3 className="text-base font-bold text-foreground mb-2">Remove Staff Member?</h3>
            <p className="text-sm text-muted-foreground mb-5">This will permanently delete the account and revoke all access.</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteConfirm(null)} className="flex-1 py-2.5 rounded-xl text-sm font-medium bg-muted/30 border border-border text-muted-foreground hover:text-foreground transition-all">Cancel</button>
              <button onClick={() => handleDelete(deleteConfirm)} className="flex-1 py-2.5 rounded-xl text-sm font-medium bg-rose-500/15 border border-rose-500/30 text-rose-400 hover:bg-rose-500/25 transition-all">Remove</button>
            </div>
          </div>
        </div>
      )}

      {/* Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}>
          <div className="ml-auto w-full max-w-md h-full overflow-y-auto flex flex-col" style={{ background: 'rgba(10,18,35,0.98)', borderLeft: '1px solid rgba(100,116,139,0.2)' }}>
            {/* Drawer Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-border/30 sticky top-0 z-10" style={{ background: 'rgba(10,18,35,0.98)' }}>
              <div>
                <h2 className="text-sm font-bold text-foreground">{editingUser ? 'Edit Staff Account' : 'New Staff Account'}</h2>
                <p className="text-xs text-muted-foreground mt-0.5">{pinStep === 'pin' ? 'Set terminal PIN' : 'Account details & role'}</p>
              </div>
              <button onClick={() => setDrawerOpen(false)} className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-all">
                <X size={16} />
              </button>
            </div>

            {/* Step Tabs */}
            <div className="flex gap-1 px-5 pt-4">
              {(['account', 'pin'] as const).map(step => (
                <button
                  key={step}
                  type="button"
                  onClick={() => setPinStep(step)}
                  className={`flex-1 py-2 rounded-xl text-xs font-medium transition-all border ${
                    pinStep === step
                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      : 'bg-muted/20 text-muted-foreground border-border hover:border-amber-500/20'
                  }`}
                >
                  {step === 'account' ? '📋 Account Info' : '🔑 Login PIN'}
                </button>
              ))}
            </div>

            <div className="flex-1 px-5 py-4 pb-28 space-y-4 overflow-y-auto">
              {pinStep === 'account' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1.5">Full Name *</label>
                    <input
                      type="text"
                      value={form.name}
                      onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="e.g. Jordan Lee"
                      autoComplete="name"
                      className={fieldClass}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1.5">Email Address *</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="staff@skybar.com"
                      autoComplete="email"
                      inputMode="email"
                      className={fieldClass}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1.5">Role *</label>
                    <div className="grid grid-cols-2 gap-2">
                      {ROLES.map(r => {
                        const rc = ROLE_CONFIG[r];
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setForm(p => ({ ...p, role: r }))}
                            className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-all border touch-manipulation"
                            style={{
                              background: form.role === r ? rc.bg : 'rgba(100,116,139,0.06)',
                              border: `1px solid ${form.role === r ? rc.border : 'rgba(100,116,139,0.15)'}`,
                              color: form.role === r ? rc.color : 'var(--muted-foreground)',
                            }}
                          >
                            <span>{rc.icon}</span>{rc.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1.5">Terminal ID (optional)</label>
                    <input
                      type="text"
                      value={form.terminalId}
                      onChange={(e) => setForm((p) => ({ ...p, terminalId: e.target.value }))}
                      placeholder="e.g. POS-05"
                      autoComplete="off"
                      className={fieldClass}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setPinStep('pin')}
                    className="w-full py-3 rounded-xl text-sm font-semibold transition-all mt-2 touch-manipulation"
                    style={{ background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.35)', color: '#f59e0b' }}
                  >
                    Next: Set Login PIN →
                  </button>
                </>
              ) : (
                <>
                  <div className="text-center space-y-6 py-4">
                    <div>
                      <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3" style={{ background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.3)' }}>
                        <KeyRound size={24} style={{ color: '#f59e0b' }} />
                      </div>
                      <h3 className="text-sm font-bold text-foreground">Login PIN</h3>
                      <p className="text-xs text-muted-foreground mt-1">
                        {editingUser ? 'Resets Staff PIN and login password together' : 'Required — used to sign in on the POS login screen'}
                      </p>
                    </div>

                    <div className="space-y-4 text-left">
                      <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1.5">Enter PIN</label>
                        <input
                          type="password"
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={6}
                          value={form.pin}
                          onChange={(e) => {
                            setPinError('');
                            const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
                            setForm((prev) => ({ ...prev, pin, confirmPin: pin.length < 4 ? '' : prev.confirmPin }));
                          }}
                          placeholder="4–6 digits"
                          className={fieldClass}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1.5">Confirm PIN</label>
                        <input
                          type="password"
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={6}
                          value={form.confirmPin}
                          onChange={(e) => {
                            setPinError('');
                            const confirmPin = e.target.value.replace(/\D/g, '').slice(0, 6);
                            setForm((prev) => ({ ...prev, confirmPin }));
                          }}
                          placeholder="Repeat the PIN"
                          className={fieldClass}
                        />
                      </div>
                      {pinError && <p className="text-xs text-rose-400 text-center">{pinError}</p>}
                    </div>

                    <button
                      type="button"
                      onClick={() => setPinStep('account')}
                      className="text-xs text-muted-foreground hover:text-foreground transition-colors touch-manipulation"
                    >
                      ← Back to account info
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-4 border-t border-border/30 sticky bottom-0" style={{ background: 'rgba(10,18,35,0.98)' }}>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="w-full py-3 rounded-xl text-sm font-bold transition-all disabled:opacity-50"
                style={{ background: 'rgba(245,158,11,0.2)', border: '1px solid rgba(245,158,11,0.4)', color: '#f59e0b' }}
              >
                {saving
                  ? 'Saving…'
                  : editingUser
                    ? (isValidPin(form.pin) ? 'Save & Set PIN' : 'Save Changes')
                    : 'Create Staff Account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
