import 'dotenv/config';
import { loadConfig } from './config/index.js';
import { createLogger } from './adapters/observability/logger.js';
import { AuthMetrics } from './adapters/observability/metrics.js';
import { createPool } from './adapters/db/pool.js';
import { createMetricsHooks, RoomMetrics } from './adapters/observability/metricsHooks.js';
import { PgUserRepository } from './adapters/db/repositories/PgUserRepository.js';
import { PgRefreshTokenRepository } from './adapters/db/repositories/PgRefreshTokenRepository.js';
import { PgRoomRepository } from './adapters/db/repositories/PgRoomRepository.js';
import { TokenService } from './domain/services/TokenService.js';
import { CredentialService } from './domain/services/CredentialService.js';
import { TokenStore } from './domain/services/TokenStore.js';
import { LruValidationCache } from './domain/services/LruValidationCache.js';
import { AuthService } from './domain/services/AuthService.js';
import { RoomService } from './domain/services/RoomService.js';
import { buildApp } from './app.js';

/**
 * Process entry point: loads the configuration (fail-fast on invalid or
 * missing environment variables — TS1.6), wires the domain services and
 * repositories to their PostgreSQL adapters, builds the Fastify app and
 * starts listening. Graceful shutdown closes the server and the DB pool.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const metrics = new AuthMetrics();
  const pool = createPool(config, logger);

  const userRepository = new PgUserRepository(pool);
  const refreshTokenRepository = new PgRefreshTokenRepository(pool);
  const tokenService = new TokenService({
    secrets: config.JWT_SECRETS,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    accessTtlSeconds: config.JWT_ACCESS_TTL_SECONDS,
    refreshTtlSeconds: config.JWT_REFRESH_TTL_SECONDS,
  });
  const credentialService = new CredentialService({ bcryptCost: config.BCRYPT_COST });
  const tokenStore = new TokenStore({
    tokenService,
    credentialService,
    refreshTokenRepository,
  });
  const validationCache = new LruValidationCache({
    maxEntries: config.TOKEN_VALIDATION_CACHE_MAX_ENTRIES,
    ttlSeconds: config.TOKEN_VALIDATION_CACHE_TTL_SECONDS,
  });
  const authService = new AuthService({
    userRepository,
    refreshTokenRepository,
    tokenService,
    credentialService,
    tokenStore,
    validationCache,
    lockoutMaxAttempts: config.LOCKOUT_MAX_ATTEMPTS,
    lockoutDurationMinutes: config.LOCKOUT_DURATION_MINUTES,
    refreshTtlSeconds: config.JWT_REFRESH_TTL_SECONDS,
    metrics: createMetricsHooks(metrics),
  });

  const roomRepository = new PgRoomRepository(pool);
  const roomService = new RoomService({ roomRepository });

  const app = await buildApp({
    config,
    logger,
    pool,
    metrics,
    authService,
    roomService,
    roomRepository,
    roomMetrics: new RoomMetrics(metrics.registry),
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Received shutdown signal, shutting down gracefully');
    try {
      await app.close();
      await pool.end();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    await app.listen({ port: config.PORT, host: config.HOST });
  } catch (error) {
    logger.error({ err: error }, 'Failed to start the server');
    await pool.end();
    process.exit(1);
  }
}

main().catch((error) => {
  // Fail fast and loud: a misconfigured deployment must never half-start.
  console.error(error);
  process.exit(1);
});
