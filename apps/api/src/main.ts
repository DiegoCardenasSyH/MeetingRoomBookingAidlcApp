import 'dotenv/config';
import { loadConfig } from './config/index.js';
import { createLogger } from './adapters/observability/logger.js';
import { AuthMetrics } from './adapters/observability/metrics.js';
import { createPool } from './adapters/db/pool.js';
import { createMetricsHooks, RoomMetrics } from './adapters/observability/metricsHooks.js';
import { BookingMetrics } from './adapters/observability/bookingMetrics.js';
import { PgUserRepository } from './adapters/db/repositories/PgUserRepository.js';
import { PgRefreshTokenRepository } from './adapters/db/repositories/PgRefreshTokenRepository.js';
import { PgRoomRepository } from './adapters/db/repositories/PgRoomRepository.js';
import { PgBookingRepository } from './adapters/db/repositories/PgBookingRepository.js';
import { PgConfigRepository } from './adapters/db/repositories/PgConfigRepository.js';
import { TokenService } from './domain/services/TokenService.js';
import { CredentialService } from './domain/services/CredentialService.js';
import { TokenStore } from './domain/services/TokenStore.js';
import { LruValidationCache } from './domain/services/LruValidationCache.js';
import { AuthService } from './domain/services/AuthService.js';
import { RoomService } from './domain/services/RoomService.js';
import { ConfigService } from './domain/services/ConfigService.js';
import { BookingService } from './domain/services/BookingService.js';
import { AvailabilityService } from './domain/services/AvailabilityService.js';
import { AuditService } from './audit/audit.service.js';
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

  // BookingUnit (u4-booking): config cache, booking lifecycle, availability.
  const configService = new ConfigService({
    configRepository: new PgConfigRepository(pool),
  });
  const bookingService = new BookingService({
    bookingRepository: new PgBookingRepository(pool),
    configService,
    roomService,
    // The audit service binds to the booking transaction's client so the
    // audit INSERT commits (or rolls back) with the booking write (BR4.1).
    auditFor: (conn) =>
      new AuditService(conn, { logger, tableName: config.AUDIT_LOG_TABLE }),
    logger,
  });
  const availabilityService = new AvailabilityService({
    roomService,
    configService,
    logger,
  });
  const bookingMetrics = new BookingMetrics(metrics.registry);

  const app = await buildApp({
    config,
    logger,
    pool,
    metrics,
    authService,
    roomService,
    roomRepository,
    roomMetrics: new RoomMetrics(metrics.registry),
    bookingService,
    availabilityService,
    configService,
    bookingMetrics,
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
