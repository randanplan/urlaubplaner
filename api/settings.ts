import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { eq } from 'drizzle-orm';
import { diffSettingsChanges } from '../shared/history.js';
import { FEDERAL_STATES, type FederalState, type TeamSettings } from '../shared/types.js';
import { getSessionUser, parseJsonBody } from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import { auditLogs, teamSettings } from './_lib/schema.js';
import { DEMO_SETTINGS } from './_lib/seedData.js';

const VALID_STATE_CODES = new Set<string>(FEDERAL_STATES.map((s) => s.code));

function toSettings(row?: typeof teamSettings.$inferSelect): TeamSettings {
  if (!row) return DEMO_SETTINGS;
  return {
    id: row.id,
    teamName: row.teamName,
    defaultState: row.defaultState,
    minPresentEmployees: row.minPresentEmployees,
    halfDayChristmasEve: row.halfDayChristmasEve,
    halfDayNewYearsEve: row.halfDayNewYearsEve,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!isDatabaseConfigured()) {
      if (req.method === 'GET') {
        return res.status(200).json({ settings: DEMO_SETTINGS, mode: 'demo' });
      }
      return res.status(409).json({
        error: 'Einstellungen werden im Demo-Modus lokal im Browser gespeichert (keine Live-DB verbunden).',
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
      const [row] = await db
        .select()
        .from(teamSettings)
        .where(eq(teamSettings.id, 'default'))
        .limit(1);
      return res.status(200).json({ settings: toSettings(row), mode: 'postgres' });
    }

    if (req.method === 'PATCH') {
      if (session.role !== 'admin') {
        return res.status(403).json({
          error: 'Nur Administratoren dürfen Team-Einstellungen ändern.',
        });
      }

      const body = parseJsonBody<Partial<TeamSettings>>(req);
      const [existing] = await db
        .select()
        .from(teamSettings)
        .where(eq(teamSettings.id, 'default'))
        .limit(1);

      const beforeSettings = toSettings(existing);

      const nextState: FederalState =
        body.defaultState && VALID_STATE_CODES.has(body.defaultState)
          ? body.defaultState
          : beforeSettings.defaultState;

      const nextValues = {
        id: 'default',
        teamName: body.teamName?.trim() || beforeSettings.teamName,
        defaultState: nextState,
        minPresentEmployees: Math.max(
          0,
          Number(body.minPresentEmployees ?? beforeSettings.minPresentEmployees),
        ),
        halfDayChristmasEve: Boolean(
          body.halfDayChristmasEve ?? beforeSettings.halfDayChristmasEve,
        ),
        halfDayNewYearsEve: Boolean(
          body.halfDayNewYearsEve ?? beforeSettings.halfDayNewYearsEve,
        ),
        updatedAt: new Date(),
      };

      const [saved] = await db
        .insert(teamSettings)
        .values(nextValues)
        .onConflictDoUpdate({
          target: teamSettings.id,
          set: {
            teamName: nextValues.teamName,
            defaultState: nextValues.defaultState,
            minPresentEmployees: nextValues.minPresentEmployees,
            halfDayChristmasEve: nextValues.halfDayChristmasEve,
            halfDayNewYearsEve: nextValues.halfDayNewYearsEve,
            updatedAt: nextValues.updatedAt,
          },
        })
        .returning();

      const afterSettings = toSettings(saved);
      const diffs = diffSettingsChanges(beforeSettings, afterSettings);

      if (diffs.length > 0) {
        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'settings',
          action: 'settings_updated',
          timestamp: new Date(),
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: null,
          targetEmployeeName: null,
          absenceId: null,
          summary: 'Team- & Feiertags-Einstellungen geändert',
          details: diffs,
          note: null,
        });
      }

      return res.status(200).json({ settings: afterSettings });
    }

    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  } catch (err) {
    console.error('settings error:', err);
    return res.status(500).json({ error: 'Interner Serverfehler bei Einstellungen.' });
  }
}
