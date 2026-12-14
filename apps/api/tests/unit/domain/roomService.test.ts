import { describe, expect, it, vi } from 'vitest';
import { RoomService } from '../../../src/domain/services/RoomService.js';
import type { Booking } from '../../../src/domain/contracts/RoomServiceV1.js';
import {
  RoomDeactivationBlockedError,
  RoomNameConflictError,
  RoomNotFoundError,
  RoomValidationError,
} from '../../../src/domain/errors/RoomErrors.js';
import { FakeRoomRepository } from '../helpers/fakeRoomRepository.js';

/**
 * RoomService unit tests (plan Step 8, Minimal strategy: one test per
 * requirement behaviour). No database — the RoomRepository is stubbed; the
 * service logic under test is the BR2.3/BR2.4/BR2.6 rule ordering and the
 * domain error mapping. The clock is injected (BR2.4 "has not ended yet").
 */

function booking(id: string, startIso: string, endIso: string): Booking {
  return {
    bookingId: id,
    roomId: 'room-1',
    userId: 'emp-100',
    startTime: new Date(startIso),
    endTime: new Date(endIso),
    status: 'confirmed',
  };
}

function makeService(repo: FakeRoomRepository, now = new Date('2026-12-14T12:00:00Z')) {
  return new RoomService({ roomRepository: repo, now: () => now });
}

describe('RoomService — create (WF2.3)', () => {
  it('creates an active room with the trimmed fields on the happy path', async () => {
    const repo = new FakeRoomRepository();
    const service = makeService(repo);

    const room = await service.create({
      name: '  Board Room A  ',
      capacity: 12,
      location: '  Floor 2, West wing  ',
    });

    expect(room.status).toBe('active');
    expect(room.name).toBe('Board Room A');
    expect(room.location).toBe('Floor 2, West wing');
    expect(room.capacity).toBe(12);
  });

  it('rejects a duplicate active name case-insensitively with the 409 domain error (BR2.3, AC2.3.3)', async () => {
    const repo = new FakeRoomRepository();
    await repo.insert({ name: 'Board Room A', capacity: 10, location: 'Floor 1' });
    const service = makeService(repo);

    await expect(
      service.create({ name: '  board ROOM a ', capacity: 5, location: 'Floor 3' }),
    ).rejects.toBeInstanceOf(RoomNameConflictError);
  });

  it('rejects invalid fields with the 400 domain error listing every issue (BR2.7, AC2.3.2)', async () => {
    const repo = new FakeRoomRepository();
    const service = makeService(repo);

    const attempt = () =>
      service.create({ name: '   ', capacity: 0, location: 'x'.repeat(201) });

    await expect(attempt).rejects.toBeInstanceOf(RoomValidationError);
    const error = (await attempt().catch((caught: unknown) => caught)) as RoomValidationError;
    expect(error.issues).toContain('name must be non-empty');
    expect(error.issues).toContain('capacity must be between 1 and 1000');
    expect(error.issues).toContain('location must be at most 200 characters');
  });
});

describe('RoomService — deactivate (WF2.5)', () => {
  it('refuses deactivation with a 409 domain error carrying the blocking list (BR2.4, AC2.5.2)', async () => {
    const repo = new FakeRoomRepository();
    const room = await repo.insert({ name: 'Board Room A', capacity: 10, location: 'Floor 1' });
    repo.unendedBookings.set(room.roomId, [
      booking('bk-1', '2026-12-14T11:30:00Z', '2026-12-14T12:30:00Z'),
    ]);
    const service = makeService(repo); // now = 12:00, booking in progress

    const attempt = () => service.deactivate(room.roomId);
    await expect(attempt).rejects.toBeInstanceOf(RoomDeactivationBlockedError);
    const error = (await attempt().catch(
      (caught: unknown) => caught,
    )) as RoomDeactivationBlockedError;
    expect(error.blockingBookings).toEqual([
      {
        bookingId: 'bk-1',
        startTime: new Date('2026-12-14T11:30:00Z'),
        endTime: new Date('2026-12-14T12:30:00Z'),
      },
    ]);
    // The room must still be active: the refusal is not a partial write.
    expect((await repo.findById(room.roomId))?.status).toBe('active');
  });

  it('deactivates when no booking has not ended yet, and the room disappears from reads (BR2.4, BR2.5)', async () => {
    const repo = new FakeRoomRepository();
    const room = await repo.insert({ name: 'Board Room A', capacity: 10, location: 'Floor 1' });
    repo.unendedBookings.set(room.roomId, [
      booking('bk-ended', '2026-12-13T09:00:00Z', '2026-12-13T10:00:00Z'),
    ]);
    const service = makeService(repo);

    await service.deactivate(room.roomId);

    expect((await repo.findById(room.roomId))?.status).toBe('deactivated');
    expect(await repo.findActiveById(room.roomId)).toBeNull();
  });

  it('throws the 404 domain error for an unknown room id (BR2.8)', async () => {
    const repo = new FakeRoomRepository();
    const service = makeService(repo);
    await expect(service.deactivate(crypto.randomUUID())).rejects.toBeInstanceOf(
      RoomNotFoundError,
    );
  });
});

describe('RoomService — update (WF2.4)', () => {
  it('rejects re-activating a deactivated room whose name collides with an active room (BR2.6, BR2.3)', async () => {
    const repo = new FakeRoomRepository();
    const holder = await repo.insert({ name: 'Board Room A', capacity: 10, location: 'Floor 1' });
    const deactivated = await repo.insert({ name: 'Old Name', capacity: 4, location: 'Floor 2' });
    await repo.update(deactivated.roomId, { status: 'deactivated' });
    const service = makeService(repo);

    await expect(
      service.update(deactivated.roomId, { status: 'active', name: holder.name }),
    ).rejects.toBeInstanceOf(RoomNameConflictError);
    // Not re-activated by the refused write.
    expect((await repo.findById(deactivated.roomId))?.status).toBe('deactivated');
  });

  it('applies a partial update to an active room without re-running the name check on unchanged names', async () => {
    const repo = new FakeRoomRepository();
    const room = await repo.insert({ name: 'Board Room A', capacity: 10, location: 'Floor 1' });
    const service = makeService(repo);
    const spy = vi.spyOn(repo, 'findActiveByNameNormalized');

    const updated = await service.update(room.roomId, { capacity: 20 });

    expect(updated.capacity).toBe(20);
    expect(updated.name).toBe('Board Room A');
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('RoomService — Contract 2 reads (WF2.6)', () => {
  it('getRooms returns an empty array for an empty catalog, never an error (NFR3.5, AC2.1.3)', async () => {
    const service = makeService(new FakeRoomRepository());
    expect(await service.getRooms()).toEqual([]);
  });

  it('getBookings returns an empty array for an unknown room and propagates database errors (BR2.9, NFR3.3.2)', async () => {
    const repo = new FakeRoomRepository();
    const service = makeService(repo);

    expect(
      await service.getBookings(
        crypto.randomUUID(),
        new Date('2026-12-14T10:00:00Z'),
        new Date('2026-12-14T11:00:00Z'),
      ),
    ).toEqual([]);

    repo.rangeError = new Error('connection refused');
    await expect(
      service.getBookings(
        'room-1',
        new Date('2026-12-14T10:00:00Z'),
        new Date('2026-12-14T11:00:00Z'),
      ),
    ).rejects.toThrow('connection refused');
  });
});
