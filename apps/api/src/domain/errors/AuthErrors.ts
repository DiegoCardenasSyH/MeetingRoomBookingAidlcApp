/**
 * Domain error taxonomy for the AuthUnit (SD1.1, NFR2.5).
 *
 * These errors are transport-agnostic: the HTTP adapter maps them to RFC 7807
 * ProblemDetails with generic messages so no internals leak to clients.
 */

/** Generic authentication failure. Used for unknown user, wrong password and locked accounts alike — the detail message is deliberately identical (NFR2.5). */
export class InvalidCredentialsError extends Error {
  constructor(message = 'Authentication failed') {
    super(message);
    this.name = 'InvalidCredentialsError';
  }
}

/**
 * The account is locked after too many failed attempts (SR4.1). The message is
 * deliberately generic so lockout state is not distinguishable from a wrong
 * password by an unauthenticated caller.
 */
export class AccountLockedError extends Error {
  constructor(message = 'Authentication failed') {
    super(message);
    this.name = 'AccountLockedError';
  }
}

/** A presented refresh token is invalid, expired, consumed or unknown (BR1.3, UC3 steps 3/8). */
export class InvalidRefreshTokenError extends Error {
  constructor(message = 'Authentication failed') {
    super(message);
    this.name = 'InvalidRefreshTokenError';
  }
}

/** Typed token-validation outcomes (SD1.1). `REVOKED_TOKEN` is part of the AuthServiceV1 contract but is never produced by this unit (BR1.5 — no revocation list). */
export type TokenErrorKind =
  'INVALID_TOKEN' | 'EXPIRED_TOKEN' | 'REVOKED_TOKEN' | 'MALFORMED_TOKEN';

/** A token failed validation. `kind` is one of the contract's AuthError variants; REVOKED_TOKEN is never produced here (BR1.5). */
export class TokenValidationError extends Error {
  readonly kind: TokenErrorKind;

  constructor(kind: Exclude<TokenErrorKind, 'REVOKED_TOKEN'>, message?: string) {
    super(message ?? `Token validation failed: ${kind}`);
    this.name = 'TokenValidationError';
    this.kind = kind;
  }
}

/** Discriminator guard for the HTTP error mapper. */
export function isAuthError(error: unknown): error is Error {
  return (
    error instanceof InvalidCredentialsError ||
    error instanceof AccountLockedError ||
    error instanceof InvalidRefreshTokenError ||
    error instanceof TokenValidationError
  );
}
