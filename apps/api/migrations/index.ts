import type { QueryResult } from 'pg';
import * as migration001 from './001_create_users.js';
import * as migration002 from './002_create_refresh_tokens.js';
import * as migration003 from './003_create_audit_logs.js';
import * as migration005 from './005_create_audit_log.js';
import * as migration004 from './004_create_rooms.js';
import * as migration006 from './006_create_booking_tables.js';
import * as migration007 from './007_user_id_text.js';

/** The minimal client surface migrations use (works with both PoolClient and pg.Client in tests). */
export interface MigrationClient {
  query(text: string): Promise<QueryResult>;
}

/** One ordered database migration. */
export interface Migration {
  readonly id: string;
  up(client: MigrationClient): Promise<void>;
  down(client: MigrationClient): Promise<void>;
}

/** All migrations in strict application order. */
export const migrations: readonly Migration[] = [
  migration001,
  migration002,
  migration003,
  migration005,
  migration004,
  migration006,
  migration007,
];
