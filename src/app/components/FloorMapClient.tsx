'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import TopNav from '@/components/TopNav';
import { useAuthRole } from '@/hooks/useAuthUser';
import { hasAccess } from '@/lib/accessRules';
import EditTablePanel from './EditTablePanel';
import FloorCanvas from './FloorCanvas';
import OrderPanel from './OrderPanel';

const LockModal = dynamic(() => import('@/components/LockModal'));
const ManagerPinModal = dynamic(() => import('@/components/ManagerPinModal'));
const PaymentModal = dynamic(() => import('@/components/PaymentModal'));
const SplitBillModal = dynamic(() => import('@/components/SplitBillModal'));
const TransferTableModal = dynamic(() => import('@/components/TransferTableModal'));
const NewTableDrawer = dynamic(() => import('./NewTableDrawer'));
const MenuOverlay = dynamic(() => import('./MenuOverlay'));
const GuestInfoModal = dynamic(() => import('./GuestInfoModal'));
import { TableData, OrderItem, TableShape, ZoneLayoutObject, ZoneMeta, calcOrderTotal } from './floorData';
import { tablesApi, ordersApi, zonesApi, bookingsApi, menuApi } from '@/lib/api/client';
import { applyVenueRates, loadVenueRates, DEFAULT_VENUE_RATES } from '@/lib/venueRates';
import { clearBillDiscount, hydrateBillDiscount } from '@/lib/billDiscountDraft';
import { getWsBaseUrl } from '@/lib/api/config';
import type { TableData as ApiTableData, ZoneData, Booking } from '@/lib/api/types';
import { applyBookingStatus, localDateString } from '@/lib/bookingTableStatus';
import { ensureStaffNameCache, getStaffIdForOrder } from '@/lib/staffDisplay';
import { findZone } from '@/lib/zoneResolve';
import { displayTableLabel } from '@/lib/tableLabels';
import { addItemFreePayload } from '@/lib/orderFree';
import { courseRequestValue } from '@/lib/menuCourse';
import { LayoutGrid, Plus, PenLine, Map as MapIcon, Users, Layers, RefreshCw, ChevronUp, X } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';

type ZoneFilter = string; // 'all' | zone id from GET /zones

const DEFAULT_ZONE_TABS: { id: ZoneFilter; label: string }[] = [
  { id: 'all', label: 'All Zones' },
];

const STATUS_LEGEND = [
  { color: 'bg-emerald-500', label: 'Free', glow: 'shadow-emerald-500/40' },
  { color: 'bg-rose-500', label: 'Occupied', glow: '' },
  { color: 'bg-amber-500', label: 'Reserved', glow: '' },
  { color: 'bg-cyan-500', label: 'Bill Ready', glow: '' },
];

