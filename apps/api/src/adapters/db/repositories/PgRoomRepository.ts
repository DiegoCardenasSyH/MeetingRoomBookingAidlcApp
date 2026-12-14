import type { Pool, PoolClient } from 'pg';
import type {
  NewRoom,
  QueryExecutor,
  RoomPage,
  RoomRepository,
  RoomUpdate,
} from '../../../domain/repositories/RoomRepository.js';
import { mapBookingRow, mapRoomRow } from '../../../domain/repositories/RoomRepository.js';
import type { Room } from '../../../domain/entities/Room.js';
import type { Booking } from '../../../domain/contracts/RoomServiceV1.js';

/** Columns the update path may touch — a fixed whitelist, never client-controlled (NFR2.11.1). */
const UPDATABLE_COLUMNS = ['name', 'capacity', 'location', 'status'] as const;

/**
 * PostgreSQL implementation of {@link RoomRepository}. Every statement is
 * parameterized (NFR2.11.1). Write-path methods accept an optional executor so
 * the BR2.3 name check and the write run inside one transaction (NFR3.3);
 * reads ride the shared pool created by the composition root (D-1).
 */
export class PgRoomRepository implements RoomRepository {
  constructor(private readonly pool: Pool) {}

  async listActive(page: number, pageSize: number, executor?: QueryExecutor): Promise<RoomPage> {
    const db = executor ?? this.pool;
    const offset = (page - 1) * pageSize;
    const rows = await db.query(
      `SELECT room_id, name, capacity, location, status
       FROM rooms
       WHERE status = 'active'
       ORDER BY name
       LIMIT $1 OFFSET $2;`,
      [pageSize, offset],
    );
    const totalResult = await db.query(
      `SELECT count(*)::int AS total FROM rooms WHERE status = 'active';`,
    );
    return {
      rooms: rows.rows.map((row) => mapRoomRow(row)),
      total: (totalResult.rows[0]?.total as number | undefined) ?? 0,
    };
  }

  async findActiveById(roomId: string, executor?: QueryExecutor): Promise<Room | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT room_id, name, capacity, location, status
       FROM rooms
       WHERE room_id = $1 AND status = 'active'
       LIMIT 1;`,
      [roomId],
    );
    const row = result.rows[0];
    return row ? mapRoomRow(row) : null;
  }

  async findById(roomId: string, executor?: QueryExecutor): Promise<Room | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT room_id, name, capacity, location, status
       FROM rooms
       WHERE room_id = $1
       LIMIT 1;`,
      [roomId],
    );
    const row = result.rows[0];
    return row ? mapRoomRow(row) : null;
  }

  async insert(room: NewRoom, executor?: QueryExecutor): Promise<Room> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `INSERT INTO rooms (name, capacity, location)
       VALUES ($1, $2, $3)
       RETURNING room_id, name, capacity, location, status;`,
      [room.name, room.capacity, room.location],
    );
    return mapRoomRow(result.rows[0] as Record<string, unknown>);
  }

  async update(roomId: string, update: RoomUpdate, executor?: QueryExecutor): Promise<Room> {
    const db = executor ?? this.pool;
    // Fixed column whitelist; every value parameterized (NFR2.11.1).
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const column of UPDATABLE_COLUMNS) {
      const value = update[column as keyof RoomUpdate];
      if (value !== undefined) {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      }
    }
    values.push(roomId);
    const result = await db.query(
      `UPDATE rooms SET ${sets.join(', ')}
       WHERE room_id = $${values.length}
       RETURNING room_id, name, capacity, location, status;`,
      values,
    );
    return mapRoomRow(result.rows[0] as Record<string, unknown>);
  }

  async softDeactivate(roomId: string, executor?: QueryExecutor): Promise<void> {
    const db = executor ?? this.pool;
    await db.query(`UPDATE rooms SET status = 'deactivated' WHERE room_id = $1;`, [roomId]);
  }

  async findActiveByNameNormalized(
    name: string,
    executor?: QueryExecutor,
  ): Promise<Room | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT room_id, name, capacity, location, status
       FROM rooms
       WHERE status = 'active' AND lower(btrim(name)) = lower(btrim($1))
       LIMIT 1;`,
      [name],
    );
    const row = result.rows[0];
    return row ? mapRoomRow(row) : null;
  }

  async findUnendedBookings(
    roomId: string,
    now: Date,
    executor?: QueryExecutor,
  ): Promise<Booking[]> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT booking_id, room_id, user_id, start_time, end_time, status
       FROM bookings
       WHERE room_id = $1 AND end_time > $2
       ORDER BY start_time;`,
      [roomId, now],
    );
    return result.rows.map((row) => mapBookingRow(row));
  }

  async findConfirmedBookingsInRange(
    roomId: string,
    start: Date,
    end: Date,
    executor?: QueryExecutor,
  ): Promise<Booking[]> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT booking_id, room_id, user_id, start_time, end_time, status
       FROM bookings
       WHERE room_id = $1
         AND status = 'confirmed'
         AND end_time > $2
         AND start_time < $3
       ORDER BY start_time;`,
      [roomId, start, end],
    );
    return result.rows.map((row) => mapBookingRow(row));
  }

  async transaction<T>(work: (executor: QueryExecutor) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
