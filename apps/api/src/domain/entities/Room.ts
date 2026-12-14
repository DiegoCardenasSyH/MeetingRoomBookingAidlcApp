/**
 * Room entity — u2-room (RoomUnit) (entities.md, ENT-Room).
 *
 * A bookable meeting room in the catalog. Soft-deleted via
 * `status: 'deactivated'`; never removed from the database. The name is
 * unique among ACTIVE rooms, compared case-insensitively after trimming
 * (Q1) — that rule lives in the write path (BR2.3) and the partial unique
 * index (migration 004), not in this shape.
 */

/** Lifecycle status of a room. Transitions: active → deactivated → active (re-activation, Q2); nothing else. */
export type RoomStatus = 'active' | 'deactivated';

/** A bookable meeting room (entities.md source of truth). */
export interface Room {
  /** System-generated unique identifier (UUID v4); immutable. */
  readonly roomId: string;
  /** 1–100 chars, non-empty after trim; unique among active rooms (BR2.3). */
  readonly name: string;
  /** 1–1000 seats (Q5). */
  readonly capacity: number;
  /** 1–200 chars, non-empty after trim. */
  readonly location: string;
  /** `active` rooms are visible everywhere; `deactivated` rooms are hidden (BR2.5). */
  readonly status: RoomStatus;
}

/** Field limits fixed by BR2.7 / entities.md — the complete validation set (Q5). */
export const ROOM_NAME_MAX_LENGTH = 100;
export const ROOM_LOCATION_MAX_LENGTH = 200;
export const ROOM_CAPACITY_MIN = 1;
export const ROOM_CAPACITY_MAX = 1000;
