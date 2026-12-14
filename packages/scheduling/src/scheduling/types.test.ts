import { describe, expect, it } from 'vitest';
import {
  KERNEL_ERROR_REASONS,
  err,
  isKernelErrorReason,
  isValidBusinessHoursConfig,
  ok
} from './types.js';

describe('Result envelope (answered NFR-design Q2)', () => {
  it('constructs ok and err envelopes', () => {
    const success = ok<number, { reason: 'INVALID_RANGE' }>(42);
    const failure = err('INVALID_RANGE');

    expect(success).toEqual({ ok: true, value: 42 });
    expect(failure).toEqual({ ok: false, error: { reason: 'INVALID_RANGE' } });
  });
});

describe('closed reason-code set (security-design SD2)', () => {
  it('contains exactly the five kernel reasons and nothing else', () => {
    expect([...KERNEL_ERROR_REASONS]).toEqual([
      'MALFORMED_INPUT',
      'INVALID_RANGE',
      'OUTSIDE_HOURS',
      'PAST_START',
      'DURATION_OUT_OF_BOUNDS'
    ]);
    expect(isKernelErrorReason('OUTSIDE_HOURS')).toBe(true);
    expect(isKernelErrorReason('SOMETHING_ELSE')).toBe(false);
    expect(isKernelErrorReason(42)).toBe(false);
  });
});

describe('malformed-config detection (isValidBusinessHoursConfig)', () => {
  const validConfig = {
    days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
    startTime: '08:00',
    endTime: '18:00',
    timezone: 'UTC'
  };

  it('accepts a well-formed config', () => {
    expect(isValidBusinessHoursConfig(validConfig)).toBe(true);
  });

  it('rejects malformed configs deterministically', () => {
    expect(isValidBusinessHoursConfig(null)).toBe(false);
    expect(isValidBusinessHoursConfig('not-a-config')).toBe(false);
    expect(isValidBusinessHoursConfig({ ...validConfig, days: [] })).toBe(false);
    expect(isValidBusinessHoursConfig({ ...validConfig, days: ['funday'] })).toBe(false);
    expect(isValidBusinessHoursConfig({ ...validConfig, startTime: '8:00' })).toBe(false);
    expect(isValidBusinessHoursConfig({ ...validConfig, startTime: '18:00', endTime: '08:00' })).toBe(false);
    expect(isValidBusinessHoursConfig({ ...validConfig, timezone: 'Mars/Olympus' })).toBe(false);
  });
});
