import { describe, expect, it } from 'vitest';
import {
  LOGIN_RATE_LIMIT,
  PASSWORD_MIN_LENGTH,
  checkRateLimitLock,
  formatLockoutMessage,
  generateTemporaryPassword,
  recordFailedAttempt,
  validateNewPassword,
} from '../shared/authPolicy';

describe('validateNewPassword', () => {
  it('rejects passwords shorter than minimum length', () => {
    const res = validateNewPassword('short12');
    expect(res.valid).toBe(false);
    expect(res.error).toContain(String(PASSWORD_MIN_LENGTH));
  });

  it('rejects reusing the current password', () => {
    const res = validateNewPassword('StartRLP2026!', 'StartRLP2026!');
    expect(res.valid).toBe(false);
    expect(res.error).toContain('unterscheiden');
  });

  it('accepts a valid new password', () => {
    expect(validateNewPassword('Koblenz2026!', 'StartRLP2026!')).toEqual({ valid: true });
  });
});

describe('login rate-limit & lockout state machine', () => {
  const baseTime = Date.UTC(2026, 11, 29, 10, 0, 0);

  it('locks after maxEmailAttempts consecutive failures', () => {
    let record = null;
    for (let i = 1; i < LOGIN_RATE_LIMIT.maxEmailAttempts; i++) {
      const step = recordFailedAttempt(record, baseTime + i * 1000, LOGIN_RATE_LIMIT.maxEmailAttempts);
      expect(step.locked).toBe(false);
      expect(step.nextAttempts).toBe(i);
      record = {
        attempts: step.nextAttempts,
        firstAttemptAtMs: step.nextFirstAttemptAtMs,
        lockedUntilMs: step.nextLockedUntilMs,
      };
    }

    const finalStep = recordFailedAttempt(
      record,
      baseTime + 5000,
      LOGIN_RATE_LIMIT.maxEmailAttempts,
    );
    expect(finalStep.locked).toBe(true);
    expect(finalStep.retryAfterSeconds).toBe(900);
    expect(finalStep.nextLockedUntilMs).toBe(baseTime + 5000 + LOGIN_RATE_LIMIT.lockoutMs);

    const lockCheck = checkRateLimitLock(
      {
        attempts: finalStep.nextAttempts,
        firstAttemptAtMs: finalStep.nextFirstAttemptAtMs,
        lockedUntilMs: finalStep.nextLockedUntilMs,
      },
      baseTime + 65_000,
    );
    expect(lockCheck.locked).toBe(true);
    expect(lockCheck.retryAfterSeconds).toBe(840);
  });

  it('resets counter after window or lockout expiration', () => {
    const expired = recordFailedAttempt(
      {
        attempts: 5,
        firstAttemptAtMs: baseTime,
        lockedUntilMs: baseTime + LOGIN_RATE_LIMIT.lockoutMs,
      },
      baseTime + LOGIN_RATE_LIMIT.lockoutMs + 1000,
      LOGIN_RATE_LIMIT.maxEmailAttempts,
    );
    expect(expired.locked).toBe(false);
    expect(expired.nextAttempts).toBe(1);
    expect(expired.nextLockedUntilMs).toBeNull();
  });

  it('formats German lockout messages and generates valid temporary passwords', () => {
    expect(formatLockoutMessage(50)).toContain('1 Minute');
    expect(formatLockoutMessage(610)).toContain('11 Minuten');

    const temp = generateTemporaryPassword();
    expect(temp.startsWith('Dach-')).toBe(true);
    expect(validateNewPassword(temp).valid).toBe(true);
  });
});
