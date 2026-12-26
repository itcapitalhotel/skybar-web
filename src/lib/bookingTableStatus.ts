import type { Booking, TableStatus } from '@/lib/api/types';

function bookingDay(b: Booking): string {
  return String(b.date ?? '').slice(0, 10);
}

export function localDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getReservedTableIds(bookings: Booking[], forDate = localDateString()): Set<string> {
  return new Set(
    bookings
      .filter((b) => b.status === 'upcoming' && bookingDay(b) === forDate)
      .map((b) => b.tableId),
  );
}

export function tableHasUpcomingBooking(
  bookings: Booking[],
  tableId: string,
  forDate = localDateString(),
): boolean {
  return bookings.some(
    (b) => b.tableId === tableId && b.status === 'upcoming' && bookingDay(b) === forDate,
  );
}

function reservedViewMatches<T extends { id: string; status: TableStatus }>(prev: T, source: T): boolean {
  if (prev.status !== 'reserved' || prev.id !== source.id) return false;
  const fields = ['label', 'zone', 'guests', 'capacity', 'staff', 'seatedMinutes', 'minSpend', 'orderTotal', 'shape', 'scale', 'x', 'y', 'guestName', 'depositAmount', 'depositMethod', 'bookingId'] as const;
  return fields.every((key) => (prev as Record<string, unknown>)[key] === (source as Record<string, unknown>)[key]);
}

function bookingForTable(bookings: Booking[], tableId: string, forDate: string): Booking | undefined {
  const rows = bookings.filter(
    (b) => b.tableId === tableId
      && bookingDay(b) === forDate
      && (b.status === 'upcoming' || b.status === 'seated'),
  );
  return rows.find((b) => b.status === 'seated') ?? rows[0];
}

function withBookingGuest<T extends {
  id: string;
  guestName?: string;
  depositAmount?: number;
  depositMethod?: string | null;
  bookingId?: string;
}>(table: T, booking?: Booking): T {
  if (!booking) return table;
  const guestName = table.guestName || booking.guestName;
  const depositAmount = Number(table.depositAmount) > 0
    ? table.depositAmount
    : (Number(booking.depositAmount) || 0);
  const depositMethod = table.depositMethod || booking.depositMethod || undefined;
  const bookingId = table.bookingId || booking.id;
  if (
    guestName === table.guestName
    && depositAmount === table.depositAmount
    && depositMethod === table.depositMethod
    && bookingId === table.bookingId
  ) {
    return table;
  }
  return { ...table, guestName, depositAmount, depositMethod, bookingId };
}

/**
 * Show booked tables as reserved when the API table is still `available`.
 * `cache` keeps the same reserved object across refreshes so unchanged tables
 * are not redrawn.
 */
export function applyBookingStatus<T extends {
  id: string;
  status: TableStatus;
  guestName?: string;
  depositAmount?: number;
  depositMethod?: string | null;
  bookingId?: string;
}>(
  tables: T[],
  bookings: Booking[],
  forDate = localDateString(),
  cache?: Map<string, T>,
): T[] {
  const reservedIds = getReservedTableIds(bookings, forDate);
  const next = tables.map((t) => {
    const booking = bookingForTable(bookings, t.id, forDate);
    const withGuest = withBookingGuest(t, booking);
    if (t.status === 'available' && reservedIds.has(t.id)) {
      const prev = cache?.get(t.id);
      const view = { ...withGuest, status: 'reserved' as const };
      if (prev && reservedViewMatches(prev, view)) return prev;
      cache?.set(t.id, view);
      return view;
    }
    if (cache?.has(t.id)) cache.delete(t.id);
    return withGuest;
  });
  if (cache) {
    for (const id of [...cache.keys()]) {
      if (!reservedIds.has(id)) cache.delete(id);
    }
  }
  if (next.every((row, index) => row === tables[index])) return tables;
  return next;
}
