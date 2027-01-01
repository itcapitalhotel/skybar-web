// ─── Shared API Types (aligned with BACKEND_API.md) ───────────────────────────

// ── Auth ──────────────────────────────────────────────────────────────────────
export interface LoginRequest {
  email?: string;
  staffId?: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  refreshToken?: string;
  user: StaffUser;
}

export interface ManagerPinVerifyRequest {
  pin: string;
  action: string;
}

export interface ManagerPinVerifyResponse {
  approved: boolean;
  approvedBy?: string;
  role?: UserRole;
}

// ── Staff / Users ─────────────────────────────────────────────────────────────
export type UserRole = 'Admin' | 'Manager' | 'Supervisor' | 'Finance' | 'Service' | 'Bartender' | 'Cashier';
export type UserStatus = 'active' | 'inactive' | 'on_shift';

export interface AccessRuleDef {
  id: string;
  group: string;
  label: string;
  description: string;
}

export interface AccessRulesPayload {
  roles?: UserRole[];
  rules?: AccessRuleDef[];
  assignments: Partial<Record<UserRole, string[]>>;
}

export interface StaffUser {
  id: string;
  name: string;
  email?: string;
  role: UserRole;
  status: UserStatus;
  terminalId: string;
  avatar: string;
  joinDate?: string;
  lastActive?: string;
  shiftsThisWeek?: number;
  hasPin?: boolean;
}

export interface CreateUserRequest {
  name: string;
  email: string;
  role: UserRole;
  terminalId?: string;
  password: string;
}

export interface UpdateUserRequest {
  name?: string;
  email?: string;
  role?: UserRole;
  terminalId?: string;
}

// ── Zones ─────────────────────────────────────────────────────────────────────
export interface ZoneLayoutShape {
  id: string;
  kind: 'wall' | 'room' | 'bar' | 'stage' | 'dance' | 'label' | 'circle';
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
  color?: string;
  curve?: number;
}

export interface ZoneReportPrinter {
  name?: string | null;
  printerIp: string;
  printerPort?: number | null;
}

export interface ZoneData {
  id: string;
  label: string;
  description: string;
  color: string;
  tableCount: number;
  capacity: number;
  isActive: boolean;
  canvasWidth: number;
  canvasHeight: number;
  layout: ZoneLayoutShape[];
  /** Null when this zone uses its receipt printer or the shared long-report printer. */
  reportPrinter?: ZoneReportPrinter | null;
}

export interface ZonePrinter {
  id: string;
  zoneId: string;
  name: string;
  printerIp: string;
  printerPort: number;
  isDefault: boolean;
  kind?: 'receipt' | 'kitchen' | string;
}

/** Kitchen station catalog (picker) — not the per-category editor list. */
export interface KitchenPrinter {
  id: string;
  name: string;
  printerIp: string;
  printerPort: number;
  /** Categories already linked to this station */
  categoryIds?: string[];
}

export interface CategoryPrinterMapping {
  categoryId: string;
  categoryLabel?: string;
  printers: CategoryKitchenPrinter[];
}

/** Row in GET/PUT /menu/categories/{categoryId}/printers */
export interface CategoryKitchenPrinter {
  id?: string;
  name: string;
  printerIp: string;
  printerPort: number;
  /** [] = all zones. Missing on PUT keeps the saved list. */
  zoneIds?: string[];
}

export interface CategoryPrintersResponse {
  categoryId?: string;
  categoryLabel?: string;
  printers: CategoryKitchenPrinter[];
}

export interface CategoryPrintersSaveRequest {
  printers: CategoryKitchenPrinter[];
}

export interface CreateZonePrinterRequest {
  name: string;
  printerIp: string;
  printerPort: number;
  isDefault?: boolean;
}

export interface CreateZoneKitchenPrinterRequest {
  name: string;
  printerIp: string;
  printerPort: number;
}

export interface UpdateZonePrinterRequest {
  name?: string;
  printerIp?: string;
  printerPort?: number;
  isDefault?: boolean;
}

export interface CreateZoneRequest {
  label: string;
  description: string;
  color: string;
  canvasWidth: number;
  canvasHeight: number;
}

export interface UpdateZoneRequest extends Partial<CreateZoneRequest> {
  isActive?: boolean;
}

// ── Tables ────────────────────────────────────────────────────────────────────
export type TableStatus = 'available' | 'occupied' | 'reserved' | 'bill';
export type TableShape = 'circle' | 'rect' | 'cabana' | 'stool';
export type DepositMethod = 'cash' | 'card' | 'qr';

export interface TableData {
  id: string;
  label: string;
  zone: string;
  status: TableStatus;
  /** Display / legacy list field */
  guests: number;
  /** Preferred API field on PATCH status responses */
  guestCount?: number;
  orderTypeId?: string;
  orderTypeName?: string;
  capacity: number;
  staff: string;
  seatedMinutes: number;
  minSpend?: number;
  orderTotal: number;
  shape: TableShape;
  /** Visual size multiplier. 1 is the default for that shape. */
  scale?: number;
  x: number;
  y: number;
  parentTableId?: string | null;
  splitIndex?: number | null;
  splitGroupId?: string | null;
  bookingId?: string;
  guestName?: string;
  depositAmount?: number;
  depositMethod?: DepositMethod | null;
}

export interface CreateTableRequest {
  label: string;
  zone: string;
  capacity: number;
  shape: TableShape;
  x: number;
  y: number;
  minSpend?: number;
}

export interface TableLayoutUpdate {
  id: string;
  x: number;
  y: number;
  shape?: TableShape;
}

export interface MergeTablesRequest {
  sourceTableId: string;
  targetTableId: string;
}

export interface MergeTablesResponse {
  mergedTableId: string;
  message: string;
  combinedOrderTotal: number;
}

export interface TransferTableRequest {
  sourceTableId: string;
  targetTableId: string;
  staffId: string;
  /** Optional partial line move when backend supports it */
  itemIds?: string[] | null;
}