function toZoneMeta(z: ZoneData): ZoneMeta {
  const color = z.color?.trim() || '#06b6d4';
  return {
    id: z.id,
    label: z.label,
    color,
    accentColor: /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}18` : 'rgba(15,23,42,0.6)',
    description: z.description ?? '',
    canvasWidth: z.canvasWidth || 1200,
    canvasHeight: z.canvasHeight || 700,
    layout: z.layout ?? [],
  };
}

function sameTableRecord(a: TableData, b: TableData): boolean {
  return a.id === b.id
    && a.label === b.label
    && a.zone === b.zone
    && a.status === b.status
    && a.guests === b.guests
    && (a.orderTypeId ?? '') === (b.orderTypeId ?? '')
    && (a.orderTypeName ?? '') === (b.orderTypeName ?? '')
    && a.capacity === b.capacity
    && a.staff === b.staff
    && a.seatedMinutes === b.seatedMinutes
    && a.minSpend === b.minSpend
    && a.orderTotal === b.orderTotal
    && a.shape === b.shape
    && (a.scale ?? 1) === (b.scale ?? 1)
    && a.x === b.x
    && a.y === b.y
    && (a.parentTableId ?? '') === (b.parentTableId ?? '')
    && (a.splitIndex ?? null) === (b.splitIndex ?? null)
    && (a.splitGroupId ?? '') === (b.splitGroupId ?? '')
    && (a.bookingId ?? '') === (b.bookingId ?? '')
    && (a.guestName ?? '') === (b.guestName ?? '')
    && (a.depositAmount ?? 0) === (b.depositAmount ?? 0)
    && (a.depositMethod ?? '') === (b.depositMethod ?? '');
}

/** Keep the previous object when a table did not change, so React can skip that node. */
function shareTableList(prev: TableData[], next: TableData[]): TableData[] {
  if (prev.length === next.length && prev.every((row, index) => sameTableRecord(row, next[index]))) {
    return prev;
  }
  const prevById = new Map(prev.map((row) => [row.id, row]));
  const merged = next.map((row) => {
    const old = prevById.get(row.id);
    return old && sameTableRecord(old, row) ? old : row;
  });
  if (merged.length === prev.length && merged.every((row, index) => row === prev[index])) return prev;
  return merged;
}

function withDisplayLabels(tables: TableData[]): TableData[] {
  const byId = new Map(tables.map((row) => [row.id, row]));
  return tables.map((row) => {
    const label = displayTableLabel(row, byId);
    return label === row.label ? row : { ...row, label };
  });
}

/** Convert API table to local TableData — resolve zone to canonical GET /zones id when possible */
function apiTableToLocal(t: ApiTableData, zones: ZoneData[] = []): TableData {
  const rawZone = String(t.zone ?? '').trim();
  const matched = findZone(zones, rawZone);
  return {
    id: t.id,
    label: displayTableLabel(t),
    zone: matched?.id ?? rawZone,
    status: t.status as TableData['status'],
    guests: t.guestCount ?? t.guests ?? 0,
    orderTypeId: t.orderTypeId,
    orderTypeName: t.orderTypeName,
    capacity: t.capacity,
    staff: t.staff,
    seatedMinutes: t.seatedMinutes,
    minSpend: t.minSpend,
    orderTotal: t.orderTotal,
    shape: t.shape as TableData['shape'],
    scale: t.scale,
    x: t.x,
    y: t.y,
    parentTableId: t.parentTableId,
    splitIndex: t.splitIndex,
    splitGroupId: t.splitGroupId,
    bookingId: t.bookingId,
    guestName: t.guestName,
    depositAmount: Number(t.depositAmount) || 0,
    depositMethod: t.depositMethod ?? undefined,
  };
}

export default function FloorMapClient() {
  const role = useAuthRole();
  const [lockOpen, setLockOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [zoneFilter, setZoneFilter] = useState<ZoneFilter>('all');
  const [visibleZoneId, setVisibleZoneId] = useState<string | null>(null);
  const [zoneTabs, setZoneTabs] = useState(DEFAULT_ZONE_TABS);
  const [zoneCatalog, setZoneCatalog] = useState<ZoneData[]>([]);
  const [selectedTable, setSelectedTable] = useState<TableData | null>(null);
  const [orderSheetOpen, setOrderSheetOpen] = useState(false);
  const [tables, setTables] = useState<TableData[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tableOrders, setTableOrders] = useState<Record<string, OrderItem[]>>({});
  const [tableOrderTotals, setTableOrderTotals] = useState<Record<string, number>>({});
  const [venueRates, setVenueRates] = useState(DEFAULT_VENUE_RATES);
  /** API order id per table (from GET/POST orders — not client UUID) */
  const [tableOrderIds, setTableOrderIds] = useState<Record<string, string>>({});
  const [editMode, setEditMode] = useState(false);
  const [editTableSaving, setEditTableSaving] = useState(false);
  const [newTableOpen, setNewTableOpen] = useState(false);
  const [managerPinOpen, setManagerPinOpen] = useState(false);
  const [managerPinAction, setManagerPinAction] = useState('');
  const [managerPinCallback, setManagerPinCallback] = useState<(() => void) | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [billCheckOpen, setBillCheckOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [menuTable, setMenuTable] = useState<TableData | null>(null);
  const [savedPositions, setSavedPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [menuShowAll, setMenuShowAll] = useState(false);
  const [guestInfoTable, setGuestInfoTable] = useState<TableData | null>(null);
  const [guestInfoName, setGuestInfoName] = useState('');
  const [guestInfoNote, setGuestInfoNote] = useState('');
  const [addGuestsOpen, setAddGuestsOpen] = useState(false);
  const openedFromBookingRef = React.useRef(false);
  const [pendingGuestCount, setPendingGuestCount] = useState<number | null>(null);
  const [tableNote, setTableNote] = useState<string>('');
  const [tableOrderNotes, setTableOrderNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const wsRef = React.useRef<WebSocket | null>(null);
  const wsReconnectRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsAllowReconnectRef = React.useRef(true);
  const zoneCatalogRef = React.useRef<ZoneData[]>(zoneCatalog);
  zoneCatalogRef.current = zoneCatalog;

  const bookingsSigRef = React.useRef('');
  const tablesReqRef = React.useRef(0);
  const pollBusyRef = React.useRef(false);
  const reopenLandTriesRef = React.useRef(0);
  const reservedViewRef = React.useRef(new Map<string, TableData>());
  const wsPatchesRef = React.useRef(new Map<string, { status: TableData['status']; guests?: number; orderTotal?: number }>());
  const wsFrameRef = React.useRef(0);

  useEffect(() => {
    void loadVenueRates().then(setVenueRates);
  }, []);

  const fetchBookings = useCallback(async () => {
    try {
      const data = await bookingsApi.list({ date: localDateString() });
      const sig = data.map((b) => `${b.id}:${b.status}:${b.tableId}:${b.time}:${b.depositAmount ?? 0}:${b.guestName}`).join('|');
      if (sig === bookingsSigRef.current) return;
      bookingsSigRef.current = sig;
      setBookings(data);
    } catch {
      /* keep the last list so a blip does not clear reserved tables */
    }
  }, []);

  const displayTables = useMemo(
    () => applyBookingStatus(tables, bookings, localDateString(), reservedViewRef.current),
    [tables, bookings],
  );

  useEffect(() => {
    setSelectedTable((prev) => {
      if (!prev) return prev;
      const fresh = displayTables.find((t) => t.id === prev.id);
      if (!fresh) return prev;
      if (
        (fresh.guestName ?? '') === (prev.guestName ?? '')
        && (fresh.depositAmount ?? 0) === (prev.depositAmount ?? 0)
        && (fresh.depositMethod ?? '') === (prev.depositMethod ?? '')
        && (fresh.bookingId ?? '') === (prev.bookingId ?? '')
      ) {
        return prev;
      }
      return {
        ...prev,
        guestName: fresh.guestName,
        depositAmount: fresh.depositAmount,
        depositMethod: fresh.depositMethod,
        bookingId: fresh.bookingId,
      };
    });
  }, [displayTables]);

  const activeZoneMetas = useMemo(
    () => zoneCatalog.filter((z) => z.isActive).map(toZoneMeta),
    [zoneCatalog],
  );

  // ── Fetch tables from API ──────────────────────────────────────────────────
  /** `silent` skips the loading spinner (used by the background poll). */
  const fetchTables = useCallback(async (opts?: { silent?: boolean }): Promise<TableData[] | null> => {
    const silent = opts?.silent === true;
    const reqId = ++tablesReqRef.current;
    if (!silent) setLoading(true);
    try {
      const apiTables = await tablesApi.list();
      if (reqId !== tablesReqRef.current) return null;
      const local = withDisplayLabels(apiTables.map((t) => apiTableToLocal(t, zoneCatalogRef.current)));
      const apply = (prev: TableData[]) => shareTableList(prev, local);
      if (silent) React.startTransition(() => setTables(apply));
      else setTables(apply);
      return local;
    } catch {
      if (!silent && reqId === tablesReqRef.current) setTables([]);
      return null;
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const fetchZones = useCallback(async () => {
    try {
      const zones = await zonesApi.list();
      setZoneCatalog(zones);
      const tabs = [
        { id: 'all', label: 'All Zones' },
        ...zones.filter((z) => z.isActive).map((z) => ({
          id: z.id,
          label: z.label,
        })),
      ];
      setZoneTabs(tabs);
    } catch {
      setZoneCatalog([]);
      setZoneTabs(DEFAULT_ZONE_TABS);
    }
  }, []);

  // Seat from Table Bookings lands here and opens the same guest → menu flow as a floor tap.
  useEffect(() => {
    if (openedFromBookingRef.current || tables.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const openId = params.get('openTable');
    if (!openId) return;
    const table = tables.find((t) => t.id === openId);
    if (!table) return;
    openedFromBookingRef.current = true;
    const guests = Number(params.get('guests'));
    const note = params.get('note') ?? '';
    const deposit = Number(params.get('deposit'));
    const seated: TableData = {
      ...table,
      guests: Number.isFinite(guests) && guests > 0 ? guests : table.guests,
      status: 'occupied',
      guestName: params.get('guest') ?? table.guestName,
      depositAmount: Number.isFinite(deposit) && deposit > 0 ? deposit : table.depositAmount,
    };
    setZoneFilter(seated.zone || 'all');
    setSelectedTable(seated);
    setTables((prev) => prev.map((t) => (t.id === seated.id ? { ...t, ...seated } : t)));
    setTableNote(note);
    setGuestInfoNote(note);
    setGuestInfoName(params.get('guest') ?? '');
    setMenuShowAll(false);
    setGuestInfoTable(seated);
    window.history.replaceState(null, '', window.location.pathname);
  }, [tables]);

  // Re-bind table.zone to canonical zone ids once the zone catalog is available
  useEffect(() => {
    if (zoneCatalog.length === 0) return;
    setTables((prev) => {
      let changed = false;
      const next = prev.map((t) => {
        const matched = findZone(zoneCatalog, t.zone);
        if (!matched || matched.id === t.zone) return t;
        changed = true;
        return { ...t, zone: matched.id };
      });
      return changed ? next : prev;
    });
  }, [zoneCatalog]);

  const syncTableGuestCount = useCallback((tableId: string, guestCount: number) => {
    if (!Number.isFinite(guestCount) || guestCount < 0) return;
    setTables(prev => {
      let changed = false;
      const next = prev.map(t => {
        if (t.id !== tableId || t.guests === guestCount) return t;
        changed = true;
        return { ...t, guests: guestCount };
      });
      return changed ? next : prev;
    });
    setSelectedTable(prev =>
      prev?.id === tableId ? { ...prev, guests: guestCount } : prev,
    );
  }, []);

  const fetchOrderForTable = useCallback(async (tableId: string) => {
    try {
      const order = await ordersApi.get(tableId);
      setTableOrders(prev => ({ ...prev, [tableId]: order.items }));
      setTableOrderTotals(prev => ({ ...prev, [tableId]: order.total }));
      if (order.orderId) {
        setTableOrderIds(prev => ({ ...prev, [tableId]: order.orderId! }));
      }
      const guestCount = order.guestCount;
      if (guestCount != null && guestCount >= 0) {
        syncTableGuestCount(tableId, guestCount);
      }
      const bookingPatch = {
        ...(order.orderTypeId || order.orderTypeName
          ? { orderTypeId: order.orderTypeId, orderTypeName: order.orderTypeName }
          : {}),
        ...(order.bookingId ? { bookingId: order.bookingId } : {}),
        ...(order.guestName ? { guestName: order.guestName } : {}),
        ...(order.depositAmount != null ? { depositAmount: Number(order.depositAmount) || 0 } : {}),
        ...(order.depositMethod ? { depositMethod: order.depositMethod } : {}),
      };
      if (Object.keys(bookingPatch).length > 0) {
        setTables((prev) => prev.map((t) => (
          t.id === tableId ? { ...t, ...bookingPatch } : t
        )));
        setSelectedTable((prev) => (
          prev?.id === tableId ? { ...prev, ...bookingPatch } : prev
        ));
        setMenuTable((prev) => (
          prev?.id === tableId ? { ...prev, ...bookingPatch } : prev
        ));
      }
      setTableOrderNotes(prev => ({ ...prev, [tableId]: order.note?.trim() ?? '' }));
      hydrateBillDiscount(tableId, order.pendingBill);
    } catch {
      setTableOrders(prev => ({ ...prev, [tableId]: [] }));
      setTableOrderTotals(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
      setTableOrderIds(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
      setTableOrderNotes(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
    }
  }, [syncTableGuestCount]);

  // ── WebSocket: subscribe to /topic/tables/status ───────────────────────────
  const connectTableStatusWS = useCallback(() => {
    try {
      if (wsRef.current) {
        try { wsRef.current.close(); } catch { /* ignore */ }
        wsRef.current = null;
      }
      const wsBase = getWsBaseUrl();
      const ws = new WebSocket(`${wsBase}/ws/tables/status`);
      wsRef.current = ws;

      ws.onopen = () => {
        // STOMP CONNECT frame
        ws.send('CONNECT\naccept-version:1.2\nheart-beat:0,0\n\n\0');
        // Subscribe to topic
        ws.send('SUBSCRIBE\nid:sub-tables-status\ndestination:/topic/tables/status\n\n\0');
      };

      ws.onmessage = (event: MessageEvent) => {
        try {
          const raw = event.data as string;
          // Parse STOMP MESSAGE frame body
          const bodyStart = raw.indexOf('\n\n');
          if (bodyStart === -1) return;
          const body = raw.slice(bodyStart + 2).replace(/\0$/, '');
          const payload = JSON.parse(body) as {
            id: string;
            status: ApiTableData['status'];
            guests?: number;
            guestCount?: number;
            orderTotal?: number;
          };
          const party = payload.guestCount ?? payload.guests;
          wsPatchesRef.current.set(payload.id, {
            status: payload.status as TableData['status'],
            guests: party,
            orderTotal: payload.orderTotal,
          });
          if (wsFrameRef.current) return;
          wsFrameRef.current = requestAnimationFrame(() => {
            wsFrameRef.current = 0;
            const batch = wsPatchesRef.current;
            if (batch.size === 0) return;
            wsPatchesRef.current = new Map();
            setTables((prev) => {
              let changed = false;
              const next = prev.map((t) => {
                const patch = batch.get(t.id);
                if (!patch) return t;
                const guests = patch.guests ?? t.guests;
                const orderTotal = patch.orderTotal ?? t.orderTotal;
                const cleared = patch.status === 'available';
                const orderTypeId = cleared ? undefined : t.orderTypeId;
                const orderTypeName = cleared ? undefined : t.orderTypeName;
                if (
                  t.status === patch.status
                  && t.guests === guests
                  && t.orderTotal === orderTotal
                  && t.orderTypeId === orderTypeId
                ) return t;
                changed = true;
                return { ...t, status: patch.status, guests, orderTotal, orderTypeId, orderTypeName };
              });
              return changed ? next : prev;
            });
            setSelectedTable((prev) => {
              if (!prev) return prev;
              const patch = batch.get(prev.id);
              if (!patch) return prev;
              const guests = patch.guests ?? prev.guests;
              if (prev.status === patch.status && prev.guests === guests) return prev;
              return { ...prev, status: patch.status, guests };
            });
          });
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        ws.close();
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (!wsAllowReconnectRef.current) return;
        // Auto-reconnect after 5 s
        wsReconnectRef.current = setTimeout(() => {
          connectTableStatusWS();
        }, 5000);
      };
    } catch {
      // WebSocket not available (SSR guard)
    }
  }, []);

  useEffect(() => {
    void ensureStaffNameCache();
  }, []);

  useEffect(() => {
    wsAllowReconnectRef.current = true;
    void fetchTables();
    void fetchBookings();
    void fetchZones();
    connectTableStatusWS();

    // WebSocket pushes table status. This poll is only a backup, and it
    // skips the redraw when nothing changed. Hidden tabs do not poll.
    const poll = () => {
      if (document.hidden || pollBusyRef.current) return;
      pollBusyRef.current = true;
      void Promise.all([fetchTables({ silent: true }), fetchBookings(), fetchZones()]).finally(() => {
        pollBusyRef.current = false;
      });
    };
    const pollId = setInterval(poll, 15000);
    document.addEventListener('visibilitychange', poll);
    const prefetchMenu = () => {
      void menuApi.categories().catch(() => {});
      void menuApi.items().catch(() => {});
    };
    let cancelPrefetch = () => {};
    if (typeof requestIdleCallback === 'function') {
      const idleId = requestIdleCallback(prefetchMenu);
      cancelPrefetch = () => cancelIdleCallback(idleId);
    } else {
      const timeoutId = window.setTimeout(prefetchMenu, 400);
      cancelPrefetch = () => clearTimeout(timeoutId);
    }

    return () => {
      clearInterval(pollId);
      document.removeEventListener('visibilitychange', poll);
      cancelPrefetch();
      if (wsFrameRef.current) cancelAnimationFrame(wsFrameRef.current);
      wsAllowReconnectRef.current = false;
      if (wsReconnectRef.current) {
        clearTimeout(wsReconnectRef.current);
        wsReconnectRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [fetchTables, fetchBookings, fetchZones, connectTableStatusWS]);

  useEffect(() => {
    if (selectedTable) {
      fetchOrderForTable(selectedTable.id);
    }
  }, [selectedTable?.id, fetchOrderForTable]);

  useEffect(() => {
    const tableId = new URLSearchParams(window.location.search).get('table')?.trim();
    if (!tableId) return;
    const table = tables.find((row) => row.id === tableId);
    const ready = table && (table.status === 'occupied' || table.status === 'bill');
    if (!ready) {
      if (reopenLandTriesRef.current < 8) {
        reopenLandTriesRef.current += 1;
        void fetchTables({ silent: true });
      }
      return;
    }
    reopenLandTriesRef.current = 0;
    setSelectedTable(table);
    if (table.zone) setZoneFilter(table.zone);
    if (window.innerWidth < 1024) setOrderSheetOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.delete('table');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, [tables, fetchTables]);

  // ── Update table status via API ────────────────────────────────────────────
  const updateTableStatus = useCallback(
    async (tableId: string, status: ApiTableData['status'], guestCount?: number, orderTypeId?: string) => {
      try {
        const staffId = getStaffIdForOrder();
        await tablesApi.updateStatus(tableId, {
          status,
          ...(guestCount != null ? { guestCount } : {}),
          ...(staffId ? { staff: staffId } : {}),
          ...(orderTypeId ? { orderTypeId } : {}),
        });
      } catch {
        // optimistic update already applied
      }
    },
    [],
  );

  const currentItems = selectedTable ? (tableOrders[selectedTable.id] || []) : [];
  const currentBill = applyVenueRates(
    calcOrderTotal(currentItems),
    venueRates,
  );
  const currentTotal = currentBill.total;

  const handleVoidItem = async (itemId: string, reason: string) => {
    if (!hasAccess(role, 'pos.void')) {
      throw new Error('Void is not allowed');
    }
    if (!selectedTable) return;
    const tableId = selectedTable.id;
    const staff = getStaffIdForOrder();
    const trimmed = reason.trim();
    if (!trimmed) {
      throw new Error('Enter a reason to remove this item');
    }
    if (!staff) {
      throw new Error('Sign in again to remove an item');
    }
    if (!itemId || itemId.startsWith('item-')) {
      throw new Error('This item is not saved on the order yet');
    }
    try {
      await ordersApi.voidItem(tableId, itemId, { reason: trimmed, staff });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (!/already voided/i.test(message)) throw err;
    }
    await fetchOrderForTable(tableId);
  };

  const handleIncreaseItem = async (item: OrderItem, addQty: number) => {
    if (!hasAccess(role, 'pos.send_items')) {
      throw new Error('Send items is not allowed');
    }
    if (!selectedTable) return;
    const tableId = selectedTable.id;
    const qty = Math.floor(addQty);
    if (!Number.isFinite(qty) || qty < 1) {
      throw new Error('Enter a quantity of at least 1');
    }
    const menuItemId = item.menuItemId;
    if (!menuItemId) {
      throw new Error('This item cannot be sent to the kitchen again');
    }
    const staffId = getStaffIdForOrder();
    if (!staffId) {
      throw new Error('Sign in again to send the order');
    }
    const guestCount = resolveGuestCountForTable(tableId);
    const orderTypeId = (
      tables.find((tbl) => tbl.id === tableId)?.orderTypeId
      ?? (selectedTable.id === tableId ? selectedTable.orderTypeId : undefined)
    );
    const result = await ordersApi.addItems(tableId, {
      staff: staffId,
      guestCount,
      ...(orderTypeId ? { orderTypeId } : {}),
      items: [{
        menuItemId,
        name: item.name,
        khmerName: item.khmerName,
        qty,
        unitPrice: item.unitPrice,
        ...(item.categoryId ? { categoryId: item.categoryId } : {}),
        ...(item.size ? { size: item.size } : {}),
        ...(item.notes?.trim() ? { note: item.notes.trim() } : {}),
        ...addItemFreePayload(qty, {
          free: item.free || Number(item.discountPercent) >= 100,
        }),
        ...(item.isSet || item.setItems?.length
          ? {
              setItems: (item.setItems ?? []).map((pick) => ({
                groupNo: pick.groupNo ?? 1,
                menuItemId: pick.menuItemId,
                qty: pick.qty,
                ...(pick.size ? { size: pick.size } : {}),
              })),
              ...(item.setGroupNo != null ? { setGroupNo: item.setGroupNo } : {}),
            }
          : {}),
        ...(courseRequestValue(item.course) ? { course: courseRequestValue(item.course) } : {}),
      }],
    });
    if (result.orderId) {
      setTableOrderIds((prev) => ({ ...prev, [tableId]: String(result.orderId) }));
    }
    const jobs = result.kitchenPrintJobs ?? result.categoryPrintJobs;
    const printJobs = jobs?.length ?? 0;
    if (printJobs > 0) {
      toast.success(`Sent ${qty} to the kitchen`);
    } else {
      toast.success(`Added ${qty} · kitchen ticket was not queued`);
    }
    await fetchOrderForTable(tableId);
  };

  const handleDecreaseItem = async (itemId: string, qty: number, reason: string) => {
    if (!hasAccess(role, 'pos.void')) {
      throw new Error('Void is not allowed');
    }
    if (!selectedTable) return;
    const tableId = selectedTable.id;
    const staff = getStaffIdForOrder();
    const trimmed = reason.trim();
    const cancelQty = Math.floor(qty);
    if (!trimmed) {
      throw new Error('Enter a reason to decrease this item');
    }
    if (!Number.isFinite(cancelQty) || cancelQty < 1) {
      throw new Error('Enter a quantity of at least 1');
    }
    if (!staff) {
      throw new Error('Sign in again to decrease an item');
    }
    if (!itemId || itemId.startsWith('item-')) {
      throw new Error('This item is not saved on the order yet');
    }
    await ordersApi.voidItem(tableId, itemId, { reason: trimmed, staff, qty: cancelQty });
    await fetchOrderForTable(tableId);
  };

  const handleUpdateItemNote = async (itemId: string, qty: number, notes: string) => {
    if (!hasAccess(role, 'pos.update_item')) {
      throw new Error('Update item is not allowed');
    }
    if (!selectedTable) return;
    const tableId = selectedTable.id;
    if (!itemId || itemId.startsWith('item-')) {
      throw new Error('This item is not saved on the order yet');
    }
    await ordersApi.updateItem(tableId, itemId, { qty, notes });
    await fetchOrderForTable(tableId);
  };

  const handleClearTable = async () => {
    if (!hasAccess(role, 'pos.clear_order')) {
      toast.error('Clear table is not allowed');
      return;
    }
    if (!selectedTable) return;
    const tableId = selectedTable.id;
    const hasOrder = (tableOrders[tableId] ?? []).some((item) => item.status !== 'Voided');
    if (hasOrder) {
      toast.error('This table has an order, so it cannot be cleared');
      return;
    }
    try {
      await ordersApi.clear(tableId);
      await updateTableStatus(tableId, 'available', 0);
      setTableOrderIds(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
    } catch {
      toast.error('Failed to clear table order');
      return;
    }
    clearBillDiscount(tableId);
    setTableOrders(prev => ({ ...prev, [tableId]: [] }));
    setTables(prev => prev.map(t =>
      t.id === tableId
        ? { ...t, status: 'available', guests: 0, seatedMinutes: 0, orderTotal: 0 }
        : t,
    ));
    setSelectedTable(null);
    toast.success('Table cleared');
  };

  const handleRequestManagerPin = (action: string, callback: () => void) => {
    setManagerPinAction(action);
    setManagerPinCallback(() => callback);
    setManagerPinOpen(true);
  };

  const handleManagerApprove = () => {
    setManagerPinOpen(false);
    if (managerPinCallback) managerPinCallback();
  };

  const handleLock = () => {
    setLockOpen(true);
    setLocked(true);
  };

  const handleUnlock = () => {
    setLocked(false);
    setLockOpen(false);
  };

  const resolveGuestCountForTable = (tableId: string): number => {
    if (pendingGuestCount != null) return pendingGuestCount;
    const t = tables.find(tbl => tbl.id === tableId) ?? (selectedTable?.id === tableId ? selectedTable : null);
    if (t?.guests != null && Number.isFinite(t.guests)) return Math.max(0, t.guests);
    return 1;
  };

  const handleAddItemsToTable = async (tableId: string, newItems: OrderItem[], orderNote?: string) => {
    if (!hasAccess(role, 'pos.send_items')) {
      throw new Error('Send items is not allowed');
    }
    const staffId = getStaffIdForOrder();
    if (!staffId) {
      throw new Error('Sign in again to send the order');
    }
    const guestCount = resolveGuestCountForTable(tableId);
    const orderTypeId = (
      tables.find((tbl) => tbl.id === tableId)?.orderTypeId
      ?? (selectedTable?.id === tableId ? selectedTable.orderTypeId : undefined)
      ?? (menuTable?.id === tableId ? menuTable.orderTypeId : undefined)
    );
    const sharedNote = orderNote?.trim() ?? '';
    try {
      const result = await ordersApi.addItems(tableId, {
        staff: staffId,
        guestCount,
        ...(orderTypeId ? { orderTypeId } : {}),
        ...(sharedNote ? { note: sharedNote } : {}),
        items: newItems.map(i => {
          const lineNote = i.notes?.trim() ?? '';
          return {
            menuItemId: i.menuItemId ?? i.id,
            name: i.name,
            khmerName: i.khmerName,
            qty: i.qty,
            unitPrice: i.unitPrice,
            categoryId: i.categoryId,
            size: i.size,
            ...(lineNote ? { note: lineNote } : {}),
            ...addItemFreePayload(i.qty, { free: i.free, freeQty: i.freeQty }),
            ...(i.isSet
              ? {
                  setItems: (i.setItems ?? []).map((pick) => ({
                    groupNo: pick.groupNo ?? 1,
                    menuItemId: pick.menuItemId,
                    qty: pick.qty,
                    ...(pick.size ? { size: pick.size } : {}),
                  })),
                  ...(i.setGroupNo != null ? { setGroupNo: i.setGroupNo } : {}),
                }
              : {}),
            ...(courseRequestValue(i.course) ? { course: courseRequestValue(i.course) } : {}),
          };
        }),
      });
      if (result.orderId) {
        setTableOrderIds(prev => ({ ...prev, [tableId]: String(result.orderId) }));
      }
      if (result.addedItems?.length) {
        const saved = result.addedItems.map((row) => ({
          ...row,
          id: String(row.id),
          qty: Number(row.qty ?? 1),
          unitPrice: Number(row.unitPrice ?? 0),
          status: row.status ?? 'Queued',
        }));
        setTableOrders(prev => ({
          ...prev,
          [tableId]: [...(prev[tableId] ?? []).filter(i => i.id && !i.id.startsWith('item-')), ...saved],
        }));
      }
      if (result.guestCount != null && result.guestCount >= 0) {
        syncTableGuestCount(tableId, result.guestCount);
      }
      const jobs = result.kitchenPrintJobs ?? result.categoryPrintJobs;
      const printJobs = jobs?.length ?? 0;
      if (printJobs > 0) {
        toast.success(`Order sent · ${printJobs} kitchen ticket${printJobs !== 1 ? 's' : ''} queued`);
      } else {
        toast.success('Order sent to kitchen');
      }
      await fetchOrderForTable(tableId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the order');
      throw err;
    }
    setTables(prev => prev.map(t => {
      if (t.id === tableId && t.status === 'available') {
        void updateTableStatus(tableId, 'occupied', guestCount);
        return { ...t, status: 'occupied', guests: guestCount };
      }
      return t;
    }));
    const t = tables.find(tbl => tbl.id === tableId);
    if (t) setSelectedTable({ ...t, status: 'occupied', guests: pendingGuestCount ?? t.guests ?? 0 });
    setMenuTable(null);
    setMenuShowAll(false);
    setPendingGuestCount(null);
  };

  const handleOpenMenu = (table: TableData) => {
    if (!hasAccess(role, 'pos.send_items')) {
      toast.error('Send items is not allowed');
      return;
    }
    setMenuShowAll(false);
    setGuestInfoName('');
    setGuestInfoNote('');
    // For free tables, show guest info step first
    if (table.status === 'available') {
      setGuestInfoTable(table);
    } else {
      setTableNote('');
      setMenuTable(table);
    }
  };

  const handleGuestInfoConfirm = (guestCount: number, note: string, orderTypeId: string, orderTypeName: string) => {
    if (!guestInfoTable) return;
    setPendingGuestCount(guestCount);
    setTableNote(note);
    const seated = { ...guestInfoTable, guests: guestCount, orderTypeId, orderTypeName };
    setTables(prev => prev.map(t => t.id === guestInfoTable.id ? seated : t));
    setMenuTable(seated);
    setGuestInfoTable(null);
    void updateTableStatus(guestInfoTable.id, 'occupied', guestCount, orderTypeId);
  };

  // Open menu for an already-occupied table to add more items
  const handleAddMoreItems = () => {
    if (!selectedTable) return;
    if (!hasAccess(role, 'pos.send_items')) {
      toast.error('Send items is not allowed');
      return;
    }
    setMenuShowAll(true);
    setMenuTable(selectedTable);
  };

  const handleOpenAddGuests = () => {
    if (!selectedTable) return;
    if (selectedTable.status !== 'occupied' && selectedTable.status !== 'bill') return;
    setAddGuestsOpen(true);
  };

  const handleAddGuestsConfirm = (guestCount: number) => {
    if (!selectedTable) return;
    const next = Math.max(0, guestCount);
    const tableId = selectedTable.id;
    setPendingGuestCount(next);
    syncTableGuestCount(tableId, next);
    void updateTableStatus(tableId, selectedTable.status, next, selectedTable.orderTypeId);
    setAddGuestsOpen(false);
    toast.success(next === 1 ? '1 guest on this table' : `${next} guests on this table`);
  };

  const handleUpdatePositions = useCallback(async (positions: Record<string, { x: number; y: number }>) => {
    const updates = Object.entries(positions).map(([id, { x, y }]) => {
      const table = tables.find((t) => t.id === id);
      return { id, x, y, shape: table?.shape };
    });

    try {
      await tablesApi.updateLayout(updates);
    } catch {
      toast.error('Failed to save floor layout');
      throw new Error('Failed to save floor layout');
    }

    setTables((prev) =>
      prev.map((t) => {
        const pos = positions[t.id];
        return pos ? { ...t, x: pos.x, y: pos.y } : t;
      }),
    );
    setSavedPositions(positions);
  }, [tables]);

  const handleSaveZoneLayout = useCallback(async (zoneId: string, objects: ZoneLayoutObject[]) => {
    try {
      const updated = await zonesApi.updateLayout(zoneId, objects);
      setZoneCatalog((prev) => prev.map((z) => (
        z.id === zoneId ? { ...z, layout: updated.layout ?? objects as typeof z.layout } : z
      )));
    } catch {
      toast.error('Failed to save zone drawing');
      throw new Error('Failed to save zone drawing');
    }
  }, []);

  const handleRenameTable = useCallback(async (tableId: string, label: string) => {
    setEditTableSaving(true);
    try {
      await tablesApi.update(tableId, { label });
      setTables(prev => prev.map(t => (t.id === tableId ? { ...t, label } : t)));
      setSelectedTable(prev => (prev?.id === tableId ? { ...prev, label } : prev));
      toast.success('Table name updated');
    } catch {
      toast.error('Failed to update table name');
    } finally {
      setEditTableSaving(false);
    }
  }, []);

  const handleDeleteTable = useCallback(async (tableId: string) => {
    setEditTableSaving(true);
    try {
      await tablesApi.delete(tableId);
      setTables(prev => prev.filter(t => t.id !== tableId));
      setSavedPositions(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
      setTableOrders(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
      setTableOrderTotals(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
      setTableOrderIds(prev => {
        const next = { ...prev };
        delete next[tableId];
        return next;
      });
      setSelectedTable(prev => (prev?.id === tableId ? null : prev));
      toast.success('Table deleted');
    } catch {
      toast.error('Could not delete table — it may still be in use');
    } finally {
      setEditTableSaving(false);
    }
  }, []);

  const handleChangeShape = useCallback(async (tableId: string, shape: TableShape) => {
    const previous = tables.find((t) => t.id === tableId);
    setTables((prev) => prev.map((t) => (t.id === tableId ? { ...t, shape } : t)));

    try {
      await tablesApi.update(tableId, { shape });
      setSelectedTable((prev) => (prev?.id === tableId ? { ...prev, shape } : prev));
      toast.success('Table shape saved');
    } catch {
      if (previous) {
        setTables((prev) => prev.map((t) => (t.id === tableId ? { ...t, shape: previous.shape } : t)));
        setSelectedTable((prev) =>
          prev?.id === tableId ? { ...prev, shape: previous.shape } : prev,
        );
      }
      toast.error('Failed to save table shape');
      throw new Error('Failed to save table shape');
    }
  }, [tables]);

  const handleChangeScale = useCallback(async (tableId: string, scale: number) => {
    const previous = tables.find((t) => t.id === tableId);
    setTables((prev) => prev.map((t) => (t.id === tableId ? { ...t, scale } : t)));
    setSelectedTable((prev) => (prev?.id === tableId ? { ...prev, scale } : prev));
    try {
      await tablesApi.update(tableId, { scale });
    } catch {
      if (previous) {
        setTables((prev) => prev.map((t) => (t.id === tableId ? { ...t, scale: previous.scale } : t)));
        setSelectedTable((prev) => (prev?.id === tableId ? { ...prev, scale: previous.scale } : prev));
      }
      toast.error('Could not save the table size');
      throw new Error('Could not save the table size');
    }
  }, [tables]);

  const handleSelectTable = (table: TableData | null) => {
    setSelectedTable(table);
    if (!table || window.innerWidth >= 1024) return;
    if (editMode || table.status === 'occupied' || table.status === 'bill') {
      setOrderSheetOpen(true);
    }
  };

  useEffect(() => {
    if (!selectedTable) setOrderSheetOpen(false);
  }, [selectedTable]);

  useEffect(() => {
    if (!selectedTable || (selectedTable.status !== 'occupied' && selectedTable.status !== 'bill')) {
      setAddGuestsOpen(false);
    }
  }, [selectedTable]);

  useEffect(() => {
    if (!orderSheetOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [orderSheetOpen]);

  useEffect(() => {
    const closeSheetOnLaptop = () => {
      if (window.innerWidth >= 1024) setOrderSheetOpen(false);
    };
    window.addEventListener('resize', closeSheetOnLaptop);
    return () => window.removeEventListener('resize', closeSheetOnLaptop);
  }, []);

  const forgetTables = (ids: string[]) => {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    const drop = <T,>(prev: Record<string, T>): Record<string, T> => {
      let changed = false;
      const next = { ...prev };
      for (const id of gone) {
        if (id in next) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    };
    setTableOrders(drop);
    setTableOrderTotals(drop);
    setTableOrderIds(drop);
    setTableOrderNotes(drop);
  };

  const keepLiveTables = (live: Set<string>) => {
    const dropMissing = <T,>(prev: Record<string, T>): Record<string, T> => {
      let changed = false;
      const next: Record<string, T> = {};
      for (const [id, value] of Object.entries(prev)) {
        if (live.has(id)) next[id] = value;
        else changed = true;
      }
      return changed ? next : prev;
    };
    setTableOrders(dropMissing);
    setTableOrderTotals(dropMissing);
    setTableOrderIds(dropMissing);
    setTableOrderNotes(dropMissing);
  };

  const handleSplitComplete = async (created?: ApiTableData[]) => {
    const sourceId = selectedTable?.id;
    const mapped = withDisplayLabels((created ?? []).map((t) => apiTableToLocal(t, zoneCatalogRef.current)));
    const returnedIds = new Set(mapped.map((t) => t.id));
    const parentId = mapped.find((t) => t.parentTableId)?.parentTableId ?? null;
    const hide = new Set<string>();
    if (parentId && !returnedIds.has(parentId)) hide.add(parentId);
    if (sourceId && !returnedIds.has(sourceId)) hide.add(sourceId);
    const opened = mapped.find((t) => t.splitIndex === 1) ?? mapped[0];

    if (mapped.length > 0) {
      setTables((prev) => [
        ...prev.filter((t) => !hide.has(t.id) && !returnedIds.has(t.id)),
        ...mapped,
      ]);
      forgetTables([...hide]);
      if (opened) {
        setSelectedTable(opened);
        void fetchOrderForTable(opened.id);
      }
    }

    const listed = await fetchTables();
    if (!listed) return;
    if (opened) {
      const fresh = listed.find((t) => t.id === opened.id);
      setSelectedTable(fresh ?? null);
      if (fresh) void fetchOrderForTable(fresh.id);
      return;
    }
    if (sourceId && listed.some((t) => t.id === sourceId)) {
      void fetchOrderForTable(sourceId);
    } else {
      setSelectedTable(null);
    }
  };

  const handleTableTransferred = async (targetTableId: string) => {
    const sourceId = selectedTable?.id;
    try {
      const apiTables = await tablesApi.list();
      const local = withDisplayLabels(apiTables.map((t) => apiTableToLocal(t, zoneCatalog)));
      setTables(local);
      const target = local.find(t => t.id === targetTableId);
      if (target) setSelectedTable(target);
      await Promise.all([
        fetchOrderForTable(targetTableId),
        sourceId && sourceId !== targetTableId ? fetchOrderForTable(sourceId) : Promise.resolve(),
      ]);
      if (sourceId && sourceId !== targetTableId) {
        setTableOrders(prev => ({ ...prev, [sourceId]: [] }));
      }
    } catch {
      toast.error('Check moved but floor map could not refresh — tap Refresh');
    }
  };

  const totalOccupied = displayTables.filter(t => t.status === 'occupied').length;
  const totalAvailable = displayTables.filter(t => t.status === 'available').length;
  const totalCovers = displayTables.filter(t => t.status === 'occupied').reduce((a, t) => a + t.guests, 0);

  const handlePaymentComplete = async () => {
    const paidId = selectedTable?.id;
    if (paidId) clearBillDiscount(paidId);
    setPaymentOpen(false);
    setSelectedTable(null);
    const listed = await fetchTables();
    if (listed && listed.length > 0) {
      keepLiveTables(new Set(listed.map((t) => t.id)));
      return;
    }
    if (paidId) forgetTables([paidId]);
  };

  const handleTableAdded = () => {
    fetchTables();
  };

  const renderOrderChrome = () => (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3 lg:px-2.5 lg:py-1.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground lg:text-[10px]">
          {editMode ? 'Edit table' : 'Check'}
        </span>
        {!editMode && (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 lg:gap-1">
            {selectedTable && (
              <span className="text-xs text-muted-foreground lg:text-[10px]">{currentItems.length} items</span>
            )}
            {selectedTable && (selectedTable.status === 'occupied' || selectedTable.status === 'bill') && (
              <>
                <button
                  type="button"
                  onClick={handleOpenAddGuests}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 text-xs font-semibold text-sky-400 hover:bg-sky-500/25 lg:h-7 lg:gap-1 lg:px-1.5 lg:text-[10px]"
                  title="Add more guests to this table"
                >
                  <Users size={14} className="lg:h-3 lg:w-3" />
                  Add guests
                </button>
                {hasAccess(role, 'pos.send_items') ? (
                <button
                  type="button"
                  onClick={handleAddMoreItems}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/25 lg:h-7 lg:gap-1 lg:px-1.5 lg:text-[10px]"
                  title="Add more items to this order"
                >
                  <Plus size={14} className="lg:h-3 lg:w-3" />
                  Add items
                </button>
                ) : null}
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {editMode ? (
          <EditTablePanel
            table={selectedTable}
            saving={editTableSaving}
            zoneLabel={selectedTable ? (findZone(zoneCatalog, selectedTable.zone)?.label || selectedTable.zone) : undefined}
            onRename={handleRenameTable}
            onDelete={handleDeleteTable}
            onChangeShape={handleChangeShape}
            onChangeScale={handleChangeScale}
          />
        ) : (
          <OrderPanel
            table={selectedTable}
            items={currentItems}
            role={role}
            onVoidItem={handleVoidItem}
            onIncreaseItem={handleIncreaseItem}
            onDecreaseItem={handleDecreaseItem}
            onUpdateNote={handleUpdateItemNote}
            onOpenSplit={() => setSplitOpen(true)}
            onOpenTransfer={() => setTransferOpen(true)}
            onOpenPayment={() => { setBillCheckOpen(false); setPaymentOpen(true); }}
            onOpenBillCheck={() => { setPaymentOpen(false); setBillCheckOpen(true); }}
            onRequestManagerPin={handleRequestManagerPin}
            onClearTable={handleClearTable}
          />
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background">
      <TopNav onLockTerminal={handleLock} />

      {/* Lock Overlay */}
      {locked && !lockOpen && (
        <div
          className="fixed inset-0 z-50 modal-overlay flex items-center justify-center cursor-pointer"
          onClick={() => setLockOpen(true)}
        >
          <div className="glass-card-elevated rounded-2xl border border-border p-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center mx-auto mb-4">
              <LayoutGrid size={28} className="text-rose-400" />
            </div>
            <p className="text-lg font-semibold text-foreground mb-1">Terminal Locked</p>
            <p className="text-sm text-muted-foreground">Tap to unlock</p>
          </div>
        </div>
      )}

      <div className="mx-auto flex min-h-0 w-full max-w-screen-2xl flex-1 flex-col gap-2 overflow-hidden px-3 pb-[max(6.5rem,env(safe-area-inset-bottom))] pt-2 sm:gap-4 sm:px-4 sm:pt-4 lg:px-6 lg:pb-4 xl:px-8">
        {/* Quick Stats Bar */}
        <div className="flex items-center gap-2 md:gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-muted/30 border border-border">
            <MapIcon size={12} className="text-muted-foreground" />
            <span className="text-xs text-muted-foreground font-medium">Floor Plan</span>
          </div>

          <div className="flex items-center gap-3 md:gap-4 px-3 md:px-4 py-2 md:py-2.5 rounded-xl glass-card border border-border flex-wrap gap-y-1">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              <span className="text-muted-foreground">Occupied:</span>
              <span className="text-foreground font-semibold text-tabular">{totalOccupied}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/60" />
              <span className="text-muted-foreground">Free:</span>
              <span className="text-foreground font-semibold text-tabular">{totalAvailable}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Covers:</span>
              <span className="text-primary font-bold text-tabular">{totalCovers}</span>
            </div>
          </div>

          {/* Legend — hidden on small, visible md+ */}
          <div className="hidden md:flex items-center gap-3 px-3 py-2.5 rounded-xl glass-card border border-border flex-wrap gap-y-1">
            {STATUS_LEGEND.map(l => (
              <div key={`legend-${l.label}`} className="flex items-center gap-1.5 text-xs">
                <span className={`w-2.5 h-2.5 rounded-full ${l.color}`} />
                <span className="text-muted-foreground">{l.label}</span>
              </div>
            ))}
          </div>

          {/* Admin controls */}
          {hasAccess(role, 'pos.edit_floor') && (
            <div className="ml-auto flex gap-1.5 md:gap-2 flex-wrap">
              <button
                onClick={() => { fetchTables(); fetchBookings(); fetchZones(); }}
                disabled={loading}
                className="flex items-center gap-1.5 px-2.5 md:px-3 py-2 rounded-xl bg-muted/50 border border-border text-muted-foreground hover:text-foreground transition-all text-xs font-medium disabled:opacity-50"
                title="Refresh tables"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              </button>
              <button
                onClick={() => {
                  setEditMode(v => {
                    if (v) setSelectedTable(null);
                    return !v;
                  });
                }}
                className={`flex items-center gap-1.5 px-2.5 md:px-3 py-2 rounded-xl border text-xs font-medium transition-all duration-150 ${
                  editMode
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-400' :'bg-muted/50 border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                <PenLine size={13} />
                <span className="hidden sm:inline">{editMode ? 'Editing' : 'Edit Floor'}</span>
              </button>
              {editMode && hasAccess(role, 'pos.add_table') && (
                <button
                  onClick={() => setNewTableOpen(true)}
                  className="flex items-center gap-1.5 px-2.5 md:px-3 py-2 rounded-xl bg-primary/15 border border-primary/40 text-primary text-xs font-medium hover:bg-primary/20 transition-all"
                >
                  <Plus size={13} /> <span className="hidden sm:inline">Add Table</span>
                </button>
              )}
              {hasAccess(role, 'nav.staff') && (
                  <Link
                    href="/user-management"
                    className="flex items-center gap-1.5 px-2.5 md:px-3 py-2 rounded-xl bg-violet-500/10 border border-violet-500/30 text-violet-400 text-xs font-medium hover:bg-violet-500/20 transition-all"
                  >
                    <Users size={13} /> <span className="hidden sm:inline">Users</span>
                  </Link>
              )}
              {hasAccess(role, 'nav.zones') && (
                  <Link
                    href="/zone-management"
                    className="flex items-center gap-1.5 px-2.5 md:px-3 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-medium hover:bg-cyan-500/20 transition-all"
                  >
                    <Layers size={13} /> <span className="hidden sm:inline">Zones</span>
                  </Link>
              )}
            </div>
          )}
        </div>

        {/* Zone Filter Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-thin pb-1">
          {zoneTabs.map(tab => (
            <button
              key={`zone-${tab.id}`}
              onClick={() => setZoneFilter(tab.id)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 ${
                zoneFilter === tab.id
                  ? 'bg-primary/15 text-primary border border-primary/30' :'text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Hint bar */}
        {editMode ? (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/5 border border-amber-500/15">
            <PenLine size={12} className="text-amber-400 shrink-0" />
            <span className="text-xs text-amber-700 dark:text-amber-300">
              Draw walls, rooms, bar, and stage on this zone · Drag tables into place · <strong className="text-amber-300">Save Layout</strong> stores the design
            </span>
          </div>
        ) : (
          <div className="hidden sm:flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/5 border border-emerald-500/15">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse flex-shrink-0" />
            <span className="text-xs text-emerald-800 dark:text-emerald-300">
              Tap a <strong>green (free)</strong> table to open the menu · Tap an <strong>occupied</strong> table to view its order
            </span>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-3 md:gap-4 lg:flex-row">
          <div className="glass-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border">
            <FloorCanvas
              tables={displayTables}
              selectedTableId={selectedTable?.id ?? null}
              onSelectTable={handleSelectTable}
              onOpenMenu={handleOpenMenu}
              zoneFilter={zoneFilter}
              zones={activeZoneMetas}
              editMode={editMode}
              onUpdatePositions={handleUpdatePositions}
              savedPositions={savedPositions}
              onChangeShape={handleChangeShape}
              onChangeScale={handleChangeScale}
              onActiveZoneChange={setVisibleZoneId}
              onSaveLayout={handleSaveZoneLayout}
            />
          </div>

          <div className="glass-card hidden min-h-0 w-64 flex-shrink-0 flex-col self-stretch overflow-hidden rounded-2xl border border-border lg:flex xl:w-72">
            {renderOrderChrome()}
          </div>
        </div>
      </div>

      {!orderSheetOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
          <button
            type="button"
            onClick={() => setOrderSheetOpen(true)}
            className="pointer-events-auto flex min-h-14 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left shadow-lg"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-foreground">
                {editMode ? 'Edit table' : selectedTable ? selectedTable.label : 'Order'}
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {selectedTable
                  ? `${currentItems.filter((item) => item.status !== 'Voided').length} items · $${currentTotal.toFixed(2)}`
                  : 'Select a table to view its order'}
              </span>
            </span>
            <span className="inline-flex h-9 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground">
              Open
              <ChevronUp size={14} />
            </span>
          </button>
        </div>
      )}

      {orderSheetOpen && (
        <div className="fixed inset-x-0 bottom-0 top-14 z-30 flex flex-col justify-end lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/45"
            aria-label="Close order"
            onClick={() => setOrderSheetOpen(false)}
          />
          <div className="relative flex h-[min(94dvh,44rem)] max-h-full min-h-0 flex-col overflow-hidden rounded-t-2xl border border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {editMode ? 'Edit table' : 'Order'}
              </span>
              <button
                type="button"
                onClick={() => setOrderSheetOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close order panel"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {renderOrderChrome()}
            </div>
          </div>
        </div>
      )}

      {/* Menu Overlay */}
      {menuTable && (
        <MenuOverlay
          table={menuTable}
          onClose={() => { setMenuTable(null); setMenuShowAll(false); setTableNote(''); }}
          onAddItems={handleAddItemsToTable}
          showAll={menuShowAll}
          tableNote={tableOrderNotes[menuTable.id] || tableNote}
        />
      )}

      {/* Guest Info Modal */}
      {guestInfoTable && (
        <GuestInfoModal
          table={guestInfoTable}
          zones={zoneCatalog.filter((z) => z.isActive)}
          initialGuests={guestInfoTable.guests}
          initialNote={guestInfoNote}
          guestName={guestInfoName}
          onClose={() => { setGuestInfoTable(null); setGuestInfoName(''); setGuestInfoNote(''); }}
          onConfirm={handleGuestInfoConfirm}
        />
      )}

      {addGuestsOpen && selectedTable && (
        <GuestInfoModal
          table={selectedTable}
          variant="add-guests"
          zones={zoneCatalog.filter((z) => z.isActive)}
          initialGuests={Math.max(0, selectedTable.guests)}
          onClose={() => setAddGuestsOpen(false)}
          onConfirm={(guestCount) => handleAddGuestsConfirm(guestCount)}
        />
      )}

      {/* Modals — mounted only while open so their code stays off the floor */}
      {lockOpen && (
        <LockModal isOpen={lockOpen} onClose={() => setLockOpen(false)} onUnlock={handleUnlock} />
      )}
      {managerPinOpen && (
        <ManagerPinModal
          isOpen={managerPinOpen}
          onClose={() => setManagerPinOpen(false)}
          onApprove={handleManagerApprove}
          actionLabel={managerPinAction}
          action={
            managerPinAction.toLowerCase().includes('void')
              ? 'VOID_ITEM'
              : managerPinAction.toLowerCase().includes('clear')
                ? 'CLEAR_TABLE'
                : managerPinAction.toLowerCase().includes('change table')
                  ? 'TRANSFER_TABLE'
                  : 'PRIVILEGED_ACTION'
          }
        />
      )}
      {selectedTable && (
        <>
          {(paymentOpen || billCheckOpen) && (
          <PaymentModal
            key={selectedTable.id}
            isOpen={paymentOpen || billCheckOpen}
            purpose={billCheckOpen ? 'bill-check' : 'payment'}
            onClose={() => { setPaymentOpen(false); setBillCheckOpen(false); }}
            onPaymentComplete={billCheckOpen ? () => {
              setBillCheckOpen(false);
              void fetchTables({ silent: true });
              if (selectedTable) void fetchOrderForTable(selectedTable.id);
            } : handlePaymentComplete}
            total={currentTotal}
            subtotal={currentBill.subtotal}
            serviceCharge={currentBill.serviceCharge}
            vat={currentBill.vat}
            tableId={selectedTable.id}
            tableLabel={selectedTable.label}
            guestCount={Math.max(0, selectedTable.guests ?? 0)}
            guestName={selectedTable.guestName}
            depositAmount={selectedTable.depositAmount ?? 0}
            depositMethod={selectedTable.depositMethod}
            orderLineItems={currentItems.filter((i) => i.status !== 'Voided').map((i) => ({
                id: i.id,
                menuItemId: i.menuItemId,
                name: i.name,
                qty: i.qty,
                unitPrice: i.unitPrice,
                status: i.status,
                categoryType: i.categoryType,
                free: i.free,
                freeQty: i.freeQty,
                discountPercent: i.discountPercent,
              }))}
          />
          )}
          {splitOpen && (
          <SplitBillModal
            isOpen={splitOpen}
            onClose={() => setSplitOpen(false)}
            items={currentItems.filter(i => i.status !== 'Voided').map(i => ({
              id: i.id,
              name: i.name,
              qty: i.qty,
              price: i.unitPrice,
              menuItemId: i.menuItemId,
              size: i.size,
              notes: i.notes,
              course: i.course && i.course !== 'none' ? i.course : undefined,
            }))}
            total={currentTotal}
            tableId={selectedTable.id}
            tableLabel={selectedTable.label}
            guestCount={Math.max(0, selectedTable.guests ?? 0)}
            depositAmount={selectedTable.depositAmount ?? 0}
            tables={tables}
            zones={zoneCatalog.filter((z) => z.isActive)}
            onSplitComplete={(created) => void handleSplitComplete(created)}
            onItemsMoved={(targetId) => {
              void (async () => {
                await Promise.all([
                  fetchTables(),
                  fetchOrderForTable(selectedTable.id),
                  fetchOrderForTable(targetId),
                ]);
              })();
            }}
            onBillCheckPrinted={() => {
              void fetchTables({ silent: true });
              if (selectedTable) void fetchOrderForTable(selectedTable.id);
            }}
          />
          )}
          {transferOpen && (
          <TransferTableModal
            isOpen={transferOpen}
            onClose={() => setTransferOpen(false)}
            sourceTable={selectedTable}
            tables={tables}
            zones={zoneCatalog.filter((z) => z.isActive)}
            onTransferred={targetId => void handleTableTransferred(targetId)}
          />
          )}
        </>
      )}
      {newTableOpen && (
      <NewTableDrawer
        isOpen={newTableOpen}
        onClose={() => setNewTableOpen(false)}
        onTableAdded={handleTableAdded}
        defaultZoneId={zoneFilter !== 'all' ? zoneFilter : visibleZoneId}
      />
      )}
    </div>
  );
}