import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startIntegrationDb, type IntegrationDb } from './helpers/db.js';

/**
 * Booking data-model tests (plan Step 4, BR1.3, BR1.4, BR1.5, BR2.3, FR3.5,
 * FR3.6) against real PostgreSQL via Testcontainers — no query mocking. The
 * migration under test is `006_create_booking_tables`, applied by the shared
 * helper before any test runs.
 */

let db: IntegrationDb;

beforeAll(async () => {
  db = await startIntegrationDb();
});

afterAll(async () => {
  await db.teardown();
});

beforeEach(async () => {
  await db.client.query(
    'TRUNCATE bookings, holidays RESTART IDENTITY CASCADE;',
  );
});

/** A future Monday 09:00 UTC (a business day under the seeded default config). */
function mondayMorning(hour: number, minute = 0): Date {
  const base = new Date(Date.UTC(2027, 0, 4, hour, minute)); // 2027-01-04 is a Monday
  if (base.getTime() < Date.now()) {
    throw new Error('test fixture date is in the past');
  }
  return base;
}

async function insertBooking(params: {
  roomId?: string;
  userId?: string;
  start: Date;
  end: Date;
  status?: 'confirmed' | 'cancelled';
  idempotencyKey?: string;
}): Promise<void> {
  await db.client.query(
    `INSERT INTO bookings (room_id, user_id, start_time, end_time, status, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6);`,
    [
      params.roomId ?? '11111111-1111-4111-8111-111111111111',
      params.userId ?? '22222222-2222-4222-8222-222222222222',
      params.start,
      params.end,
      params.status ?? 'confirmed',
      params.idempotencyKey ?? crypto.randomUUID(),
    ],
  );
}

describe('booking data model (migration 006)', () => {
  it('creates the tables and the seeded singleton config rows (FR3.2, FR3.6)', async () => {
    const tables = await db.client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_name IN ('bookings','business_hours_config','holidays','rate_limit_config');`,
    );
    expect(tables.rowCount).toBe(4);

    const businessHours = await db.client.query(
      `SELECT days, start_time, end_time, timezone FROM business_hours_config
       WHERE config_key = 'business-hours';`,
    );
    expect(businessHours.rows[0]).toEqual({
      days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
      start_time: '08:00',
      end_time: '18:00',
      timezone: 'UTC',
    });

    const rateLimit = await db.client.query(
      `SELECT requests_per_minute, window_seconds FROM rate_limit_config
       WHERE config_key = 'rate-limit';`,
    );
    expect(rateLimit.rows[0]).toEqual({ requests_per_minute: 10, window_seconds: 60 });
  });

  it('rejects two overlapping confirmed bookings for the same room via the exclusion constraint (BR1.3)', async () => {
    await insertBooking({ start: mondayMorning(9), end: mondayMorning(10) });
    await expect(
      insertBooking({ start: mondayMorning(9, 30), end: mondayMorning(10, 30) }),
    ).rejects.toMatchObject({ code: '23P01' });
  });

  it('allows adjacent bookings — end == start is end-exclusive, not an overlap (BR1.4)', async () => {
    await insertBooking({ start: mondayMorning(9), end: mondayMorning(10) });
    await expect(
      insertBooking({ start: mondayMorning(10), end: mondayMorning(11) }),
    ).resolves.toBeUndefined();
  });

  it('frees the slot of a cancelled booking — cancelled rows never block (BR2.3)', async () => {
    await insertBooking({ start: mondayMorning(9), end: mondayMorning(10) });
    await db.client.query(
      `UPDATE bookings SET status = 'cancelled' WHERE start_time = $1;`,
      [mondayMorning(9)],
    );
    await expect(
      insertBooking({ start: mondayMorning(9), end: mondayMorning(10) }),
    ).resolves.toBeUndefined();
  });

  it('rejects a duplicate idempotency_key via the unique index (BR1.5)', async () => {
    const key = '44444444-4444-4444-8444-444444444444';
    await insertBooking({ start: mondayMorning(9), end: mondayMorning(10), idempotencyKey: key });
    await expect(
      insertBooking({
        start: mondayMorning(11),
        end: mondayMorning(12),
        idempotencyKey: key,
      }),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('enforces minute precision and range validity on stored times (FR3.2)', async () => {
    const withSeconds = new Date(mondayMorning(9).getTime() + 30_000);
    await expect(
      insertBooking({ start: withSeconds, end: mondayMorning(10) }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      insertBooking({ start: mondayMorning(10), end: mondayMorning(10) }),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('holds holiday dates with their names on the holiday calendar (FR3.5, BR4.3)', async () => {
    await db.client.query(
      `INSERT INTO holidays (holiday_date, name) VALUES ($1, $2);`,
      ['2027-01-04', 'Workshop holiday'],
    );
    const holidays = await db.client.query(
      `SELECT holiday_date::text AS date, name FROM holidays WHERE holiday_date = $1;`,
      ['2027-01-04'],
    );
    expect(holidays.rows[0]).toEqual({ date: '2027-01-04', name: 'Workshop holiday' });
  });
});
