import { pino } from 'pino';
import type { Config } from '../../config/index.js';

/** Paths redacted from every log line (SR3.3: no plaintext password, token or secret is ever logged). */
const REDACT_PATHS = [
  'password',
  '*.password',
  'refreshToken',
  '*.refreshToken',
  'accessToken',
  '*.accessToken',
  'secret',
  '*.secret',
  'token',
  '*.token',
  'req.headers.authorization',
  'req.headers.cookie',
];

/**
 * Creates the application logger: structured JSON via pino (OD3.1), with
 * redaction of credential material (SR3.3). In development, logs are
 * pretty-printed for readability; in test/production they stay JSON.
 */
export function createLogger(config: Config): pino.Logger {
  const pretty =
    config.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined;

  return pino({
    level: config.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    base: { service: 'auth-unit' },
    ...(pretty ? { transport: pretty } : {}),
  });
}

export type Logger = pino.Logger;
