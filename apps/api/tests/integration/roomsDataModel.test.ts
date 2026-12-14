import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startIntegrationDb, type IntegrationDb } from './helpers/db.js';

/**
 * Room data-model integration tests (plan Step 4) against real PostgreSQL 16
 * via Testcontainers. They assert the schema produced by migration 004: the
 * `rooms` table, its CHECK constraints and the partial unique index that
 * enforces BR2.3 (active-room names unique, case-insensitive, trimmed).
 */
describe('rooms data model (migration 004)', () => {
  let db: IntegrationDb;

  beforeAll(async () => {
    db = await startIntegrationDb();
  });

  afterEach(async () => {
    await db.truncateAll();
  });

  afterAll(async () => {
    await db.teardown();
  });

  async function insertRoom(name: string, status: 'active' | 'deactivated' = 'active') {
    return db.client.query(
      `INSERT INTO rooms (name, capacity, location, status)
       VALUES ($1, 10, 'Floor 2', $2) RETURNING room_id;`,
      [name, status],
    );
  }

  it('creates the rooms table with the partial unique index on normalized active names', async () => {
    const table = await db.client.query(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
       WHERE table_name = 'rooms' ORDER BY ordinal_position;`,
    );
    const columns = table.rows.map((row) => row.column_name as string);
    expect(columns).toEqual(['room_id', 'name', 'capacity', 'location', 'status']);

    const index = await db.client.query(
      `SELECT indexdef FROM pg_indexes
       WHERE tablename = 'rooms' AND indexname = 'rooms_active_name_normalized_unique';`,
    );
    const definition = index.rows[0]?.indexdef as string | undefined;
    expect(definition).toBeDefined();
    // pg stores the definition in normalized form: expressions get explicit
    // casts and the predicate is parenthesized.
    expect(definition).toContain('lower(btrim((name)::text))');
    expect(definition).toContain("(status = 'active'::text)");
  });

  it('rejects a second active room whose name matches case-insensitively after trimming (BR2.3)', async () => {
    await insertRoom('Board Room A');
    await expect(insertRoom('  board room a  ')).rejects.toThrow(
      /duplicate key value.*rooms_active_name_normalized_unique/is,
    );
  });

  it('allows a deactivated room to hold a name that matches an active room (BR2.3: only active names collide)', async () => {
    await insertRoom('Board Room A');
    // Same normalized name, deactivated status: the partial index does not apply.
    const result = await insertRoom('board room a', 'deactivated');
    expect(result.rowCount).toBe(1);
  });

  it('keeps re-activation collisions correct: activating a deactivated room collides only against active rooms', async () => {
    const held = await insertRoom('Board Room A'); // active
    const deactivated = await insertRoom('board room a', 'deactivated');
    const roomId = deactivated.rows[0]?.room_id as string;

    // Re-activating while the name is held by an active room violates the index…
    await expect(
      db.client.query(`UPDATE rooms SET status = 'active' WHERE room_id = $1;`, [roomId]),
    ).rejects.toThrow(/rooms_active_name_normalized_unique/);

    // …and once the active holder is deactivated, re-activation succeeds.
    const heldId = held.rows[0]?.room_id as string;
    await db.client.query(`UPDATE rooms SET status = 'deactivated' WHERE room_id = $1;`, [heldId]);
    const reactivated = await db.client.query(
      `UPDATE rooms SET status = 'active' WHERE room_id = $1 RETURNING room_id;`,
      [roomId],
    );
    expect(reactivated.rowCount).toBe(1);
  });
});
