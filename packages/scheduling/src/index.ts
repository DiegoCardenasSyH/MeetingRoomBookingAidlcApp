/**
 * Public entry point of the `scheduling` library (u3-scheduling, SchedulingUnit).
 *
 * Exposes `SchedulingKernelV1` — the Contract 3 build-time pure-function
 * surface — plus the value-object and `Result` types consumers need.
 */

import {
  checkOverlap,
  computeAvailability,
  filterBookingsForWindow,
  validateBusinessHours
} from './scheduling/kernel.js';

export type {
  Booking,
  BusinessHoursConfig,
  Conflict,
  KernelError,
  KernelErrorReason,
  Result,
  RoomAvailability,
  TimeSlot,
  ValidationResult
} from './scheduling/types.js';
export { KERNEL_ERROR_REASONS, err, isKernelErrorReason, ok } from './scheduling/types.js';

/**
 * The versioned public surface pinned by consumers (Contract 3, TS4):
 * the three Contract 3 functions plus the pure `filterBookingsForWindow`
 * helper (answered NFR-design Q5).
 */
export const SchedulingKernelV1 = {
  checkOverlap,
  computeAvailability,
  validateBusinessHours,
  filterBookingsForWindow
} as const;
