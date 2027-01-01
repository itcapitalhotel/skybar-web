import { clearAuthToken, getApiBaseUrl } from './config';
import { compareMenuItemId, khmerNameOf, mapMenuItems, normalizeZone, normalizeZoneList } from './mappers';
import { normalizeMenuItemSet, unwrapMenuItems } from '@/lib/menuSet';
import { normalizeCategoryType } from '@/lib/menuCategory';
import { normalizeOrderDetailResponse } from './paymentDetailMapper';
import { parseFreeFields } from '@/lib/orderFree';
import { parseMenuCourse } from '@/lib/menuCourse';
import type {
  LoginRequest, LoginResponse, ManagerPinVerifyRequest, ManagerPinVerifyResponse,
  OrderSetItem,
  StaffUser, CreateUserRequest, UpdateUserRequest,
  ZoneData, ZoneLayoutShape, ZonePrinter, CreateZonePrinterRequest, UpdateZonePrinterRequest,
  CreateZoneKitchenPrinterRequest,
  KitchenPrinter, CategoryPrinterMapping, CategoryPrintersResponse, CategoryKitchenPrinter,
  CreateZoneRequest, UpdateZoneRequest,
  TableData, CreateTableRequest, TableLayoutUpdate, MergeTablesRequest, MergeTablesResponse,
  OrderType,
  TransferTableRequest, TransferTableResponse,
  SplitTableRequest, SplitTableResponse,
  Booking, CreateBookingRequest, UpdateBookingRequest,
  StockItem, UpdateStockCountRequest, BulkStockUpdateRequest,
  StockHistoryEntry, StockReconcileRequest, StockReconcileResponse,
  KDSTicket, KDSStatus, TableOrder, OrderItem, AddOrderItemsRequest, AddOrderItemsResponse,
  UpdateOrderItemRequest, UpdateClosedOrderRequest, VoidOrderItemRequest, VoidReportLine,
  ApiMenuItem, MenuCategory, MenuItem, CreateMenuCategoryRequest, UpdateMenuCategoryRequest,
  ProcessPaymentRequest, ProcessPaymentResponse, ReceiptResponse, PrintReceiptRequest, PrintReceiptResponse,
  EntType,
  PrintSplitReceiptRequest, PrintSplitReceiptResponse,
  SplitPaymentRequest, SplitPaymentResponse,
  ShiftSummary, OpenShiftRequest, CloseShiftRequest, CloseShiftResponse,
  HourlyRevenue, RecentTransaction, DrawerReconcileRequest, DrawerReconcileResponse,
  DashboardKpiSummary, DashboardSummary, ZoneRevenue, TopItem, PaymentBreakdown, HourlyZoneRevenue,
  AppNotification, UnreadCountResponse,
  VenueConfig, PrinterTestResponse, PrintLongReportRequest, PrintLongReportResponse,
  PrintItemSummaryRequest, PrintItemSummaryResponse,
  AnalyticsSummary, AnalyticsQueryParams, AnalyticsSoldItemsResponse, AnalyticsTransaction, AnalyticsTransactionDetail,
  AnalyticsRevenueSeriesPoint, AnalyticsZoneRevenue,
  AuditLog, AuditLogPage, AuditLogQuery,
  OrderDetailsResponse,
  SetPinRequest, PinVerifyResponse,
  AccessRulesPayload,
  StaffShift, CreateShiftRequest, StaffAvailability, KdsAssignment,
} from './types';

// ─── Core HTTP Client ─────────────────────────────────────────────────────────

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  params?: Record<string, string | number | boolean | undefined>;
  retry?: boolean;
}

