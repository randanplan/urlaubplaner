import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { eq } from 'drizzle-orm';
import {
  formatLockoutMessage,
  validateNewPassword,
} from '../shared/authPolicy.js';
import {
  clearSessionCookie,
  getClientIp,
  getSessionUser,
  hashPassword,
  parseJsonBody,
  setSessionCookie,
  verifyPassword,
} from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import {
  checkLoginLockout,
  clearEmailLoginLockout,
  registerFailedLogin,
} from './_lib/rateLimit.js';
import { auditLogs, employees } from './_lib/schema.js';
import { DEMO_EMPLOYEES, DEMO_PASSWORD } from './_lib/seedData.js';
import type { Employee } from '../shared/types.js';

function toPublicEmployee(row: typeof employees.$inferSelect): Employee {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    teamId: row.teamId,
    department: row.department,
    position: row.position,
    annualAllowance: row.annualAllowance,
    carryoverDays: row.carryoverDays,
    workingDays: row.workingDays,
    color: row.color,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    createdAt: row.createdAt.toISOString(),
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const session = getSessionUser(req);
      if (!session) {
        return res.status(200).json({ user: null, mode: isDatabaseConfigured() ? 'postgres' : 'demo' });
      }
      if (!isDatabaseConfigured()) {
        const emp = DEMO_EMPLOYEES.find((e) => e.id === session.sub) ?? null;
        return res.status(200).json({ user: emp, mode: 'demo' });
      }
      await ensureDatabaseInitialized();
      const db = getDb();
      const [row] = await db.select().from(employees).where(eq(employees.id, session.sub)).limit(1);
      if (!row || !row.isActive) {
        clearSessionCookie(res);
        return res.status(200).json({ user: null, mode: 'postgres' });
      }
      return res.status(200).json({ user: toPublicEmployee(row), mode: 'postgres' });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody<{
        action?: string;
        email?: string;
        password?: string;
        currentPassword?: string;
        newPassword?: string;
      }>(req);

      if (body.action === 'logout') {
        clearSessionCookie(res);
        return res.status(200).json({ ok: true });
      }

      if (body.action === 'change_password') {
        const session = getSessionUser(req);
        if (!session) {
          return res.status(401).json({ error: 'Bitte zuerst anmelden.' });
        }

        const currentPassword = body.currentPassword ?? '';
        const newPassword = body.newPassword ?? '';

        if (!currentPassword) {
          return res.status(400).json({ error: 'Bitte gib dein aktuelles Passwort ein.' });
        }

        const validation = validateNewPassword(newPassword, currentPassword);
        if (!validation.valid) {
          return res.status(400).json({ error: validation.error });
        }

        if (!isDatabaseConfigured()) {
          if (currentPassword !== DEMO_PASSWORD) {
            return res.status(400).json({
              error: 'Das aktuelle Demo-Passwort ist nicht korrekt (Demo-Passwort: "demo").',
            });
          }
          return res.status(200).json({ ok: true, mode: 'demo' });
        }

        await ensureDatabaseInitialized();
        const db = getDb();
        const [row] = await db
          .select()
          .from(employees)
          .where(eq(employees.id, session.sub))
          .limit(1);

        if (!row || !row.isActive) {
          clearSessionCookie(res);
          return res.status(401).json({ error: 'Sitzung ungültig. Bitte neu anmelden.' });
        }

        if (!verifyPassword(currentPassword, row.passwordHash)) {
          return res.status(400).json({ error: 'Das aktuelle Passwort ist nicht korrekt.' });
        }

        const [updated] = await db
          .update(employees)
          .set({
            passwordHash: hashPassword(newPassword),
            mustChangePassword: false,
          })
          .where(eq(employees.id, row.id))
          .returning();

        await clearEmailLoginLockout(row.email);

        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'employee',
          action: 'employee_updated',
          timestamp: new Date(),
          actorId: row.id,
          actorName: row.name,
          targetEmployeeId: row.id,
          targetEmployeeName: row.name,
          absenceId: null,
          summary: `Eigenes Passwort geändert: ${row.name}`,
          details: ['Passwort per Self-Service aktualisiert'],
          note: null,
        });

        setSessionCookie(res, {
          sub: updated.id,
          email: updated.email,
          name: updated.name,
          role: updated.role,
        });

        return res.status(200).json({ ok: true, user: toPublicEmployee(updated), mode: 'postgres' });
      }

      const email = body.email?.trim().toLowerCase() ?? '';
      const password = body.password ?? '';
      if (!email || !password) {
        return res.status(400).json({ error: 'Bitte E-Mail-Adresse und Passwort eingeben.' });
      }

      if (!isDatabaseConfigured()) {
        const demoUser = DEMO_EMPLOYEES.find((e) => e.email.toLowerCase() === email);
        if (!demoUser || password !== DEMO_PASSWORD) {
          return res.status(401).json({
            error: 'Ungültige Demo-Zugangsdaten (Passwort im Demo-Modus: "demo").',
          });
        }
        setSessionCookie(res, {
          sub: demoUser.id,
          email: demoUser.email,
          name: demoUser.name,
          role: demoUser.role,
        });
        return res.status(200).json({ user: demoUser, mode: 'demo' });
      }

      await ensureDatabaseInitialized();
      const clientIp = getClientIp(req);
      const lockStatus = await checkLoginLockout(email, clientIp);
      if (lockStatus.locked) {
        res.setHeader('Retry-After', String(lockStatus.retryAfterSeconds));
        return res.status(429).json({
          error: formatLockoutMessage(lockStatus.retryAfterSeconds),
          retryAfterSeconds: lockStatus.retryAfterSeconds,
        });
      }

      const db = getDb();
      const [row] = await db.select().from(employees).where(eq(employees.email, email)).limit(1);
      if (!row || !row.isActive || !verifyPassword(password, row.passwordHash)) {
        const failStatus = await registerFailedLogin(email, clientIp);
        if (failStatus.locked) {
          res.setHeader('Retry-After', String(failStatus.retryAfterSeconds));
          return res.status(429).json({
            error: formatLockoutMessage(failStatus.retryAfterSeconds),
            retryAfterSeconds: failStatus.retryAfterSeconds,
          });
        }
        return res.status(401).json({ error: 'E-Mail-Adresse oder Passwort ist falsch.' });
      }

      await clearEmailLoginLockout(email);

      setSessionCookie(res, {
        sub: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
      });
      return res.status(200).json({ user: toPublicEmployee(row), mode: 'postgres' });
    }

    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  } catch (err) {
    console.error('auth error:', err);
    return res.status(500).json({ error: 'Interner Serverfehler bei der Anmeldung.' });
  }
}
