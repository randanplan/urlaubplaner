import type { VercelRequest, VercelResponse } from '@vercel/node';
import { eq } from 'drizzle-orm';
import {
  clearSessionCookie,
  getSessionUser,
  parseJsonBody,
  setSessionCookie,
  verifyPassword,
} from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import { employees } from './_lib/schema.js';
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
      const body = parseJsonBody<{ action?: string; email?: string; password?: string }>(req);

      if (body.action === 'logout') {
        clearSessionCookie(res);
        return res.status(200).json({ ok: true });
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
      const db = getDb();
      const [row] = await db.select().from(employees).where(eq(employees.email, email)).limit(1);
      if (!row || !row.isActive || !verifyPassword(password, row.passwordHash)) {
        return res.status(401).json({ error: 'E-Mail-Adresse oder Passwort ist falsch.' });
      }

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
