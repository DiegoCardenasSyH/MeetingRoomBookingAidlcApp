import type { Room, RoomStatus } from '../entities/Room.js';
import {
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  ROOM_LOCATION_MAX_LENGTH,
  ROOM_NAME_MAX_LENGTH,
} from '../entities/Room.js';
import type { NewRoom, RoomRepository, RoomUpdate } from '../repositories/RoomRepository.js';
import type { Booking } from '../contracts/RoomServiceV1.js';
import {
  RoomDeactivationBlockedError,
  RoomNameConflictError,
  RoomNotFoundError,
  RoomValidationError,
} from '../errors/RoomErrors.js';

/**
 * RoomService — the RoomUnit's business logic (WF2.3–WF2.6, BR2.3–BR2.9).
 *
 * Error taxonomy: {@link RoomValidationError} (400, BR2.7),
 * {@link RoomNameConflictError} (409, BR2.3/BR2.6),
 * {@link RoomDeactivationBlockedError} (409 with the blocking list, BR2.4),
 * {@link RoomNotFoundError} (404, BR2.8/BR2.5). Database errors propagate —
 * they are surfaced to the caller, never swallowed (NFR3.3.2, Construction
 * guardrails).
 */

/** Fields accepted by create; `status` always starts as `active` (WF2.3). */
export interface CreateRoomInput {
  readonly name: string;
  readonly capacity: number;
  readonly location: string;
}

/** Fields accepted by update; all optional (WF2.4). */
export interface UpdateRoomInput {
  readonly name?: string;
  readonly capacity?: number;
  readonly location?: string;
  readonly status?: RoomStatus;
}

/** Constructor dependencies. `now` is the injected clock for the BR2.4 "has not ended yet" comparison. */
export interface RoomServiceDependencies {
  readonly roomRepository: RoomRepository;
  readonly now?: () => Date;
}

/** Validates one BR2.7 string field into `issues` (empty when valid); returns the trimmed value. */
function validateTrimmedString(value: unknown, field: 'name' | 'location', issues: string[]): string {
  if (typeof value !== 'string') {
    issues.push(`${field} is required`);
    return '';
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    issues.push(`${field} must be non-empty`);
    return trimmed;
  }
  const maxLength = field === 'name' ? ROOM_NAME_MAX_LENGTH : ROOM_LOCATION_MAX_LENGTH;
  if (trimmed.length > maxLength) {
    issues.push(`${field} must be at most ${maxLength} characters`);
  }
  return trimmed;
}

/** Validates the capacity rule into `issues` (empty when valid); returns the value when valid. */
function validateCapacity(value: unknown, issues: string[]): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    issues.push('capacity must be an integer');
    return Number.NaN;
  }
  if (value < ROOM_CAPACITY_MIN || value > ROOM_CAPACITY_MAX) {
    issues.push(`capacity must be between ${ROOM_CAPACITY_MIN} and ${ROOM_CAPACITY_MAX}`);
    return Number.NaN;
  }
  return value;
}

/** Validates a full create body (BR2.7), collecting every issue (AC2.3.2), and returns the normalized (trimmed) input. */
function validateCreateInput(input: CreateRoomInput): NewRoom {
  const issues: string[] = [];
  const name = validateTrimmedString(input.name, 'name', issues);
  const capacity = validateCapacity(input.capacity, issues);
  const location = validateTrimmedString(input.location, 'location', issues);
  if (issues.length > 0) {
    throw new RoomValidationError(issues);
  }
  return { name, capacity, location };
}

export class RoomService {
  private readonly roomRepository: RoomRepository;
  private readonly now: () => Date;

  constructor(deps: RoomServiceDependencies) {
    this.roomRepository = deps.roomRepository;
    this.now = deps.now ?? (() => new Date());
  }

  /**
   * WF2.3 — creates a room: validate (BR2.7) → active-name check (BR2.3) →
   * insert, all inside one transaction with the uniqueness check backed by
   * the partial unique index (NFR3.3).
   */
  async create(input: CreateRoomInput): Promise<Room> {
    const validated = validateCreateInput(input);
    return this.roomRepository.transaction(async (executor) => {
      const duplicate = await this.roomRepository.findActiveByNameNormalized(
        validated.name,
        executor,
      );
      if (duplicate) {
        throw new RoomNameConflictError(validated.name);
      }
      return this.roomRepository.insert(validated, executor);
    });
  }

