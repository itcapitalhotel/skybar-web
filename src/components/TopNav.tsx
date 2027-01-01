'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import AppLogo from '@/components/ui/AppLogo';
import { ThemeToggle } from '@/components/ThemeProvider';
import { clearAuthToken } from '@/lib/api/config';
import { resetAuthSession } from '@/hooks/useAuthUser';
import { useAuthRole, useAuthUser } from '@/hooks/useAuthUser';
import { NAV_TABS } from '@/lib/navRoles';
import { canOpenFloor, canOpenReports, hasAccess } from '@/lib/accessRules';
import type { UserRole } from '@/lib/api/types';
import {
  ChevronDown,
  Lock,
  LogOut,
  Menu,
  Monitor,
  User,
  X,
} from 'lucide-react';

export type { UserRole };

interface TopNavProps {
  onLockTerminal: () => void;
}

const ROLE_BADGE_COLORS: Record<UserRole, string> = {
  Admin: 'bg-rose-500/15 text-rose-400 border-rose-500/25',
  Manager: 'bg-purple-500/15 text-purple-400 border-purple-500/25',
  Supervisor: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/25',
  Finance: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  Service: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
  Bartender: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
  Cashier: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
};

function isTabActive(href: string, pathname: string) {
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

export default function TopNav({ onLockTerminal }: TopNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const headerRef = useRef<HTMLElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<'more' | 'account' | null>(null);
  const [navLimit, setNavLimit] = useState(8);
  const currentRole = useAuthRole();
  const authUser = useAuthUser();

  const visibleTabs = NAV_TABS.filter((tab) => {
    if (tab.href === '/') return canOpenFloor(currentRole);
    if (tab.href === '/reports') return canOpenReports(currentRole);
    return hasAccess(currentRole, tab.ruleId);
  });

  useLayoutEffect(() => {
    const update = () => {
      const width = window.innerWidth;
      if (width >= 1536) setNavLimit(99);
      else if (width >= 1280) setNavLimit(6);
      else setNavLimit(4);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setOpenMenu(null);
  }, [pathname]);

  useEffect(() => {
    if (!openMenu && !mobileMenuOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        setOpenMenu(null);
        setMobileMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu, mobileMenuOpen]);

  useEffect(() => {
    const hrefs = visibleTabs.map((tab) => tab.href).filter((href) => href !== pathname);
    let index = 0;
    const timer = window.setInterval(() => {
      const href = hrefs[index];
      index += 1;
      if (!href) {
        window.clearInterval(timer);
        return;
      }
      router.prefetch(href);
    }, 250);
    return () => window.clearInterval(timer);
  }, [pathname, router, currentRole]);

  const handleLogout = async () => {
    try {
      await fetch('/api/session', { method: 'DELETE', credentials: 'include' });
    } catch {
      /* proceed even if API logout fails */
    }
    resetAuthSession();
    clearAuthToken();
    router.replace('/login');
  };

  let shown = visibleTabs.slice(0, navLimit);
  let extra = visibleTabs.slice(navLimit);
  if (navLimit > 0 && extra.length > 0) {
    const activeIndex = extra.findIndex((tab) => isTabActive(tab.href, pathname));
    if (activeIndex >= 0 && shown.length > 0) {
      const activeTab = extra[activeIndex];
      const displaced = shown[shown.length - 1];
      shown = [...shown.slice(0, -1), activeTab];
      extra = [...extra.slice(0, activeIndex), ...extra.slice(activeIndex + 1), displaced];
    }
  }

  const linkClass = (active: boolean) =>
    `inline-flex items-center h-9 px-3 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
      active
        ? 'bg-primary/15 text-primary'
        : 'text-muted-foreground hover:text-foreground hover:bg-muted'
    }`;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-md pt-[env(safe-area-inset-top)]"
    >
      <div className="flex h-14 items-center gap-2 px-3 md:px-5">
        <Link
          href="/"
          aria-label="NAKNAK POS home"
          className="flex shrink-0 items-center gap-2 rounded-lg pr-1 transition-opacity hover:opacity-80"
        >
          <AppLogo size={28} />
          <span className="text-sm font-semibold tracking-tight text-foreground">NAKNAK</span>
        </Link>

        <nav className="ml-2 hidden min-w-0 items-center gap-0.5 lg:flex" aria-label="Primary">
          {shown.map((tab) => {
            const active = isTabActive(tab.href, pathname);
            return (
              <Link key={tab.href} href={tab.href} prefetch className={linkClass(active)}>
                {tab.label}
              </Link>
            );
          })}
          {extra.length > 0 && (
            <div className="relative">
              <button
                type="button"
                aria-expanded={openMenu === 'more'}
                aria-haspopup="menu"
                onClick={() => setOpenMenu((current) => (current === 'more' ? null : 'more'))}
                className={`inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-medium transition-colors ${
                  extra.some((tab) => isTabActive(tab.href, pathname))
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                More
                <ChevronDown size={14} className={openMenu === 'more' ? 'rotate-180' : ''} />
              </button>
              {openMenu === 'more' && (
                <div
                  role="menu"
                  className="absolute left-0 top-full z-50 mt-2 w-52 rounded-xl border border-border bg-card p-1.5 shadow-lg"
                >
                  {extra.map((tab) => {
                    const active = isTabActive(tab.href, pathname);
                    return (
                      <Link
                        key={`more-${tab.href}`}
                        href={tab.href}
                        prefetch
                        role="menuitem"
                        className={`flex rounded-lg px-3 py-2.5 text-sm font-medium ${
                          active ? 'bg-primary/15 text-primary' : 'text-foreground hover:bg-muted'
                        }`}
                      >
                        {tab.label}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </nav>

        <div className="ml-auto flex items-center gap-1.5">
          <ThemeToggle />

          <div className="relative hidden lg:block">
            <button
              type="button"
              aria-expanded={openMenu === 'account'}
              aria-haspopup="menu"
              onClick={() => setOpenMenu((current) => (current === 'account' ? null : 'account'))}
              className="inline-flex h-9 max-w-[220px] items-center gap-2 rounded-lg border border-border bg-background px-2 pr-2.5 text-left transition-colors hover:bg-muted"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                <User size={13} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold leading-tight text-foreground">
                  {authUser?.name ?? 'Staff'}
                </span>
                <span className="block truncate text-[10px] leading-tight text-muted-foreground">
                  {currentRole}
                </span>
              </span>
              <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
            </button>
            {openMenu === 'account' && (
              <div
                role="menu"
                className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-border bg-card p-1.5 shadow-lg"
              >
                <div className="px-3 py-2.5">
                  <p className="truncate text-sm font-semibold text-foreground">{authUser?.name ?? 'Staff'}</p>
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <Monitor size={12} />
                    {authUser?.terminalId ?? 'POS'}
                  </p>
                  <span className={`mt-2 inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${ROLE_BADGE_COLORS[currentRole]}`}>
                    {currentRole}
                  </span>
                </div>
                <div className="my-1 h-px bg-border" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenu(null);
                    onLockTerminal();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted"
                >
                  <Lock size={15} />
                  Lock terminal
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenu(null);
                    void handleLogout();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  <LogOut size={15} />
                  Log out
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              setMobileMenuOpen((open) => !open);
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-foreground lg:hidden"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="max-h-[min(72dvh,34rem)] overflow-y-auto border-t border-border bg-card px-3 py-3 lg:hidden">
          <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{authUser?.name ?? 'Staff'}</p>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <Monitor size={11} />
                {authUser?.terminalId ?? 'POS'}
              </p>
            </div>
            <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${ROLE_BADGE_COLORS[currentRole]}`}>
              {currentRole}
            </span>
          </div>

          <nav className="flex flex-col gap-0.5" aria-label="Mobile">
            {visibleTabs.map((tab) => {
              const active = isTabActive(tab.href, pathname);
              return (
                <Link
                  key={`mobile-${tab.href}`}
                  href={tab.href}
                  prefetch
                  onClick={() => setMobileMenuOpen(false)}
                  className={`rounded-lg px-3 py-3 text-sm font-medium ${
                    active ? 'bg-primary/15 text-primary' : 'text-foreground hover:bg-muted'
                  }`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onLockTerminal();
              }}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border text-sm font-medium text-foreground hover:bg-muted"
            >
              <Lock size={15} />
              Lock
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                void handleLogout();
              }}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm font-medium text-rose-500"
            >
              <LogOut size={15} />
              Log out
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
