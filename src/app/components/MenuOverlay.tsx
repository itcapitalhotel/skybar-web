'use client';

import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  X, Plus, Minus, ShoppingCart, Star, Search, Trash2, ChevronRight, Gift,
} from 'lucide-react';
import { TableData, OrderItem } from './floorData';
import { menuApi } from '@/lib/api/client';
import { compareMenuItemId } from '@/lib/api/mappers';
import type { MenuItem, MenuCategory } from '@/lib/api/types';
import { toast } from 'sonner';
import BilingualItemName from '@/components/BilingualItemName';
import { useAuthRole } from '@/hooks/useAuthUser';
import { hasAccess } from '@/lib/accessRules';
import { addItemFreePayload, clampFreeQty } from '@/lib/orderFree';
import { setDisplayLines, setPickSignature, type SetChoicePick } from '@/lib/menuSet';
import {
  MENU_COURSES,
  courseBadgeClass,
  courseLabel,
  courseRequestValue,
  type CartCourse,
  type MenuCourse,
} from '@/lib/menuCourse';
import SetPickerModal from './SetPickerModal';

interface MenuOverlayProps {
  table: TableData;
  onClose: () => void;
  onAddItems: (tableId: string, items: OrderItem[], orderNote?: string) => void | Promise<void>;
  showAll?: boolean;
  tableNote?: string;
}

interface CartEntry {
  lineId: string;
  menuItem: MenuItem;
  sizeIndex: number;
  qty: number;
  note: string;
  free: boolean;
  /** Complimentary units when FREE is on. 1…qty. */
  freeQty: number;
  isSet?: boolean;
  setItems?: SetChoicePick[];
  setGroupNo?: number;
  /** Copied from the menu default; none = staff cleared it. */
  course: CartCourse;
}

