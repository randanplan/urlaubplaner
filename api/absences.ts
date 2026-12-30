import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { asc, desc, eq } from 'drizzle-orm';
import { calculateAbsenceDays, evaluateConflicts } from '../shared/holidays.js';
import { diffAbsenceChanges } from '../shared/history.js';
import {
  buildDecisionEmployeeEmail,
  buildNewRequestAdminEmail,
  buildSubstituteNotificationEmail,
  buildUpdatedRequestAdminEmail,
} from '../shared/mailTemplates.js';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type AbsenceHistoryEvent,
  type AbsenceStatus,
  type AbsenceType,
  type AuditLogEntry,
  type Employee,
  type HistoryAction,
  type TeamSettings,
} from '../shared/types.js';
import { getSessionUser, parseJsonBody } from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import { getPublicAppUrl, sendNotificationEmail } from './_lib/mailer.js';
import { absences, auditLogs, employees, teamSettings, teams } from './_lib/schema.js';
import { DEMO_ABSENCES, DEMO_AUDIT_LOGS, DEMO_SETTINGS } from './_lib/seedData.js';

function getAdminEmails(allEmployees: Employee[], teamId?: string): string[] {
  const activeAdmins = allEmployees.filter((e) => e.isActive && e.role === 'admin' && e.email);
  if (teamId) {
    const teamAdmins = activeAdmins.filter((e) => e.teamId === teamId);
    if (teamAdmins.length > 0) return teamAdmins.map((e) => e.email);
  }
  return activeAdmins.map((e) => e.email);
}

const VALID_TYPES: AbsenceType[] = ['vacation', 'sick', 'special', 'flextime', 'remote'];

function fmtDateDe(iso: string): string {
  const parts = iso.split('-');
  return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : iso;
}

function fmtRangeDe(start: string, end: string): string {
  return start === end ? fmtDateDe(start) : `${fmtDateDe(start)} – ${fmtDateDe(end)}`;
}

function fmtDaysDe(days: number): string {
  const n = Number.isInteger(days) ? String(days) : days.toFixed(1).replace('.', ',');
  return `${n} ${days === 1 ? 'Tag' : 'Tage'}`;
}

function toAbsence(row: typeof absences.$inferSelect): Absence {
  return {
    id: row.id,
    employeeId: row.employeeId,
    type: row.type,
    status: row.status,
    startDate: row.startDate,
    endDate: row.endDate,
    isHalfDay: row.isHalfDay,
    deductedDays: row.deductedDays,
    substituteEmployeeId: row.substituteEmployeeId,
    note: row.note,
    adminNote: row.adminNote,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    history: Array.isArray(row.history) ? row.history : [],
  };
}

