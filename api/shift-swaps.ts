import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { and, desc, eq, or } from 'drizzle-orm';
import {
  buildShiftSwapAdminApprovalEmail,
  buildShiftSwapColleagueRequestEmail,
  buildShiftSwapDecisionEmail,
} from '../shared/mailTemplates.js';
import { formatShiftLabelForEmail, validateShiftSwapBlock } from '../shared/shifts.js';
import type { Absence, ShiftSwapRequest, ShiftTemplate, TeamSettings } from '../shared/types.js';
import { getSessionUser, parseJsonBody } from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import { getPublicAppUrl, sendNotificationEmail } from './_lib/mailer.js';
import { resolveSwapAdminEmails } from './_lib/recipients.js';
import {
  absences,
  auditLogs,
  employees,
  shiftAssignments,
  shiftSwapRequests,
  shiftTemplates,
  teamSettings,
} from './_lib/schema.js';
import { DEMO_SHIFT_SWAP_REQUESTS } from './_lib/seedData.js';

function toSwap(row: typeof shiftSwapRequests.$inferSelect): ShiftSwapRequest {
  return {
    id: row.id,
    requesterId: row.requesterId,
    targetEmployeeId: row.targetEmployeeId,
    requesterDate: row.requesterDate,
    targetDate: row.targetDate,
    status: row.status,
    note: row.note,
    adminNote: row.adminNote,
    colleagueRespondedAt: row.colleagueRespondedAt ? row.colleagueRespondedAt.toISOString() : null,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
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

function toTemplateMap(rows: Array<typeof shiftTemplates.$inferSelect>): Map<string, ShiftTemplate> {
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: r.name,
        shortCode: r.shortCode,
        startTime: r.startTime,
        endTime: r.endTime,
        breakMinutes: r.breakMinutes,
        color: r.color,
        isBackoffice: r.isBackoffice,
        sortOrder: r.sortOrder,
        isActive: r.isActive,
      },
    ]),
  );
}

