import { eq, inArray } from 'drizzle-orm';
import {
  LOGIN_RATE_LIMIT,
  checkRateLimitLock,
  recordFailedAttempt,
  type RateLimitRecord,
} from '../../shared/authPolicy.js';
import { getDb } from './db.js';
import { authRateLimits } from './schema.js';

function emailKey(email: string): string {
  return `email:${email.trim().toLowerCase()}`;
}

function ipKey(ip: string): string {
  return `ip:${ip.trim().toLowerCase()}`;
}

function toRecord(row: typeof authRateLimits.$inferSelect | undefined): RateLimitRecord | null {
  if (!row) return null;
  return {
    attempts: row.attempts,
    firstAttemptAtMs: row.firstAttemptAt.getTime(),
    lockedUntilMs: row.lockedUntil ? row.lockedUntil.getTime() : null,
  };
}

export async function checkLoginLockout(
  email: string,
  ip: string,
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const db = getDb();
  const keys = [emailKey(email), ipKey(ip)];
  const rows = await db
    .select()
    .from(authRateLimits)
    .where(inArray(authRateLimits.key, keys));

  const nowMs = Date.now();
  let maxRetry = 0;

  for (const row of rows) {
    const check = checkRateLimitLock(toRecord(row), nowMs);
    if (check.locked && check.retryAfterSeconds > maxRetry) {
      maxRetry = check.retryAfterSeconds;
    }
  }

  return { locked: maxRetry > 0, retryAfterSeconds: maxRetry };
}

export async function registerFailedLogin(
  email: string,
  ip: string,
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const db = getDb();
  const eKey = emailKey(email);
  const iKey = ipKey(ip);
  const nowMs = Date.now();
  const nowDate = new Date(nowMs);

  const rows = await db
    .select()
    .from(authRateLimits)
    .where(inArray(authRateLimits.key, [eKey, iKey]));

  const rowMap = new Map(rows.map((r) => [r.key, r]));

  const targets: Array<{ key: string; maxAttempts: number }> = [
    { key: eKey, maxAttempts: LOGIN_RATE_LIMIT.maxEmailAttempts },
    { key: iKey, maxAttempts: LOGIN_RATE_LIMIT.maxIpAttempts },
  ];

  let maxRetry = 0;

  for (const target of targets) {
    const evalResult = recordFailedAttempt(
      toRecord(rowMap.get(target.key)),
      nowMs,
      target.maxAttempts,
    );

    const firstAttemptAt = new Date(evalResult.nextFirstAttemptAtMs);
    const lockedUntil = evalResult.nextLockedUntilMs
      ? new Date(evalResult.nextLockedUntilMs)
      : null;

    await db
      .insert(authRateLimits)
      .values({
        key: target.key,
        attempts: evalResult.nextAttempts,
        firstAttemptAt,
        lockedUntil,
        updatedAt: nowDate,
      })
      .onConflictDoUpdate({
        target: authRateLimits.key,
        set: {
          attempts: evalResult.nextAttempts,
          firstAttemptAt,
          lockedUntil,
          updatedAt: nowDate,
        },
      });

    if (evalResult.locked && evalResult.retryAfterSeconds > maxRetry) {
      maxRetry = evalResult.retryAfterSeconds;
    }
  }

  return { locked: maxRetry > 0, retryAfterSeconds: maxRetry };
}

export async function clearEmailLoginLockout(email: string): Promise<void> {
  const db = getDb();
  await db.delete(authRateLimits).where(eq(authRateLimits.key, emailKey(email)));
}
