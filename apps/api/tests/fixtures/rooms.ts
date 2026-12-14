import type { Room } from '../../src/domain/entities/Room.js';
import type { Booking } from '../../src/domain/contracts/RoomServiceV1.js';

/**
 * Room fixtures (unit-test instructions, Test data management): active and
 * deactivated rooms, plus blocking and ended bookings for BR2.4.
 */

export const testRooms: readonly Room[] = [
  {
    roomId: '0f1c2b3a-0000-4000-8000-000000000001',
    name: 'Board Room A',
    capacity: 12,
    location: 'Floor 2, West wing',
    status: 'active',
  },
  {
    roomId: '0f1c2b3a-0000-4000-8000-000000000002',
    name: 'Huddle Room B',
    capacity: 4,
    location: 'Floor 1, East wing',
    status: 'active',
  },
  {
    roomId: '0f1c2b3a-0000-4000-8000-000000000003',
    name: 'Board Room A',
    capacity: 8,
    location: 'Floor 5',
    status: 'deactivated',
  },
];

/** The fixed "now" the room tests run against (BR2.4 comparisons are clock-injected). */
export const TEST_NOW = new Date('2026-12-14T12:00:00Z');

/** A booking in progress at TEST_NOW — it has not ended, so it blocks deactivation (BR2.4, Q3). */
export const blockingBooking: Booking = {
  bookingId: 'aa000000-0000-4000-8000-000000000001',
  roomId: testRooms[0]!.roomId,
  userId: 'emp-100',
  startTime: new Date('2026-12-14T11:30:00Z'),
  endTime: new Date('2026-12-14T12:30:00Z'),
  status: 'confirmed',
};

/** A booking that ended before TEST_NOW — it never blocks deactivation (BR2.4). */
export const endedBooking: Booking = {
  bookingId: 'aa000000-0000-4000-8000-000000000002',
  roomId: testRooms[0]!.roomId,
  userId: 'emp-100',
  startTime: new Date('2026-12-13T09:00:00Z'),
  endTime: new Date('2026-12-13T10:00:00Z'),
  status: 'confirmed',
};
