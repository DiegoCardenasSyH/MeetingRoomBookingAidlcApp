import type {
  NewRoom,
  QueryExecutor,
  RoomPage,
  RoomRepository,
  RoomUpdate,
} from '../../../src/domain/repositories/RoomRepository.js';
import type { Room } from '../../../src/domain/entities/Room.js';
import type { Booking } from '../../../src/domain/contracts/RoomServiceV1.js';
import { RoomNotFoundError } from '../../../src/domain/errors/RoomErrors.js';

/**
 * In-memory RoomRepository fake shared by the unit tests (no database). The
 * service logic and HTTP mapping are under test; query behaviour itself is
 * covered by the Testcontainers integration tests.
 */
export class FakeRoomRepository implements RoomRepository {
  readonly rooms = new Map<string, Room>();
  /** Bookings returned by findUnendedBookings, keyed by room id. */
  unendedBookings = new Map<string, Booking[]>();
  /** Bookings returned by findConfirmedBookingsInRange, keyed by room id. */
  confirmedInRange = new Map<string, Booking[]>();
  /** When set, findConfirmedBookingsInRange rejects with this error (error propagation). */
  rangeError: Error | null = null;

  async listActive(page: number, pageSize: number, _executor?: QueryExecutor): Promise<RoomPage> {
    const active = [...this.rooms.values()]
      .filter((room) => room.status === 'active')
      .sort((a, b) => a.name.localeCompare(b.name));
    const start = (page - 1) * pageSize;
    return {
      rooms: active.slice(start, start + pageSize),
      total: active.length,
    };
  }

  async findActiveById(roomId: string): Promise<Room | null> {
    const room = this.rooms.get(roomId) ?? null;
    return room && room.status === 'active' ? room : null;
  }

  async findById(roomId: string): Promise<Room | null> {
    return this.rooms.get(roomId) ?? null;
  }

  async insert(room: NewRoom): Promise<Room> {
    const created: Room = {
      roomId: crypto.randomUUID(),
      name: room.name,
      capacity: room.capacity,
      location: room.location,
      status: 'active',
    };
    this.rooms.set(created.roomId, created);
    return created;
  }

  async update(roomId: string, update: RoomUpdate): Promise<Room> {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new RoomNotFoundError();
    }
    const updated: Room = {
      ...room,
      ...(update.name !== undefined ? { name: update.name } : {}),
      ...(update.capacity !== undefined ? { capacity: update.capacity } : {}),
      ...(update.location !== undefined ? { location: update.location } : {}),
      ...(update.status !== undefined ? { status: update.status } : {}),
    };
    this.rooms.set(roomId, updated);
    return updated;
  }

  async softDeactivate(roomId: string): Promise<void> {
    const room = this.rooms.get(roomId);
    if (room) {
      this.rooms.set(roomId, { ...room, status: 'deactivated' });
    }
  }

  async findActiveByNameNormalized(name: string): Promise<Room | null> {
    const normalized = name.trim().toLowerCase();
    for (const room of this.rooms.values()) {
      if (room.status === 'active' && room.name.trim().toLowerCase() === normalized) {
        return room;
      }
    }
    return null;
  }

  async findUnendedBookings(roomId: string, now: Date): Promise<Booking[]> {
    return (this.unendedBookings.get(roomId) ?? []).filter(
      (candidate) => candidate.endTime.getTime() > now.getTime(),
    );
  }

  async findConfirmedBookingsInRange(roomId: string): Promise<Booking[]> {
    if (this.rangeError) {
      throw this.rangeError;
    }
    return this.confirmedInRange.get(roomId) ?? [];
  }

  async transaction<T>(work: (executor: QueryExecutor) => Promise<T>): Promise<T> {
    return work({ query: async () => ({ rows: [], rowCount: 0 }) as never });
  }
}