  /**
   * WF2.4 — updates a room: lookup (BR2.8) → field validation (BR2.7) →
   * re-activation name check (BR2.6) → deactivation precondition (BR2.4 when
   * the body sets status: deactivated) → update. Any transition into
   * `active` re-runs the BR2.3 name check (functional-spec transition rules).
   */
  async update(roomId: string, input: UpdateRoomInput): Promise<Room> {
    const room = await this.roomRepository.findById(roomId);
    if (!room) {
      throw new RoomNotFoundError();
    }

    const hasName = input.name !== undefined;
    const hasCapacity = input.capacity !== undefined;
    const hasLocation = input.location !== undefined;
    const hasStatus = input.status !== undefined;
    if (!hasName && !hasCapacity && !hasLocation && !hasStatus) {
      throw new RoomValidationError(['At least one field is required']);
    }

    const issues: string[] = [];
    const nextName = hasName ? validateTrimmedString(input.name, 'name', issues) : room.name;
    const nextCapacity = hasCapacity ? validateCapacity(input.capacity, issues) : room.capacity;
    const nextLocation = hasLocation
      ? validateTrimmedString(input.location, 'location', issues)
      : room.location;
    if (issues.length > 0) {
      throw new RoomValidationError(issues);
    }
    const nextStatus = hasStatus ? (input.status as RoomStatus) : room.status;

    const reactivating = nextStatus === 'active' && room.status !== 'active';
    // BR2.3 applies when a write sets the name, and on any transition into
    // active (BR2.6). The room's own row is not a collision.
    if (hasName || reactivating) {
      const duplicate = await this.roomRepository.findActiveByNameNormalized(nextName);
      if (duplicate && duplicate.roomId !== room.roomId) {
        throw new RoomNameConflictError(nextName);
      }
    }

    // Deactivate-via-PUT shares BR2.4 with WF2.5 (functional-spec WF2.4 step 6).
    if (nextStatus === 'deactivated' && room.status !== 'deactivated') {
      const blocking = await this.roomRepository.findUnendedBookings(room.roomId, this.now());
      if (blocking.length > 0) {
        throw new RoomDeactivationBlockedError(toBlockingList(blocking));
      }
    }

    const update: RoomUpdate = {
      ...(hasName ? { name: nextName } : {}),
      ...(hasCapacity ? { capacity: nextCapacity } : {}),
      ...(hasLocation ? { location: nextLocation } : {}),
      ...(hasStatus ? { status: nextStatus } : {}),
    };
    return this.roomRepository.update(room.roomId, update);
  }

  /**
   * WF2.5 — deactivates a room (soft delete): lookup among active rooms
   * (BR2.8; a deactivated room is already hidden, BR2.5) → unended-bookings
   * precondition (BR2.4, injected clock) → set `deactivated`.
   */
  async deactivate(roomId: string): Promise<void> {
    const room = await this.roomRepository.findActiveById(roomId);
    if (!room) {
      throw new RoomNotFoundError();
    }
    const blocking = await this.roomRepository.findUnendedBookings(room.roomId, this.now());
    if (blocking.length > 0) {
      throw new RoomDeactivationBlockedError(toBlockingList(blocking));
    }
    await this.roomRepository.softDeactivate(room.roomId);
  }

  /**
   * Contract 2 — all active rooms (BR2.5). An empty catalog is an empty
   * array, never an error (NFR3.5); database errors still propagate (fail
   * loud, Construction guardrails). The catalog is pilot-scale (≤10 active
   * rooms, performance-design.md), so one clamped page returns it fully.
   */
  async getRooms(): Promise<Room[]> {
    const page = await this.roomRepository.listActive(1, 1000);
    return [...page.rooms];
  }

  /**
   * Contract 2 — confirmed bookings on the room overlapping `[start, end)`
   * end-exclusively (BR2.9, FR3.6), read from the shared `bookings` table
   * (Q6). An unknown roomId or a range with no matches yields an empty
   * array; database errors propagate (NFR3.3.2).
   */
  async getBookings(roomId: string, start: Date, end: Date): Promise<Booking[]> {
    return this.roomRepository.findConfirmedBookingsInRange(roomId, start, end);
  }
}

/** Maps repository bookings to the AC2.5.2 blocking list (IDs and time ranges). */
function toBlockingList(bookings: readonly Booking[]) {
  return bookings.map((booking) => ({
    bookingId: booking.bookingId,
    startTime: booking.startTime,
    endTime: booking.endTime,
  }));
}