export interface TransferTableResponse {
  sourceTableId: string;
  targetTableId: string;
  message: string;
  orderTotal?: number;
  sourceTable?: TableData;
  targetTable?: TableData;
}

export interface SplitTableLine {
  itemId: string;
  qty: number;
}

export interface SplitTableShare {
  itemIds?: string[];
  lines?: SplitTableLine[];
}

export interface SplitTableRequest {
  sourceTableId: string;
  staffId?: string;
  splits: SplitTableShare[];
}

export interface SplitTableResponse {
  parentTableId: string;
  sourceTableId: string;
  tables: TableData[];
  message: string;
}

// ── Bookings ──────────────────────────────────────────────────────────────────
export type BookingStatus = 'upcoming' | 'seated' | 'completed' | 'cancelled' | 'no_show';

export interface Booking {
  id: string;
  tableId: string;
  tableLabel?: string;
  zoneId?: string;
  zoneLabel?: string;
  guestName: string;
  phone: string;
  email?: string;
  notes: string;
  partySize: number;
  date: string;
  time: string;
  status: BookingStatus;
  zonePreference?: string;
  reminderEnabled?: boolean;
  depositAmount?: number;
  depositMethod?: DepositMethod | null;
  depositPaidAt?: string;
  orderId?: string;
  seatedAt?: string;
  completedAt?: string;
  createdAt: string;
}

export interface CreateBookingRequest {
  tableId: string;
  guestName: string;
  phone: string;
  email?: string;
  notes?: string;
  partySize: number;
  date: string;
  time: string;
  zonePreference?: string;
  reminderEnabled?: boolean;
  depositAmount?: number;
  depositMethod?: DepositMethod;
}

export interface UpdateBookingRequest extends Partial<CreateBookingRequest> {
  status?: BookingStatus;
}

// ── Stock ─────────────────────────────────────────────────────────────────────
export type StockStatus = 'ok' | 'low' | 'critical';

export interface StockItem {
  id: string;
  name: string;
  category: string;
  unit: string;
  currentStock: number;
  reorderThreshold: number;
  maxStock?: number;
  maxCapacity?: number;
  status?: StockStatus;
  lastUpdated?: string;
  updatedBy?: string;
  costPerUnit?: number;
  sku?: string;
}

export interface UpdateStockCountRequest {
  currentStock: number;
  updatedBy?: string;
  note?: string;
}

export interface BulkStockUpdateRequest {
  updates: Array<{ id: string; currentStock: number }>;
  updatedBy?: string;
  note?: string;
}

export interface StockHistoryEntry {
  id: string;
  stockItemId: string;
  timestamp: string;
  type: 'consumed' | 'restocked' | 'adjusted' | 'reconciled';
  quantity: number;
  previousStock: number;
  newStock: number;
  updatedBy: string;
  note?: string | null;
}

export interface StockReconcileRequest {
  shiftId: string;
  reconciledBy: string;
  note?: string;
  items: Array<{ stockItemId: string; actualCount: number }>;
}

export interface StockReconcileResponse {
  reconciliationId: string;
  shiftId: string;
  reconciledBy: string;
  timestamp: string;
  totalItems: number;
  matchedItems: number;
  varianceItems: number;
  summary: Array<{
    stockItemId: string;
    name: string;
    systemCount: number;
    actualCount: number;
    variance: number;
    newStatus: StockStatus;
  }>;
}

// ── Orders ────────────────────────────────────────────────────────────────────
export type OrderItemStatus = 'Queued' | 'In Prep' | 'Ready' | 'Served' | 'Voided';

/** Inner picks on a SET order line. Null/omitted on ordinary items. */
export interface OrderSetItem {
  menuItemId: string;
  name?: string;
  khmerName?: string | null;
  categoryId?: string;
  categoryType?: MenuCategoryType;
  size?: string;
  qty: number;
  groupNo?: number;
  course?: MenuCourse | null;
}

export interface OrderItem {
  id: string;
  name: string;
  khmerName?: string | null;
  qty: number;
  unitPrice: number;
  status: OrderItemStatus;
  notes?: string;
  size?: string;
  /** Menu catalog id — not the same as order line `id` */
  menuItemId?: string;
  categoryId?: string;
  categoryType?: MenuCategoryType;
  discountAmount?: number;
  discountPercent?: number;
  /** Complimentary send or 100% discount. Catalog unitPrice stays. */
  free?: boolean;
  /** Complimentary units when the API keeps one mixed line (0…qty). */
  freeQty?: number;
  /** SET composition; null for ordinary items. */
  setItems?: OrderSetItem[] | null;
  isSet?: boolean;
  course?: MenuCourse | null;
  voidedByStaffId?: string;
  voidedByStaffName?: string;
  voidedAt?: string;
  voidReason?: string;
}

export interface OrderType {
  id: string;
  name: string;
  sortOrder?: number;
  active?: boolean;
}

export interface TableOrder {
  tableId: string;
  /** Server order id (e.g. "15") — store from GET/POST, not client-generated */
  orderId?: string;
  guestCount?: number;
  orderTypeId?: string;
  orderTypeName?: string;
  /** Shared note copied onto new lines that do not have their own note */
  note?: string;
  items: OrderItem[];
  subtotal: number;
  serviceCharge: number;
  vat: number;
  total: number;
  bookingId?: string;
  guestName?: string;
  /** Prepaid booking deposit. amountDue is before POS discounts. Omitted when none. */
  depositAmount?: number;
  depositMethod?: DepositMethod | null;
  amountDue?: number;
  pendingBill?: {
    kinds?: string[] | null;
    discountTotal?: number | null;
    discountFood?: number | null;
    discountDrink?: number | null;
    discountTotalPercent?: number | null;
    discountFoodPercent?: number | null;
    discountDrinkPercent?: number | null;
    itemDiscounts?: { itemId: string; amount?: number | null; percent?: number | null }[] | null;
    tip?: number | null;
  } | null;
}

