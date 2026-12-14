import type { QueryResult } from 'pg';
import type { Room, RoomStatus } from '../entities/Room.js';
import type { Booking } from '../contracts/RoomServiceV1.js';

/**
 * Data access for the `rooms` table and the read-only view over the shared
 * `bookings` table (Q6). All SQL is parameterized (NFR2.11.1); no string
 * concatenation anywhere — the `ORDER BY name` is a fixed column, never
 * client-controlled.
 */

/** The minimal executor surface a query needs (a `pg.Pool`, a `pg.PoolClient`, or a transaction-bound client). */
export interface QueryExecutor {
  query(text: string, values?: unknown[]): Promise<QueryResult>;
}

/** Fields accepted when creating a room. `status` always starts as `active` (WF2.3). */
export interface NewRoom {
  readonly name: string;
  readonly capacity: number;
  readonly location: string;
}

/** Fields accepted by an update (BR2.7 subset; `status` drives re-activation/deactivation). */
export interface RoomUpdate {
  readonly name?: string;
  readonly capacity?: number;
  readonly location?: string;
  readonly status?: RoomStatus;
}

/** One page of the active-room catalog plus the total active count (WF2.1, FR3.6 pagination envelope). */
export interface RoomPage {
  readonly rooms: readonly Room[];
  readonly total: number;
}

/**
 * Room repository (WF2.1–WF2.5, BR2.3, BR2.4, BR2.9).
 *
 * Methods that participate in a write transaction accept an optional
 * {@link QueryExecutor} so the BR2.3 name check and the insert run inside one
 * transaction (NFR3.3); when omitted, the shared pool is used.
 */
export interface RoomRepository {
  /**
   * Active rooms ordered by name, one page (`LIMIT`/`OFFSET` from clamped
   * pagination, NFR2.11.2) plus the total active count (FR3.6).
   */
  listActive(page: number, pageSize: number, executor?: QueryExecutor): Promise<RoomPage>;

  /** Active room by id; `null` for an unknown or deactivated room (BR2.5, BR2.8). */
  findActiveById(roomId: string, executor?: QueryExecutor): Promise<Room | null>;

  /** Room by id including deactivated rows — the write paths' lookup (BR2.8, re-activation Q2). */
  findById(roomId: string, executor?: QueryExecutor): Promise<Room | null>;

  /** Inserts a room with status `active` and a database-generated UUID id. */
  insert(room: NewRoom, executor?: QueryExecutor): Promise<Room>;

  /** Applies a partial update to a room (fixed column whitelist). Returns the updated room. */
  update(roomId: string, update: RoomUpdate, executor?: QueryExecutor): Promise<Room>;

  /** Soft-deletes: sets `status = 'deactivated'`; the row is never removed (WF2.5). */
  softDeactivate(roomId: string, executor?: QueryExecutor): Promise<void>;

  /**
   * The active room whose trimmed, lowercased name matches, or `null`
   * (BR2.3 check, run inside the write transaction, NFR3.3).
   */
  findActiveByNameNormalized(
    name: string,
    executor?: QueryExecutor,
  ): Promise<Room | null>;

  /**
   * Every booking on the room with `end_time > now` — any booking that has
   * not ended yet, started or not (BR2.4, Q3). Reads the shared `bookings`
   * table (Q6).
   */
  findUnendedBookings(roomId: string, now: Date, executor?: QueryExecutor): Promise<Booking[]>;

  /**
   * Confirmed bookings on the room overlapping `[start, end)` end-exclusively:
   * `status = 'confirmed' AND end_time > start AND start_time < end`
   * (BR2.9, FR3.6). Reads the shared `bookings` table (Q6).
   */
  findConfirmedBookingsInRange(
    roomId: string,
    start: Date,
    end: Date,
    executor?: QueryExecutor,
  ): Promise<Booking[]>;

  /**
   * Runs `work` inside one database transaction (BEGIN/COMMIT, ROLLBACK on
   * throw) so validation reads and the write are atomic (NFR3.3).
   */
  transaction<T>(work: (executor: QueryExecutor) => Promise<T>): Promise<T>;
}

/** Maps a `rooms` row to the Room entity. */
export function mapRoomRow(row: Record<string, unknown>): Room {
  return {
    roomId: row['room_id'] as string,
    name: row['name'] as string,
    capacity: row['capacity'] as number,
    location: row['location'] as string,
    status: row['status'] as RoomStatus,
  };
}

/** Maps a shared `bookings` row to the Contract 2 Booking view (Q6). */
export function mapBookingRow(row: Record<string, unknown>): Booking {
  return {
    bookingId: row['booking_id'] as string,
    roomId: row['room_id'] as string,
    userId: row['user_id'] as string,
    startTime: new Date(row['start_time'] as string),
    endTime: new Date(row['end_time'] as string),
    status: row['status'] as 'confirmed' | 'cancelled',
  };
}
