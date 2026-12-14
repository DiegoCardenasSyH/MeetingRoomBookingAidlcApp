import client, { type Registry } from 'prom-client';

/**
 * Prometheus metrics catalogue for the AuthUnit (OD2.1).
 *
 * Counters follow the `auth_` prefix agreed with the observability design.
 * A single Registry instance is created per process; `contentType` and
 * `metrics()` back the GET /metrics endpoint (OD1.1 pull model).
 */
export class AuthMetrics {
  readonly registry: Registry;

  /** Login attempts by outcome: success | invalid_credentials | locked. */
  readonly loginAttempts: client.Counter<'result'>;
  /** Accounts newly locked by the failed-attempt threshold (SR4.1). */
  readonly lockouts: client.Counter;
  /** Token validations by outcome: success | invalid | expired | malformed. */
  readonly tokenValidations: client.Counter<'result'>;
  /** Refresh rotations performed (BR1.3). */
  readonly refreshRotations: client.Counter;
  /** Refresh attempts rejected (invalid, consumed or expired token). */
  readonly refreshRejections: client.Counter;
  /** Audit events dropped when the degraded-mode ring buffer overflowed (SD3.3). */
  readonly auditDropped: client.Counter;

  constructor(registry: Registry = new client.Registry()) {
    this.registry = registry;
    this.loginAttempts = new client.Counter({
      name: 'auth_login_attempts_total',
      help: 'Total login attempts by outcome',
      labelNames: ['result'],
      registers: [registry],
    });
    this.lockouts = new client.Counter({
      name: 'auth_lockout_total',
      help: 'Total accounts locked after too many failed login attempts',
      registers: [registry],
    });
    this.tokenValidations = new client.Counter({
      name: 'auth_token_validations_total',
      help: 'Total token validations by outcome',
      labelNames: ['result'],
      registers: [registry],
    });
    this.refreshRotations = new client.Counter({
      name: 'auth_refresh_rotations_total',
      help: 'Total refresh token rotations performed',
      registers: [registry],
    });
    this.refreshRejections = new client.Counter({
      name: 'auth_refresh_rejections_total',
      help: 'Total refresh attempts rejected',
      registers: [registry],
    });
    this.auditDropped = new client.Counter({
      name: 'auth_audit_dropped_total',
      help: 'Audit events dropped while the degraded-mode buffer was full',
      registers: [registry],
    });
  }

  /** Renders the Prometheus exposition body for GET /metrics. */
  async render(): Promise<string> {
    return this.registry.metrics();
  }

  /** Prometheus exposition content type for GET /metrics. */
  get contentType(): string {
    return this.registry.contentType;
  }
}
