import type { VercelRequest, VercelResponse } from '@vercel/node';
import { asc, eq } from 'drizzle-orm';
import { buildIcsCalendar } from '../shared/ics.js';
import type { Absence, Employee, ShiftAssignment, ShiftTemplate, Team, TeamSettings } from '../shared/types.js';
import {
  getSessionUser,
  parseJsonBody,
  signCalendarFeedToken,
  verifyCalendarFeedToken,
} from './_lib/auth.js';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { getDb, isDatabaseConfigured } from './_lib/db.js';
import {
  absences,
  employees,
  shiftAssignments,
  shiftTemplates,
  teamSettings,
  teams,
} from './_lib/schema.js';
import {
  DEMO_ABSENCES,
  DEMO_EMPLOYEES,
  DEMO_SETTINGS,
  DEMO_SHIFT_ASSIGNMENTS,
  DEMO_SHIFT_TEMPLATES,
  DEMO_TEAMS,
} from './_lib/seedData.js';

type CalendarScope = 'all' | 'team' | 'employee';

function normalizeScope(raw: string | undefined): CalendarScope {
  if (raw === 'team' || raw === 'employee') return raw;
  return 'all';
}

function slugifyFilename(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'urlaubsplanner';
}

function getBaseUrl(req: VercelRequest): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.trim().length > 0
      ? protoHeader.split(',')[0].trim()
      : 'https';
  const hostHeader = req.headers['x-forwarded-host'] ?? req.headers.host ?? 'urlaubsplanner-two.vercel.app';
  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  return `${proto}://${host}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    // POST: Generate signed Outlook / Google / Apple Calendar subscription URL for authenticated user
    if (req.method === 'POST') {
      const session = getSessionUser(req);
      if (!session) {
        return res.status(401).json({ error: 'Bitte zuerst anmelden.' });
      }

      const body = parseJsonBody<{
        scope?: CalendarScope;
        teamId?: string;
        employeeId?: string;
        includePending?: boolean;
        includeShifts?: boolean;
      }>(req);

      const scope = normalizeScope(body.scope);
      const includeShifts = Boolean(body.includeShifts);
      const targetId =
        scope === 'team'
          ? (body.teamId?.trim() || 'team-default')
          : scope === 'employee'
            ? (body.employeeId?.trim() || session.sub)
            : 'all';

      const token = signCalendarFeedToken(scope, targetId, includeShifts);
      const params = new URLSearchParams({ scope, token });
      if (scope === 'team') params.set('teamId', targetId);
      if (scope === 'employee') params.set('employeeId', targetId);
      if (body.includePending) params.set('includePending', '1');
      if (includeShifts) params.set('includeShifts', '1');

      const baseUrl = getBaseUrl(req);
      const feedUrl = `${baseUrl}/api/calendar?${params.toString()}`;
      const webcalUrl = feedUrl.replace(/^https?:\/\//i, 'webcal://');

      return res.status(200).json({ feedUrl, webcalUrl, scope, targetId });
    }

    // GET: Serve RFC 5545 .ics calendar feed (via signed token or active session cookie)
    if (req.method === 'GET') {
      const scope = normalizeScope(typeof req.query.scope === 'string' ? req.query.scope : undefined);
      const teamId = typeof req.query.teamId === 'string' ? req.query.teamId.trim() : '';
      const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : '';
      const token = typeof req.query.token === 'string' ? req.query.token.trim() : undefined;
      const includePending = req.query.includePending === '1' || req.query.includePending === 'true';
      const includeShifts = req.query.includeShifts === '1' || req.query.includeShifts === 'true';
      const asDownload = req.query.download === '1' || req.query.download === 'true';

      const targetId =
        scope === 'team' ? (teamId || 'team-default') : scope === 'employee' ? employeeId : 'all';

      const session = getSessionUser(req);
      const tokenValid = verifyCalendarFeedToken(scope, targetId, token, includeShifts);

      if (!session && !tokenValid) {
        return res.status(401).json({
          error: 'Ungültiger oder fehlender Kalender-Abo-Token. Bitte Abo-Link in der App neu kopieren.',
        });
      }

      let teamList: Team[] = [];
      let employeeList: Employee[] = [];
      let absenceList: Absence[] = [];
      let templateList: ShiftTemplate[] = [];
      let assignmentList: ShiftAssignment[] = [];
      let orgName = DEMO_SETTINGS.teamName;
      let defaultState: TeamSettings['defaultState'] = DEMO_SETTINGS.defaultState;

      if (!isDatabaseConfigured()) {
        teamList = DEMO_TEAMS;
        employeeList = DEMO_EMPLOYEES;
        absenceList = DEMO_ABSENCES;
        if (includeShifts) {
          templateList = DEMO_SHIFT_TEMPLATES;
          assignmentList = DEMO_SHIFT_ASSIGNMENTS;
        }
      } else {
        await ensureDatabaseInitialized();
        const db = getDb();
        const [teamRows, empRows, absRows, settingsRows] = await Promise.all([
          db.select().from(teams).orderBy(asc(teams.name)),
          db.select().from(employees).orderBy(asc(employees.name)),
          db.select().from(absences).orderBy(asc(absences.startDate)),
          db.select().from(teamSettings).where(eq(teamSettings.id, 'default')).limit(1),
        ]);

        if (settingsRows[0]?.teamName) {
          orgName = settingsRows[0].teamName;
        }
        if (settingsRows[0]?.defaultState) {
          defaultState = settingsRows[0].defaultState;
        }

        teamList = teamRows.map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          color: t.color,
          minPresentEmployees: t.minPresentEmployees,
          createdAt: t.createdAt.toISOString(),
        }));

        employeeList = empRows
          .filter((e) => e.isActive)
          .map((row) => ({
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
          }));

        absenceList = absRows.map((row) => ({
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
        }));

        if (includeShifts) {
          const [tplRows, asgRows] = await Promise.all([
            db.select().from(shiftTemplates).orderBy(asc(shiftTemplates.sortOrder)),
            db.select().from(shiftAssignments).orderBy(asc(shiftAssignments.date)),
          ]);
          templateList = tplRows.map((r) => ({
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
          }));
          assignmentList = asgRows.map((r) => ({
            id: r.id,
            employeeId: r.employeeId,
            date: r.date,
            templateId: r.templateId,
            customLabel: r.customLabel,
            customStartTime: r.customStartTime,
            customEndTime: r.customEndTime,
            customBreakMinutes: r.customBreakMinutes,
            note: r.note,
            source: r.source,
            updatedBy: r.updatedBy,
            updatedAt: r.updatedAt.toISOString(),
          }));
        }
      }

      let filteredEmployees = employeeList;
      let calendarName = `Urlaubsplanner · ${orgName}`;

      if (scope === 'team') {
        const team = teamList.find((t) => t.id === targetId);
        filteredEmployees = employeeList.filter((e) => e.teamId === targetId);
        calendarName = team ? `Urlaubsplanner · ${team.name}` : `Urlaubsplanner · Team`;
      } else if (scope === 'employee') {
        const effectiveEmpId = targetId || session?.sub || '';
        const emp = employeeList.find((e) => e.id === effectiveEmpId);
        filteredEmployees = emp ? [emp] : [];
        calendarName = emp ? `Urlaubsplanner · ${emp.name}` : 'Urlaubsplanner · Mein Kalender';
      }

      const empIdSet = new Set(filteredEmployees.map((e) => e.id));
      const filteredAbsences = absenceList.filter((a) => empIdSet.has(a.employeeId));
      const filteredAssignments = includeShifts
        ? assignmentList.filter((a) => empIdSet.has(a.employeeId))
        : [];

      const icsContent = buildIcsCalendar({
        calendarName,
        absences: filteredAbsences,
        employees: employeeList,
        teams: teamList,
        includePending,
        shifts: includeShifts
          ? {
              assignments: filteredAssignments,
              templates: templateList,
              allAbsences: absenceList,
              settings: { defaultState },
            }
          : undefined,
      });

      const filename = `${slugifyFilename(calendarName)}.ics`;
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `${asDownload ? 'attachment' : 'inline'}; filename="${filename}"`,
      );
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.status(200).send(icsContent);
    }

    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  } catch (err) {
    console.error('calendar ics error:', err);
    return res.status(500).json({ error: 'Kalender-Feed konnte nicht erstellt werden.' });
  }
}
