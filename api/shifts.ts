import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import {
  DEFAULT_SHIFT_TEMPLATES,
  calculateNetShiftMinutes,
  generateRotationAssignments,
  getIsoWeekMonday,
  getShiftDayBlockInfo,
} from '../shared/shifts.js';
import type {
  Absence,
  Employee,
  ShiftAssignment,
  ShiftGroup,
  ShiftGroupMode,
  ShiftRotation,
  ShiftTemplate,
  TeamSettings,
} from '../shared/types.js';
import { getSessionUser, parseJsonBody } from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import {
  absences,
  auditLogs,
  employees,
  shiftAssignments,
  shiftGroups,
  shiftRotations,
  shiftTemplates,
  teamSettings,
} from './_lib/schema.js';
import {
  DEMO_SHIFT_ASSIGNMENTS,
  DEMO_SHIFT_GROUPS,
  DEMO_SHIFT_ROTATIONS,
  DEMO_SHIFT_TEMPLATES,
} from './_lib/seedData.js';

function toTemplate(row: typeof shiftTemplates.$inferSelect): ShiftTemplate {
  return {
    id: row.id,
    name: row.name,
    shortCode: row.shortCode,
    startTime: row.startTime,
    endTime: row.endTime,
    breakMinutes: row.breakMinutes,
    color: row.color,
    isBackoffice: row.isBackoffice,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toGroup(row: typeof shiftGroups.$inferSelect): ShiftGroup {
  return {
    id: row.id,
    name: row.name,
    mode: row.mode,
    primaryTemplateId: row.primaryTemplateId,
    secondaryTemplateId: row.secondaryTemplateId,
    anchorWeekStart: row.anchorWeekStart,
    memberEmployeeIds: Array.isArray(row.memberEmployeeIds) ? row.memberEmployeeIds : [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toRotation(row: typeof shiftRotations.$inferSelect): ShiftRotation {
  return {
    employeeId: row.employeeId,
    templateIds: Array.isArray(row.templateIds) ? row.templateIds : [],
    anchorWeekStart: row.anchorWeekStart,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAssignment(row: typeof shiftAssignments.$inferSelect): ShiftAssignment {
  return {
    id: row.id,
    employeeId: row.employeeId,
    date: row.date,
    templateId: row.templateId,
    customLabel: row.customLabel,
    customStartTime: row.customStartTime,
    customEndTime: row.customEndTime,
    customBreakMinutes: row.customBreakMinutes,
    note: row.note,
    source: row.source,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
  };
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

function toEmployee(row: typeof employees.$inferSelect): Employee {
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

async function getSettingsRow(db: ReturnType<typeof getDb>): Promise<Pick<TeamSettings, 'defaultState'>> {
  const [row] = await db.select().from(teamSettings).where(eq(teamSettings.id, 'default')).limit(1);
  return { defaultState: row?.defaultState ?? 'DE-RP' };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!isDatabaseConfigured()) {
      if (req.method === 'GET') {
        return res.status(200).json({
          templates: DEMO_SHIFT_TEMPLATES,
          groups: DEMO_SHIFT_GROUPS,
          rotations: DEMO_SHIFT_ROTATIONS,
          assignments: DEMO_SHIFT_ASSIGNMENTS,
          mode: 'demo',
        });
      }
      return res.status(409).json({
        error: 'Schichtplan wird im Demo-Modus lokal im Browser gespeichert (keine Live-DB verbunden).',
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
      const from = typeof req.query.from === 'string' ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' ? req.query.to : undefined;

      const [tplRows, grpRows, rotRows, assignRows] = await Promise.all([
        db.select().from(shiftTemplates).orderBy(asc(shiftTemplates.sortOrder), asc(shiftTemplates.name)),
        db.select().from(shiftGroups).orderBy(asc(shiftGroups.name)),
        db.select().from(shiftRotations),
        from && to
          ? db
              .select()
              .from(shiftAssignments)
              .where(and(gte(shiftAssignments.date, from), lte(shiftAssignments.date, to)))
          : db.select().from(shiftAssignments),
      ]);

      return res.status(200).json({
        templates: tplRows.length > 0 ? tplRows.map(toTemplate) : [...DEFAULT_SHIFT_TEMPLATES],
        groups: grpRows.map(toGroup),
        rotations: rotRows.map(toRotation),
        assignments: assignRows.map(toAssignment),
        mode: 'postgres',
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Methode nicht erlaubt.' });
    }

    if (session.role !== 'admin') {
      return res.status(403).json({ error: 'Nur Administratoren dürfen den Schichtplan bearbeiten.' });
    }

    const body = parseJsonBody<Record<string, unknown>>(req);
    const action = typeof body.action === 'string' ? body.action : '';

    // 1. Einzelne Schicht zuweisen / aktualisieren (Standard oder individuelles Zeitfenster)
    if (action === 'upsert_assignment') {
      const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
      const date = typeof body.date === 'string' ? body.date : '';
      const templateId = typeof body.templateId === 'string' && body.templateId ? body.templateId : null;
      const customLabel = typeof body.customLabel === 'string' ? body.customLabel.trim() || null : null;
      const customStartTime = typeof body.customStartTime === 'string' ? body.customStartTime.trim() || null : null;
      const customEndTime = typeof body.customEndTime === 'string' ? body.customEndTime.trim() || null : null;
      const customBreakMinutes =
        typeof body.customBreakMinutes === 'number' && Number.isFinite(body.customBreakMinutes)
          ? Math.max(0, Math.round(body.customBreakMinutes))
          : null;
      const note = typeof body.note === 'string' ? body.note.trim() || null : null;

      if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Mitarbeiter und gültiges Datum (YYYY-MM-DD) erforderlich.' });
      }
      if (!templateId && (!customStartTime || !customEndTime)) {
        return res.status(400).json({
          error: 'Bitte eine Schichtvorlage oder ein individuelles Zeitfenster (Start & Ende) angeben.',
        });
      }
      if (!templateId && customStartTime && customEndTime) {
        try {
          calculateNetShiftMinutes(customStartTime, customEndTime, customBreakMinutes ?? 30);
        } catch (e) {
          return res.status(400).json({ error: e instanceof Error ? e.message : 'Ungültiges Zeitfenster.' });
        }
      }

      const [empRow] = await db.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
      if (!empRow) {
        return res.status(404).json({ error: 'Mitarbeiter nicht gefunden.' });
      }

      // Serverseitige harte Sperrprüfung (Feiertag / genehmigte Abwesenheit)
      const [settings, empAbsences] = await Promise.all([
        getSettingsRow(db),
        db.select().from(absences).where(eq(absences.employeeId, employeeId)),
      ]);
      const block = getShiftDayBlockInfo(date, employeeId, empAbsences.map(toAbsence), settings);
      if (block.blocked) {
        return res.status(409).json({
          error: `Schicht am ${date} nicht möglich: Gesperrt durch ${block.label ?? 'Feiertag/Abwesenheit'}.`,
        });
      }

      const [existing] = await db
        .select()
        .from(shiftAssignments)
        .where(and(eq(shiftAssignments.employeeId, employeeId), eq(shiftAssignments.date, date)))
        .limit(1);

      const now = new Date();
      let savedRow: typeof shiftAssignments.$inferSelect;
      if (existing) {
        const [updated] = await db
          .update(shiftAssignments)
          .set({
            templateId,
            customLabel: templateId ? null : customLabel,
            customStartTime: templateId ? null : customStartTime,
            customEndTime: templateId ? null : customEndTime,
            customBreakMinutes: templateId ? null : (customBreakMinutes ?? 30),
            note,
            source: 'manual',
            updatedBy: session.sub,
            updatedAt: now,
          })
          .where(eq(shiftAssignments.id, existing.id))
          .returning();
        savedRow = updated;
      } else {
        const [inserted] = await db
          .insert(shiftAssignments)
          .values({
            id: `sa-${crypto.randomUUID()}`,
            employeeId,
            date,
            templateId,
            customLabel: templateId ? null : customLabel,
            customStartTime: templateId ? null : customStartTime,
            customEndTime: templateId ? null : customEndTime,
            customBreakMinutes: templateId ? null : (customBreakMinutes ?? 30),
            note,
            source: 'manual',
            updatedBy: session.sub,
            updatedAt: now,
          })
          .returning();
        savedRow = inserted;
      }

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'shift',
        action: 'shift_assigned',
        timestamp: now,
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: empRow.id,
        targetEmployeeName: empRow.name,
        absenceId: null,
        summary: `Schicht für ${empRow.name} am ${date} geplant`,
        details: [
          templateId ? `Schichttyp-ID: ${templateId}` : `Individuell: ${customStartTime}–${customEndTime}`,
        ],
        note,
      });

      return res.status(200).json({ assignment: toAssignment(savedRow) });
    }

    // 2. Schicht-Eintrag löschen
    if (action === 'delete_assignment') {
      const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
      const date = typeof body.date === 'string' ? body.date : '';
      if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Mitarbeiter und gültiges Datum erforderlich.' });
      }
      await db
        .delete(shiftAssignments)
        .where(and(eq(shiftAssignments.employeeId, employeeId), eq(shiftAssignments.date, date)));

      return res.status(200).json({ ok: true });
    }

    // 3. Rotation & Backoffice-Gruppen für Zeitraum (KW oder Monat) ausrollen
    if (action === 'apply_rotation') {
      const startDate = typeof body.startDate === 'string' ? body.startDate : '';
      const endDate = typeof body.endDate === 'string' ? body.endDate : '';
      const preserveManual = body.preserveManual !== false;
      const teamId = typeof body.teamId === 'string' && body.teamId !== 'all' ? body.teamId : null;

      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        return res.status(400).json({ error: 'Gültiger Zeitraum (startDate & endDate) erforderlich.' });
      }

      const [empRows, grpRows, rotRows, tplRows, existingRows, absRows, settings] = await Promise.all([
        db.select().from(employees),
        db.select().from(shiftGroups),
        db.select().from(shiftRotations),
        db.select().from(shiftTemplates),
        db
          .select()
          .from(shiftAssignments)
          .where(and(gte(shiftAssignments.date, startDate), lte(shiftAssignments.date, endDate))),
        db.select().from(absences),
        getSettingsRow(db),
      ]);

      const scopedEmployees = empRows
        .map(toEmployee)
        .filter((e) => e.isActive && (!teamId || e.teamId === teamId));

      const result = generateRotationAssignments({
        startDate,
        endDate,
        employees: scopedEmployees,
        groups: grpRows.map(toGroup),
        rotations: rotRows.map(toRotation),
        templates: tplRows.map(toTemplate),
        existingAssignments: existingRows.map(toAssignment),
        absences: absRows.map(toAbsence),
        settings,
        preserveManual,
        actorId: session.sub,
      });

      const now = new Date();
      const existingLookup = new Map(existingRows.map((r) => [`${r.employeeId}::${r.date}`, r]));

      for (const draft of result.assignmentsToUpsert) {
        const existing = existingLookup.get(`${draft.employeeId}::${draft.date}`);
        if (existing) {
          await db
            .update(shiftAssignments)
            .set({
              templateId: draft.templateId,
              customLabel: null,
              customStartTime: null,
              customEndTime: null,
              customBreakMinutes: null,
              source: 'rotation',
              updatedBy: session.sub,
              updatedAt: now,
            })
            .where(eq(shiftAssignments.id, existing.id));
        } else {
          await db.insert(shiftAssignments).values({
            id: `sa-${crypto.randomUUID()}`,
            employeeId: draft.employeeId,
            date: draft.date,
            templateId: draft.templateId,
            customLabel: null,
            customStartTime: null,
            customEndTime: null,
            customBreakMinutes: null,
            note: null,
            source: 'rotation',
            updatedBy: session.sub,
            updatedAt: now,
          });
        }
      }

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'shift',
        action: 'shift_rotation_applied',
        timestamp: now,
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: `Schicht-Rotation ausgerollt (${startDate} – ${endDate})`,
        details: [
          `Geplante Schichten: ${result.assignmentsToUpsert.length}`,
          `Übersprungene Sperrtage (Urlaub/Krank/Feiertag): ${result.skippedBlocked}`,
          `Behaltene manuelle Tage: ${result.skippedManual}`,
        ],
        note: null,
      });

      return res.status(200).json({
        appliedCount: result.assignmentsToUpsert.length,
        skippedBlocked: result.skippedBlocked,
        skippedManual: result.skippedManual,
      });
    }

    // 4. Schichttyp erstellen / bearbeiten
    if (action === 'upsert_template') {
      const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `shift-${crypto.randomUUID()}`;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const shortCode = typeof body.shortCode === 'string' ? body.shortCode.trim().toUpperCase() : '';
      const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '';
      const endTime = typeof body.endTime === 'string' ? body.endTime.trim() : '';
      const breakMinutes = Math.max(0, Math.round(Number(body.breakMinutes ?? 30)));
      const color = typeof body.color === 'string' && body.color.trim() ? body.color.trim() : '#1D4ED8';
      const isBackoffice = Boolean(body.isBackoffice);
      const sortOrder = Math.round(Number(body.sortOrder ?? 10));
      const isActive = body.isActive !== false;

      if (!name || !shortCode || !startTime || !endTime) {
        return res.status(400).json({ error: 'Name, Kürzel, Start- und Endzeit sind erforderlich.' });
      }
      try {
        calculateNetShiftMinutes(startTime, endTime, breakMinutes);
      } catch (e) {
        return res.status(400).json({ error: e instanceof Error ? e.message : 'Ungültige Zeiten.' });
      }

      const [existing] = await db.select().from(shiftTemplates).where(eq(shiftTemplates.id, id)).limit(1);
      const now = new Date();
      let saved: typeof shiftTemplates.$inferSelect;
      if (existing) {
        const [updated] = await db
          .update(shiftTemplates)
          .set({ name, shortCode, startTime, endTime, breakMinutes, color, isBackoffice, sortOrder, isActive, updatedAt: now })
          .where(eq(shiftTemplates.id, id))
          .returning();
        saved = updated;
      } else {
        const [inserted] = await db
          .insert(shiftTemplates)
          .values({ id, name, shortCode, startTime, endTime, breakMinutes, color, isBackoffice, sortOrder, isActive, createdAt: now, updatedAt: now })
          .returning();
        saved = inserted;
      }

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'shift',
        action: 'shift_template_updated',
        timestamp: now,
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: `Schichttyp ${existing ? 'aktualisiert' : 'erstellt'}: ${name} (${shortCode})`,
        details: [`Zeit: ${startTime}–${endTime} (${breakMinutes} Min. Pause)`],
        note: null,
      });

      return res.status(200).json({ template: toTemplate(saved) });
    }

    // 5. Schichttyp löschen
    if (action === 'delete_template') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) {
        return res.status(400).json({ error: 'Schichttyp-ID erforderlich.' });
      }
      await db.delete(shiftTemplates).where(eq(shiftTemplates.id, id));
      return res.status(200).json({ ok: true });
    }

    // 6. Backoffice-Schichtgruppe erstellen / bearbeiten
    if (action === 'upsert_group') {
      const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `grp-${crypto.randomUUID()}`;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const mode: ShiftGroupMode = body.mode === 'rotating' ? 'rotating' : 'fixed';
      const primaryTemplateId = typeof body.primaryTemplateId === 'string' ? body.primaryTemplateId : '';
      const secondaryTemplateId =
        typeof body.secondaryTemplateId === 'string' && body.secondaryTemplateId ? body.secondaryTemplateId : null;
      const anchorWeekStart =
        typeof body.anchorWeekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.anchorWeekStart)
          ? getIsoWeekMonday(body.anchorWeekStart)
          : getIsoWeekMonday(new Date().toISOString().slice(0, 10));
      const memberEmployeeIds = Array.isArray(body.memberEmployeeIds)
        ? body.memberEmployeeIds.filter((v): v is string => typeof v === 'string' && v.length > 0)
        : [];

      if (!name || !primaryTemplateId) {
        return res.status(400).json({ error: 'Gruppenname und Primär-Schicht erforderlich.' });
      }

      const [existing] = await db.select().from(shiftGroups).where(eq(shiftGroups.id, id)).limit(1);
      const now = new Date();
      let saved: typeof shiftGroups.$inferSelect;
      if (existing) {
        const [updated] = await db
          .update(shiftGroups)
          .set({ name, mode, primaryTemplateId, secondaryTemplateId, anchorWeekStart, memberEmployeeIds, updatedAt: now })
          .where(eq(shiftGroups.id, id))
          .returning();
        saved = updated;
      } else {
        const [inserted] = await db
          .insert(shiftGroups)
          .values({ id, name, mode, primaryTemplateId, secondaryTemplateId, anchorWeekStart, memberEmployeeIds, createdAt: now, updatedAt: now })
          .returning();
        saved = inserted;
      }

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'shift',
        action: 'shift_group_updated',
        timestamp: now,
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: `Backoffice-Schichtgruppe ${existing ? 'aktualisiert' : 'erstellt'}: ${name}`,
        details: [`Modus: ${mode === 'rotating' ? 'BO1 ↔ BO2 rotierend' : 'Fest'}`, `Mitglieder: ${memberEmployeeIds.length}`],
        note: null,
      });

      return res.status(200).json({ group: toGroup(saved) });
    }

    // 7. Schichtgruppe löschen
    if (action === 'delete_group') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) return res.status(400).json({ error: 'Gruppen-ID erforderlich.' });
      await db.delete(shiftGroups).where(eq(shiftGroups.id, id));
      return res.status(200).json({ ok: true });
    }

    // 8. Mitarbeiter-Rotation speichern
    if (action === 'upsert_rotation') {
      const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
      const templateIds = Array.isArray(body.templateIds)
        ? body.templateIds.filter((v): v is string => typeof v === 'string' && v.length > 0)
        : [];
      const anchorWeekStart =
        typeof body.anchorWeekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.anchorWeekStart)
          ? getIsoWeekMonday(body.anchorWeekStart)
          : getIsoWeekMonday(new Date().toISOString().slice(0, 10));

      if (!employeeId) {
        return res.status(400).json({ error: 'Mitarbeiter-ID erforderlich.' });
      }

      const [existing] = await db
        .select()
        .from(shiftRotations)
        .where(eq(shiftRotations.employeeId, employeeId))
        .limit(1);
      const now = new Date();
      let saved: typeof shiftRotations.$inferSelect;
      if (existing) {
        const [updated] = await db
          .update(shiftRotations)
          .set({ templateIds, anchorWeekStart, updatedAt: now })
          .where(eq(shiftRotations.employeeId, employeeId))
          .returning();
        saved = updated;
      } else {
        const [inserted] = await db
          .insert(shiftRotations)
          .values({ employeeId, templateIds, anchorWeekStart, updatedAt: now })
          .returning();
        saved = inserted;
      }
      return res.status(200).json({ rotation: toRotation(saved) });
    }

    return res.status(400).json({ error: `Unbekannte Aktion: ${action}` });
  } catch (err) {
    console.error('[api/shifts] error:', err);
    return res.status(500).json({ error: 'Interner Fehler beim Verarbeiten des Schichtplans.' });
  }
}
