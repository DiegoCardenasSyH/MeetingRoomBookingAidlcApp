import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startIntegrationDb, type IntegrationDb } from './helpers/db.js';
import { PgRoomRepository } from '../../src/adapters/db/repositories/PgRoomRepository.js';

/**
 * Room repository integration tests (plan Step 6) against real PostgreSQL 16
 * via Testcontainers — no query mocking. The shared `bookings` table is owned
 * by u4-booking and does not exist yet in production; these tests create a
 * minimal test-only copy of it (same columns RoomUnit reads, Q6) so the
 * BR2.4/BR2.9 read paths can be exercised. Rows are removed between tests.
 */
describe('PgRoomRepository', () => {
  let db: IntegrationDb;
  let pool: pg.Pool;
  let rooms: PgRoomRepository;

  beforeAll(async () => {
    db = await startIntegrationDb();
    pool = new pg.Pool({ ...db.connectionParams, max: 5 });
    rooms = new PgRoomRepository(pool);
    // Test-only bookings table (production schema owned by u4-booking).
    await db.client.query(`
      CREATE TABLE IF NOT EXISTS bookings (
        booking_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id     UUID        NOT NULL REFERENCES rooms(room_id),
        user_id     TEXT        NOT NULL,
        start_time  TIMESTAMPTZ NOT NULL,
        end_time    TIMESTAMPTZ NOT NULL,
        status      TEXT        NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
  });

  beforeEach(async () => {
    await db.truncateAll();
    await db.client.query('DELETE FROM bookings;');
  });

  afterEach(async () => {
    await db.client.query('DELETE FROM bookings;');
    await db.truncateAll();
  });

  afterAll(async () => {
    await pool.end();
    await db.teardown();
  });

  async function insertRoom(name: string, status: 'active' | 'deactivated' = 'active') {
    const result = await db.client.query(
      `INSERT INTO rooms (name, capacity, location, status)
       VALUES ($1, 10, 'Floor 1', $2) RETURNING room_id, name, capacity, location, status;`,
      [name, status],
    );
    return result.rows[0] as Record<string, unknown>;
  }

  async function insertBooking(
    roomId: string,
    start: Date,
    end: Date,
    status: 'confirmed' | 'cancelled' = 'confirmed',
  ) {
    await db.client.query(
      // user_id is a UUID since u4-booking owns the production bookings table
      // (migration 006); the previous test-only table had no type constraint.
      `INSERT INTO bookings (room_id, user_id, start_time, end_time, status)
       VALUES ($1, '22222222-2222-4222-8222-222222222222', $2, $3, $4);`,
      [roomId, start, end, status],
    );
  }

  it('lists active rooms ordered by name with correct pagination and total', async () => {
    await insertRoom('Zebra Room');
    await insertRoom('Alpha Room');
    await insertRoom('Mid Room');
    await insertRoom('Hidden Room', 'deactivated');

    const page1 = await rooms.listActive(1, 2);
    expect(page1.rooms.map((room) => room.name)).toEqual(['Alpha Room', 'Mid Room']);
    expect(page1.total).toBe(3);

    const beyondLast = await rooms.listActive(4, 2);
    expect(beyondLast.rooms).toEqual([]);
    expect(beyondLast.total).toBe(3);
  });

  it('finds active rooms by normalized name, case-insensitively and trimmed, ignoring deactivated rows (BR2.3)', async () => {
    const active = await insertRoom('Board Room A');
    await insertRoom('board room a', 'deactivated');

    const hit = await rooms.findActiveByNameNormalized('  BOARD room a  ');
    expect(hit).not.toBeNull();
    expect(hit?.roomId).toBe(active.room_id);

    const miss = await rooms.findActiveByNameNormalized('no such room');
    expect(miss).toBeNull();
  });

  it('unended-bookings query includes in-progress and future bookings and excludes ended ones (BR2.4)', async () => {
    const room = await insertRoom('Board Room A');
    const roomId = room.room_id as string;
    const now = new Date('2026-12-14T12:00:00Z');
    // Ended yesterday: must not block.
    await insertBooking(roomId, new Date('2026-12-13T09:00:00Z'), new Date('2026-12-13T10:00:00Z'));
    // In progress right now (started, not ended): blocks (Q3).
    await insertBooking(roomId, new Date('2026-12-14T11:30:00Z'), new Date('2026-12-14T12:30:00Z'));
    // Future: blocks.
    await insertBooking(roomId, new Date('2026-12-15T09:00:00Z'), new Date('2026-12-15T10:00:00Z'));

    const blocking = await rooms.findUnendedBookings(roomId, now);
    expect(blocking).toHaveLength(2);
    expect(blocking.map((booking) => booking.startTime.getTime()).sort((a, b) => a - b)).toEqual([
      new Date('2026-12-14T11:30:00Z').getTime(),
      new Date('2026-12-15T09:00:00Z').getTime(),
    ]);
  });

  it('confirmed-overlap query is end-exclusive: touching boundaries and cancelled bookings do not overlap (BR2.9)', async () => {
    const room = await insertRoom('Board Room B');
    const roomId = room.room_id as string;
    const rangeStart = new Date('2026-12-14T10:00:00Z');
    const rangeEnd = new Date('2026-12-14T11:00:00Z');
    // Ends exactly at range start: excluded (end-exclusive).
    await insertBooking(roomId, new Date('2026-12-14T09:00:00Z'), rangeStart);
    // Starts exactly at range end: excluded (end-exclusive).
    await insertBooking(roomId, rangeEnd, new Date('2026-12-14T12:00:00Z'));
    // Overlaps the range: included. Mutually adjacent to the other included
    // booking (u4-booking's exclusion constraint permits adjacency).
    await insertBooking(roomId, new Date('2026-12-14T10:00:00Z'), new Date('2026-12-14T10:30:00Z'));
    await insertBooking(roomId, new Date('2026-12-14T10:30:00Z'), new Date('2026-12-14T11:00:00Z'));
    // Overlaps but cancelled: excluded.
    await insertBooking(
      roomId,
      new Date('2026-12-14T10:30:00Z'),
      new Date('2026-12-14T10:45:00Z'),
      'cancelled',
    );

    const overlapping = await rooms.findConfirmedBookingsInRange(roomId, rangeStart, rangeEnd);
    expect(overlapping).toHaveLength(2);
    for (const booking of overlapping) {
      expect(booking.status).toBe('confirmed');
    }
  });
});
