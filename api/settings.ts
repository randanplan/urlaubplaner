import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { eq } from 'drizzle-orm';
import { diffSettingsChanges } from '../shared/history.js';
import { buildTestEmail } from '../shared/mailTemplates.js';
import { FEDERAL_STATES, type FederalState, type TeamSettings } from '../shared/types.js';
import { getSessionUser, parseJsonBody } from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import {
  getMailProviderStatus,
  getPublicAppUrl,
  sendNotificationEmail,
} from './_lib/mailer.js';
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
    notifyOnNewRequest: row.notifyOnNewRequest,
    notifyOnDecision: row.notifyOnDecision,
    notifySubstitute: row.notifySubstitute,
    notifyShiftSwap: row.notifyShiftSwap,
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

    if (req.method === 'POST') {
      if (session.role !== 'admin') {
        return res.status(403).json({
          error: 'Nur Administratoren dürfen eine Test-E-Mail auslösen.',
        });
      }

      const body = parseJsonBody<{ action?: string; recipient?: string }>(req);
      if (body.action !== 'test_email') {
        return res.status(400).json({ error: 'Unbekannte Aktion.' });
      }

      const status = getMailProviderStatus();
      if (!status.configured) {
        return res.status(400).json({
          error: 'Kein Mail-Provider konfiguriert (RESEND_API_KEY, M365_* oder SMTP_* fehlt).',
        });
      }

      const recipient = body.recipient?.trim() || session.email;
      const providerLabel =
        status.provider === 'microsoft365'
          ? 'Microsoft 365 (Graph API)'
          : status.provider === 'smtp'
            ? 'Microsoft 365 / SMTP'
            : 'Resend';

      const mail = buildTestEmail({
        triggeredByName: session.name,
        providerLabel,
        appUrl: getPublicAppUrl(),
      });

      const result = await sendNotificationEmail({ to: recipient, ...mail });
      if (!result.sent) {
        return res.status(502).json({
          error: `Test-E-Mail über ${providerLabel} konnte nicht zugestellt werden. Bitte Vercel-Logs & API-Key prüfen.`,
        });
      }

      return res.status(200).json({
        ok: true,
        provider: result.provider,
        recipient,
        testOverrideActive: status.testOverrideActive,
      });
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
        notifyOnNewRequest: Boolean(
          body.notifyOnNewRequest ?? beforeSettings.notifyOnNewRequest ?? true,
        ),
        notifyOnDecision: Boolean(
          body.notifyOnDecision ?? beforeSettings.notifyOnDecision ?? true,
        ),
        notifySubstitute: Boolean(
          body.notifySubstitute ?? beforeSettings.notifySubstitute ?? true,
        ),
        notifyShiftSwap: Boolean(
          body.notifyShiftSwap ?? beforeSettings.notifyShiftSwap ?? true,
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
            notifyOnNewRequest: nextValues.notifyOnNewRequest,
            notifyOnDecision: nextValues.notifyOnDecision,
            notifySubstitute: nextValues.notifySubstitute,
            notifyShiftSwap: nextValues.notifyShiftSwap,
            updatedAt: nextValues.updatedAt,
          },
        })
        .returning();

      const afterSettings = toSettings(saved);
      const diffs = diffSettingsChanges(beforeSettings, afterSettings);
      if ((beforeSettings.notifyOnNewRequest ?? true) !== (afterSettings.notifyOnNewRequest ?? true)) {
        diffs.push(`Mail bei neuen Anträgen: ${afterSettings.notifyOnNewRequest ? 'Aktiv' : 'Aus'}`);
      }
      if ((beforeSettings.notifyOnDecision ?? true) !== (afterSettings.notifyOnDecision ?? true)) {
        diffs.push(`Mail bei Freigabe/Ablehnung: ${afterSettings.notifyOnDecision ? 'Aktiv' : 'Aus'}`);
      }
      if ((beforeSettings.notifySubstitute ?? true) !== (afterSettings.notifySubstitute ?? true)) {
        diffs.push(`Mail an Vertretung: ${afterSettings.notifySubstitute ? 'Aktiv' : 'Aus'}`);
      }
      if ((beforeSettings.notifyShiftSwap ?? true) !== (afterSettings.notifyShiftSwap ?? true)) {
        diffs.push(`Mail bei Schichttausch: ${afterSettings.notifyShiftSwap ? 'Aktiv' : 'Aus'}`);
      }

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
          summary: 'Team- & Benachrichtigungs-Einstellungen geändert',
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