function toAuditLog(row: typeof auditLogs.$inferSelect): AuditLogEntry {
  return {
    id: row.id,
    category: row.category,
    action: row.action,
    timestamp: row.timestamp.toISOString(),
    actorId: row.actorId,
    actorName: row.actorName,
    targetEmployeeId: row.targetEmployeeId,
    targetEmployeeName: row.targetEmployeeName,
    absenceId: row.absenceId,
    summary: row.summary,
    details: Array.isArray(row.details) ? row.details : [],
    note: row.note,
  };
}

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
    updatedAt: row.updatedAt.toISOString(),
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!isDatabaseConfigured()) {
      if (req.method === 'GET') {
        return res.status(200).json({
          absences: DEMO_ABSENCES,
          auditLogs: DEMO_AUDIT_LOGS,
          mode: 'demo',
        });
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
      const [rows, logRows] = await Promise.all([
        db.select().from(absences).orderBy(asc(absences.startDate)),
        db.select().from(auditLogs).orderBy(desc(auditLogs.timestamp)),
      ]);
      return res.status(200).json({
        absences: rows.map(toAbsence),
        auditLogs: logRows.map(toAuditLog),
        mode: 'postgres',
      });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody<{
        employeeId?: string;
        type?: AbsenceType;
        startDate?: string;
        endDate?: string;
        isHalfDay?: boolean;
        substituteEmployeeId?: string | null;
        note?: string | null;
        autoApprove?: boolean;
      }>(req);

      const targetEmployeeId =
        session.role === 'admin' && body.employeeId ? body.employeeId : session.sub;
      const type = body.type && VALID_TYPES.includes(body.type) ? body.type : 'vacation';
      const startDate = body.startDate ?? '';
      const endDate = body.endDate ?? startDate;
      const isHalfDay = Boolean(body.isHalfDay);

      if (!startDate || !endDate || startDate > endDate) {
        return res.status(400).json({ error: 'Bitte einen gültigen Zeitraum angeben.' });
      }

      const [empRows, teamRows, settingsRows, existingRows] = await Promise.all([
        db.select().from(employees),
        db.select().from(teams),
        db.select().from(teamSettings).where(eq(teamSettings.id, 'default')).limit(1),
        db.select().from(absences),
      ]);

      const publicEmployees = empRows.map(toPublicEmployee);
      const targetEmployee = publicEmployees.find((e) => e.id === targetEmployeeId);
      if (!targetEmployee) {
        return res.status(404).json({ error: 'Mitarbeiter nicht gefunden.' });
      }

      const substituteEmp = body.substituteEmployeeId
        ? publicEmployees.find((e) => e.id === body.substituteEmployeeId)
        : null;

      const settings = toSettings(settingsRows[0]);
      const calculation = calculateAbsenceDays({
        startDate,
        endDate,
        type,
        workingDays: targetEmployee.workingDays,
        state: settings.defaultState,
        isHalfDay,
        halfDayChristmasEve: settings.halfDayChristmasEve,
        halfDayNewYearsEve: settings.halfDayNewYearsEve,
      });

      const targetTeam = teamRows.find((t) => t.id === targetEmployee.teamId);
      const conflictEmployees = targetTeam
        ? publicEmployees.filter((e) => e.teamId === targetTeam.id)
        : publicEmployees;
      const conflictSettings = targetTeam
        ? { ...settings, minPresentEmployees: targetTeam.minPresentEmployees }
        : settings;

      const conflicts = evaluateConflicts(
        {
          employeeId: targetEmployeeId,
          type,
          startDate,
          endDate,
          substituteEmployeeId: body.substituteEmployeeId ?? null,
        },
        conflictEmployees,
        existingRows.map(toAbsence),
        conflictSettings,
      );

      const initialStatus: AbsenceStatus =
        session.role === 'admin' && body.autoApprove ? 'approved' : 'pending';
      const now = new Date();
      const nowIso = now.toISOString();
      const id = `abs-${crypto.randomUUID()}`;
      const typeLabel = ABSENCE_TYPE_META[type].label;
      const rangeText = `${fmtRangeDe(startDate, endDate)}${isHalfDay ? ' (½ Tag)' : ''}`;
      const trimmedNote = body.note?.trim() || null;

      const history: AbsenceHistoryEvent[] = [
        {
          id: `evt-${crypto.randomUUID()}`,
          action: 'created',
          timestamp: nowIso,
          actorId: session.sub,
          actorName: session.name,
          summary: `${typeLabel} eingetragen (${rangeText}, Abzug: ${fmtDaysDe(calculation.deductedVacationDays)})`,
          note: trimmedNote,
        },
      ];

      if (initialStatus === 'approved') {
        history.push({
          id: `evt-${crypto.randomUUID()}`,
          action: 'approved',
          timestamp: nowIso,
          actorId: session.sub,
          actorName: session.name,
          summary: `Direkt freigegeben durch Admin (${typeLabel}, ${rangeText})`,
          note: null,
        });
      }

      const [created] = await db
        .insert(absences)
        .values({
          id,
          employeeId: targetEmployeeId,
          type,
          status: initialStatus,
          startDate,
          endDate,
          isHalfDay,
          deductedDays: calculation.deductedVacationDays,
          substituteEmployeeId: body.substituteEmployeeId || null,
          note: trimmedNote,
          adminNote: null,
          decidedBy: initialStatus === 'approved' ? session.sub : null,
          decidedAt: initialStatus === 'approved' ? now : null,
          history,
        })
        .returning();

      const baseDetails = [
        `Art: ${typeLabel}`,
        `Zeitraum: ${rangeText}`,
        `Urlaubsabzug: ${fmtDaysDe(calculation.deductedVacationDays)}`,
        ...(substituteEmp ? [`Vertretung: ${substituteEmp.name}`] : []),
      ];

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'absence',
        action: 'absence_created',
        timestamp: now,
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: targetEmployee.id,
        targetEmployeeName: targetEmployee.name,
        absenceId: id,
        summary: `${typeLabel} für ${targetEmployee.name} eingetragen`,
        details: baseDetails,
        note: trimmedNote,
      });

      if (initialStatus === 'approved') {
        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'absence',
          action: 'absence_approved',
          timestamp: now,
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: targetEmployee.id,
          targetEmployeeName: targetEmployee.name,
          absenceId: id,
          summary: `${typeLabel} für ${targetEmployee.name} direkt freigegeben`,
          details: baseDetails,
          note: null,
        });
      }

      if (initialStatus === 'pending' && settings.notifyOnNewRequest !== false) {
        const adminEmails = getAdminEmails(publicEmployees, targetEmployee.teamId);
        if (adminEmails.length > 0) {
          const mail = buildNewRequestAdminEmail({
            employeeName: targetEmployee.name,
            teamName: targetTeam?.name,
            type,
            startDate,
            endDate,
            isHalfDay,
            deductedDays: calculation.deductedVacationDays,
            substituteName: substituteEmp?.name ?? null,
            note: trimmedNote,
            warnings: conflicts.warnings,
            appUrl: getPublicAppUrl(),
          });
          await sendNotificationEmail({ to: adminEmails, ...mail });
        }
      } else if (
        initialStatus === 'approved' &&
        settings.notifySubstitute !== false &&
        substituteEmp?.email &&
        substituteEmp.id !== targetEmployee.id
      ) {
        const subMail = buildSubstituteNotificationEmail({
          substituteName: substituteEmp.name,
          absentEmployeeName: targetEmployee.name,
          teamName: targetTeam?.name,
          type,
          startDate,
          endDate,
          isHalfDay,
          note: trimmedNote,
          appUrl: getPublicAppUrl(),
        });
        await sendNotificationEmail({ to: substituteEmp.email, ...subMail });
      }

      return res.status(201).json({
        absence: toAbsence(created),
        warnings: conflicts.warnings,
      });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody<{
        id?: string;
        action?: 'approve' | 'reject' | 'cancel' | 'update';
        type?: AbsenceType;
        startDate?: string;
        endDate?: string;
        isHalfDay?: boolean;
        substituteEmployeeId?: string | null;
        note?: string | null;
        adminNote?: string | null;
        approveAfterUpdate?: boolean;
      }>(req);

      if (!body.id || !body.action) {
        return res.status(400).json({ error: 'ID und Aktion sind erforderlich.' });
      }

      const [existing] = await db
        .select()
        .from(absences)
        .where(eq(absences.id, body.id))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: 'Abwesenheitseintrag nicht gefunden.' });
      }

      const [targetEmp] = await db
        .select()
        .from(employees)
        .where(eq(employees.id, existing.employeeId))
        .limit(1);

      const now = new Date();
      const nowIso = now.toISOString();
      const typeLabel = ABSENCE_TYPE_META[existing.type].label;
      const rangeText = `${fmtRangeDe(existing.startDate, existing.endDate)}${
        existing.isHalfDay ? ' (½ Tag)' : ''
      }`;
      const existingHistory = Array.isArray(existing.history) ? existing.history : [];

      if (body.action === 'update') {
        const isAdmin = session.role === 'admin';
        const isOwnEditable =
          existing.employeeId === session.sub &&
          (existing.status === 'pending' || existing.status === 'approved');
        if (!isAdmin && !isOwnEditable) {
          return res.status(403).json({
            error: 'Keine Berechtigung zum Bearbeiten dieses Eintrags.',
          });
        }

        const nextType = body.type && VALID_TYPES.includes(body.type) ? body.type : existing.type;
        const nextStartDate = body.startDate ?? existing.startDate;
        const nextEndDate = body.endDate ?? existing.endDate;
        if (!nextStartDate || !nextEndDate || nextStartDate > nextEndDate) {
          return res.status(400).json({ error: 'Bitte einen gültigen Zeitraum angeben.' });
        }

        const nextIsHalfDay = nextStartDate === nextEndDate && Boolean(body.isHalfDay);
        const nextSubstituteEmployeeId =
          body.substituteEmployeeId !== undefined
            ? body.substituteEmployeeId || null
            : existing.substituteEmployeeId;
        const nextNote =
          body.note !== undefined ? body.note?.trim() || null : existing.note;
        const nextAdminNote = isAdmin
          ? body.adminNote !== undefined
            ? body.adminNote?.trim() || null
            : existing.adminNote
          : existing.adminNote;

        const [empRows, teamRows, settingsRows, existingRows] = await Promise.all([
          db.select().from(employees),
          db.select().from(teams),
          db.select().from(teamSettings).where(eq(teamSettings.id, 'default')).limit(1),
          db.select().from(absences),
        ]);

        const publicEmployees = empRows.map(toPublicEmployee);
        const employeeMap = new Map(publicEmployees.map((e) => [e.id, e]));
        const ownerEmployee = employeeMap.get(existing.employeeId);
        if (!ownerEmployee) {
          return res.status(404).json({ error: 'Zugehöriger Mitarbeiter nicht gefunden.' });
        }

        const settings = toSettings(settingsRows[0]);
        const calculation = calculateAbsenceDays({
          startDate: nextStartDate,
          endDate: nextEndDate,
          type: nextType,
          workingDays: ownerEmployee.workingDays,
          state: settings.defaultState,
          isHalfDay: nextIsHalfDay,
          halfDayChristmasEve: settings.halfDayChristmasEve,
          halfDayNewYearsEve: settings.halfDayNewYearsEve,
        });

        const targetTeam = teamRows.find((t) => t.id === ownerEmployee.teamId);
        const conflictEmployees = targetTeam
          ? publicEmployees.filter((e) => e.teamId === targetTeam.id)
          : publicEmployees;
        const conflictSettings = targetTeam
          ? { ...settings, minPresentEmployees: targetTeam.minPresentEmployees }
          : settings;

        const conflicts = evaluateConflicts(
          {
            id: existing.id,
            employeeId: existing.employeeId,
            type: nextType,
            startDate: nextStartDate,
            endDate: nextEndDate,
            substituteEmployeeId: nextSubstituteEmployeeId,
          },
          conflictEmployees,
          existingRows.map(toAbsence),
          conflictSettings,
        );

        const beforeAbsence = toAbsence(existing);
        const hasFieldChanges =
          nextType !== existing.type ||
          nextStartDate !== existing.startDate ||
          nextEndDate !== existing.endDate ||
          nextIsHalfDay !== existing.isHalfDay ||
          nextSubstituteEmployeeId !== existing.substituteEmployeeId ||
          nextNote !== existing.note ||
          nextAdminNote !== existing.adminNote;
        const shouldApproveNow = isAdmin && Boolean(body.approveAfterUpdate) && existing.status !== 'approved';

        if (!hasFieldChanges && !shouldApproveNow) {
          return res.status(200).json({
            absence: beforeAbsence,
            warnings: conflicts.warnings,
            unchanged: true,
          });
        }

        let nextStatus: AbsenceStatus = existing.status;
        let nextDecidedBy: string | null = existing.decidedBy;
        let nextDecidedAt: Date | null = existing.decidedAt;

        if (!isAdmin) {
          nextStatus = 'pending';
          nextDecidedBy = null;
          nextDecidedAt = null;
        } else if (shouldApproveNow) {
          nextStatus = 'approved';
          nextDecidedBy = session.sub;
          nextDecidedAt = now;
        }

        const candidateAfter: Absence = {
          ...beforeAbsence,
          type: nextType,
          startDate: nextStartDate,
          endDate: nextEndDate,
          isHalfDay: nextIsHalfDay,
          deductedDays: calculation.deductedVacationDays,
          substituteEmployeeId: nextSubstituteEmployeeId,
          note: nextNote,
          adminNote: nextAdminNote,
          status: nextStatus,
          decidedBy: nextDecidedBy,
          decidedAt: nextDecidedAt ? nextDecidedAt.toISOString() : null,
        };

        const diffs = diffAbsenceChanges(beforeAbsence, candidateAfter, employeeMap);
        const nextTypeLabel = ABSENCE_TYPE_META[nextType].label;
        const nextRangeText = `${fmtRangeDe(nextStartDate, nextEndDate)}${
          nextIsHalfDay ? ' (½ Tag)' : ''
        }`;
        const nextHistory = [...existingHistory];

        if (hasFieldChanges) {
          const resetNotice = !isAdmin && existing.status === 'approved';
          const updateSummary = resetNotice
            ? `Änderung beantragt (erneute Freigabe erforderlich): ${nextTypeLabel}, ${nextRangeText}`
            : `Eintrag bearbeitet (${nextTypeLabel}, ${nextRangeText})`;
          nextHistory.push({
            id: `evt-${crypto.randomUUID()}`,
            action: 'updated',
            timestamp: nowIso,
            actorId: session.sub,
            actorName: session.name,
            summary: updateSummary,
            note: isAdmin ? nextAdminNote : nextNote,
          });
        }

        if (shouldApproveNow) {
          nextHistory.push({
            id: `evt-${crypto.randomUUID()}`,
            action: 'approved',
            timestamp: nowIso,
            actorId: session.sub,
            actorName: session.name,
            summary: `Antrag freigegeben (${nextTypeLabel}, ${nextRangeText})`,
            note: nextAdminNote,
          });
        }

        const [updated] = await db
          .update(absences)
          .set({
            type: nextType,
            status: nextStatus,
            startDate: nextStartDate,
            endDate: nextEndDate,
            isHalfDay: nextIsHalfDay,
            deductedDays: calculation.deductedVacationDays,
            substituteEmployeeId: nextSubstituteEmployeeId,
            note: nextNote,
            adminNote: nextAdminNote,
            decidedBy: nextDecidedBy,
            decidedAt: nextDecidedAt,
            history: nextHistory,
          })
          .where(eq(absences.id, body.id))
          .returning();

        if (hasFieldChanges) {
          await db.insert(auditLogs).values({
            id: `log-${crypto.randomUUID()}`,
            category: 'absence',
            action: 'absence_updated',
            timestamp: now,
            actorId: session.sub,
            actorName: session.name,
            targetEmployeeId: existing.employeeId,
            targetEmployeeName: targetEmp?.name ?? 'Mitarbeiter',
            absenceId: existing.id,
            summary:
              !isAdmin && existing.status === 'approved'
                ? `Änderung an genehmigtem Antrag von ${targetEmp?.name ?? 'Mitarbeiter'} beantragt`
                : `Antrag von ${targetEmp?.name ?? 'Mitarbeiter'} bearbeitet`,
            details: diffs,
            note: isAdmin ? nextAdminNote : nextNote,
          });
        }

        if (shouldApproveNow) {
          await db.insert(auditLogs).values({
            id: `log-${crypto.randomUUID()}`,
            category: 'absence',
            action: 'absence_approved',
            timestamp: now,
            actorId: session.sub,
            actorName: session.name,
            targetEmployeeId: existing.employeeId,
            targetEmployeeName: targetEmp?.name ?? 'Mitarbeiter',
            absenceId: existing.id,
            summary: `Antrag von ${targetEmp?.name ?? 'Mitarbeiter'} freigegeben`,
            details: [
              `Art: ${nextTypeLabel}`,
              `Zeitraum: ${nextRangeText}`,
              `Urlaubsabzug: ${fmtDaysDe(calculation.deductedVacationDays)}`,
            ],
            note: nextAdminNote,
          });
        }

        if (!isAdmin && hasFieldChanges && targetEmp && settings.notifyOnNewRequest !== false) {
          const adminEmails = getAdminEmails(publicEmployees, targetEmp.teamId);
          if (adminEmails.length > 0) {
            const mail = buildUpdatedRequestAdminEmail({
              employeeName: targetEmp.name,
              teamName: targetTeam?.name,
              type: nextType,
              startDate: nextStartDate,
              endDate: nextEndDate,
              isHalfDay: nextIsHalfDay,
              changes: diffs,
              appUrl: getPublicAppUrl(),
            });
            await sendNotificationEmail({ to: adminEmails, ...mail });
          }
        } else if (shouldApproveNow && targetEmp) {
          if (settings.notifyOnDecision !== false && targetEmp.email) {
            const mail = buildDecisionEmployeeEmail({
              employeeName: targetEmp.name,
              decision: 'approved',
              decidedByName: session.name,
              type: nextType,
              startDate: nextStartDate,
              endDate: nextEndDate,
              isHalfDay: nextIsHalfDay,
              deductedDays: calculation.deductedVacationDays,
              adminNote: nextAdminNote,
              appUrl: getPublicAppUrl(),
            });
            await sendNotificationEmail({ to: targetEmp.email, ...mail });
          }
          const nextSubEmp = nextSubstituteEmployeeId
            ? publicEmployees.find((e) => e.id === nextSubstituteEmployeeId)
            : undefined;
          if (
            settings.notifySubstitute !== false &&
            nextSubEmp?.email &&
            nextSubEmp.id !== targetEmp.id
          ) {
            const subMail = buildSubstituteNotificationEmail({
              substituteName: nextSubEmp.name,
              absentEmployeeName: targetEmp.name,
              teamName: targetTeam?.name,
              type: nextType,
              startDate: nextStartDate,
              endDate: nextEndDate,
              isHalfDay: nextIsHalfDay,
              note: nextNote,
              appUrl: getPublicAppUrl(),
            });
            await sendNotificationEmail({ to: nextSubEmp.email, ...subMail });
          }
        }

        return res.status(200).json({
          absence: toAbsence(updated),
          warnings: conflicts.warnings,
        });
      }

      if (body.action === 'cancel') {
        const isOwnPending = existing.employeeId === session.sub && existing.status === 'pending';
        if (session.role !== 'admin' && !isOwnPending) {
          return res.status(403).json({
            error: 'Mitarbeiter dürfen nur eigene ausstehende Anträge stornieren.',
          });
        }
        const cancelEvent: AbsenceHistoryEvent = {
          id: `evt-${crypto.randomUUID()}`,
          action: 'cancelled',
          timestamp: nowIso,
          actorId: session.sub,
          actorName: session.name,
          summary: `Antrag storniert (${typeLabel}, ${rangeText})`,
          note: null,
        };
        const [updated] = await db
          .update(absences)
          .set({
            status: 'cancelled',
            decidedBy: session.sub,
            decidedAt: now,
            history: [...existingHistory, cancelEvent],
          })
          .where(eq(absences.id, body.id))
          .returning();

        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'absence',
          action: 'absence_cancelled',
          timestamp: now,
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: existing.employeeId,
          targetEmployeeName: targetEmp?.name ?? 'Mitarbeiter',
          absenceId: existing.id,
          summary: `Antrag von ${targetEmp?.name ?? 'Mitarbeiter'} storniert`,
          details: [`Art: ${typeLabel}`, `Zeitraum: ${rangeText}`],
          note: null,
        });

        return res.status(200).json({ absence: toAbsence(updated) });
      }

      if (session.role !== 'admin') {
        return res.status(403).json({
          error: 'Nur Administratoren dürfen Anträge freigeben oder ablehnen.',
        });
      }

      const nextStatus: AbsenceStatus = body.action === 'approve' ? 'approved' : 'rejected';
      const nextAdminNote = body.adminNote?.trim() ?? existing.adminNote;
      const historyAction: HistoryAction =
        nextStatus === 'approved' ? 'absence_approved' : 'absence_rejected';
      const verb = nextStatus === 'approved' ? 'freigegeben' : 'abgelehnt';

      const decisionEvent: AbsenceHistoryEvent = {
        id: `evt-${crypto.randomUUID()}`,
        action: nextStatus,
        timestamp: nowIso,
        actorId: session.sub,
        actorName: session.name,
        summary: `Antrag ${verb} (${typeLabel}, ${rangeText})`,
        note: nextAdminNote,
      };

      const [updated] = await db
        .update(absences)
        .set({
          status: nextStatus,
          adminNote: nextAdminNote,
          decidedBy: session.sub,
          decidedAt: now,
          history: [...existingHistory, decisionEvent],
        })
        .where(eq(absences.id, body.id))
        .returning();

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'absence',
        action: historyAction,
        timestamp: now,
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: existing.employeeId,
        targetEmployeeName: targetEmp?.name ?? 'Mitarbeiter',
        absenceId: existing.id,
        summary: `Antrag von ${targetEmp?.name ?? 'Mitarbeiter'} ${verb}`,
        details: [
          `Art: ${typeLabel}`,
          `Zeitraum: ${rangeText}`,
          `Urlaubsabzug: ${fmtDaysDe(existing.deductedDays)}`,
        ],
        note: nextAdminNote,
      });

      const [settingsRow] = await db
        .select()
        .from(teamSettings)
        .where(eq(teamSettings.id, 'default'))
        .limit(1);
      const decisionSettings = toSettings(settingsRow);

      if (decisionSettings.notifyOnDecision !== false && targetEmp?.email) {
        const mail = buildDecisionEmployeeEmail({
          employeeName: targetEmp.name,
          decision: nextStatus,
          decidedByName: session.name,
          type: existing.type,
          startDate: existing.startDate,
          endDate: existing.endDate,
          isHalfDay: existing.isHalfDay,
          deductedDays: existing.deductedDays,
          adminNote: nextAdminNote,
          appUrl: getPublicAppUrl(),
        });
        await sendNotificationEmail({ to: targetEmp.email, ...mail });
      }

      if (
        nextStatus === 'approved' &&
        decisionSettings.notifySubstitute !== false &&
        existing.substituteEmployeeId &&
        existing.substituteEmployeeId !== existing.employeeId
      ) {
        const [subRow] = await db
          .select()
          .from(employees)
          .where(eq(employees.id, existing.substituteEmployeeId))
          .limit(1);
        if (subRow?.isActive && subRow.email) {
          const [teamRow] = targetEmp?.teamId
            ? await db.select().from(teams).where(eq(teams.id, targetEmp.teamId)).limit(1)
            : [];
          const subMail = buildSubstituteNotificationEmail({
            substituteName: subRow.name,
            absentEmployeeName: targetEmp?.name ?? 'Kollege',
            teamName: teamRow?.name,
            type: existing.type,
            startDate: existing.startDate,
            endDate: existing.endDate,
            isHalfDay: existing.isHalfDay,
            note: existing.note,
            appUrl: getPublicAppUrl(),
          });
          await sendNotificationEmail({ to: subRow.email, ...subMail });
        }
      }

      return res.status(200).json({ absence: toAbsence(updated) });
    }

    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  } catch (err) {
    console.error('absences error:', err);
    return res.status(500).json({ error: 'Interner Serverfehler bei Abwesenheiten.' });
  }
}
