import type {
  BookingListParams,
  BookingPage,
  BookingRepository,
  NewBooking,
} from '../../../src/domain/repositories/BookingRepository.js';
import type { QueryExecutor } from '../../../src/domain/repositories/RoomRepository.js';
import type { Booking } from '../../../src/domain/entities/Booking.js';

/**
 * In-memory BookingRepository fake for the domain and API unit tests. The
 * transaction stages writes and commits them only when `work` resolves —
 * the same all-or-nothing shape the BR4.1 same-transaction audit relies on.
 */
export class FakeBookingRepository implements BookingRepository {
  readonly store = new Map<string, Booking>();
  /** Bookings as seen inside an open transaction (staged until commit). */
  private staged: Booking[] = [];
  private inTransaction = false;

  insertCalls = 0;
  cancelCalls = 0;
  /** Parameters of the most recent listBookings call (pagination-clamp assertions). */
  lastListParams: BookingListParams | null = null;

  async findById(bookingId: string, executor?: QueryExecutor): Promise<Booking | null> {
    const view = this.view(executor);
    return view.find((booking) => booking.bookingId === bookingId) ?? null;
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
    executor?: QueryExecutor,
  ): Promise<Booking | null> {
    const view = this.view(executor);
    return view.find((booking) => booking.idempotencyKey === idempotencyKey) ?? null;
  }

  async insertBooking(booking: NewBooking, _executor?: QueryExecutor): Promise<Booking> {
    this.insertCalls += 1;
    const row: Booking = {
      bookingId: crypto.randomUUID(),
      roomId: booking.roomId,
      userId: booking.userId,
      startTime: booking.startTime,
      endTime: booking.endTime,
      status: 'confirmed',
      idempotencyKey: booking.idempotencyKey,
      cancellationReason: null,
      createdAt: new Date(),
    };
    if (this.inTransaction) {
      this.staged.push(row);
    } else {
      this.store.set(row.bookingId, row);
    }
    return row;
  }

  async cancelBooking(
    bookingId: string,
    reason: string | undefined,
    executor?: QueryExecutor,
  ): Promise<Booking | null> {
    this.cancelCalls += 1;
    const view = this.view(executor);
    const index = view.findIndex((booking) => booking.bookingId === bookingId);
    if (index === -1) {
      return null;
    }
    const updated: Booking = {
      ...view[index]!,
      status: 'cancelled',
      cancellationReason: view[index]!.cancellationReason ?? reason ?? null,
    };
    if (this.inTransaction) {
      this.staged[index] = updated;
    } else {
      this.store.set(bookingId, updated);
    }
    return updated;
  }

  async listBookings(
    params: BookingListParams,
    executor?: QueryExecutor,
  ): Promise<BookingPage> {
    this.lastListParams = params;
    const view = this.view(executor);
    const scoped = params.userId
      ? view.filter((booking) => booking.userId === params.userId)
      : params.filterUserId
        ? view.filter((booking) => booking.userId === params.filterUserId)
        : view;
    const pageSize = Math.min(Math.max(params.pageSize, 1), 100);
    const page = Math.max(params.page, 1);
    const start = (page - 1) * pageSize;
    return {
      bookings: scoped.slice(start, start + pageSize),
      total: scoped.length,
    };
  }

  async countBookings(
    params: Omit<BookingListParams, 'page' | 'pageSize'>,
  ): Promise<number> {
    const view = [...this.store.values()];
    const scoped = params.userId
      ? view.filter((booking) => booking.userId === params.userId)
      : params.filterUserId
        ? view.filter((booking) => booking.userId === params.filterUserId)
        : view;
    return scoped.length;
  }

  async transaction<T>(work: (executor: QueryExecutor) => Promise<T>): Promise<T> {
    this.inTransaction = true;
    this.staged = [...this.store.values()];
    try {
      const result = await work({ query: async () => ({ rows: [], rowCount: 0 }) } as unknown as QueryExecutor);
      // Commit: replace the store with the staged view.
      this.store.clear();
      for (const booking of this.staged) {
        this.store.set(booking.bookingId, booking);
      }
      return result;
    } finally {
      // Rollback semantics: staged writes are discarded when `work` throws.
      this.inTransaction = false;
      this.staged = [];
    }
  }

  /** The visible rows: staged inside a transaction, committed otherwise. */
  private view(_executor?: QueryExecutor): Booking[] {
    return this.inTransaction ? this.staged : [...this.store.values()];
  }
}