async function getSettingsRow(
  db: ReturnType<typeof getDb>,
): Promise<Pick<TeamSettings, 'defaultState' | 'notifyShiftSwap'>> {
  const [row] = await db.select().from(teamSettings).where(eq(teamSettings.id, 'default')).limit(1);
  return {
    defaultState: row?.defaultState ?? 'DE-RP',
    notifyShiftSwap: row?.notifyShiftSwap ?? true,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!isDatabaseConfigured()) {
      if (req.method === 'GET') {
        return res.status(200).json({ swapRequests: DEMO_SHIFT_SWAP_REQUESTS, mode: 'demo' });
      }
      return res.status(409).json({
        error: 'Schichttausch wird im Demo-Modus lokal im Browser gespeichert (keine Live-DB verbunden).',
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
      const rows =
        session.role === 'admin'
          ? await db.select().from(shiftSwapRequests).orderBy(desc(shiftSwapRequests.createdAt))
          : await db
              .select()
              .from(shiftSwapRequests)
              .where(
                or(
                  eq(shiftSwapRequests.requesterId, session.sub),
                  eq(shiftSwapRequests.targetEmployeeId, session.sub),
                ),
              )
              .orderBy(desc(shiftSwapRequests.createdAt));

      return res.status(200).json({ swapRequests: rows.map(toSwap), mode: 'postgres' });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody<{
        targetEmployeeId?: string;
        requesterDate?: string;
        targetDate?: string;
        note?: string;
      }>(req);

      const targetEmployeeId = body.targetEmployeeId?.trim() ?? '';
      const requesterDate = body.requesterDate?.trim() ?? '';
      const targetDate = body.targetDate?.trim() || requesterDate;
      const note = body.note?.trim() || null;

      if (!targetEmployeeId || targetEmployeeId === session.sub) {
        return res.status(400).json({ error: 'Bitte einen anderen Kollegen als Tauschpartner wählen.' });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(requesterDate) || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        return res.status(400).json({ error: 'Gültiges Datum (YYYY-MM-DD) für beide Schichten erforderlich.' });
      }

      const [reqAssignRows, tgtAssignRows, absRows, settings, tplRows, targetEmpRows] =
        await Promise.all([
          db
            .select()
            .from(shiftAssignments)
            .where(and(eq(shiftAssignments.employeeId, session.sub), eq(shiftAssignments.date, requesterDate)))
            .limit(1),
          db
            .select()
            .from(shiftAssignments)
            .where(and(eq(shiftAssignments.employeeId, targetEmployeeId), eq(shiftAssignments.date, targetDate)))
            .limit(1),
          db
            .select()
            .from(absences)
            .where(or(eq(absences.employeeId, session.sub), eq(absences.employeeId, targetEmployeeId))),
          getSettingsRow(db),
          db.select().from(shiftTemplates),
          db.select().from(employees).where(eq(employees.id, targetEmployeeId)).limit(1),
        ]);

      const reqAssign = reqAssignRows[0];
      const tgtAssign = tgtAssignRows[0];
      if (!reqAssign || !tgtAssign) {
        return res.status(400).json({
          error: 'Für beide ausgewählten Tage muss jeweils eine geplante Schicht vorhanden sein.',
        });
      }

      const targetEmp = targetEmpRows[0];
      if (!targetEmp) {
        return res.status(404).json({ error: 'Tauschpartner nicht gefunden.' });
      }

      const blockCheck = validateShiftSwapBlock({
        requesterId: session.sub,
        requesterDate,
        targetEmployeeId,
        targetDate,
        absences: absRows.map(toAbsence),
        settings,
      });
      if (blockCheck.blocked) {
        return res.status(409).json({
          error: `Tausch blockiert wegen Urlaub/Krankheit/Feiertag (${blockCheck.reasonLabel ?? 'Sperrtag'}).`,
        });
      }

      const now = new Date();
      const [created] = await db
        .insert(shiftSwapRequests)
        .values({
          id: `swap-${crypto.randomUUID()}`,
          requesterId: session.sub,
          targetEmployeeId,
          requesterDate,
          targetDate,
          status: 'pending_colleague',
          note,
          adminNote: null,
          colleagueRespondedAt: null,
          decidedBy: null,
          decidedAt: null,
          createdAt: now,
        })
        .returning();

      await db.insert(auditLogs).values({
        id: `log-${crypto.randomUUID()}`,
        category: 'shift',
        action: 'shift_swap_requested',
        timestamp: now,
        actorId: session.sub,
        actorName: session.name,
        targetEmployeeId: targetEmp.id,
        targetEmployeeName: targetEmp.name,
        absenceId: null,
        summary: `Schichttausch angefragt: ${session.name} (${requesterDate}) ↔ ${targetEmp.name} (${targetDate})`,
        details: [],
        note,
      });

      if (settings.notifyShiftSwap !== false && targetEmp.email) {
        try {
          const tplMap = toTemplateMap(tplRows);
          const mail = buildShiftSwapColleagueRequestEmail({
            requesterName: session.name,
            targetName: targetEmp.name,
            requesterDate,
            targetDate,
            requesterShiftLabel: formatShiftLabelForEmail(reqAssign, tplMap),
            targetShiftLabel: formatShiftLabelForEmail(tgtAssign, tplMap),
            note,
            appUrl: getPublicAppUrl(),
          });
          await sendNotificationEmail({ to: targetEmp.email, ...mail });
        } catch (mailErr) {
          console.error('[api/shift-swaps] colleague request mail error:', mailErr);
        }
      }

      return res.status(201).json({ swapRequest: toSwap(created) });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody<{
        id?: string;
        action?: 'colleague_approve' | 'colleague_reject' | 'cancel' | 'admin_approve' | 'admin_reject';
        adminNote?: string;
      }>(req);

      const id = body.id?.trim() ?? '';
      const action = body.action;
      if (!id || !action) {
        return res.status(400).json({ error: 'Anfrage-ID und Aktion erforderlich.' });
      }

      const [swap] = await db.select().from(shiftSwapRequests).where(eq(shiftSwapRequests.id, id)).limit(1);
      if (!swap) {
        return res.status(404).json({ error: 'Schichttausch-Anfrage nicht gefunden.' });
      }

      const isOpen = swap.status === 'pending_colleague' || swap.status === 'colleague_approved';
      if (!isOpen) {
        return res.status(409).json({ error: 'Diese Tausch-Anfrage wurde bereits abgeschlossen.' });
      }

      const now = new Date();

      if (action === 'cancel') {
        if (swap.requesterId !== session.sub && session.role !== 'admin') {
          return res.status(403).json({ error: 'Nur der Antragsteller darf die Anfrage stornieren.' });
        }
        const [updated] = await db
          .update(shiftSwapRequests)
          .set({ status: 'cancelled', decidedBy: session.sub, decidedAt: now })
          .where(eq(shiftSwapRequests.id, id))
          .returning();
        return res.status(200).json({ swapRequest: toSwap(updated) });
      }

      if (action === 'colleague_approve' || action === 'colleague_reject') {
        if (swap.targetEmployeeId !== session.sub) {
          return res.status(403).json({ error: 'Nur der angefragte Kollege kann hier antworten.' });
        }
        const nextStatus = action === 'colleague_approve' ? 'colleague_approved' : 'rejected';
        const [updated] = await db
          .update(shiftSwapRequests)
          .set({
            status: nextStatus,
            colleagueRespondedAt: now,
            ...(nextStatus === 'rejected' ? { decidedBy: session.sub, decidedAt: now } : {}),
          })
          .where(eq(shiftSwapRequests.id, id))
          .returning();

        try {
          const settings = await getSettingsRow(db);
          if (settings.notifyShiftSwap !== false) {
            const [allEmps, reqAssignRows, tgtAssignRows, tplRows] = await Promise.all([
              db.select().from(employees),
              db
                .select()
                .from(shiftAssignments)
                .where(
                  and(
                    eq(shiftAssignments.employeeId, swap.requesterId),
                    eq(shiftAssignments.date, swap.requesterDate),
                  ),
                )
                .limit(1),
              db
                .select()
                .from(shiftAssignments)
                .where(
                  and(
                    eq(shiftAssignments.employeeId, swap.targetEmployeeId),
                    eq(shiftAssignments.date, swap.targetDate),
                  ),
                )
                .limit(1),
              db.select().from(shiftTemplates),
            ]);

            const reqEmp = allEmps.find((e) => e.id === swap.requesterId);
            const tgtEmp = allEmps.find((e) => e.id === swap.targetEmployeeId);
            const tplMap = toTemplateMap(tplRows);
            const reqLabel = reqAssignRows[0] ? formatShiftLabelForEmail(reqAssignRows[0], tplMap) : '–';
            const tgtLabel = tgtAssignRows[0] ? formatShiftLabelForEmail(tgtAssignRows[0], tplMap) : '–';

            if (action === 'colleague_approve') {
              const adminEmails = resolveSwapAdminEmails(allEmps, [reqEmp?.teamId, tgtEmp?.teamId]);
              if (adminEmails.length > 0) {
                const mail = buildShiftSwapAdminApprovalEmail({
                  requesterName: reqEmp?.name ?? 'Mitarbeiter',
                  targetName: tgtEmp?.name ?? session.name,
                  requesterDate: swap.requesterDate,
                  targetDate: swap.targetDate,
                  requesterShiftLabel: reqLabel,
                  targetShiftLabel: tgtLabel,
                  note: swap.note,
                  appUrl: getPublicAppUrl(),
                });
                await sendNotificationEmail({ to: adminEmails, ...mail });
              }
            } else if (reqEmp?.email) {
              const mail = buildShiftSwapDecisionEmail({
                approved: false,
                decidedByName: tgtEmp?.name ?? session.name,
                decidedByRole: 'colleague',
                requesterName: reqEmp.name,
                targetName: tgtEmp?.name ?? session.name,
                requesterDate: swap.requesterDate,
                targetDate: swap.targetDate,
                requesterOldShift: reqLabel,
                requesterNewShift: tgtLabel,
                targetOldShift: tgtLabel,
                targetNewShift: reqLabel,
                appUrl: getPublicAppUrl(),
              });
              await sendNotificationEmail({ to: reqEmp.email, ...mail });
            }
          }
        } catch (mailErr) {
          console.error('[api/shift-swaps] colleague response mail error:', mailErr);
        }

        return res.status(200).json({ swapRequest: toSwap(updated) });
      }

      if (action === 'admin_approve' || action === 'admin_reject') {
        if (session.role !== 'admin') {
          return res.status(403).json({ error: 'Nur Administratoren dürfen Schichttausche freigeben oder ablehnen.' });
        }

        const adminNote = body.adminNote?.trim() || null;

        if (action === 'admin_reject') {
          const [updated] = await db
            .update(shiftSwapRequests)
            .set({ status: 'rejected', adminNote, decidedBy: session.sub, decidedAt: now })
            .where(eq(shiftSwapRequests.id, id))
            .returning();

          await db.insert(auditLogs).values({
            id: `log-${crypto.randomUUID()}`,
            category: 'shift',
            action: 'shift_swap_rejected',
            timestamp: now,
            actorId: session.sub,
            actorName: session.name,
            targetEmployeeId: swap.requesterId,
            targetEmployeeName: null,
            absenceId: null,
            summary: `Schichttausch abgelehnt (${swap.requesterDate} ↔ ${swap.targetDate})`,
            details: [],
            note: adminNote,
          });

          try {
            const settings = await getSettingsRow(db);
            if (settings.notifyShiftSwap !== false) {
              const [allEmps, reqAssignRows, tgtAssignRows, tplRows] = await Promise.all([
                db.select().from(employees),
                db
                  .select()
                  .from(shiftAssignments)
                  .where(
                    and(
                      eq(shiftAssignments.employeeId, swap.requesterId),
                      eq(shiftAssignments.date, swap.requesterDate),
                    ),
                  )
                  .limit(1),
                db
                  .select()
                  .from(shiftAssignments)
                  .where(
                    and(
                      eq(shiftAssignments.employeeId, swap.targetEmployeeId),
                      eq(shiftAssignments.date, swap.targetDate),
                    ),
                  )
                  .limit(1),
                db.select().from(shiftTemplates),
              ]);
              const reqEmp = allEmps.find((e) => e.id === swap.requesterId);
              const tgtEmp = allEmps.find((e) => e.id === swap.targetEmployeeId);
              const recipients = [...new Set([reqEmp?.email, tgtEmp?.email].filter((e): e is string => Boolean(e)))];
              if (recipients.length > 0) {
                const tplMap = toTemplateMap(tplRows);
                const reqLabel = reqAssignRows[0] ? formatShiftLabelForEmail(reqAssignRows[0], tplMap) : '–';
                const tgtLabel = tgtAssignRows[0] ? formatShiftLabelForEmail(tgtAssignRows[0], tplMap) : '–';
                const mail = buildShiftSwapDecisionEmail({
                  approved: false,
                  decidedByName: session.name,
                  decidedByRole: 'admin',
                  requesterName: reqEmp?.name ?? 'Mitarbeiter',
                  targetName: tgtEmp?.name ?? 'Kollege',
                  requesterDate: swap.requesterDate,
                  targetDate: swap.targetDate,
                  requesterOldShift: reqLabel,
                  requesterNewShift: tgtLabel,
                  targetOldShift: tgtLabel,
                  targetNewShift: reqLabel,
                  adminNote,
                  appUrl: getPublicAppUrl(),
                });
                await sendNotificationEmail({ to: recipients, ...mail });
              }
            }
          } catch (mailErr) {
            console.error('[api/shift-swaps] admin reject mail error:', mailErr);
          }

          return res.status(200).json({ swapRequest: toSwap(updated) });
        }

        // admin_approve: verify both assignments & hard blocks on each employee's OWN date before swapping
        const [reqAssignRows, tgtAssignRows, absRows, settings, tplRows] = await Promise.all([
          db
            .select()
            .from(shiftAssignments)
            .where(and(eq(shiftAssignments.employeeId, swap.requesterId), eq(shiftAssignments.date, swap.requesterDate)))
            .limit(1),
          db
            .select()
            .from(shiftAssignments)
            .where(
              and(eq(shiftAssignments.employeeId, swap.targetEmployeeId), eq(shiftAssignments.date, swap.targetDate)),
            )
            .limit(1),
          db
            .select()
            .from(absences)
            .where(or(eq(absences.employeeId, swap.requesterId), eq(absences.employeeId, swap.targetEmployeeId))),
          getSettingsRow(db),
          db.select().from(shiftTemplates),
        ]);

        const reqAssign = reqAssignRows[0];
        const tgtAssign = tgtAssignRows[0];
        if (!reqAssign || !tgtAssign) {
          return res.status(409).json({
            error: 'Eine der beiden geplanten Schichten existiert nicht mehr – Tausch nicht möglich.',
          });
        }

        const blockCheck = validateShiftSwapBlock({
          requesterId: swap.requesterId,
          requesterDate: swap.requesterDate,
          targetEmployeeId: swap.targetEmployeeId,
          targetDate: swap.targetDate,
          absences: absRows.map(toAbsence),
          settings,
        });
        if (blockCheck.blocked) {
          return res.status(409).json({
            error: `Tausch blockiert wegen Urlaub/Krankheit/Feiertag (${blockCheck.reasonLabel ?? 'Sperrtag'}).`,
          });
        }

        const tplMap = toTemplateMap(tplRows);
        const requesterOldShift = formatShiftLabelForEmail(reqAssign, tplMap);
        const targetOldShift = formatShiftLabelForEmail(tgtAssign, tplMap);

        // Swap shift definitions (template/custom fields) while each employee stays on their own date
        const reqSnapshot = {
          templateId: reqAssign.templateId,
          customLabel: reqAssign.customLabel,
          customStartTime: reqAssign.customStartTime,
          customEndTime: reqAssign.customEndTime,
          customBreakMinutes: reqAssign.customBreakMinutes,
          note: reqAssign.note,
        };
        const tgtSnapshot = {
          templateId: tgtAssign.templateId,
          customLabel: tgtAssign.customLabel,
          customStartTime: tgtAssign.customStartTime,
          customEndTime: tgtAssign.customEndTime,
          customBreakMinutes: tgtAssign.customBreakMinutes,
          note: tgtAssign.note,
        };

        await db
          .update(shiftAssignments)
          .set({ ...tgtSnapshot, source: 'swap', updatedBy: session.sub, updatedAt: now })
          .where(eq(shiftAssignments.id, reqAssign.id));

        await db
          .update(shiftAssignments)
          .set({ ...reqSnapshot, source: 'swap', updatedBy: session.sub, updatedAt: now })
          .where(eq(shiftAssignments.id, tgtAssign.id));

        const [updated] = await db
          .update(shiftSwapRequests)
          .set({ status: 'approved', adminNote, decidedBy: session.sub, decidedAt: now })
          .where(eq(shiftSwapRequests.id, id))
          .returning();

        await db.insert(auditLogs).values({
          id: `log-${crypto.randomUUID()}`,
          category: 'shift',
          action: 'shift_swap_approved',
          timestamp: now,
          actorId: session.sub,
          actorName: session.name,
          targetEmployeeId: swap.requesterId,
          targetEmployeeName: null,
          absenceId: null,
          summary: `Schichttausch freigegeben (${swap.requesterDate} ↔ ${swap.targetDate})`,
          details: [
            swap.status === 'colleague_approved'
              ? 'Mit vorheriger Kollegen-Zustimmung'
              : 'Direkt durch Admin freigegeben',
          ],
          note: adminNote,
        });

        if (settings.notifyShiftSwap !== false) {
          try {
            const [reqEmpRows, tgtEmpRows] = await Promise.all([
              db.select().from(employees).where(eq(employees.id, swap.requesterId)).limit(1),
              db.select().from(employees).where(eq(employees.id, swap.targetEmployeeId)).limit(1),
            ]);
            const reqEmp = reqEmpRows[0];
            const tgtEmp = tgtEmpRows[0];
            const recipients = [...new Set([reqEmp?.email, tgtEmp?.email].filter((e): e is string => Boolean(e)))];
            if (recipients.length > 0) {
              const mail = buildShiftSwapDecisionEmail({
                approved: true,
                decidedByName: session.name,
                decidedByRole: 'admin',
                requesterName: reqEmp?.name ?? 'Mitarbeiter',
                targetName: tgtEmp?.name ?? 'Kollege',
                requesterDate: swap.requesterDate,
                targetDate: swap.targetDate,
                requesterOldShift,
                requesterNewShift: targetOldShift,
                targetOldShift,
                targetNewShift: requesterOldShift,
                colleagueHadApproved: swap.status === 'colleague_approved',
                adminNote,
                appUrl: getPublicAppUrl(),
              });
              await sendNotificationEmail({ to: recipients, ...mail });
            }
          } catch (mailErr) {
            console.error('[api/shift-swaps] admin approve mail error:', mailErr);
          }
        }

        return res.status(200).json({ swapRequest: toSwap(updated) });
      }

      return res.status(400).json({ error: 'Unbekannte Aktion.' });
    }

    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  } catch (err) {
    console.error('[api/shift-swaps] error:', err);
    return res.status(500).json({ error: 'Interner Fehler bei der Schichttausch-Verarbeitung.' });
  }
}

