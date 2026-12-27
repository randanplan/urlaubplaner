import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { asc, eq, inArray, ne } from 'drizzle-orm';
import { diffTeamChanges } from '../shared/history.js';
import type { Team } from '../shared/types.js';
import { getSessionUser, parseJsonBody } from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import { auditLogs, employees, teams } from './_lib/schema.js';
import { DEMO_TEAMS } from './_lib/seedData.js';

function toTeam(row: typeof teams.$inferSelect): Team {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color,
    minPresentEmployees: row.minPresentEmployees,
    createdAt: row.createdAt.toISOString(),
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!isDatabaseConfigured()) {
      if (req.method === 'GET') {
        return res.status(200).json({ teams: DEMO_TEAMS, mode: 'demo' });
      }
      return res.status(409).json({
        error: 'Teams werden im Demo-Modus lokal im Browser gespeichert (keine Live-DB verbunden).',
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
      const rows = await db.select().from(teams).orderBy(asc(teams.name));
      return res.status(200).json({
        teams: rows.map(toTeam),
        mode: 'postgres',
      });
    }

    if (session.role !== 'admin') {
      return res.status(403).json({ error: 'Nur Administratoren dürfen Teams verwalten.' });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody<{
        name?: string;
        description?: string;
        color?: string;
        minPresentEmployees?: number;
        memberIds?: string[];
      }>(req);

      const name = body.name?.trim();
      if (!name) {
        return res.status(400).json({ error: 'Bitte einen Teamnamen angeben.' });
      }

      const id = `team-${crypto.randomUUID()}`;
      const [created] = await db
        .insert(teams)
        .values({
          id,
          name,
          description: body.description?.trim() ?? '',
          color: body.color || '#2563eb',
          minPresentEmployees: Math.max(0, Number(body.minPresentEmployees ?? 1)),
        })
        .returning();

      const memberIds = Array.isArray(body.memberIds)
        ? body.memberIds.filter((m): m is string => typeof m === 'string' && m.length > 0)
        : [];

      if (memberIds.length > 0) {
        await db.update(employees).set({ teamId: id }).where(inArray(employees.id, memberIds));
      }

      const pub = toTeam(created);
      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'team',
        action: 'team_created',
        timestamp: new Date(),
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: `Neues Team erstellt: ${pub.name}`,
        details: [
          `Mindestbesetzung: ${pub.minPresentEmployees} Personen`,
          ...(pub.description ? [`Beschreibung: ${pub.description}`] : []),
          ...(memberIds.length > 0 ? [`Zugewiesene Mitarbeiter: ${memberIds.length}`] : []),
        ],
        note: null,
      });

      return res.status(201).json({ team: pub });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody<{
        id?: string;
        name?: string;
        description?: string;
        color?: string;
        minPresentEmployees?: number;
        memberIds?: string[];
      }>(req);

      if (!body.id) {
        return res.status(400).json({ error: 'Team-ID fehlt.' });
      }

      const [beforeRow] = await db.select().from(teams).where(eq(teams.id, body.id)).limit(1);
      if (!beforeRow) {
        return res.status(404).json({ error: 'Team nicht gefunden.' });
      }

      const [updated] = await db
        .update(teams)
        .set({
          name: body.name?.trim() || beforeRow.name,
          description: body.description !== undefined ? body.description.trim() : beforeRow.description,
          color: body.color || beforeRow.color,
          minPresentEmployees:
            body.minPresentEmployees !== undefined
              ? Math.max(0, Number(body.minPresentEmployees))
              : beforeRow.minPresentEmployees,
        })
        .where(eq(teams.id, body.id))
        .returning();

      const details = diffTeamChanges(toTeam(beforeRow), toTeam(updated));

      if (Array.isArray(body.memberIds)) {
        const nextSet = new Set(body.memberIds.filter((m): m is string => typeof m === 'string'));
        const allTeams = await db.select().from(teams).orderBy(asc(teams.name));
        const fallbackTeam = allTeams.find((t) => t.id !== body.id);
        const allEmployees = await db.select().from(employees);

        let addedCount = 0;
        let removedCount = 0;

        for (const emp of allEmployees) {
          const isSelected = nextSet.has(emp.id);
          const wasMember = emp.teamId === body.id;

          if (isSelected && !wasMember) {
            await db.update(employees).set({ teamId: body.id }).where(eq(employees.id, emp.id));
            addedCount += 1;
          } else if (!isSelected && wasMember && fallbackTeam) {
            await db
              .update(employees)
              .set({ teamId: fallbackTeam.id })
              .where(eq(employees.id, emp.id));
            removedCount += 1;
          }
        }

        if (addedCount > 0) details.push(`Mitarbeiter hinzugefügt: ${addedCount}`);
        if (removedCount > 0) details.push(`Mitarbeiter verschoben: ${removedCount}`);
      }

      const pub = toTeam(updated);
      if (details.length > 0) {
        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'team',
          action: 'team_updated',
          timestamp: new Date(),
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: null,
          targetEmployeeName: null,
          absenceId: null,
          summary: `Team bearbeitet: ${pub.name}`,
          details,
          note: null,
        });
      }

      return res.status(200).json({ team: pub });
    }

    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id : '';
      if (!id) {
        return res.status(400).json({ error: 'Team-ID fehlt.' });
      }

      const otherTeams = await db
        .select()
        .from(teams)
        .where(ne(teams.id, id))
        .orderBy(asc(teams.name));

      if (otherTeams.length === 0) {
        return res.status(400).json({
          error: 'Das letzte verbleibende Team kann nicht gelöscht werden.',
        });
      }

      const [existing] = await db.select().from(teams).where(eq(teams.id, id)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Team nicht gefunden.' });
      }

      const fallback = otherTeams[0];
      await db.update(employees).set({ teamId: fallback.id }).where(eq(employees.teamId, id));
      await db.delete(teams).where(eq(teams.id, id));

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'team',
        action: 'team_deleted',
        timestamp: new Date(),
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: `Team gelöscht: ${existing.name}`,
        details: [`Verbliebene Mitarbeiter verschoben nach: ${fallback.name}`],
        note: null,
      });

      return res.status(200).json({ ok: true, fallbackTeamId: fallback.id });
    }

    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  } catch (err) {
    console.error('teams error:', err);
    return res.status(500).json({ error: 'Interner Serverfehler bei Teams.' });
  }
}
