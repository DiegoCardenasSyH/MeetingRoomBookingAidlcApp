/**
 * AuthServiceV1 — Contract 1 (also used by Contracts 5 and 6).
 *
 * Owned by AuthUnit; consumers (BookingUnit, RoomUnit, AuditUnit) call
 * `validateToken` on every protected/admin endpoint. Interface versions live
 * in code: breaking changes introduce `AuthServiceV2` and deprecate this one
 * over two releases.
 */

/** Token-validation error variants. `REVOKED_TOKEN` is part of the contract but is never produced by this implementation (BR1.5 — no revocation list). */
export type AuthError = 'INVALID_TOKEN' | 'EXPIRED_TOKEN' | 'REVOKED_TOKEN' | 'MALFORMED_TOKEN';

/** Result of validating a bearer token. */
export type AuthResult =
  | { success: true; userId: string; role: 'employee' | 'admin' }
  | { success: false; error: AuthError };

/** The versioned validation interface consumed by other units. */
export interface AuthServiceV1 {
  /**
   * Validates a bearer JWT.
   *
   * Contract rules (Contract 1): callers enforce a 5-second context deadline
   * and do not retry — fail fast. Validation checks signature + expiry +
   * iss/aud only (BR1.5); no revocation list is consulted. REVOKED_TOKEN is
   * never returned by this implementation but consumers must still handle it
   * defensively.
   */
  validateToken(token: string): Promise<AuthResult>;
}

/** Identity claims surfaced with a successful validation. */
export interface AuthUser {
  readonly employeeId: string;
  readonly displayName: string;
  readonly role: 'employee' | 'admin';
}

/** Successful login / refresh response (Contract 7 LoginResponse). */
export interface LoginSuccess {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly user: AuthUser;
}
