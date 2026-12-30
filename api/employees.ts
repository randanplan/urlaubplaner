import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { asc, eq } from 'drizzle-orm';
import { validateNewPassword } from '../shared/authPolicy.js';
import { diffEmployeeChanges } from '../shared/history.js';
import { getSessionUser, hashPassword, parseJsonBody } from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import { clearEmailLoginLockout } from './_lib/rateLimit.js';
import { auditLogs, employees, teams } from './_lib/schema.js';
import { DEMO_EMPLOYEES } from './_lib/seedData.js';
import type { Employee, IsoWeekday, Role } from '../shared/types.js';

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

function sanitizeWorkingDays(days: unknown): IsoWeekday[] {
  if (!Array.isArray(days)) return [1, 2, 3, 4, 5];
  const valid = [...new Set(days.map(Number).filter((d) => d >= 1 && d <= 7))].sort(
    (a, b) => a - b,
  ) as IsoWeekday[];
  return valid.length > 0 ? valid : [1, 2, 3, 4, 5];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!isDatabaseConfigured()) {
      if (req.method === 'GET') {
        return res.status(200).json({ employees: DEMO_EMPLOYEES, mode: 'demo' });
      }
      return res.status(409).json({
        error: 'Änderungen werden im Demo-Modus lokal im Browser gespeichert (keine Live-DB verbunden).',
        mode: 'demo',
      });
    }

    const session = getSessionUser(req);
    if (!session) {
      return res.status(401).json({ error: 'Bitte zuerst anmelden.' });
    }

    await ensureDatabaseInitialized();
    const db = getDb();

    if (req.method === 'GET') {
      const rows = await db.select().from(employees).orderBy(asc(employees.name));
      return res.status(200).json({ employees: rows.map(toPublicEmployee), mode: 'postgres' });
    }

    if (session.role !== 'admin') {
      return res.status(403).json({ error: 'Nur Administratoren dürfen Mitarbeiterdaten ändern.' });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody<{
        name?: string;
        email?: string;
        password?: string;
        role?: Role;
        teamId?: string;
        department?: string;
        position?: string;
        annualAllowance?: number;
        carryoverDays?: number;
        workingDays?: IsoWeekday[];
        color?: string;
      }>(req);

      const name = body.name?.trim();
      const email = body.email?.trim().toLowerCase();
      const password = body.password ?? '';

      if (!name || !email || password.length < 6) {
        return res.status(400).json({
          error: 'Name, E-Mail und ein Start-Passwort (mind. 6 Zeichen) sind erforderlich.',
        });
      }

      const id = `emp-${crypto.randomUUID()}`;
      const [created] = await db
        .insert(employees)
        .values({
          id,
          name,
          email,
          passwordHash: hashPassword(password),
          role: body.role === 'admin' ? 'admin' : 'employee',
          teamId: body.teamId || 'team-default',
          department: body.department?.trim() || 'Team',
          position: body.position?.trim() || 'Mitarbeiter/in',
          annualAllowance: Number(body.annualAllowance ?? 30),
          carryoverDays: Number(body.carryoverDays ?? 0),
          workingDays: sanitizeWorkingDays(body.workingDays),
          color: body.color || '#2563eb',
          isActive: true,
        })
        .returning();

      const pub = toPublicEmployee(created);
      const teamRows = await db.select().from(teams);
      const teamName = teamRows.find((t) => t.id === pub.teamId)?.name ?? pub.teamId ?? 'Standard';
      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'employee',
        action: 'employee_created',
        timestamp: new Date(),
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: pub.id,
        targetEmployeeName: pub.name,
        absenceId: null,
        summary: `Mitarbeiter angelegt: ${pub.name}`,
        details: [
          `Team: ${teamName}`,
          `Rolle: ${pub.role === 'admin' ? 'Admin' : 'Mitarbeiter'}`,
          `Jahresurlaub: ${pub.annualAllowance} Tage`,
          `Resturlaub: ${pub.carryoverDays} Tage`,
        ],
        note: null,
      });

      return res.status(201).json({ employee: pub });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody<{
        action?: string;
        id?: string;
        name?: string;
        email?: string;
        password?: string;
        requireChange?: boolean;
        role?: Role;
        teamId?: string;
        department?: string;
        position?: string;
        annualAllowance?: number;
        carryoverDays?: number;
        workingDays?: IsoWeekday[];
        color?: string;
        isActive?: boolean;
        fromYear?: number;
        toYear?: number;
        entries?: Array<{ employeeId: string; nextCarryoverDays: number }>;
      }>(req);

      if (body.action === 'apply_carryover') {
        const entries = Array.isArray(body.entries) ? body.entries : [];
        if (entries.length === 0) {
          return res.status(400).json({ error: 'Keine Mitarbeiter für den Übertrag ausgewählt.' });
        }

        const fromYear = Number(body.fromYear) || new Date().getUTCFullYear();
        const toYear = Number(body.toYear) || fromYear + 1;
        const allRows = await db.select().from(employees);
        const rowMap = new Map(allRows.map((r) => [r.id, r]));
        const details: string[] = [];
        let updatedCount = 0;

        for (const entry of entries) {
          const existing = rowMap.get(entry.employeeId);
          if (!existing) continue;
          const nextDays = Math.max(0, Math.round(Number(entry.nextCarryoverDays) * 10) / 10);
          if (!Number.isFinite(nextDays)) continue;

          await db
            .update(employees)
            .set({ carryoverDays: nextDays })
            .where(eq(employees.id, existing.id));

          updatedCount++;
          details.push(`${existing.name}: ${existing.carryoverDays} → ${nextDays} Tage`);
        }

        if (updatedCount > 0) {
          await db.insert(auditLogs).values({
            id: `log-${crypto.randomUUID()}`,
            category: 'employee',
            action: 'employee_updated',
            timestamp: new Date(),
            actorId: session.sub,
            actorName: session.name,
            targetEmployeeId: null,
            targetEmployeeName: null,
            absenceId: null,
            summary: `Jahreswechsel ${fromYear} → ${toYear}: Resturlaub für ${updatedCount} Mitarbeiter übertragen`,
            details,
            note: null,
          });
        }

        const refreshed = await db.select().from(employees).orderBy(asc(employees.name));
        return res.status(200).json({
          updatedCount,
          employees: refreshed.map(toPublicEmployee),
        });
      }

      if (!body.id) {
        return res.status(400).json({ error: 'Mitarbeiter-ID fehlt.' });
      }

      const [beforeRow] = await db
        .select()
        .from(employees)
        .where(eq(employees.id, body.id))
        .limit(1);

      if (!beforeRow) {
        return res.status(404).json({ error: 'Mitarbeiter nicht gefunden.' });
      }

      if (body.action === 'reset_password') {
        const newPassword = body.password ?? '';
        const validation = validateNewPassword(newPassword);
        if (!validation.valid) {
          return res.status(400).json({ error: validation.error });
        }

        const requireChange =
          body.id === session.sub ? false : body.requireChange !== false;

        const [updated] = await db
          .update(employees)
          .set({
            passwordHash: hashPassword(newPassword),
            mustChangePassword: requireChange,
          })
          .where(eq(employees.id, body.id))
          .returning();

        await clearEmailLoginLockout(beforeRow.email);

        const afterPub = toPublicEmployee(updated);
        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'employee',
          action: 'employee_updated',
          timestamp: new Date(),
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: afterPub.id,
          targetEmployeeName: afterPub.name,
          absenceId: null,
          summary: `Passwort durch Admin zurückgesetzt: ${afterPub.name}`,
          details: [
            'Passwort durch Administrator neu gesetzt',
            ...(requireChange ? ['Passwortwechsel beim nächsten Login angefordert'] : []),
            'Eventuelle Login-Sperre zurückgesetzt',
          ],
          note: null,
        });

        return res.status(200).json({ employee: afterPub });
      }

      const updateValues: Partial<typeof employees.$inferInsert> = {};
      if (body.name !== undefined) updateValues.name = body.name.trim();
      if (body.email !== undefined) updateValues.email = body.email.trim().toLowerCase();
      if (body.role !== undefined) updateValues.role = body.role === 'admin' ? 'admin' : 'employee';
      if (body.teamId !== undefined) updateValues.teamId = body.teamId || 'team-default';
      if (body.department !== undefined) updateValues.department = body.department.trim();
      if (body.position !== undefined) updateValues.position = body.position.trim();
      if (body.annualAllowance !== undefined) {
        updateValues.annualAllowance = Number(body.annualAllowance);
      }
      if (body.carryoverDays !== undefined) updateValues.carryoverDays = Number(body.carryoverDays);
      if (body.workingDays !== undefined) updateValues.workingDays = sanitizeWorkingDays(body.workingDays);
      if (body.color !== undefined) updateValues.color = body.color;
      if (body.isActive !== undefined) updateValues.isActive = Boolean(body.isActive);
      const passwordChanged = Boolean(body.password && body.password.length >= 6);
      if (passwordChanged && body.password) {
        updateValues.passwordHash = hashPassword(body.password);
        if (body.id === session.sub) {
          updateValues.mustChangePassword = false;
        }
      }

      const [updated] = await db
        .update(employees)
        .set(updateValues)
        .where(eq(employees.id, body.id))
        .returning();

      if (passwordChanged) {
        await clearEmailLoginLockout(updated.email);
      }

      const teamRows = await db.select().from(teams);
      const teamNameMap = new Map(teamRows.map((t) => [t.id, t.name]));
      const beforePub = toPublicEmployee(beforeRow);
      const afterPub = toPublicEmployee(updated);
      const diffs = diffEmployeeChanges(beforePub, afterPub, teamNameMap);
      if (passwordChanged) {
        diffs.push('Passwort neu gesetzt');
      }

      if (diffs.length > 0) {
        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'employee',
          action: 'employee_updated',
          timestamp: new Date(),
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: afterPub.id,
          targetEmployeeName: afterPub.name,
          absenceId: null,
          summary: `Mitarbeiterdaten geändert: ${afterPub.name}`,
          details: diffs,
          note: null,
        });
      }

      return res.status(200).json({ employee: afterPub });
    }

    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id : '';
      if (!id) {
        return res.status(400).json({ error: 'Mitarbeiter-ID fehlt.' });
      }
      if (id === session.sub) {
        return res.status(400).json({ error: 'Du kannst deinen eigenen Admin-Account nicht löschen.' });
      }
      const [existing] = await db.select().from(employees).where(eq(employees.id, id)).limit(1);
      await db.delete(employees).where(eq(employees.id, id));
      if (existing) {
        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'employee',
          action: 'employee_deleted',
          timestamp: new Date(),
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: existing.id,
          targetEmployeeName: existing.name,
          absenceId: null,
          summary: `Mitarbeiter entfernt: ${existing.name}`,
          details: [`E-Mail: ${existing.email}`],
          note: null,
        });
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  } catch (err) {
    console.error('employees error:', err);
    return res.status(500).json({ error: 'Interner Serverfehler bei Mitarbeiterdaten.' });
  }
}