/** One cancelled line from GET /api/orders/voids (open and paid orders). */
export interface VoidReportLine {
  id: string;
  orderId?: string;
  /** active = still open, paid = check already closed */
  orderStatus?: string;
  tableId?: string;
  tableLabel?: string;
  name: string;
  khmerName?: string | null;
  qty: number;
  unitPrice: number;
  categoryType?: 'food' | 'drink';
  size?: string;
  voidedByStaffId?: string;
  voidedByStaffName?: string;
  voidedAt?: string;
  voidReason?: string;
}

export interface AddOrderItemsRequest {
  items: Array<{
    menuItemId: string;
    name: string;
    khmerName?: string | null;
    qty: number;
    unitPrice: number;
    categoryId?: string;
    size?: string;
    /** Line note. Replaces the order note for this item only. */
    note?: string;
    notes?: string;
    /** Complimentary kitchen send. Keep catalog unitPrice; do not send 0. */
    free?: boolean;
    /** How many of qty are FREE (0…qty). Backend splits into paid + FREE lines. */
    freeQty?: number;
    /** Choice-group picks for one SET (not multiplied by qty). [] when the chosen group is fixed. Omit for ordinary items. */
    setItems?: Array<{ groupNo: number; menuItemId: string; qty: number; size?: string }>;
    /** Required when pickOneGroup is true. Omit for all-groups SETs and ordinary items. */
    setGroupNo?: number;
    /** starter | main_course | dessert. none clears the default. Omit to use the menu default. */
    course?: MenuCourse | 'none' | null;
  }>;
  /** Staff user id (e.g. u2) — NOT display name */
  staff: string;
  /** Party size — required when opening/seating; send on kitchen send */
  guestCount?: number;
  /** Id or name, for example in-house or Walk In. Omitted keeps the type from when the table was opened. */
  orderTypeId?: string;
  /** Printed under every new item that has no line note of its own */
  note?: string;
}

export interface CategoryPrintJobLine {
  name: string;
  qty: number;
  size?: string;
  unitPrice?: number;
  notes?: string;
}

/** Built on POST /orders/{tableId}/items from category kitchen links */
export interface KitchenPrintJob {
  printerId?: string;
  printerIp: string;
  printerPort: number;
  categoryId?: string;
  categoryLabel: string;
  lines: CategoryPrintJobLine[];
}

/** @deprecated use KitchenPrintJob */
export type CategoryPrintJob = KitchenPrintJob;

export interface AddOrderItemsResponse {
  orderId?: string;
  note?: string;
  addedItems: OrderItem[];
  kdsTicketId: string;
  guestCount?: number;
  kitchenPrintJobs?: KitchenPrintJob[];
  /** @deprecated backend may omit; use kitchenPrintJobs */
  categoryPrintJobs?: KitchenPrintJob[];
}

export interface UpdateOrderItemRequest {
  qty: number;
  /** Replaces this line's note. Send an empty string to clear it. Omit to keep the current note. */
  notes?: string;
}

/** PATCH /orders/{orderId} — send only the fields that change. The order stays paid. */
export interface UpdateClosedOrderRequest {
  method?: 'cash' | 'card' | 'qr' | 'room' | 'ent';
  entType?: EntTypeId;
  cardName?: string | null;
  cardNumber?: string | null;
  tip?: number | null;
  cashTendered?: number | null;
  roomNumber?: string | null;
  note?: string | null;
  guestCount?: number;
  /** Id or name, for example in-house or Walk In. */
  orderTypeId?: string;
  /** Required when the bill was split. */
  paymentId?: string;
  /** ISO time the check was closed. Updates the report closing time. */
  closedAt?: string;
  /** ISO time the check was opened. Updates the report opening time. */
  openedAt?: string;
}

export interface ReopenOrderRequest {
  reason: string;
}

export interface VoidOrderItemRequest {
  reason: string;
  /** Staff user id — required by the API */
  staff: string;
  managerApproval?: string;
  /** Units to cancel. Omit to cancel the whole line. */
  qty?: number;
}

// ── KDS ───────────────────────────────────────────────────────────────────────
export type KDSStatus = 'Queued' | 'In Prep' | 'Ready';

export interface KDSItem {
  id: string;
  name: string;
  khmerName?: string | null;
  qty: number;
  notes?: string;
  priority?: boolean;
}

export interface KDSTicket {
  id: string;
  tableLabel: string;
  zone: string;
  status: KDSStatus;
  items: KDSItem[];
  /** Elapsed minutes since ticket was queued (normalized for display) */
  queuedAt: number;
  staff: string;
  priority?: boolean;
  createdAt?: string;
  elapsedMinutes?: number;
}

// ── Menu ──────────────────────────────────────────────────────────────────────
export type MenuCourse = 'starter' | 'main_course' | 'dessert';

export interface MenuItemSize {
  label: string;
  price: number;
}

/** One pickable / included item inside a SET group. */
export interface MenuSetGroupItem {
  menuItemId: string;
  name?: string;
  khmerName?: string | null;
  categoryId?: string;
  image?: string;
  size?: string;
  qty?: number;
  available?: boolean;
}

/** SET composition. Omit choose = every item is included (fixed). */
export interface MenuSetGroup {
  groupNo?: number;
  label: string;
  choose?: number;
  fixed?: boolean;
  items: MenuSetGroupItem[];
}

export interface ApiMenuItem {
  id: string;
  name: string;
  khmerName?: string | null;
  categoryId: string;
  category: string;
  image?: string;
  description?: string;
  sizes: MenuItemSize[];
  popular?: boolean;
  available?: boolean;
  isSet?: boolean;
  setGroups?: MenuSetGroup[];
  pickOneGroup?: boolean | null;
  /** Default serving course. null = none. Send "none" on PUT to clear. */
  course?: MenuCourse | 'none' | null;
}

