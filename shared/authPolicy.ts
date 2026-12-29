export const PASSWORD_MIN_LENGTH = 8;

export const LOGIN_RATE_LIMIT = {
  maxEmailAttempts: 5,
  maxIpAttempts: 15,
  windowMs: 15 * 60 * 1000, // 15 Minuten
  lockoutMs: 15 * 60 * 1000, // 15 Minuten Sperre
} as const;

export interface RateLimitRecord {
  attempts: number;
  firstAttemptAtMs: number;
  lockedUntilMs: number | null;
}

export interface RateLimitEvaluation {
  locked: boolean;
  retryAfterSeconds: number;
  nextAttempts: number;
  nextFirstAttemptAtMs: number;
  nextLockedUntilMs: number | null;
}

export interface PasswordValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates a new password according to the app's security policy.
 */
export function validateNewPassword(
  newPassword: string,
  currentPassword?: string,
): PasswordValidationResult {
  if (!newPassword || newPassword.length < PASSWORD_MIN_LENGTH) {
    return {
      valid: false,
      error: `Das neue Passwort muss mindestens ${PASSWORD_MIN_LENGTH} Zeichen lang sein.`,
    };
  }
  if (newPassword.length > 128) {
    return {
      valid: false,
      error: 'Das Passwort darf maximal 128 Zeichen lang sein.',
    };
  }
  if (currentPassword !== undefined && newPassword === currentPassword) {
    return {
      valid: false,
      error: 'Das neue Passwort muss sich vom aktuellen Passwort unterscheiden.',
    };
  }
  return { valid: true };
}

/**
 * Checks whether an existing rate-limit record is currently locked.
 */
export function checkRateLimitLock(
  record: RateLimitRecord | null | undefined,
  nowMs: number,
): { locked: boolean; retryAfterSeconds: number } {
  if (!record || !record.lockedUntilMs) {
    return { locked: false, retryAfterSeconds: 0 };
  }
  const remainingMs = record.lockedUntilMs - nowMs;
  if (remainingMs <= 0) {
    return { locked: false, retryAfterSeconds: 0 };
  }
  return {
    locked: true,
    retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
  };
}

/**
 * Computes the next rate-limit state after a failed login attempt.
 */
export function recordFailedAttempt(
  record: RateLimitRecord | null | undefined,
  nowMs: number,
  maxAttempts: number,
  windowMs: number = LOGIN_RATE_LIMIT.windowMs,
  lockoutMs: number = LOGIN_RATE_LIMIT.lockoutMs,
): RateLimitEvaluation {
  const windowExpired =
    !record ||
    nowMs - record.firstAttemptAtMs > windowMs ||
    (record.lockedUntilMs !== null && record.lockedUntilMs <= nowMs);

  const nextAttempts = windowExpired ? 1 : record.attempts + 1;
  const nextFirstAttemptAtMs = windowExpired ? nowMs : record.firstAttemptAtMs;
  const shouldLock = nextAttempts >= maxAttempts;
  const nextLockedUntilMs = shouldLock ? nowMs + lockoutMs : null;

  return {
    locked: shouldLock,
    retryAfterSeconds: shouldLock ? Math.ceil(lockoutMs / 1000) : 0,
    nextAttempts,
    nextFirstAttemptAtMs,
    nextLockedUntilMs,
  };
}

/**
 * Formats a German lockout message for HTTP 429 responses.
 */
export function formatLockoutMessage(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Zu viele fehlgeschlagene Anmeldeversuche. Bitte versuche es in ${minutes} ${
    minutes === 1 ? 'Minute' : 'Minuten'
  } erneut oder wende dich an deinen Administrator.`;
}

/**
 * Generates a readable, unambiguous temporary password for admin resets.
 */
export function generateTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const pick = (length: number): string => {
    let out = '';
    const cryptoObj = globalThis.crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const bytes = new Uint8Array(length);
      cryptoObj.getRandomValues(bytes);
      for (let i = 0; i < length; i++) {
        out += chars[bytes[i] % chars.length];
      }
      return out;
    }
    for (let i = 0; i < length; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  };
  return `Dach-${pick(4)}-${pick(4)}`;
}