function newLineId(): string {
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function lineMatches(c: CartEntry, lineId: string): boolean {
  return c.lineId === lineId;
}

function sameCartCourse(a: CartCourse | undefined, b: CartCourse | undefined): boolean {
  return (a ?? null) === (b ?? null);
}

function lineFreeQty(entry: CartEntry): number {
  if (!entry.free) return 0;
  return clampFreeQty(entry.qty, entry.freeQty || 1);
}

function linePrice(item: MenuItem, sizeIndex: number): number {
  return item.sizes?.[sizeIndex]?.price ?? item.price;
}

function lineSizeLabel(item: MenuItem, sizeIndex: number): string | undefined {
  return item.sizes?.[sizeIndex]?.label;
}

function menuItemPriceLabel(item: MenuItem): string {
  const sizes = item.sizes?.filter((s) => s.price != null && s.label);
  if (sizes?.length) {
    const prices = sizes.map((s) => s.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    if (min === max) return `$${min.toFixed(2)}`;
    return `$${min.toFixed(2)} – $${max.toFixed(2)}`;
  }
  return `$${item.price.toFixed(2)}`;
}

const cartLineCardClass = 'rounded-xl border border-border bg-background/80 p-2.5 space-y-2';

function categoryNameClass(type: MenuCategory['categoryType'] | undefined, active = false): string {
  if (type === 'food') {
    return active
      ? 'bg-green-500/25 text-green-400 border border-green-400/70'
      : 'text-green-400 border border-green-500/40 bg-green-500/10 hover:bg-green-500/20';
  }
  return active
    ? 'bg-orange-500/25 text-orange-400 border border-orange-400/70'
    : 'text-orange-400 border border-orange-500/40 bg-orange-500/10 hover:bg-orange-500/20';
}

function categoryTitleClass(type: MenuCategory['categoryType'] | undefined): string {
  return type === 'food'
    ? 'text-green-400 border-green-400/40'
    : 'text-orange-400 border-orange-400/40';
}

export default function MenuOverlay({
  table,
  onClose,
  onAddItems,
  showAll = false,
  tableNote = '',
}: MenuOverlayProps) {
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [search, setSearch] = useState('');
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [sendNote, setSendNote] = useState(tableNote);
  const [sizePickerItem, setSizePickerItem] = useState<MenuItem | null>(null);
  const [setPicker, setSetPicker] = useState<{
    item: MenuItem;
    sizeIndex: number;
    lineId?: string;
    qty?: number;
    note?: string;
    picks?: SetChoicePick[];
    setGroupNo?: number;
  } | null>(null);
  const [sendAsFree, setSendAsFree] = useState(false);
  const role = useAuthRole();
  const canComp = hasAccess(role, 'pos.comp');
  const canSendItems = hasAccess(role, 'pos.send_items');
  const menuScrollRef = useRef<HTMLDivElement>(null);
  const chipBarRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const spyLockUntil = useRef(0);
  const [scrollPad, setScrollPad] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadMenu() {
      setLoadingMenu(true);
      try {
        const [cats, items] = await Promise.all([menuApi.categories(), menuApi.items()]);
        if (!cancelled) {
          setCategories(cats.filter((c) => c.isActive !== false));
          setMenuItems(items.filter((i) => i.available !== false));
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : 'Failed to load menu');
          setCategories([]);
          setMenuItems([]);
        }
      } finally {
        if (!cancelled) setLoadingMenu(false);
      }
    }
    loadMenu();
    return () => {
      cancelled = true;
    };
  }, []);

  const sortedCategories = useMemo(() => {
    const smallestItemId = new Map<string, string>();
    for (const item of menuItems) {
      const keys = [item.categoryId, item.category].filter((key): key is string => Boolean(key));
      for (const key of keys) {
        const current = smallestItemId.get(key);
        if (current == null || compareMenuItemId(item.id, current) < 0) {
          smallestItemId.set(key, item.id);
        }
      }
    }
    return [...categories].sort((a, b) => {
      const byItem = compareMenuItemId(smallestItemId.get(a.id), smallestItemId.get(b.id));
      return byItem !== 0 ? byItem : compareMenuItemId(a.id, b.id);
    });
  }, [categories, menuItems]);

  const menuSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = (item: MenuItem) =>
      !q
      || item.name.toLowerCase().includes(q)
      || (item.khmerName ?? '').toLowerCase().includes(q);
    const sections = sortedCategories
      .map((cat) => ({
        cat,
        items: menuItems
          .filter((item) => (
            item.categoryId === cat.id || item.category === cat.id
          ) && matches(item))
          .sort((a, b) => compareMenuItemId(a.id, b.id)),
      }))
      .filter((section) => section.items.length > 0);
    const placed = new Set(sections.flatMap((section) => section.items.map((item) => item.id)));
    const otherItems = menuItems
      .filter((item) => matches(item) && !placed.has(item.id))
      .sort((a, b) => compareMenuItemId(a.id, b.id));
    return { sections, otherItems };
  }, [sortedCategories, menuItems, search]);

  useEffect(() => {
    const root = menuScrollRef.current;
    if (!root) return;
    const apply = () => setScrollPad(Math.max(0, root.clientHeight - 56));
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(root);
    return () => observer.disconnect();
  }, [loadingMenu]);

  const syncCategoryFromScroll = () => {
    if (Date.now() < spyLockUntil.current) return;
    const root = menuScrollRef.current;
    if (!root || menuSections.sections.length === 0) return;
    if (root.scrollTop < 16) {
      setActiveCategory((prev) => (prev === 'All' ? prev : 'All'));
      return;
    }
    const rootTop = root.getBoundingClientRect().top;
    let current = menuSections.sections[0].cat.id;
    for (const section of menuSections.sections) {
      const el = sectionRefs.current.get(section.cat.id);
      if (!el) continue;
      if (el.getBoundingClientRect().top - rootTop <= 8) current = section.cat.id;
    }
    setActiveCategory((prev) => (prev === current ? prev : current));
  };

  const selectCategory = (id: string) => {
    setActiveCategory(id);
    const root = menuScrollRef.current;
    if (!root) return;
    spyLockUntil.current = Date.now() + 2000;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      spyLockUntil.current = 0;
    };
    root.addEventListener('scrollend', release, { once: true });
    window.setTimeout(release, 2000);
    if (id === 'All') {
      root.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = sectionRefs.current.get(id);
    if (!el) return;
    const top = el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    root.scrollTo({ top: Math.max(0, Math.round(top)), behavior: 'smooth' });
  };

  useEffect(() => {
    const bar = chipBarRef.current;
    const chip = bar?.querySelector<HTMLElement>(`[data-category="${CSS.escape(activeCategory)}"]`);
    if (!bar || !chip) return;
    const left = Math.max(0, chip.offsetLeft - 12);
    bar.scrollTo({ left, behavior: 'smooth' });
  }, [activeCategory]);

  const cartSummary = useMemo(() => {
    const lines = cart.length;
    const pieces = cart.reduce((n, c) => n + c.qty, 0);
    const freePieces = cart.reduce((n, c) => n + lineFreeQty(c), 0);
    const total = cart.reduce((acc, c) => {
      const paid = c.qty - lineFreeQty(c);
      return acc + linePrice(c.menuItem, c.sizeIndex) * paid;
    }, 0);
    return { lines, pieces, total, freePieces };
  }, [cart]);

  const addToCart = (
    item: MenuItem,
    sizeIndex: number,
    extras?: { setItems?: SetChoicePick[]; qty?: number; note?: string; lineId?: string; setGroupNo?: number },
  ) => {
    const asFree = canComp && sendAsFree;
    const addQty = Math.max(1, extras?.qty ?? 1);
    const setItems = item.isSet ? (extras?.setItems ?? []) : extras?.setItems;
    const setGroupNo = extras?.setGroupNo;
    const signature = setPickSignature(setItems, setGroupNo);
    const note = extras?.note ?? '';
    const course: CartCourse = item.course ?? null;
    setCart((prev) => {
      if (extras?.lineId) {
        return prev.map((c) => {
          if (c.lineId !== extras.lineId) return c;
          return {
            ...c,
            sizeIndex,
            qty: addQty,
            note,
            setItems,
            setGroupNo,
            isSet: item.isSet === true,
            freeQty: c.free ? clampFreeQty(addQty, c.freeQty || 1) : 0,
          };
        });
      }
      if (item.isSet) {
        const existing = prev.find((c) =>
          c.isSet
          && c.menuItem.id === item.id
          && c.sizeIndex === sizeIndex
          && sameCartCourse(c.course, course)
          && setPickSignature(c.setItems, c.setGroupNo) === signature
          && (c.note || '') === note,
        );
        if (existing) {
          return prev.map((c) => {
            if (c.lineId !== existing.lineId) return c;
            const qty = c.qty + addQty;
            return { ...c, qty, freeQty: c.free ? clampFreeQty(qty, c.freeQty || 1) : 0 };
          });
        }
        return [...prev, {
          lineId: newLineId(),
          menuItem: item,
          sizeIndex,
          qty: addQty,
          note,
          free: asFree,
          freeQty: asFree ? addQty : 0,
          isSet: true,
          setItems: setItems ?? [],
          setGroupNo,
          course,
        }];
      }
      const existing = prev.find((c) =>
        !c.isSet && c.menuItem.id === item.id && c.sizeIndex === sizeIndex && sameCartCourse(c.course, course),
      );
      if (existing) {
        return prev.map((c) => {
          if (c.lineId !== existing.lineId) return c;
          const qty = c.qty + addQty;
          if (asFree) {
            const prevFree = c.free ? lineFreeQty(c) : 0;
            return { ...c, qty, free: true, freeQty: clampFreeQty(qty, prevFree + 1) };
          }
          return { ...c, qty, freeQty: c.free ? clampFreeQty(qty, c.freeQty || 1) : 0 };
        });
      }
      return [...prev, {
        lineId: newLineId(),
        menuItem: item,
        sizeIndex,
        qty: addQty,
        note,
        free: asFree,
        freeQty: asFree ? 1 : 0,
        course,
      }];
    });
  };

  const toggleCartCourse = (lineId: string, next: MenuCourse) => {
    setCart((prev) =>
      prev.map((c) => {
        if (!lineMatches(c, lineId)) return c;
        const course: CartCourse = c.course === next ? 'none' : next;
        return { ...c, course };
      }),
    );
  };

  const updateCartNote = (lineId: string, note: string) => {
    setCart((prev) =>
      prev.map((c) => (lineMatches(c, lineId) ? { ...c, note } : c)),
    );
  };

  const updateCartQty = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (!lineMatches(c, lineId)) return c;
          const qty = c.qty + delta;
          if (qty <= 0) return { ...c, qty: 0 };
          return {
            ...c,
            qty,
            freeQty: c.free ? clampFreeQty(qty, c.freeQty || 1) : 0,
          };
        })
        .filter((c) => c.qty > 0),
    );
  };

  const updateCartFreeQty = (lineId: string, delta: number) => {
    if (!canComp) return;
    setCart((prev) =>
      prev.map((c) => {
        if (!lineMatches(c, lineId) || !c.free) return c;
        const next = clampFreeQty(c.qty, lineFreeQty(c) + delta);
        if (next <= 0) return { ...c, free: false, freeQty: 0 };
        return { ...c, freeQty: next };
      }),
    );
  };

  const toggleCartFree = (lineId: string) => {
    if (!canComp) return;
    setCart((prev) =>
      prev.map((c) => {
        if (!lineMatches(c, lineId)) return c;
        if (c.free) return { ...c, free: false, freeQty: 0 };
        return { ...c, free: true, freeQty: c.qty > 1 ? 1 : c.qty };
      }),
    );
  };

  const removeFromCart = (lineId: string) => {
    setCart((prev) => prev.filter((c) => !lineMatches(c, lineId)));
  };

  const clearCart = () => {
    setCart([]);
    toast.message('Selection cleared');
  };

  const openSetOrCart = (item: MenuItem, sizeIndex: number) => {
    if (item.isSet) {
      setSetPicker({ item, sizeIndex, qty: 1, note: '', picks: [] });
      return;
    }
    addToCart(item, sizeIndex);
  };

  const handleMenuItemClick = (item: MenuItem) => {
    if (item.isSet) {
      openSetOrCart(item, 0);
      return;
    }
    const sizes = item.sizes?.filter((s) => s.label?.trim());
    if (sizes && sizes.length > 1) {
      setSizePickerItem(item);
      return;
    }
    addToCart(item, 0);
  };

  const handleSubmit = async () => {
    if (!canSendItems) {
      toast.error('Send items is not allowed');
      return;
    }
    if (cart.length === 0) return;
    setSubmitting(true);
    const stamp = Date.now();
    const newItems: OrderItem[] = cart.map((c, idx) => {
      const sizeLabel = lineSizeLabel(c.menuItem, c.sizeIndex);
      const unitPrice = linePrice(c.menuItem, c.sizeIndex);
      return {
        id: `item-${stamp}-${idx}`,
        menuItemId: c.menuItem.id,
        categoryId: c.menuItem.categoryId,
        name: c.menuItem.name,
        khmerName: c.menuItem.khmerName?.trim() || undefined,
        qty: c.qty,
        unitPrice,
        status: 'Queued' as const,
        size: sizeLabel,
        notes: c.note.trim() || undefined,
        ...addItemFreePayload(c.qty, { free: c.free, freeQty: c.free ? lineFreeQty(c) : 0 }),
        ...(c.isSet ? {
          isSet: true,
          setItems: c.setItems ?? [],
          ...(c.setGroupNo != null ? { setGroupNo: c.setGroupNo } : {}),
        } : {}),
        ...(courseRequestValue(c.course) ? { course: courseRequestValue(c.course) } : {}),
      };
    });
    try {
      await onAddItems(table.id, newItems, sendNote.trim() || undefined);
      setCart([]);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the order');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (narrow && cartOpen) {
      setCartOpen(false);
      return;
    }
    if (cart.length > 0) {
      const ok = window.confirm('Discard items in your selection and close?');
      if (!ok) return;
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-40 modal-overlay flex items-stretch sm:items-center justify-center p-0 sm:p-4">
      <div className="glass-card-elevated rounded-none sm:rounded-2xl border-0 sm:border border-border w-full max-w-5xl h-[100dvh] max-h-[100dvh] sm:h-[min(92vh,54rem)] sm:max-h-[92vh] flex flex-col slide-up">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-3 py-3 sm:p-4 border-b border-border pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-4">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-foreground truncate">
              Order — Table {table.label}
            </h3>
            <p className="text-xs text-muted-foreground">
              {showAll ? 'Adding to open check' : 'New check'}
              {table.orderTypeName ? ` · ${table.orderTypeName}` : ''}
              {tableNote ? ` · Table note: ${tableNote}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        {loadingMenu ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Loading menu…</div>
        ) : (
          <div className="relative flex flex-1 min-h-0 flex-col sm:flex-row">
            {/* Menu */}
            <div className="flex flex-col flex-1 min-h-0 min-w-0">
              <div className="p-3 border-b border-border space-y-2 shrink-0">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search menu…"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/40"
                  />
                </div>
                <div ref={chipBarRef} className="flex gap-2 overflow-x-auto scrollbar-none pb-0.5">
                  <button
                    type="button"
                    data-category="All"
                    onClick={() => selectCategory('All')}
                    className={`flex-shrink-0 px-4 py-2 rounded-xl text-base font-semibold transition-colors ${
                      activeCategory === 'All'
                        ? 'bg-primary/20 text-primary border border-primary/50'
                        : 'text-foreground border border-border bg-muted/30 hover:bg-muted/50'
                    }`}
                  >
                    All
                  </button>
                  {sortedCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      data-category={cat.id}
                      onClick={() => selectCategory(cat.id)}
                      className={`flex-shrink-0 px-4 py-2 rounded-xl text-base font-semibold transition-colors ${
                        categoryNameClass(cat.categoryType, activeCategory === cat.id)
                      }`}
                    >
                      {cat.icon} {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                ref={menuScrollRef}
                onScroll={syncCategoryFromScroll}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain overflow-anchor-none px-3 sm:px-4"
              >
                {menuSections.sections.length === 0 && menuSections.otherItems.length === 0 ? (
                  <p className="text-center text-sm text-muted-foreground py-8">
                    No items match your search.
                  </p>
                ) : (
                  <>
                  {menuSections.sections.map((section) => (
                    <section
                      key={section.cat.id}
                      ref={(el) => {
                        if (el) sectionRefs.current.set(section.cat.id, el);
                        else sectionRefs.current.delete(section.cat.id);
                      }}
                      className="mb-5"
                    >
                      <h4 className={`sticky top-0 z-10 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2.5 mb-2 bg-background/95 backdrop-blur-sm text-lg font-bold border-b ${categoryTitleClass(section.cat.categoryType)}`}>
                        {section.cat.icon} {section.cat.label}
                      </h4>
                      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                        {section.items.map((item) => {
                          const multiSize = (item.sizes?.filter((s) => s.label?.trim()).length ?? 0) > 1;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleMenuItemClick(item)}
                              className="text-left min-h-[4.75rem] p-3 rounded-xl border border-border bg-muted/20 hover:bg-muted/45 hover:border-primary/25 transition-all active:scale-[0.98]"
                            >
                              <div className="flex items-start justify-between gap-1 mb-1">
                                {item.popular ? (
                                  <Star size={11} className="text-amber-400 flex-shrink-0 mt-0.5" fill="currentColor" />
                                ) : (
                                  <span className="w-3" />
                                )}
                                {item.isSet ? (
                                  <span className="text-[9px] uppercase tracking-wide text-pink-400 font-semibold">
                                    SET
                                  </span>
                                ) : multiSize ? (
                                  <span className="text-[9px] uppercase tracking-wide text-muted-foreground font-semibold">
                                    Sizes
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-sm font-medium text-foreground leading-snug break-words">
                                <BilingualItemName name={item.name} khmerName={item.khmerName} />
                              </p>
                              {!multiSize && item.sizes?.[0]?.label ? (
                                <p className="text-[10px] text-muted-foreground mt-0.5">{item.sizes[0].label}</p>
                              ) : null}
                              <p className="text-xs text-primary font-semibold mt-1.5">{menuItemPriceLabel(item)}</p>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                  {menuSections.otherItems.length > 0 ? (
                    <section className="mb-5">
                      <h4 className="sticky top-0 z-10 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2.5 mb-2 bg-background/95 backdrop-blur-sm text-lg font-bold text-primary border-b border-primary/30">
                        Other
                      </h4>
                      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                        {menuSections.otherItems.map((item) => {
                          const multiSize = (item.sizes?.filter((s) => s.label?.trim()).length ?? 0) > 1;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleMenuItemClick(item)}
                              className="text-left min-h-[4.75rem] p-3 rounded-xl border border-border bg-muted/20 hover:bg-muted/45 hover:border-primary/25 transition-all active:scale-[0.98]"
                            >
                              <p className="text-sm font-medium text-foreground leading-snug break-words">
                                <BilingualItemName name={item.name} khmerName={item.khmerName} />
                              </p>
                              <p className="text-xs text-primary font-semibold mt-1.5">{menuItemPriceLabel(item)}</p>
                              {item.isSet ? (
                                <p className="text-[10px] text-pink-400 font-semibold mt-0.5">SET</p>
                              ) : multiSize ? (
                                <p className="text-[10px] text-muted-foreground mt-0.5">Sizes</p>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ) : null}
                  <div aria-hidden style={{ height: scrollPad }} />
                  </>
                )}
              </div>
            </div>

            {/* Cart */}
            <div className={`${
              narrow
                ? cartOpen
                  ? 'absolute inset-0 z-20 flex bg-background'
                  : 'hidden'
                : 'flex'
            } w-full sm:w-[min(100%,22rem)] flex-col flex-shrink-0 border-t sm:border-t-0 sm:border-l border-border bg-muted/10`}>
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-border/80">
                <div className="flex items-center gap-2 min-w-0">
                  {narrow ? (
                    <button
                      type="button"
                      onClick={() => setCartOpen(false)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label="Back to menu"
                    >
                      <X size={18} />
                    </button>
                  ) : (
                    <ShoppingCart size={16} className="text-primary" />
                  )}
                  <span className="text-sm font-semibold text-foreground">Your selection</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {canComp ? (
                    <button
                      type="button"
                      onClick={() => setSendAsFree((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold border ${
                        sendAsFree
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      }`}
                      title="New taps add complimentary units. On a line with qty over 1, set Free qty."
                    >
                      <Gift size={12} />
                      FREE
                    </button>
                  ) : null}
                  {cart.length > 0 ? (
                    <button
                      type="button"
                      onClick={clearCart}
                      className="text-[11px] font-medium text-rose-400 hover:text-rose-300 flex items-center gap-1"
                    >
                      <Trash2 size={12} />
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>

              <div className={`${narrow ? 'flex-1 min-h-0' : 'h-[min(38rem,64vh)]'} overflow-y-auto scrollbar-thin px-3 py-2 overscroll-contain`}>
                {cart.length === 0 ? (
                  <div className="flex h-full min-h-[inherit] items-center justify-center text-center px-2">
                    <div>
                      <ShoppingCart size={28} className="mx-auto text-muted-foreground/40 mb-2" />
                      <p className="text-xs text-muted-foreground">Tap menu items to add them here.</p>
                      <p className="text-[10px] text-muted-foreground/80 mt-1">
                        Multi-size drinks will ask you to pick a size first.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                  {cart.map((entry) => {
                    const unit = linePrice(entry.menuItem, entry.sizeIndex);
                    const sizeLabel = lineSizeLabel(entry.menuItem, entry.sizeIndex);
                    const freeQty = lineFreeQty(entry);
                    const paidQty = entry.qty - freeQty;
                    const lineTotal = unit * paidQty;
                    return (
                      <div
                        key={entry.lineId}
                        className={cartLineCardClass}
                      >
                        <div className="flex items-start gap-2">
                          <div
                            className={`flex-1 min-w-0 ${entry.isSet ? 'cursor-pointer' : ''}`}
                            onClick={() => {
                              if (!entry.isSet) return;
                              setSetPicker({
                                item: entry.menuItem,
                                sizeIndex: entry.sizeIndex,
                                lineId: entry.lineId,
                                qty: entry.qty,
                                note: entry.note,
                                picks: entry.setItems ?? [],
                                setGroupNo: entry.setGroupNo,
                              });
                            }}
                          >
                            <p className="text-xs font-semibold text-foreground leading-snug break-words">
                              {entry.qty}× <BilingualItemName name={entry.menuItem.name} khmerName={entry.menuItem.khmerName} />
                              {courseLabel(entry.course) ? (
                                <span className={`ml-1.5 inline-flex align-middle text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border ${courseBadgeClass(entry.course === 'none' ? null : entry.course)}`}>
                                  {courseLabel(entry.course)}
                                </span>
                              ) : null}
                            </p>
                            {sizeLabel ? (
                              <p className="text-[10px] font-medium text-primary mt-0.5">{sizeLabel}</p>
                            ) : null}
                            {entry.isSet ? (
                              <ul className="mt-1 space-y-0.5">
                                {entry.setGroupNo != null ? (
                                  <li className="text-[10px] font-semibold text-foreground/80 pl-2">
                                    {(entry.menuItem.setGroups ?? []).find((g) => g.groupNo === entry.setGroupNo)?.label
                                      || `Group ${entry.setGroupNo}`}
                                  </li>
                                ) : null}
                                {setDisplayLines(entry.menuItem.setGroups, entry.setItems, entry.setGroupNo).map((line, i) => (
                                  <li key={`${entry.lineId}-p-${i}`} className="text-[10px] text-muted-foreground pl-2">
                                    - {line.name}{line.size ? ` · ${line.size}` : ''}{line.qty > 1 ? ` x${line.qty}` : ''}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                            <p className="text-[10px] text-muted-foreground mt-0.5">
                              ${unit.toFixed(2)} each
                            </p>
                            {entry.free ? (
                              <p className="text-[10px] font-semibold text-emerald-400 mt-0.5">
                                {entry.qty} sent · {freeQty} FREE
                              </p>
                            ) : null}
                            <input
                              type="text"
                              value={entry.note}
                              onChange={(e) => updateCartNote(entry.lineId, e.target.value)}
                              placeholder="Note for this item only"
                              className="mt-1.5 w-full rounded-lg border border-border bg-muted/30 px-2 py-1 text-[11px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:border-primary/40"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFromCart(entry.lineId)}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10"
                            title="Remove from selection"
                          >
                            <X size={14} />
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
                            <button
                              type="button"
                              onClick={() => updateCartQty(entry.lineId, -1)}
                              className="w-10 h-10 sm:w-7 sm:h-7 flex items-center justify-center rounded-md hover:bg-muted/60 text-foreground"
                              aria-label="Decrease quantity"
                            >
                              <Minus size={14} />
                            </button>
                            <span className="w-8 text-center text-sm font-semibold tabular-nums">{entry.qty}</span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(entry.lineId, 1)}
                              className="w-10 h-10 sm:w-7 sm:h-7 flex items-center justify-center rounded-md hover:bg-muted/60 text-foreground"
                              aria-label="Increase quantity"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                          {canComp ? (
                            <button
                              type="button"
                              onClick={() => toggleCartFree(entry.lineId)}
                              className={`rounded-lg px-2 py-1 text-[10px] font-semibold border ${
                                entry.free
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                                  : 'border-border text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              FREE
                            </button>
                          ) : null}
                          <span className="text-sm font-semibold tabular-nums text-foreground">
                            {paidQty <= 0 ? 'FREE' : `$${lineTotal.toFixed(2)}`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {MENU_COURSES.map((option) => {
                            const on = entry.course === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => toggleCartCourse(entry.lineId, option.id)}
                                className={`flex-1 rounded-lg px-1.5 py-1 text-[10px] font-semibold border ${
                                  on
                                    ? courseBadgeClass(option.id)
                                    : 'border-border text-muted-foreground hover:text-foreground'
                                }`}
                              >
                                {option.short}
                              </button>
                            );
                          })}
                        </div>
                        {canComp && entry.free && entry.qty > 1 ? (
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-[10px] font-medium text-muted-foreground">Free qty</span>
                            <div className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-0.5">
                              <button
                                type="button"
                                onClick={() => updateCartFreeQty(entry.lineId, -1)}
                                className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-emerald-500/20 text-emerald-400"
                                aria-label="Decrease free quantity"
                              >
                                <Minus size={14} />
                              </button>
                              <span className="w-8 text-center text-sm font-semibold tabular-nums text-emerald-400">
                                {freeQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateCartFreeQty(entry.lineId, 1)}
                                disabled={freeQty >= entry.qty}
                                className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-emerald-500/20 text-emerald-400 disabled:opacity-40"
                                aria-label="Increase free quantity"
                              >
                                <Plus size={14} />
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3 border-t border-border space-y-2 bg-background/50">
                <label className="block">
                  <span className="text-[10px] font-medium text-muted-foreground">Note for these items</span>
                  <textarea
                    value={sendNote}
                    onChange={(e) => setSendNote(e.target.value)}
                    rows={2}
                    placeholder="Printed under every new item, unless that item has its own note"
                    className="mt-1 w-full resize-none rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:border-primary/40"
                  />
                </label>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>
                    {cartSummary.pieces} item{cartSummary.pieces !== 1 ? 's' : ''}
                    {cartSummary.freePieces > 0 ? ` · ${cartSummary.freePieces} FREE` : ''}
                  </span>
                  <span className="font-semibold text-foreground text-sm tabular-nums">
                    ${cartSummary.total.toFixed(2)}
                  </span>
                </div>
                {canSendItems ? (
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={submitting || cart.length === 0}
                  className="w-full btn-primary rounded-xl py-3 font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {submitting ? 'Sending to kitchen…' : cartSummary.freePieces === cartSummary.pieces && cartSummary.pieces > 0 ? 'Send FREE to kitchen' : 'Send to kitchen'}
                  {!submitting && cart.length > 0 ? <ChevronRight size={16} /> : null}
                </button>
                ) : null}
                <p className="hidden sm:block text-[10px] text-center text-muted-foreground">
                  FREE keeps the catalog price. Set Free qty when only some units are complimentary.
                </p>
              </div>
            </div>
          </div>
        )}

        {narrow && !loadingMenu && !cartOpen ? (
          <div className="shrink-0 border-t border-border bg-card px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="inline-flex min-h-12 flex-1 items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 text-left"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <ShoppingCart size={16} className="text-primary shrink-0" />
                  <span className="truncate text-sm font-semibold text-foreground">
                    {cartSummary.pieces} item{cartSummary.pieces !== 1 ? 's' : ''}
                  </span>
                </span>
                <span className="text-sm font-bold tabular-nums text-primary">${cartSummary.total.toFixed(2)}</span>
              </button>
              {canSendItems ? (
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={submitting || cart.length === 0}
                  className="btn-primary inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Sending…' : 'Send'}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Size picker */}
      {sizePickerItem ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60">
          <div
            className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl border border-border bg-background shadow-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3"
            role="dialog"
            aria-labelledby="size-picker-title"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p id="size-picker-title" className="text-sm font-semibold text-foreground">
                  Choose size
                </p>
                <p className="text-xs text-muted-foreground mt-0.5 break-words">
                  <BilingualItemName name={sizePickerItem.name} khmerName={sizePickerItem.khmerName} />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSizePickerItem(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2">
              {(sizePickerItem.sizes ?? []).map((size, idx) => (
                <button
                  key={`${sizePickerItem.id}-${size.label}-${idx}`}
                  type="button"
                  onClick={() => {
                    addToCart(sizePickerItem, idx);
                    setSizePickerItem(null);
                    toast.success(`${sizePickerItem.name} · ${size.label}`);
                  }}
                  className="w-full min-h-12 flex items-center justify-between px-4 py-3 rounded-xl border border-border hover:border-primary/40 hover:bg-primary/5 transition-all text-left"
                >
                  <span className="text-sm font-medium text-foreground">{size.label}</span>
                  <span className="text-sm font-semibold text-primary tabular-nums">
                    ${size.price.toFixed(2)}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSizePickerItem(null)}
              className="w-full py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {setPicker ? (
        <SetPickerModal
          item={setPicker.item}
          sizeIndex={setPicker.sizeIndex}
          qty={setPicker.qty}
          note={setPicker.note}
          picks={setPicker.picks}
          setGroupNo={setPicker.setGroupNo}
          onClose={() => setSetPicker(null)}
          onConfirm={({ picks, sizeIndex, qty, note, setGroupNo }) => {
            addToCart(setPicker.item, sizeIndex, {
              setItems: picks,
              qty,
              note,
              lineId: setPicker.lineId,
              setGroupNo,
            });
            setSetPicker(null);
          }}
        />
      ) : null}
    </div>
  );
}
