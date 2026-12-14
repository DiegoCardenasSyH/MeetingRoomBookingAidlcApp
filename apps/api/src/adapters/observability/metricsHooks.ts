import type { AuthMetricsHooks } from '../../domain/services/AuthService.js';
import type { AuthMetrics } from './metrics.js';

/**
 * Adapts the prom-client counters to the domain's {@link AuthMetricsHooks}
 * interface, so the domain layer reports observability events without
 * depending on prom-client (OB2.1).
 */
export function createMetricsHooks(metrics: AuthMetrics): AuthMetricsHooks {
  return {
    loginAttempt(result) {
      metrics.loginAttempts.inc({ result });
    },
    lockout() {
      metrics.lockouts.inc();
    },
    tokenValidation(result) {
      metrics.tokenValidations.inc({ result });
    },
    refreshRotation() {
      metrics.refreshRotations.inc();
    },
    refreshRejection() {
      metrics.refreshRejections.inc();
    },
  };
}
