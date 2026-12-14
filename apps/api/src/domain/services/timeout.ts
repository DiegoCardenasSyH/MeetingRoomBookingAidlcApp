import type { Logger } from 'pino';
import { UpstreamTimeoutError } from '../errors/BookingErrors.js';

/**
 * Races `promise` against a hard timeout budget (REL-u4.3, REL-u4.5): a
 * collaborator call that exceeds its budget rejects with a 503-class
 * {@link UpstreamTimeoutError} — never a hang, never a partial answer.
 */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new UpstreamTimeoutError()), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export { UpstreamTimeoutError };

/** Logs a structured booking domain-event line (OBS-u4.1). The cancellation reason text is never echoed — only present/absent (BR2.4 discipline). */
export function logBookingEvent(
  logger: Logger,
  event: {
    bookingId: string;
    userId: string;
    roomId: string;
    action: 'create' | 'cancel';
    outcome: string;
    reasonPresent?: boolean;
  },
): void {
  logger.info({
    signal: 'booking_event',
    booking_id: event.bookingId,
    user_id: event.userId,
    room_id: event.roomId,
    action: event.action,
    outcome: event.outcome,
    ...(event.reasonPresent === undefined
      ? {}
      : { reason_present: event.reasonPresent }),
  });
}