export type MenuCategoryType = 'food' | 'drink';

export interface MenuCategory {
  id: string;
  label: string;
  icon: string;
  sortOrder?: number;
  isActive?: boolean;
  categoryType: MenuCategoryType;
}

export interface CreateMenuCategoryRequest {
  id?: string;
  label: string;
  /** Required on POST */
  categoryType: MenuCategoryType;
  icon?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export type UpdateMenuCategoryRequest = Partial<Omit<CreateMenuCategoryRequest, 'categoryType'>> & {
  categoryType?: MenuCategoryType;
};

export interface MenuItem {
  id: string;
  name: string;
  khmerName?: string | null;
  price: number;
  categoryId: string;
  category: string;
  description?: string;
  popular?: boolean;
  image?: string;
  sizes?: MenuItemSize[];
  available?: boolean;
  isSet?: boolean;
  setGroups?: MenuSetGroup[];
  pickOneGroup?: boolean | null;
  course?: MenuCourse | null;
}

// ── Payments ──────────────────────────────────────────────────────────────────
export type PaymentMethod = 'cash' | 'card' | 'qr' | 'room' | 'ent';
export type EntTypeId = 'owner' | 'hod' | 'sale_marketing' | 'photography' | 'jack' | string;

export interface EntType {
  id: EntTypeId;
  label: string;
}

export interface ProcessPaymentRequest {
  tableId: string;
  guestCount?: number;
  method: PaymentMethod;
  /** Required when method is `ent`. Omit for cash / card / qr / room. */
  entType?: EntTypeId;
  /** Card brand when method is card — e.g. Visa, Amex, Master, Union */
  cardName?: string | null;
  /** Terminal / approval transaction reference when method is card */
  cardNumber?: string | null;
  subtotal: number;
  serviceCharge: number;
  vat: number;
  total: number;
  /** Line-item sales subtotals by category type (excludes SC/VAT) — optional, for reports */
  foodSubtotal?: number;
  drinkSubtotal?: number;
  cashTendered?: number | null;
  /**
   * Mixed tenders on one check (2–5 methods). Amounts must sum to the amount due.
   * Cash may send cashTendered greater than amount so the API returns change.
   */
  tenders?: PaymentTender[] | null;
  roomNumber?: string | null;
  /** Guest tip — stored separately, not included in total */
  tip?: number | null;
  /** Bill-wide discount amount. Not added into total by the client — API subtracts it. */
  discountTotal?: number | null;
  /** Food-category discount. Can be combined with drink and bill discounts. */
  discountFood?: number | null;
  /** Drink-category discount. Can be combined with food and bill discounts. */
  discountDrink?: number | null;
  /** Percent off the pre-discount bill total (0–100). Server converts this to money. */
  discountTotalPercent?: number | null;
  /** Percent off the food subtotal (0–100). */
  discountFoodPercent?: number | null;
  /** Percent off the drink subtotal (0–100). */
  discountDrinkPercent?: number | null;
  /** Per-line discounts (By item). Combined with total / food / drink. */
  itemDiscounts?: ItemDiscountLine[] | null;
  /** User id of staff processing payment (e.g. u2) — required for reports */
  staffId?: string;
  cashierId?: string;
}

export interface PaymentTender {
  method: PaymentMethod;
  /** Required on an ENT tender row. */
  entType?: EntTypeId;
  /** Portion of the bill paid with this method */
  amount: number;
  /** Cash handed over (cash only). Change = cashTendered − amount. */
  cashTendered?: number | null;
  roomNumber?: string | null;
  cardName?: string | null;
  cardNumber?: string | null;
  /** True on paid-receipt tenders that are the booking prepaid. Do not POST this. */
  deposit?: boolean;
}

/** One line for By-item discount on POST /api/payments. */
export interface ItemDiscountLine {
  itemId: string;
  /** Fixed $ off this line */
  amount?: number | null;
  /** Percent off this line subtotal (0–100) */
  percent?: number | null;
}

export interface ProcessPaymentResponse {
  paymentId: string;
  orderId?: string;
  tableId: string;
  method: PaymentMethod;
  entType?: EntTypeId;
  methodLabel?: string;
  total: number;
  deposit?: number;
  depositMethod?: DepositMethod | string | null;
  amountDue?: number;
  bookingId?: string;
  change: number;
  receiptUrl: string;
  /** Server ESC/POS to receipt printer succeeded */
  receiptPrinted?: boolean;
  /** When receiptPrinted is false — TCP/IP/port message; not a layout hint */
  receiptPrintMessage?: string;
  /** @deprecated prefer closedAt — kept for legacy rows */
  timestamp: string;
  openedAt?: string;
  closedAt?: string;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  tableLabel?: string;
  zoneLabel?: string;
  discount?: number;
  discountTotal?: number | null;
  discountFood?: number | null;
  discountDrink?: number | null;
  discountItems?: number | null;
  discountTotalPercent?: number | null;
  discountFoodPercent?: number | null;
  discountDrinkPercent?: number | null;
  discountTotalPercentAmount?: number | null;
  discountFoodPercentAmount?: number | null;
  discountDrinkPercentAmount?: number | null;
  subtotal?: number;
  serviceCharge?: number;
  vat?: number;
  cashTendered?: number | null;
  changeAmount?: number;
  roomNumber?: string | null;
  cardName?: string | null;
  cardNumber?: string | null;
  /** Guest tip — not included in total */
  tip?: number | null;
}

/** GET /api/receipts/{paymentId} — payment fields plus line items for preview. */
export interface ReceiptResponse extends ProcessPaymentResponse {
  items?: OrderItem[];
  tenders?: PaymentTender[] | null;
}

/**
 * POST /api/receipts/print
 * - Bill check before payment: send `tableId` and any discount/tip already entered.
 *   Do not send paymentId, method, cardName, cardNumber, cashTendered, or roomNumber.
 * - Reprint after payment: send `paymentId`, not `tableId`.
 */
export interface PrintReceiptRequest {
  tableId?: string;
  paymentId?: string;
  method?: PaymentMethod;
  tip?: number | null;
  discountTotal?: number | null;
  discountFood?: number | null;
  discountDrink?: number | null;
  discountTotalPercent?: number | null;
  discountFoodPercent?: number | null;
  discountDrinkPercent?: number | null;
  itemDiscounts?: ItemDiscountLine[] | null;
  kinds?: string[] | null;
  cashTendered?: number | null;
  roomNumber?: string | null;
  cardName?: string | null;
  cardNumber?: string | null;
  staffId?: string | null;
  foodSubtotal?: number | null;
  drinkSubtotal?: number | null;
}

export interface ReceiptPrinterTarget {
  printerIp?: string;
  printerPort?: number;
  name?: string;
  zoneId?: string;
}

export interface PrintReceiptResponse {
  receipt?: ReceiptResponse;
  receiptPrinter?: ReceiptPrinterTarget | null;
  receiptPrinted?: boolean;
  receiptPrintMessage?: string;
}

/** One guest share for unpaid split bill checks — same amount meaning as payments/split. */
export interface PrintSplitReceiptLine {
  guestLabel: string;
  itemIds: string[];
  /** All-in check total (Equal / By $). Omit for By item to use item-derived totals. */
  amount?: number;
  tip?: number;
}

/** POST /api/receipts/print-split — print unpaid bill checks per guest (no payments). */
export interface PrintSplitReceiptRequest {
  tableId: string;
  staffId?: string;
  /** Zone receipt printer id from GET /zones/{zoneId}/printers */
  printerId?: string;
  printerIp?: string;
  printerPort?: number;
  splits: PrintSplitReceiptLine[];
}

export interface PrintSplitReceiptGuestResult {
  guestLabel: string;
  splitIndex: number;
  splitCount: number;
  subtotal: number;
  serviceCharge: number;
  vat: number;
  tip: number;
  total: number;
  receipt?: ReceiptResponse;
  receiptPrinted?: boolean;
  receiptPrintMessage?: string;
}

export interface PrintSplitReceiptResponse {
  tableId: string;
  orderId?: string;
  tableStatus?: string;
  splits: PrintSplitReceiptGuestResult[];
  receiptPrinter?: ReceiptPrinterTarget | null;
  receiptsPrinted?: number;
  receiptsRequested?: number;
  receiptPrintMessage?: string;
}

export interface SplitPaymentLine {
  guestLabel: string;
  /** Required — each split must include at least one order line id */
  itemIds: string[];
  method: PaymentMethod;
  /** Required when this guest pays with ENT (single method). */
  entType?: EntTypeId;
  /** Final charge (backend stores service/VAT as 0 on splits; amount is treated as final) */
  amount: number;
  cashTendered?: number | null;
  roomNumber?: string | null;
  /** Card brand when method is card — e.g. Visa, Amex, Master, Union */
  cardName?: string | null;
  /** Terminal / approval transaction reference when method is card */
  cardNumber?: string | null;
  /** 2–5 methods for this guest. Omit when the guest uses one method. */
  tenders?: PaymentTender[] | null;
  /** Guest tip for this split — not included in amount */
  tip?: number | null;
  discount?: number;
}

export interface SplitPaymentRequest {
  tableId: string;
  guestCount?: number;
  staffId?: string;
  cashierId?: string;
  splits: SplitPaymentLine[];
}

export interface SplitPaymentResponse {
  orderId?: string;
  splitEventId?: string;
  splitPayments: Array<{
    paymentId: string;
    guestLabel: string;
    amount: number;
    method: PaymentMethod;
    entType?: EntTypeId;
    methodLabel?: string;
    closedAt?: string;
    cardName?: string | null;
    cardNumber?: string | null;
    cashTendered?: number | null;
    change?: number | null;
    tip?: number | null;
    receiptPrinted?: boolean;
    receiptPrintMessage?: string;
  }>;
}

// ── Shift / Cash ──────────────────────────────────────────────────────────────
export interface ShiftSummary {
  shiftId: string;
  openedAt: string;
  cashier: string;
  terminal?: string;
  openingFloat: number;
  cashSales: number;
  cardSales: number;
  qrSales: number;
  roomChargeSales: number;
  entSales: number;
  voids: number;
  discounts: number;
  covers: number;
  transactions?: number;
}

export interface OpenShiftRequest {
  cashierId: string;
  openingFloat: number;
  terminalId: string;
}

export interface CloseShiftRequest {
  countedCash: number;
  notes?: string;
}

export interface CloseShiftResponse {
  shiftId: string;
  closedAt: string;
  totalRevenue: number;
  cashVariance: number;
  reportUrl: string;
}

export interface HourlyRevenue {
  hour: string;
  cash?: number;
  card?: number;
  qr?: number;
  vip?: number;
  bar?: number;
  terrace?: number;
  cabana?: number;
  revenue?: number;
  orders?: number;
}

export interface RecentTransaction {
  id: string;
  tableId?: string;
  tableLabel: string;
  amount: number;
  method: 'Cash' | 'Card' | 'QR' | 'Room' | 'ENT' | string;
  time: string;
  staff: string;
  items?: number;
  covers?: number;
  /** sale | deposit — deposit lines are real tender */
  type?: string;
}

export interface DrawerReconcileRequest {
  shiftId: string;
  denominations: Record<string, number>;
  countedTotal: number;
}

export interface DrawerReconcileResponse {
  expectedCash: number;
  countedCash: number;
  variance: number;
  status: 'balanced' | 'short' | 'over';
}

export interface DrawerCount {
  denomination: string;
  value: number;
  count: number;
}

// ── Manager Dashboard ─────────────────────────────────────────────────────────
export interface ZoneRevenue {
  zone: string;
  revenue: number;
  guests: number;
  tables: number;
  color: string;
}

export interface TopItem {
  name: string;
  category: string;
  qty: number;
  revenue: number;
  freeQty?: number;
  trend?: 'up' | 'down';
}

export interface PaymentBreakdown {
  name: string;
  value: number;
  color?: string;
  /** cash | card | qr | room | ent */
  method?: string;
  /** ENT subtype. Null on the aggregate ENT row. */
  entType?: string | null;
  /** Visa / Amex / Master / Union when method is card */
  cardName?: string | null;
}

export interface HourlyZoneRevenue {
  hour: string;
  vip: number;
  bar: number;
  terrace: number;
  cabana: number;
}

export interface DashboardKpiSummary {
  shiftRevenue: number;
  totalGuests: number;
  avgSpend: number;
  activeTables: number;
  tablesAwaitingBill: number;
  lastUpdated: string;
}

export interface DashboardSummary {
  zoneRevenue?: ZoneRevenue[];
  topItems?: TopItem[];
  paymentBreakdown?: PaymentBreakdown[];
  hourlyData?: HourlyZoneRevenue[];
  activeTables?: number;
  awaitingBill?: number;
}

// ── Roster ────────────────────────────────────────────────────────────────────
export type ShiftType = 'Morning' | 'Afternoon' | 'Evening' | 'Night';
export type AvailabilityStatus = 'available' | 'unavailable' | 'partial';

export interface StaffShift {
  id: string;
  staffId: string;
  staffName: string;
  staffAvatar?: string;
  role: string;
  date: string;
  startTime: string;
  endTime: string;
  zoneId: string;
  shiftType: ShiftType;
  kdsAssigned: boolean;
  notes?: string;
}

export interface CreateShiftRequest {
  staffId: string;
  date: string;
  startTime: string;
  endTime: string;
  zoneId: string;
  shiftType: ShiftType;
  kdsAssigned?: boolean;
  notes?: string;
}

export interface StaffAvailability {
  staffId: string;
  staffName: string;
  role: string;
  preferredZone?: string;
  kdsStation?: string;
  weeklyAvailability: Record<string, AvailabilityStatus>;
}

export interface KdsAssignment {
  staffId: string;
  staffName: string;
  kdsStation: string;
  zone: string;
}

// ── Analytics ─────────────────────────────────────────────────────────────────
export type AnalyticsRange = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

export interface AnalyticsHourlyRevenue {
  hour: string;
  revenue: number;
  orders: number;
}

export interface AnalyticsTopItem {
  name: string;
  menuItemId?: string;
  size?: string | null;
  category: string;
  qty: number;
  revenue: number;
  /** Complimentary pieces still counted in qty. */
  freeQty?: number;
}

export interface AnalyticsSoldItemsResponse {
  from?: string;
  to?: string;
  itemCount?: number;
  totalQty?: number;
  foodQty?: number;
  drinkQty?: number;
  freeQty?: number;
  foodSales?: number;
  drinkSales?: number;
  items: AnalyticsTopItem[];
  freeItems?: AnalyticsTopItem[];
  entQty?: number;
  /** SET rows only. Money is only in setSales, not foodSales/drinkSales. */
  sets?: AnalyticsTopItem[];
  setQty?: number;
  setSales?: number;
}

export interface AnalyticsTableTurnover {
  zoneId?: string;
  zone: string;
  avgMinutes: number;
  turns: number;
  revenue: number;
}

/** Dated zone totals from /analytics/summary or /analytics/zone-revenue */
export interface AnalyticsZoneRevenue {
  zoneId: string;
  zone: string;
  revenue: number;
  orders: number;
  tablesWithSales: number;
}

export interface AnalyticsRevenueSeriesZone {
  zoneId: string;
  zone: string;
  revenue: number;
  orders: number;
}

/** Bucket from GET /analytics/revenue-series */
export interface AnalyticsRevenueSeriesPoint {
  key: string;
  label: string;
  revenue: number;
  orders: number;
  byZone?: AnalyticsRevenueSeriesZone[];
}

export type AnalyticsGranularity = 'hour' | 'day' | 'week' | 'month' | 'year';

export interface AnalyticsStaffPerformance {
  staffId: string;
  name: string;
  role: UserRole;
  orders: number;
  revenue: number;
  avgOrderValue: number;
  covers: number;
}

export interface AnalyticsTransaction {
  id: string;
  paymentId?: string;
  orderId?: string;
  tableId: string;
  tableLabel: string;
  zoneId?: string;
  zoneLabel?: string;
  /** Some backends send zone slug/label as `zone` */
  zone?: string;
  amount: number;
  method: 'Cash' | 'Card' | 'QR' | 'Room' | string;
  entType?: string | null;
  methodLabel?: string;
  /** Close / pay time — same as closedAt when backend sends it */
  time: string;
  openedAt?: string;
  closedAt?: string;
  staffId: string;
  staffName: string;
  items?: number;
  foodSubtotal?: number;
  drinkSubtotal?: number;
  cardName?: string | null;
  cardNumber?: string | null;
  cashTendered?: number | null;
  changeAmount?: number | null;
  roomNumber?: string | null;
  tenderGroupId?: string | null;
  splitGroupId?: string | null;
  deposit?: number;
  depositMethod?: string | null;
  amountDue?: number;
}

export interface AnalyticsTransactionSplitPart {
  guestLabel: string;
  method: string;
  entType?: string | null;
  methodLabel?: string;
  amount: number;
  itemIds?: string[];
  paymentId?: string;
  cardName?: string | null;
  cardNumber?: string | null;
}

export interface AnalyticsTransactionMergeInfo {
  sourceTableId: string;
  sourceTableLabel: string;
  targetTableId: string;
  targetTableLabel: string;
  mergedAt: string;
  mergedByStaffId?: string;
  mergedByName?: string;
}

/** One table merge event on the order (order detail + payment detail). */
export interface OrderMergeRecord {
  sourceTableId?: string;
  sourceTableLabel?: string;
  targetTableId?: string;
  targetTableLabel?: string;
  mergedAt?: string;
  time?: string;
  itemsMoved?: number;
  itemCount?: number;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  mergedByStaffId?: string;
  mergedByName?: string;
}

/** One split-bill session on the order (may include multiple payment ids). */
export interface OrderSplitSession {
  splitCount?: number;
  count?: number;
  total?: number;
  paymentIds?: string[];
  splitAt?: string;
  time?: string;
  closedAt?: string;
}

/** Table transfer event on the order (from `table_transfer_events`). */
export interface OrderTransferRecord {
  sourceTableId?: string;
  sourceTableLabel?: string;
  targetTableId?: string;
  targetTableLabel?: string;
  transferredAt?: string;
  time?: string;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  guests?: number;
}

/** Full payment/order detail — analytics transaction + orders/details + legacy payments */
export interface AnalyticsTransactionDetail {
  paymentId: string;
  orderId?: string;
  tableSessionId?: string;
  shiftId?: string;
  tableId: string;
  tableLabel: string;
  status?: string;
  itemCount?: number;
  zoneId?: string;
  zoneLabel?: string;
  orderTypeId?: string;
  orderTypeName?: string;
  type?: string;
  method: string;
  entType?: string | null;
  methodLabel?: string;
  amount: number;
  total?: number;
  subtotal?: number;
  serviceCharge?: number;
  vat?: number;
  discount?: number;
  discountTotal?: number | null;
  discountFood?: number | null;
  discountDrink?: number | null;
  discountItems?: number | null;
  discountTotalPercent?: number | null;
  discountFoodPercent?: number | null;
  discountDrinkPercent?: number | null;
  discountTotalPercentAmount?: number | null;
  discountFoodPercentAmount?: number | null;
  discountDrinkPercentAmount?: number | null;
  /** Party size — prefer guestCount from API */
  guestCount?: number;
  covers?: number;
  openedAt?: string;
  closedAt?: string;
  durationMinutes?: number;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  /** Server / staff who opened the table check */
  openedByStaffId?: string;
  openedByStaffName?: string;
  openedByStaffRole?: string;
  cashierId?: string;
  cashierName?: string;
  roomNumber?: string | null;
  /** Card brand when method is card */
  cardName?: string | null;
  /** Terminal / approval transaction reference when method is card */
  cardNumber?: string | null;
  /** Guest tip — not included in total/amount */
  tip?: number | null;
  cashTendered?: number | null;
  changeAmount?: number;
  legacyPayment?: boolean;
  time?: string;
  split?: AnalyticsTransactionSplitPart[] | null;
  merge?: AnalyticsTransactionMergeInfo | null;
  hasMerge?: boolean;
  hasSplit?: boolean;
  hasTransfer?: boolean;
  merges?: OrderMergeRecord[];
  splits?: OrderSplitSession[];
  transfers?: OrderTransferRecord[];
  items?: OrderItem[];
  /** Persisted at pay time — preferred for food/drink report when line items lack menu ids */
  foodSubtotal?: number;
  drinkSubtotal?: number;
  payments?: OrderDetailsPayment[];
  receiptUrl?: string;
  deposit?: number;
  depositMethod?: string | null;
  amountDue?: number;
}

export interface OrderDetailsPayment {
  paymentId: string;
  type?: string;
  guestLabel?: string;
  method: string;
  entType?: string | null;
  methodLabel?: string;
  amount: number;
  /** Display time — prefers closedAt */
  time: string;
  paidAt?: string;
  closedAt?: string;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  cardName?: string | null;
  cardNumber?: string | null;
  tip?: number | null;
  change?: number | null;
  cashTendered?: number | null;
  roomNumber?: string | null;
  tenderGroupId?: string | null;
  tableId?: string | null;
  zoneId?: string | null;
  zoneLabel?: string | null;
  covers?: number | null;
  orderId?: string | null;
  subtotal?: number | null;
  serviceCharge?: number | null;
  vat?: number | null;
  discount?: number | null;
  discountTotal?: number | null;
  discountFood?: number | null;
  discountDrink?: number | null;
  discountItems?: number | null;
  splitIndex?: number | null;
  splitCount?: number | null;
  splitItemIds?: string[] | null;
  deposit?: number | null;
  depositMethod?: string | null;
  amountDue?: number | null;
}

export interface OrderDetailsResponse {
  orderId?: string;
  tableId: string;
  tableLabel?: string;
  zoneLabel?: string;
  status?: string;
  covers?: number;
  orderTypeId?: string;
  orderTypeName?: string;
  openedAt?: string;
  closedAt?: string;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  paymentId?: string;
  method?: string;
  entType?: string | null;
  methodLabel?: string;
  roomNumber?: string | null;
  cardName?: string | null;
  cardNumber?: string | null;
  tip?: number | null;
  cashTendered?: number | null;
  changeAmount?: number;
  legacyPayment?: boolean;
  subtotal: number;
  serviceCharge: number;
  vat: number;
  total: number;
  discount?: number;
  items: OrderItem[];
  payments?: OrderDetailsPayment[];
  deposit?: number;
  depositMethod?: string | null;
  amountDue?: number;
  bookingId?: string;
  guestName?: string;
  merge?: AnalyticsTransactionMergeInfo | null;
  split?: AnalyticsTransactionSplitPart[] | null;
  hasMerge?: boolean;
  hasSplit?: boolean;
  hasTransfer?: boolean;
  merges?: OrderMergeRecord[];
  splits?: OrderSplitSession[];
  transfers?: OrderTransferRecord[];
}

export interface AnalyticsSummary {
  totalRevenue: number;
  totalOrders: number;
  avgOrderValue: number;
  totalCovers: number;
  /** Money, excludes FREE. Prefer over mixed revenue for food/drink mix. */
  foodSales?: number;
  drinkSales?: number;
  foodQty?: number;
  drinkQty?: number;
  freeQty?: number;
  /** Distinct sold items in range. topItems[] is a preview (default 10). */
  soldItemCount?: number;
  hourlyRevenue: AnalyticsHourlyRevenue[];
  topItems: AnalyticsTopItem[];
  tableTurnover: AnalyticsTableTurnover[];
  staffPerformance: AnalyticsStaffPerformance[];
  /** Dated tender mix — prefer over client txn aggregation */
  paymentBreakdown?: PaymentBreakdown[];
  /** Dated zone totals — one row per active zone (may include $0) */
  zoneRevenue?: AnalyticsZoneRevenue[];
}

export interface AnalyticsQueryParams {
  range?: AnalyticsRange;
  from?: string;
  to?: string;
  /** IANA timezone; backend defaults to venue config (Asia/Bangkok) */
  timezone?: string;
  /** Optional zone filter */
  zoneId?: string;
  /** Series bucket size for revenue-series / hourly-revenue */
  granularity?: AnalyticsGranularity;
  limit?: number;
  /** GET /analytics/top-items — full list. Prefer /analytics/sold-items. */
  all?: boolean;
  staffId?: string;
}

// ── Staff PIN ─────────────────────────────────────────────────────────────────
export interface SetPinRequest {
  pin: string;
}

export interface VerifyPinRequest {
  pin: string;
}

export interface PinVerifyResponse {
  success?: boolean;
  valid?: boolean;
  staffId?: string;
  name?: string;
  role?: UserRole;
  message?: string;
}

// ── Notifications ─────────────────────────────────────────────────────────────
export type NotificationType = 'stock' | 'order' | 'booking' | 'system';
export type NotificationPriority = 'critical' | 'warning' | 'info' | 'success' | 'high';

export interface AppNotification {
  id: string;
  type: NotificationType;
  priority: NotificationPriority;
  title: string;
  message: string;
  timestamp?: string;
  createdAt?: string;
  read: boolean;
  meta?: string;
}

export interface UnreadCountResponse {
  total: number;
  stock: number;
  order: number;
  booking: number;
  system: number;
}

// ── Admin Config ──────────────────────────────────────────────────────────────
export interface VenueConfig {
  serviceCharge: number | string;
  vatRate: number | string;
  currency: string;
  currencySymbol: string;
  /** IANA venue timezone — e.g. Asia/Bangkok */
  timezone?: string;
  printerIp: string;
  printerPort: number | string;
  /** Office printer for the long sales report. Guest receipts stay on the zone printer. */
  reportPrinterName?: string;
  reportPrinterIp?: string;
  reportPrinterPort?: number | string;
  houseRules: string;
  receiptHeader: string;
  receiptFooter: string;
}

export interface PrintLongReportRequest {
  printerName?: string;
  printerIp?: string;
  printerPort?: number;
  range?: 'today' | 'yesterday' | '7d' | '30d' | 'custom';
  from?: string;
  to?: string;
  timezone?: string;
  zoneId?: string;
}

export interface PrintLongReportResponse {
  printerName?: string;
  printerIp: string;
  printerPort: number;
  period: string;
  totalRevenue: number;
  totalOrders: number;
  itemLines: number;
  checks: number;
  printed: boolean;
  message: string;
}

/** POST /api/analytics/item-summary/print — same from/to/range as the reports page. Never {}. */
export interface PrintItemSummaryRequest {
  printerName?: string;
  printerIp?: string;
  printerPort?: number;
  range?: 'today' | 'yesterday' | '7d' | '30d' | 'custom';
  from?: string;
  to?: string;
  date?: string;
  timezone?: string;
  zoneId?: string;
}

export interface PrintItemSummaryLine {
  name: string;
  qty: number;
  category?: string;
  freeQty?: number;
}

export interface PrintItemSummaryResponse {
  printerName?: string;
  printerIp?: string;
  printerPort?: number;
  businessDate?: string;
  from?: string;
  to?: string;
  range?: string;
  items?: PrintItemSummaryLine[];
  freeItems?: PrintItemSummaryLine[];
  totalQty?: number;
  foodQty?: number;
  drinkQty?: number;
  freeQty?: number;
  freeFoodQty?: number;
  freeDrinkQty?: number;
  printed: boolean;
  message: string;
  entQty?: number;
  /** SET name + charged qty. Free sets are freeQty on the same row, not in qty. */
  sets?: PrintItemSummaryLine[];
  setQty?: number;
}

export interface PrinterTestResponse {
  connected: boolean;
  message: string;
  printerIp?: string;
  printerPort?: number;
  printerId?: string;
  /** Round-trip ms when backend measures a real TCP connect */
  latencyMs?: number;
}

export type AuditAction = string;

export interface AuditVoidItem {
  id: string;
  orderId: string;
  orderStatus: string;
  tableId: string;
  tableLabel: string;
  name: string;
  khmerName: string | null;
  qty: number;
  unitPrice: number;
  categoryType: string | null;
  size: string | null;
  voidedByStaffId: string | null;
  voidedByStaffName: string | null;
  voidedAt: string;
  voidReason: string | null;
}

export interface AuditLog {
  id: string;
  action: AuditAction | string;
  at: string;
  staffId?: string | null;
  staffName?: string | null;
  staffRole?: string | null;
  orderId?: string | null;
  tableId?: string | null;
  tableLabel?: string | null;
  summary?: string | null;
  beforeJson?: string | null;
  afterJson?: string | null;
  voidItem?: AuditVoidItem | null;
}

export interface AuditLogQuery {
  from?: string;
  to?: string;
  timezone?: string;
  action?: AuditAction | string;
  orderId?: string;
  staffId?: string;
  q?: string;
  deletesOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface AuditLogPage {
  items: AuditLog[];
  total: number;
  page: number;
  pageSize: number;
}