function buildUrl(path: string, params?: Record<string, string | number | boolean | undefined>): string {
  const url = new URL(`${getApiBaseUrl()}${path}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    });
  }
  return url.toString();
}

/**
 * Short caches for reads that do not change every second.
 * Tables, orders, bookings, payments, shifts, and the live floor stay uncached.
 */
const GET_CACHE_RULES: { prefix: string; ttl: number }[] = [
  { prefix: '/zones', ttl: 2_000 },
  { prefix: '/menu', ttl: 120_000 },
  { prefix: '/config', ttl: 60_000 },
  { prefix: '/order-types', ttl: 120_000 },
  { prefix: '/payments/ent-types', ttl: 120_000 },
  { prefix: '/kitchen-printers', ttl: 60_000 },
  { prefix: '/users', ttl: 30_000 },
  { prefix: '/roster', ttl: 30_000 },
  { prefix: '/analytics', ttl: 20_000 },
  { prefix: '/dashboard', ttl: 12_000 },
];

const responseCache = new Map<string, { at: number; data: unknown }>();
const inflightGets = new Map<string, Promise<unknown>>();

function cacheTtl(path: string): number {
  const rule = GET_CACHE_RULES.find((entry) => path === entry.prefix || path.startsWith(`${entry.prefix}/`));
  return rule?.ttl ?? 0;
}

function invalidateResponseCache(path: string) {
  const root = `/${path.split('/').filter(Boolean)[0] ?? ''}`;
  const refreshReports = root === '/payments' || root === '/orders' || root === '/tables' || root === '/shifts' || root === '/menu';
  for (const key of responseCache.keys()) {
    if (key.includes(root) || (refreshReports && (key.includes('/analytics') || key.includes('/dashboard')))) {
      responseCache.delete(key);
    }
  }
}

function isPublicApi(method: string, path: string): boolean {
  if (method === 'POST' && (path === '/auth/login' || path === '/auth/refresh' || path === '/auth/manager-pin/verify')) {
    return true;
  }
  if (method === 'GET' && (path === '/staff' || path === '/health')) return true;
  return method === 'POST' && /^\/staff\/[^/]+\/pin\/verify$/.test(path);
}

let refreshInFlight: Promise<boolean> | null = null;

function safeApiMessage(status: number, parsed: string, fallback: string): string {
  const text = parsed.trim();
  const unsafe = /\b(exception|stack trace|jdbc|sql|java\.|at com\.)\b/i.test(text);
  if (status === 403 && text && !unsafe) return text;
  if (!text || text.length > 240 || unsafe) {
    if (status === 401) return 'Authentication required';
    if (status === 403) return 'Access denied';
    return fallback;
  }
  return text;
}

async function refreshAccessToken(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${typeof window !== 'undefined' ? window.location.origin : ''}/api/session/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        return res.ok;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, params, retry } = options;
  const publicCall = isPublicApi(method, path);
  const url = buildUrl(path, params);
  const cacheKey = `${method} ${url}`;
  const ttl = method === 'GET' ? cacheTtl(path) : 0;

  if (ttl > 0) {
    const hit = responseCache.get(cacheKey);
    if (hit && Date.now() - hit.at < ttl) return hit.data as T;
  }

  if (method === 'GET') {
    const pending = inflightGets.get(cacheKey);
    if (pending) return pending as Promise<T>;
  } else {
    invalidateResponseCache(path);
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const pending = fetch(url, {
    method,
    headers,
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).then(async (res) => {
      if (res.status === 401 && !publicCall && !retry) {
        const next = await refreshAccessToken();
        if (next) {
          return request<T>(path, { ...options, retry: true });
        }
      }
      if (!res.ok) {
        let parsedMessage = '';
        try {
          const errBody = await res.json() as { message?: string; error?: string };
          const fromBody = errBody?.message ?? errBody?.error;
          if (typeof fromBody === 'string' && fromBody.trim()) parsedMessage = fromBody.trim();
        } catch { /* keep a generic message */ }
        const errorMessage = safeApiMessage(res.status, parsedMessage, 'Request failed');

        const lostSession = !publicCall && res.status === 401;
        if (lostSession && typeof window !== 'undefined') {
          responseCache.clear();
          clearAuthToken();
          void fetch('/api/session', { method: 'DELETE', credentials: 'include' }).catch(() => undefined);
          if (!window.location.pathname.startsWith('/login')) {
            window.location.replace('/login');
          }
        }
        throw new Error(errorMessage);
      }

    if (res.status === 204) return undefined as unknown as T;
    const text = await res.text();
    if (!text.trim()) return undefined as unknown as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return undefined as unknown as T;
    }
  });

  // Attach a handler on this promise itself. A failure that the caller already
  // catches was still opening the Next.js error screen.
  pending.catch(() => {});

  if (method === 'GET') {
    inflightGets.set(cacheKey, pending);
    pending.finally(() => {
      if (inflightGets.get(cacheKey) === pending) inflightGets.delete(cacheKey);
    }).catch(() => {});
  }

  const data = await pending;
  if (ttl > 0) responseCache.set(cacheKey, { at: Date.now(), data });
  return data;
}

const get = <T>(path: string, params?: RequestOptions['params']) => request<T>(path, { method: 'GET', params });
const post = <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body });
const put = <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body });
const patch = <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body });
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' });

export function clearResponseCache(): void {
  responseCache.clear();
  inflightGets.clear();
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const authApi = {
  login: (data: LoginRequest) => post<LoginResponse>('/auth/login', data),
  logout: () => post<{ message: string }>('/auth/logout', {}),
  refresh: () => post<{ ok: boolean }>('/session/refresh'),
  me: () => get<StaffUser>('/auth/me'),
  verifyManagerPin: (data: ManagerPinVerifyRequest) =>
    post<ManagerPinVerifyResponse>('/auth/manager-pin/verify', data),
};

// ─── Users ────────────────────────────────────────────────────────────────────
export const usersApi = {
  list: (params?: { role?: string; status?: string }) => get<StaffUser[]>('/users', params),
  get: (id: string) => get<StaffUser>(`/users/${id}`),
  create: (data: CreateUserRequest) => post<StaffUser>('/users', data),
  update: (id: string, data: UpdateUserRequest) => put<StaffUser>(`/users/${id}`, data),
  delete: (id: string) => del<{ message: string }>(`/users/${id}`),
  toggleStatus: (id: string) => patch<StaffUser>(`/users/${id}/status`, { status: 'active' }),
  /** @deprecated use toggleStatus */
  setStatus: (id: string, status: string) => patch<StaffUser>(`/users/${id}/status`, { status }),
  /** Accepts 4+ char PIN/password; API syncs StaffPin + passwordHash. */
  resetPassword: (id: string, password: string) =>
    patch<{ message: string }>(`/users/${id}/password`, { password, newPassword: password }),
};

// ─── Staff (with PIN) ─────────────────────────────────────────────────────────
export const staffApi = {
  list: () => get<StaffUser[]>('/staff'),
  get: (id: string) => get<StaffUser>(`/staff/${id}`),
  create: (data: CreateUserRequest) => post<StaffUser>('/staff', data),
  update: (id: string, data: UpdateUserRequest) => put<StaffUser>(`/staff/${id}`, data),
  delete: (id: string) => del<{ message: string }>(`/staff/${id}`),
  toggleStatus: (id: string) => patch<StaffUser>(`/staff/${id}/toggle-status`),
  setPin: (staffId: string, data: SetPinRequest) =>
    post<{ success: boolean; message: string }>(`/staff/${staffId}/pin`, data),
  verifyPin: (staffId: string, data: SetPinRequest) =>
    post<PinVerifyResponse>(`/staff/${staffId}/pin/verify`, data),
  removePin: (staffId: string) => del<{ success: boolean; message: string }>(`/staff/${staffId}/pin`),
};

// ─── Zones ────────────────────────────────────────────────────────────────────
async function zoneFromList(id: string): Promise<ZoneData> {
  const list = await zonesApi.list();
  const zone = list.find((z) => z.id === id);
  if (!zone) throw new Error('Zone not found');
  return zone;
}

export const zonesApi = {
  list: async () => normalizeZoneList(await get<unknown>('/zones')),
  /** There is no GET /zones/{id}. Read the list and find by id. */
  get: (id: string) => zoneFromList(id),
  create: async (data: CreateZoneRequest) => {
    const payload: CreateZoneRequest = {
      label: data.label.trim(),
      description: data.description.trim() || data.label.trim(),
      color: data.color.trim() || '#3B82F6',
      canvasWidth: Number(data.canvasWidth) || 1200,
      canvasHeight: Number(data.canvasHeight) || 800,
    };
    const created = normalizeZone(await post<unknown>('/zones', payload));
    if (created) return created;
    const list = await zonesApi.list();
    const match = list.find((z) => z.label === payload.label);
    if (match) return match;
    throw new Error('Zone was created but could not be read back');
  },
  update: async (id: string, data: UpdateZoneRequest) => {
    const updated = normalizeZone(await put<unknown>(`/zones/${id}`, data));
    if (updated) return updated;
    return zoneFromList(id);
  },
  updateLayout: async (id: string, objects: ZoneLayoutShape[]) => {
    const body = objects.slice(0, 250).map((shape) => {
      const w = Number(shape.w);
      const h = Number(shape.h);
      const size = shape.kind === 'circle' ? Math.max(w, h) : 0;
      const curve = shape.kind === 'wall' ? Math.round(Number(shape.curve) || 0) : 0;
      return {
        id: shape.id,
        kind: shape.kind,
        x: Number(shape.x),
        y: Number(shape.y),
        w: shape.kind === 'circle' ? size : w,
        h: shape.kind === 'circle' ? size : h,
        ...(shape.label ? { label: shape.label } : {}),
        ...(shape.color ? { color: shape.color } : {}),
        ...(curve !== 0 ? { curve } : {}),
      };
    });
    const updated = normalizeZone(await put<unknown>(`/zones/${id}/layout`, { objects: body }));
    if (updated) return updated;
    return zoneFromList(id);
  },
  delete: (id: string) => del<void>(`/zones/${id}`),
  toggle: async (id: string) => {
    await patch<unknown>(`/zones/${id}/toggle`);
    return zoneFromList(id);
  },
  /** @deprecated use toggle */
  toggleActive: (id: string) => zonesApi.toggle(id),
  updateReportPrinter: async (
    zoneId: string,
    data: { name?: string; printerIp?: string; printerPort?: number },
  ) => {
    const updated = normalizeZone(await put<unknown>(`/zones/${zoneId}/report-printer`, data));
    if (updated) return updated;
    return zoneFromList(zoneId);
  },
  getPrinters: (zoneId: string) => get<ZonePrinter[]>(`/zones/${zoneId}/printers`),
  addPrinter: (zoneId: string, data: CreateZonePrinterRequest) =>
    post<ZonePrinter>(`/zones/${zoneId}/printers`, data),
  updatePrinter: (zoneId: string, printerId: string, data: UpdateZonePrinterRequest) =>
    put<ZonePrinter>(`/zones/${zoneId}/printers/${printerId}`, data),
  deletePrinter: (zoneId: string, printerId: string) =>
    del<{ message: string }>(`/zones/${zoneId}/printers/${printerId}`),
  testPrinter: (zoneId: string, printerId: string) =>
    post<PrinterTestResponse>(`/zones/${zoneId}/printers/${printerId}/test`),
  getKitchenPrinters: (zoneId: string) =>
    get<ZonePrinter[]>(`/zones/${zoneId}/kitchen-printers`),
  addKitchenPrinter: (zoneId: string, data: CreateZoneKitchenPrinterRequest) =>
    post<ZonePrinter>(`/zones/${zoneId}/kitchen-printers`, data),
  updateKitchenPrinter: (zoneId: string, printerId: string, data: CreateZoneKitchenPrinterRequest) =>
    put<ZonePrinter>(`/zones/${zoneId}/kitchen-printers/${printerId}`, data),
  deleteKitchenPrinter: (zoneId: string, printerId: string) =>
    del<{ message: string }>(`/zones/${zoneId}/kitchen-printers/${printerId}`),
  testKitchenPrinter: (zoneId: string, printerId: string) =>
    post<PrinterTestResponse>(`/zones/${zoneId}/kitchen-printers/${printerId}/test`),
};

// ─── Kitchen printers (global list for picker — not receipt zone_printers) ───
export const kitchenPrintersApi = {
  list: () => get<KitchenPrinter[]>('/kitchen-printers'),
};

// ─── Tables ───────────────────────────────────────────────────────────────────
export const tablesApi = {
  list: (zone?: string) => get<TableData[]>('/tables', zone ? { zone } : undefined),
  get: (id: string) => get<TableData>(`/tables/${id}`),
  create: (data: CreateTableRequest) => post<TableData>('/tables', data),
  update: (id: string, data: Partial<CreateTableRequest> & { scale?: number }) => put<TableData>(`/tables/${id}`, data),
  delete: (id: string) => del<{ message: string }>(`/tables/${id}`),
  updateStatus: (
    id: string,
    data: {
      status: TableData['status'];
      guestCount?: number;
      guests?: number;
      staff?: string;
      orderTypeId?: string;
    },
  ) => {
    // Backend UpdateTableStatusRequest expects `guests` (not guestCount).
    const party = data.guests ?? data.guestCount;
    return patch<TableData>(`/tables/${id}/status`, {
      status: data.status,
      ...(data.staff != null ? { staff: data.staff } : {}),
      ...(party != null ? { guests: party } : {}),
      ...(data.orderTypeId ? { orderTypeId: data.orderTypeId } : {}),
    });
  },
  updatePosition: (id: string, x: number, y: number) =>
    patch<TableData>(`/tables/${id}/position`, { x, y }),
  updateLayout: (updates: TableLayoutUpdate[]) =>
    patch<TableData[]>('/tables/layout', { updates }),
  merge: (data: MergeTablesRequest) => post<MergeTablesResponse>('/tables/merge', data),
  transfer: (data: TransferTableRequest) => post<TransferTableResponse>('/tables/transfer', data),
  split: (data: SplitTableRequest) => post<SplitTableResponse>('/tables/split', data),
};

function mapOrderLine(row: unknown): OrderItem {
  const raw = (row ?? {}) as Record<string, unknown>;
  const status = String(raw.status ?? 'Queued');
  const freeFields = parseFreeFields(raw);
  const categoryTypeRaw = String(raw.categoryType ?? raw.category_type ?? '').trim().toLowerCase();
  return {
    id: String(raw.id ?? raw.itemId ?? raw.item_id ?? ''),
    menuItemId: raw.menuItemId != null ? String(raw.menuItemId) : raw.menu_item_id != null ? String(raw.menu_item_id) : undefined,
    categoryId: raw.categoryId != null ? String(raw.categoryId) : undefined,
    categoryType: categoryTypeRaw === 'food' || categoryTypeRaw === 'drink'
      ? categoryTypeRaw
      : undefined,
    name: String(raw.name ?? ''),
    khmerName: raw.khmerName != null && String(raw.khmerName).trim()
      ? String(raw.khmerName).trim()
      : raw.khmer_name != null && String(raw.khmer_name).trim()
        ? String(raw.khmer_name).trim()
        : undefined,
    qty: Number(raw.qty ?? 1),
    unitPrice: Number(raw.unitPrice ?? raw.unit_price ?? 0),
    status: (status === 'In_Prep' ? 'In Prep' : status) as OrderItem['status'],
    notes: (() => {
      const text = raw.notes ?? raw.note;
      if (text == null) return undefined;
      const trimmed = String(text).trim();
      return trimmed || undefined;
    })(),
    size: raw.size != null ? String(raw.size) : undefined,
    discountAmount: freeFields.discountAmount,
    discountPercent: freeFields.discountPercent,
    free: freeFields.free,
    freeQty: (() => {
      const n = Number(raw.freeQty ?? raw.free_qty ?? raw.complimentaryQty ?? raw.complimentary_qty);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    })(),
    setItems: parseOrderSetItems(raw.setItems ?? raw.set_items),
    isSet: raw.isSet === true || raw.is_set === true,
    course: parseMenuCourse(raw.course),
  };
}

function parseOrderSetItems(raw: unknown): OrderSetItem[] | null {
  if (raw == null) return null;
  if (!Array.isArray(raw)) return null;
  const items: OrderSetItem[] = [];
  for (const row of raw) {
    const rec = row && typeof row === 'object' ? (row as Record<string, unknown>) : null;
    if (!rec) continue;
    const menuItemId = String(rec.menuItemId ?? rec.menu_item_id ?? '').trim();
    if (!menuItemId) continue;
    const qty = Number(rec.qty ?? 1);
    const categoryTypeRaw = String(rec.categoryType ?? rec.category_type ?? '').trim().toLowerCase();
    const groupNo = Number(rec.groupNo ?? rec.group_no);
    items.push({
      menuItemId,
      name: rec.name != null ? String(rec.name) : undefined,
      khmerName: rec.khmerName != null || rec.khmer_name != null
        ? String(rec.khmerName ?? rec.khmer_name).trim() || undefined
        : undefined,
      categoryId: rec.categoryId != null || rec.category_id != null
        ? String(rec.categoryId ?? rec.category_id)
        : undefined,
      categoryType: categoryTypeRaw === 'food' || categoryTypeRaw === 'drink' ? categoryTypeRaw : undefined,
      size: rec.size != null && String(rec.size).trim() ? String(rec.size) : undefined,
      qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
      groupNo: Number.isFinite(groupNo) ? groupNo : undefined,
      course: parseMenuCourse(rec.course),
    });
  }
  return items.length ? items : [];
}

// ─── Orders ───────────────────────────────────────────────────────────────────
export const orderTypesApi = {
  list: () => get<OrderType[]>('/order-types'),
};

export const ordersApi = {
  list: (params?: { tableId?: string; status?: string }) => get<TableOrder[]>('/orders', params),
  listVoids: (params?: { from?: string; to?: string }) => get<VoidReportLine[]>('/orders/voids', params),
  get: async (tableId: string): Promise<TableOrder> => {
    const raw = await get<Record<string, unknown>>(`/orders/${tableId}`);
    const items = Array.isArray(raw.items) ? raw.items.map((row) => mapOrderLine(row)) : [];
    return {
      tableId: String(raw.tableId ?? tableId),
      orderId: raw.orderId != null ? String(raw.orderId) : raw.order_id != null ? String(raw.order_id) : undefined,
      guestCount: (() => {
        const n = Number(raw.guestCount ?? raw.guest_count);
        return Number.isFinite(n) ? n : undefined;
      })(),
      orderTypeId: raw.orderTypeId != null ? String(raw.orderTypeId) : raw.order_type_id != null ? String(raw.order_type_id) : undefined,
      orderTypeName: raw.orderTypeName != null ? String(raw.orderTypeName) : raw.order_type_name != null ? String(raw.order_type_name) : undefined,
      note: (() => {
        const text = raw.note ?? raw.orderNote ?? raw.order_note;
        if (text == null) return undefined;
        const trimmed = String(text).trim();
        return trimmed || undefined;
      })(),
      items,
      subtotal: Number(raw.subtotal ?? 0),
      serviceCharge: Number(raw.serviceCharge ?? raw.service_charge ?? 0),
      vat: Number(raw.vat ?? 0),
      total: Number(raw.total ?? 0),
      bookingId: raw.bookingId != null ? String(raw.bookingId) : raw.booking_id != null ? String(raw.booking_id) : undefined,
      guestName: raw.guestName != null ? String(raw.guestName) : raw.guest_name != null ? String(raw.guest_name) : undefined,
      depositAmount: Number(raw.depositAmount ?? raw.deposit_amount ?? 0) || undefined,
      depositMethod: raw.depositMethod != null || raw.deposit_method != null
        ? String(raw.depositMethod ?? raw.deposit_method) as TableOrder['depositMethod']
        : undefined,
      amountDue: raw.amountDue != null || raw.amount_due != null
        ? Number(raw.amountDue ?? raw.amount_due)
        : undefined,
      pendingBill: raw.pendingBill && typeof raw.pendingBill === 'object'
        ? raw.pendingBill as TableOrder['pendingBill']
        : raw.pending_bill && typeof raw.pending_bill === 'object'
          ? raw.pending_bill as TableOrder['pendingBill']
          : undefined,
    };
  },
  savePendingBill: (tableId: string, data: TableOrder['pendingBill']) =>
    put<TableOrder>(`/orders/${encodeURIComponent(tableId)}/pending-bill`, data ?? {}),
  addItems: async (tableId: string, data: AddOrderItemsRequest): Promise<AddOrderItemsResponse> => {
    const raw = await post<AddOrderItemsResponse>(`/orders/${tableId}/items`, data);
    return {
      ...raw,
      addedItems: (raw.addedItems ?? []).map((row) => mapOrderLine(row)).filter((row) => row.id.length > 0),
    };
  },
  updateItem: async (tableId: string, itemId: string, data: UpdateOrderItemRequest) => {
    const raw = await patch<unknown>(`/orders/${tableId}/items/${encodeURIComponent(itemId)}`, data);
    return mapOrderLine(raw);
  },
  voidItem: (tableId: string, itemId: string, data: VoidOrderItemRequest) =>
    patch<{ id: string; status: string }>(`/orders/${tableId}/items/${encodeURIComponent(itemId)}/void`, data),
  clear: (tableId: string) => del<{ message: string }>(`/orders/${tableId}`),
  getDetails: async (orderId: string) => {
    const raw = await get<Record<string, unknown>>(`/orders/details/${encodeURIComponent(orderId)}`);
    const detail = normalizeOrderDetailResponse(raw);
    return {
      orderId: detail.orderId ?? orderId,
      tableId: detail.tableId,
      tableLabel: detail.tableLabel,
      zoneLabel: detail.zoneLabel,
      status: typeof raw.status === 'string' ? raw.status : undefined,
      covers: detail.covers ?? detail.guestCount,
      orderTypeId: detail.orderTypeId,
      orderTypeName: detail.orderTypeName,
      paymentId: detail.paymentId || undefined,
      method: detail.method,
      entType: detail.entType,
      methodLabel: detail.methodLabel,
      roomNumber: detail.roomNumber,
      cardName: detail.cardName,
      cardNumber: detail.cardNumber,
      tip: detail.tip,
      cashTendered: detail.cashTendered,
      openedAt: detail.openedAt,
      closedAt: detail.closedAt,
      staffId: detail.staffId,
      staffName: detail.staffName,
      staffRole: detail.staffRole,
      legacyPayment: detail.legacyPayment,
      subtotal: detail.subtotal ?? 0,
      serviceCharge: detail.serviceCharge ?? 0,
      vat: detail.vat ?? 0,
      total: detail.total ?? detail.amount,
      discount: detail.discount,
      items: detail.items ?? [],
      payments: detail.payments,
      merge: detail.merge,
      split: detail.split,
      hasMerge: detail.hasMerge,
      hasSplit: detail.hasSplit,
      merges: detail.merges,
      splits: detail.splits,
      hasTransfer: detail.hasTransfer,
      transfers: detail.transfers,
    } satisfies OrderDetailsResponse;
  },
  /** Correct payment on a paid order. The order stays closed. */
  updateClosed: (orderId: string, data: UpdateClosedOrderRequest) =>
    patch<OrderDetailsResponse>(`/orders/${encodeURIComponent(orderId)}`, data),
  /** Paid order returns to active. The old payment is removed. Reason is required. */
  reopen: (orderId: string, data: { reason: string }) => {
    const reason = String(data?.reason ?? '').trim();
    if (!reason) return Promise.reject(new Error('Write a reason to reopen this order.'));
    if (reason.length > 500) return Promise.reject(new Error('Reason must be 500 characters or fewer.'));
    return post<OrderDetailsResponse>(`/orders/${encodeURIComponent(orderId)}/reopen`, { reason });
  },
};

// ─── Bookings ─────────────────────────────────────────────────────────────────
export const bookingsApi = {
  list: (params?: { date?: string; zone?: string; status?: string }) =>
    get<Booking[]>('/bookings', params),
  get: (id: string) => get<Booking>(`/bookings/${id}`),
  create: (data: CreateBookingRequest) => post<Booking>('/bookings', data),
  update: (id: string, data: UpdateBookingRequest) => put<Booking>(`/bookings/${id}`, data),
  delete: (id: string) => del<{ message: string }>(`/bookings/${id}`),
  seat: (id: string, tableId?: string) => {
    const q = tableId ? `?tableId=${encodeURIComponent(tableId)}` : '';
    return patch<Booking>(`/bookings/${id}/seat${q}`, tableId ? { tableId } : undefined);
  },
  cancel: (id: string) => patch<Booking>(`/bookings/${id}/cancel`),
  noShow: (id: string) => patch<Booking>(`/bookings/${id}/no-show`),
  upcomingReminders: () => get<Booking[]>('/bookings/reminders/upcoming'),
  testReminder: (id: string) => post<{ message: string; bookingId: string }>(`/bookings/${id}/reminder/test`),
};

// ─── Stock ────────────────────────────────────────────────────────────────────
export const stockApi = {
  list: (params?: { category?: string; status?: string }) => get<StockItem[]>('/stock', params),
  get: (id: string) => get<StockItem>(`/stock/${id}`),
  alerts: () => get<StockItem[]>('/stock/alerts'),
  history: (id: string, params?: { limit?: number; from?: string; to?: string }) =>
    get<StockHistoryEntry[]>(`/stock/${id}/history`, params),
  create: (data: Omit<StockItem, 'id'>) => post<StockItem>('/stock', data),
  update: (id: string, data: Partial<StockItem>) => put<StockItem>(`/stock/${id}`, data),
  updateCount: (id: string, data: UpdateStockCountRequest) => patch<StockItem>(`/stock/${id}/count`, data),
  bulkUpdate: (data: BulkStockUpdateRequest) => post<StockItem[]>('/stock/bulk-update', data),
  reconcile: (data: StockReconcileRequest) => post<StockReconcileResponse>('/stock/reconcile', data),
  reconciliations: (params?: { shiftId?: string; from?: string; to?: string }) =>
    get<StockReconcileResponse[]>('/stock/reconciliations', params),
  getReconciliation: (id: string) => get<StockReconcileResponse>(`/stock/reconciliations/${id}`),
  delete: (id: string) => del<{ message: string }>(`/stock/${id}`),
};

// ─── KDS ──────────────────────────────────────────────────────────────────────
export const kdsApi = {
  tickets: (status?: KDSStatus) => get<KDSTicket[]>('/kds/tickets', status ? { status } : undefined),
  advance: (id: string) => patch<KDSTicket>(`/kds/tickets/${id}/advance`),
  recall: (id: string) => patch<KDSTicket>(`/kds/tickets/${id}/recall`),
  remove: (id: string) => del<{ message: string }>(`/kds/tickets/${id}`),
};

function mapMenuCategory(raw: Record<string, unknown>): MenuCategory {
  const categoryType =
    normalizeCategoryType(raw.categoryType)
    ?? normalizeCategoryType(raw.type)
    ?? 'drink';
  return {
    id: String(raw.id ?? ''),
    label: String(raw.label ?? ''),
    icon: String(raw.icon ?? '🍸'),
    sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : undefined,
    isActive: raw.isActive !== false,
    categoryType,
  };
}

/**
 * Build POST/PUT body for menu categories.
 * - Send only `categoryType` — never `type` (Jackson UpdateMenuCategoryRequest 500s on `type`).
 * - Omit null/undefined (e.g. `"sortOrder": null` also 500s).
 */
function categoryBody(data: CreateMenuCategoryRequest | UpdateMenuCategoryRequest): Record<string, unknown> {
  const raw = data as Record<string, unknown>;
  const categoryType = normalizeCategoryType(raw.categoryType ?? raw.type);
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'categoryType' || key === 'type') continue;
    if (value === undefined || value === null) continue;
    if (key === 'sortOrder' && typeof value === 'number' && Number.isNaN(value)) continue;
    body[key] = value;
  }
  if (categoryType) {
    body.categoryType = categoryType;
  }
  return body;
}

// ─── Menu ─────────────────────────────────────────────────────────────────────
export const menuCategoryApi = {
  list: async () => {
    const rows = await get<Record<string, unknown>[]>('/menu/categories');
    return rows.map(mapMenuCategory);
  },
  get: async (id: string) => {
    const raw = await get<Record<string, unknown>>(`/menu/categories/${encodeURIComponent(id)}`);
    return mapMenuCategory(raw);
  },
  create: async (data: CreateMenuCategoryRequest) => {
    const raw = await post<Record<string, unknown>>('/menu/categories', categoryBody(data));
    return mapMenuCategory(raw);
  },
  update: async (id: string, data: UpdateMenuCategoryRequest) => {
    const raw = await put<Record<string, unknown>>(
      `/menu/categories/${encodeURIComponent(id)}`,
      categoryBody(data),
    );
    return mapMenuCategory(raw);
  },
  delete: (id: string) => del<void>(`/menu/categories/${id}`),
  getPrinterMappings: () =>
    get<CategoryPrinterMapping[]>('/menu/category-printers/mappings'),
  /** Preferred GET for one admin tab — scoped to categoryId only */
  getCategoryPrinters: (categoryId: string) =>
    get<CategoryPrintersResponse>(`/menu/category-printers/${categoryId}`),
  /** Alternate path — same wrapped `{ categoryId, printers }` shape */
  getPrinters: (categoryId: string) =>
    get<CategoryPrintersResponse>(`/menu/categories/${categoryId}/printers`),
  setPrinters: (categoryId: string, printers: CategoryKitchenPrinter[]) =>
    put<CategoryPrintersResponse>(`/menu/categories/${categoryId}/printers`, { printers }),
  /** Admin tab load: preferred path, falls back to /menu/categories/{id}/printers */
  loadCategoryPrintersView: async (categoryId: string): Promise<CategoryPrintersResponse> => {
    try {
      return await get<CategoryPrintersResponse>(`/menu/category-printers/${categoryId}`);
    } catch {
      return get<CategoryPrintersResponse>(`/menu/categories/${categoryId}/printers`);
    }
  },
};

function withKhmerName<T extends ApiMenuItem>(item: T): T {
  return { ...item, khmerName: khmerNameOf(item) ?? null };
}

export const menuApi = {
  list: async (categoryId?: string) => {
    const items = unwrapMenuItems(await get<unknown>('/menu', categoryId ? { categoryId } : undefined));
    return items.map(withKhmerName).map(normalizeMenuItemSet).sort((a, b) => compareMenuItemId(a.id, b.id));
  },
  categories: () => menuCategoryApi.list(),
  items: async (categoryId?: string): Promise<MenuItem[]> => {
    const items = unwrapMenuItems(await get<unknown>('/menu', categoryId ? { categoryId } : undefined));
    const mapped = mapMenuItems(items.map(normalizeMenuItemSet));
    if (!categoryId) return mapped;
    return mapped.filter(
      (i) => i.categoryId === categoryId || i.category === categoryId,
    );
  },
  create: async (data: Partial<ApiMenuItem>) => normalizeMenuItemSet(withKhmerName(await post<ApiMenuItem>('/menu', data))),
  update: async (id: string, data: Partial<ApiMenuItem>) => normalizeMenuItemSet(withKhmerName(await put<ApiMenuItem>(`/menu/${id}`, data))),
  delete: (id: string) => del<{ message: string }>(`/menu/${id}`),
  setAvailability: (id: string, available: boolean) =>
    patch<{ id: string; available: boolean }>(`/menu/${id}/availability`, { available }),
};

// ─── Payments ─────────────────────────────────────────────────────────────────
export const paymentsApi = {
  process: (data: ProcessPaymentRequest) => post<ProcessPaymentResponse>('/payments', data),
  split: (data: SplitPaymentRequest) => post<SplitPaymentResponse>('/payments/split', data),
  entTypes: () => get<EntType[]>('/payments/ent-types'),
  getReceipt: (paymentId: string) =>
    get<ReceiptResponse>(`/receipts/${encodeURIComponent(paymentId)}`),
};

// ─── Receipts ─────────────────────────────────────────────────────────────────
export const receiptsApi = {
  /** Guest bill before payment (`tableId`) or reprint after payment (`paymentId`). */
  print: (data: PrintReceiptRequest) => post<PrintReceiptResponse>('/receipts/print', data),
  /** Unpaid split bill checks — one slip per guest; does not create payments. */
  printSplit: (data: PrintSplitReceiptRequest) =>
    post<PrintSplitReceiptResponse>('/receipts/print-split', data),
  get: (paymentId: string) =>
    get<ReceiptResponse>(`/receipts/${encodeURIComponent(paymentId)}`),
};

// ─── Shifts ───────────────────────────────────────────────────────────────────
export const shiftApi = {
  current: () => get<ShiftSummary>('/shifts/current'),
  open: (data: OpenShiftRequest) => post<ShiftSummary>('/shifts/open', data),
  close: (data: CloseShiftRequest) => post<CloseShiftResponse>('/shifts/close', data),
  transactions: (shiftId: string) => get<RecentTransaction[]>(`/shifts/${shiftId}/transactions`),
  reconcileDrawer: (data: DrawerReconcileRequest) =>
    post<DrawerReconcileResponse>('/shifts/drawer/reconcile', data),
};

// ─── Dashboard ────────────────────────────────────────────────────────────────
export const dashboardApi = {
  summary: () => get<DashboardKpiSummary>('/dashboard/summary'),
  zoneRevenue: () => get<ZoneRevenue[]>('/dashboard/zone-revenue'),
  topItems: () => get<TopItem[]>('/dashboard/top-items'),
  paymentBreakdown: () => get<PaymentBreakdown[]>('/dashboard/payment-breakdown'),
  hourlyRevenue: () => get<HourlyZoneRevenue[]>('/dashboard/hourly-revenue'),
  /** Aggregate all dashboard panels */
  full: async (): Promise<DashboardSummary> => {
    const [zoneRevenue, topItems, paymentBreakdown, hourlyData, kpi] = await Promise.all([
      dashboardApi.zoneRevenue(),
      dashboardApi.topItems(),
      dashboardApi.paymentBreakdown(),
      dashboardApi.hourlyRevenue(),
      dashboardApi.summary(),
    ]);
    return {
      zoneRevenue,
      topItems,
      paymentBreakdown,
      hourlyData,
      activeTables: kpi.activeTables,
      awaitingBill: kpi.tablesAwaitingBill,
    };
  },
};

// ─── Notifications ──────────────────────────────────────────────────────────────
export const notificationsApi = {
  list: (params?: { type?: string; read?: boolean }) => get<AppNotification[]>('/notifications', params),
  unreadCount: () => get<UnreadCountResponse>('/notifications/unread-count'),
  markRead: (id: string) => patch<AppNotification>(`/notifications/${id}/read`),
  markAllRead: () => patch<{ message: string; updatedCount: number }>('/notifications/read-all'),
  dismiss: (id: string) => del<{ message: string }>(`/notifications/${id}`),
  clearRead: () => del<{ message: string; deletedCount: number }>('/notifications/clear-read'),
  create: (data: Omit<AppNotification, 'id' | 'read'> & { targetRoles?: string[] }) =>
    post<AppNotification>('/notifications', data),
};

// ─── Config ───────────────────────────────────────────────────────────────────
export const configApi = {
  get: () => get<VenueConfig>('/config'),
  update: (data: Partial<VenueConfig>) => put<{ message: string; updatedAt: string }>('/config', data),
  testPrinter: (printerIp: string, printerPort: number | string) =>
    post<PrinterTestResponse>('/config/printer/test', { printerIp, printerPort: Number(printerPort) }),
};

export const accessRulesApi = {
  get: () => get<AccessRulesPayload>('/access-rules'),
  save: (data: { assignments: AccessRulesPayload['assignments'] }) =>
    put<AccessRulesPayload>('/access-rules', data),
};

// ─── Analytics ────────────────────────────────────────────────────────────────
const analyticsParams = (params?: AnalyticsQueryParams) =>
  params as Record<string, string | number | boolean | undefined>;

export const analyticsApi = {
  summary: (params?: AnalyticsQueryParams) =>
    get<AnalyticsSummary>('/analytics/summary', analyticsParams(params)),
  hourlyRevenue: (params?: AnalyticsQueryParams) =>
    get<AnalyticsSummary['hourlyRevenue']>('/analytics/hourly-revenue', analyticsParams(params)),
  /** Dated revenue buckets — prefer over client-side txn aggregation */
  revenueSeries: (params?: AnalyticsQueryParams) =>
    get<AnalyticsRevenueSeriesPoint[]>('/analytics/revenue-series', analyticsParams(params)),
  /** Dated zone totals (not live /dashboard/zone-revenue) */
  zoneRevenue: (params?: AnalyticsQueryParams) =>
    get<AnalyticsZoneRevenue[]>('/analytics/zone-revenue', analyticsParams(params)),
  /** Dated payment mix (not live /dashboard/payment-breakdown) */
  paymentBreakdown: (params?: AnalyticsQueryParams) =>
    get<PaymentBreakdown[]>('/analytics/payment-breakdown', analyticsParams(params)),
  topItems: (params?: AnalyticsQueryParams) =>
    get<AnalyticsSummary['topItems']>('/analytics/top-items', analyticsParams(params)),
  /** Full sold-item list for the selected from/to/range. Do not send {}. */
  soldItems: (params?: AnalyticsQueryParams) =>
    get<AnalyticsSoldItemsResponse>('/analytics/sold-items', analyticsParams(params)),
  tableTurnover: (params?: AnalyticsQueryParams) =>
    get<AnalyticsSummary['tableTurnover']>('/analytics/table-turnover', analyticsParams(params)),
  staffPerformance: (params?: AnalyticsQueryParams) =>
    get<AnalyticsSummary['staffPerformance']>('/analytics/staff-performance', analyticsParams(params)),
  transactions: (params?: AnalyticsQueryParams) =>
    get<AnalyticsTransaction[]>('/analytics/transactions', analyticsParams(params)),
  /** Every check in the range, one request. */
  checkDetails: async (params?: AnalyticsQueryParams) => {
    const rows = await get<Record<string, unknown>[]>('/analytics/check-details', analyticsParams(params));
    return (rows ?? []).map((raw) => normalizeOrderDetailResponse(raw));
  },
  printLongReport: (data: PrintLongReportRequest) =>
    post<PrintLongReportResponse>('/analytics/report/print', data),
  printItemSummary: (data: PrintItemSummaryRequest) =>
    post<PrintItemSummaryResponse>('/analytics/item-summary/print', data),
  getTransaction: async (paymentId: string) => {
    const raw = await get<Record<string, unknown>>(
      `/analytics/transactions/${encodeURIComponent(paymentId)}`,
    );
    return normalizeOrderDetailResponse({ ...raw, paymentId: raw.paymentId ?? paymentId });
  },
};

function normalizeAuditLog(raw: unknown): AuditLog {
  const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const voidRaw = row.voidItem ?? row.void_item;
  const voidRec = voidRaw && typeof voidRaw === 'object' ? (voidRaw as Record<string, unknown>) : null;
  return {
    id: String(row.id ?? ''),
    action: String(row.action ?? ''),
    at: String(row.at ?? row.createdAt ?? row.created_at ?? ''),
    staffId: row.staffId != null ? String(row.staffId) : row.staff_id != null ? String(row.staff_id) : null,
    staffName: row.staffName != null ? String(row.staffName) : row.staff_name != null ? String(row.staff_name) : null,
    staffRole: row.staffRole != null ? String(row.staffRole) : row.staff_role != null ? String(row.staff_role) : null,
    orderId: row.orderId != null ? String(row.orderId) : row.order_id != null ? String(row.order_id) : null,
    tableId: row.tableId != null ? String(row.tableId) : row.table_id != null ? String(row.table_id) : null,
    tableLabel: row.tableLabel != null ? String(row.tableLabel) : row.table_label != null ? String(row.table_label) : null,
    summary: row.summary != null ? String(row.summary) : null,
    beforeJson: row.beforeJson != null ? String(row.beforeJson) : row.before_json != null ? String(row.before_json) : null,
    afterJson: row.afterJson != null ? String(row.afterJson) : row.after_json != null ? String(row.after_json) : null,
    voidItem: voidRec ? {
      id: String(voidRec.id ?? ''),
      orderId: String(voidRec.orderId ?? voidRec.order_id ?? ''),
      orderStatus: String(voidRec.orderStatus ?? voidRec.order_status ?? ''),
      tableId: String(voidRec.tableId ?? voidRec.table_id ?? ''),
      tableLabel: String(voidRec.tableLabel ?? voidRec.table_label ?? ''),
      name: String(voidRec.name ?? ''),
      khmerName: voidRec.khmerName != null ? String(voidRec.khmerName) : voidRec.khmer_name != null ? String(voidRec.khmer_name) : null,
      qty: Number(voidRec.qty ?? 1) || 1,
      unitPrice: Number(voidRec.unitPrice ?? voidRec.unit_price ?? 0) || 0,
      categoryType: voidRec.categoryType != null ? String(voidRec.categoryType) : null,
      size: voidRec.size != null ? String(voidRec.size) : null,
      voidedByStaffId: voidRec.voidedByStaffId != null ? String(voidRec.voidedByStaffId) : null,
      voidedByStaffName: voidRec.voidedByStaffName != null ? String(voidRec.voidedByStaffName) : null,
      voidedAt: String(voidRec.voidedAt ?? voidRec.voided_at ?? ''),
      voidReason: voidRec.voidReason != null ? String(voidRec.voidReason) : voidRec.void_reason != null ? String(voidRec.void_reason) : null,
    } : null,
  };
}

export const auditApi = {
  list: async (params?: AuditLogQuery): Promise<AuditLogPage> => {
    const data = await get<unknown>('/audit-logs', params as Record<string, string | number | boolean | undefined>);
    return unwrapAuditPage(data);
  },
  get: async (id: string) => {
    const data = await get<unknown>(`/audit-logs/${encodeURIComponent(id)}`);
    return normalizeAuditLog(data);
  },
  forOrder: async (orderId: string) => {
    const data = await get<unknown>(`/audit-logs/order/${encodeURIComponent(orderId)}`);
    return (Array.isArray(data) ? data : []).map(normalizeAuditLog);
  },
};

function unwrapAuditPage(data: unknown): AuditLogPage {
  if (Array.isArray(data)) {
    const items = data.map(normalizeAuditLog);
    return { items, total: items.length, page: 1, pageSize: items.length || 50 };
  }
  const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const rawItems = Array.isArray(rec.items) ? rec.items : Array.isArray(rec.content) ? rec.content : [];
  const items = rawItems.map(normalizeAuditLog);
  const total = Number(rec.total ?? rec.totalElements ?? items.length) || 0;
  const page = Number(rec.page ?? ((Number(rec.number) || 0) + 1)) || 1;
  const pageSize = Number(rec.pageSize ?? rec.size ?? 50) || 50;
  return { items, total, page, pageSize };
}

// ─── Roster ───────────────────────────────────────────────────────────────────
export const rosterApi = {
  shifts: (params?: { weekStart?: string; staffId?: string; zoneId?: string }) =>
    get<StaffShift[]>('/roster/shifts', params),
  createShift: (data: CreateShiftRequest) => post<StaffShift>('/roster/shifts', data),
  updateShift: (id: string, data: Partial<CreateShiftRequest>) => put<StaffShift>(`/roster/shifts/${id}`, data),
  deleteShift: (id: string) => del<{ message: string }>(`/roster/shifts/${id}`),
  availability: () => get<StaffAvailability[]>('/roster/availability'),
  updateAvailability: (staffId: string, data: Partial<StaffAvailability>) =>
    put<StaffAvailability>(`/roster/availability/${staffId}`, data),
  kdsAssignments: () => get<KdsAssignment[]>('/roster/kds-assignments'),
  toggleKds: (shiftId: string, kdsAssigned: boolean) =>
    patch<StaffShift>(`/roster/shifts/${shiftId}/kds`, { kdsAssigned }),
};

// Legacy aliases (deprecated — use staffApi)
export const staffPinApi = staffApi;
