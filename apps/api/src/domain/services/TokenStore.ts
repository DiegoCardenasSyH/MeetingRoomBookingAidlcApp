import type { RefreshTokenRepository } from '../repositories/RefreshTokenRepository.js';
import type { TokenService } from './TokenService.js';
import type { CredentialService } from './CredentialService.js';
import { InvalidRefreshTokenError } from '../errors/AuthErrors.js';

/** Result of a successful rotation. */
export interface RotationResult {
  readonly userId: string;
  readonly successorToken: string;
}

/**
 * Refresh-token store: verifies a presented refresh JWT, matches it against
 * the user's stored bcrypt hashes and rotates it (BR1.3).
 *
 * Rotation is transactional: the old token is marked consumed and the new
 * token (bcrypt-hashed, `rotated_from` = old hash) is inserted in one DB
 * transaction — reuse of a consumed token is rejected (UC3 step 3).
 */
export class TokenStore {
  constructor(params: {
    tokenService: TokenService;
    credentialService: CredentialService;
    refreshTokenRepository: RefreshTokenRepository;
  }) {
    this.tokenService = params.tokenService;
    this.credentialService = params.credentialService;
    this.refreshTokenRepository = params.refreshTokenRepository;
  }

  private readonly tokenService: TokenService;
  private readonly credentialService: CredentialService;
  private readonly refreshTokenRepository: RefreshTokenRepository;

  /**
   * Consumes the presented refresh token and issues its successor.
   *
   * @param presentedToken the refresh JWT presented at POST /auth/refresh.
   * @param createSuccessor callback producing the successor token and its
   *   expiry; invoked with the authenticated user id before the transactional
   *   consume+insert.
   * @throws InvalidRefreshTokenError when the token is malformed, expired,
   *   invalid, already consumed or unknown (UC3 steps 3/8).
   */
  async rotate(
    presentedToken: string,
    createSuccessor: (userId: string) => Promise<{ token: string; expiresAt: Date }>,
  ): Promise<RotationResult> {
    const verification = await this.tokenService.verify(presentedToken);
    if (!verification.valid) {
      throw new InvalidRefreshTokenError();
    }
    const userId = verification.token.sub;

    // bcrypt hashes are salted, so candidate rows are selected per user and
    // compared one by one (UC3 step 2).
    const candidates = await this.refreshTokenRepository.findActiveByUserId(userId);
    let matchedHash: string | null = null;
    for (const candidate of candidates) {
      if (await this.credentialService.verifyPassword(presentedToken, candidate.tokenHash)) {
        matchedHash = candidate.tokenHash;
        break;
      }
    }
    if (matchedHash === null) {
      throw new InvalidRefreshTokenError();
    }

    const successor = await createSuccessor(userId);
    const successorHash = await this.credentialService.hashSecret(successor.token);

    await this.refreshTokenRepository.rotate({
      consumedTokenHash: matchedHash,
      newToken: { tokenHash: successorHash, userId, expiresAt: successor.expiresAt },
    });

    return { userId, successorToken: successor.token };
  }
}
