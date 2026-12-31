import { buildHolidayMapForDates, formatNetHours, resolveEffectiveShift } from './shifts.js';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type Employee,
  type ShiftAssignment,
  type ShiftTemplate,
  type Team,
  type TeamSettings,
} from './types.js';

export interface BuildIcsShiftsOptions {
  assignments: ShiftAssignment[];
  templates: ShiftTemplate[];
  allAbsences: Absence[];
  settings: Pick<TeamSettings, 'defaultState'>;
}

export interface BuildIcsCalendarOptions {
  calendarName: string;
  absences: Absence[];
  employees: Employee[];
  teams?: Team[];
  includePending?: boolean;
  generatedAt?: Date;
  shifts?: BuildIcsShiftsOptions;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function toIcsDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function toIcsLocalDateTime(isoDate: string, timeStr: string): string {
  const [hh = '00', mm = '00'] = timeStr.trim().split(':');
  return `${toIcsDate(isoDate)}T${hh.padStart(2, '0')}${mm.padStart(2, '0')}00`;
}

/**
 * RFC 5545 all-day VALUE=DATE DTEND is exclusive (next calendar day).
 */
export function addOneDayIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function toIcsUtcTimestamp(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

/**
 * Folds lines longer than 75 octets per RFC 5545 section 3.1.
 */
function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [];
  let cursor = 0;
  let limit = 75;
  while (cursor < line.length) {
    chunks.push(line.slice(cursor, cursor + limit));
    cursor += limit;
    limit = 74; // Account for leading space on continuation lines
  }
  return chunks.join('\r\n ');
}

/**
 * Generates an RFC 5545 compliant iCalendar (.ics) string compatible with
 * Microsoft Outlook, Google Calendar, and Apple Calendar.
 */
export function buildIcsCalendar(options: BuildIcsCalendarOptions): string {
  const {
    calendarName,
    absences,
    employees,
    teams = [],
    includePending = false,
    generatedAt = new Date(),
    shifts,
  } = options;

  const empMap = new Map(employees.map((e) => [e.id, e]));
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const dtStamp = toIcsUtcTimestamp(generatedAt);

  const visibleAbsences = absences
    .filter((a) => (includePending ? a.status === 'approved' || a.status === 'pending' : a.status === 'approved'))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));

  const activeShiftEvents: Array<{
    assignment: ShiftAssignment;
    empName: string;
    teamName?: string;
    shortCode: string;
    label: string;
    startTime: string;
    endTime: string;
    breakMinutes: number;
    netMinutes: number;
    isRemote: boolean;
  }> = [];

  if (shifts && shifts.assignments.length > 0) {
    const templateMap = new Map(shifts.templates.map((t) => [t.id, t]));
    const holidayMap = buildHolidayMapForDates(
      shifts.assignments.map((a) => a.date),
      shifts.settings.defaultState,
    );

    for (const assignment of shifts.assignments) {
      const emp = empMap.get(assignment.employeeId);
      if (!emp) continue;
      const effective = resolveEffectiveShift(
        assignment.date,
        assignment.employeeId,
        assignment,
        templateMap,
        shifts.allAbsences,
        shifts.settings,
        holidayMap,
      );
      if (effective.status !== 'active' || !effective.startTime || !effective.endTime) {
        continue;
      }
      const team = emp.teamId ? teamMap.get(emp.teamId) : undefined;
      activeShiftEvents.push({
        assignment,
        empName: emp.name,
        teamName: team?.name,
        shortCode: effective.shortCode ?? 'IND',
        label: effective.label ?? 'Individuell',
        startTime: effective.startTime,
        endTime: effective.endTime,
        breakMinutes: effective.breakMinutes,
        netMinutes: effective.netMinutes,
        isRemote: effective.blockInfo.isRemote,
      });
    }

    activeShiftEvents.sort(
      (a, b) =>
        a.assignment.date.localeCompare(b.assignment.date) ||
        a.startTime.localeCompare(b.startTime) ||
        a.assignment.id.localeCompare(b.assignment.id),
    );
  }

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DACHSER Koblenz//Urlaubsplanner//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'X-WR-TIMEZONE:Europe/Berlin',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  if (activeShiftEvents.length > 0) {
    lines.push(
      'BEGIN:VTIMEZONE',
      'TZID:Europe/Berlin',
      'X-LIC-LOCATION:Europe/Berlin',
      'BEGIN:DAYLIGHT',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'TZNAME:CEST',
      'DTSTART:19700329T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
      'END:DAYLIGHT',
      'BEGIN:STANDARD',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
      'TZNAME:CET',
      'DTSTART:19701025T030000',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
      'END:STANDARD',
      'END:VTIMEZONE',
    );
  }

  for (const absence of visibleAbsences) {
    const emp = empMap.get(absence.employeeId);
    const empName = emp?.name ?? 'Mitarbeiter';
    const meta = ABSENCE_TYPE_META[absence.type];
    const team = emp?.teamId ? teamMap.get(emp.teamId) : undefined;
    const sub = absence.substituteEmployeeId ? empMap.get(absence.substituteEmployeeId) : undefined;

    const statusPrefix = absence.status === 'pending' ? '[Ausstehend] ' : '';
    const halfDaySuffix = absence.isHalfDay ? ' (½ Tag)' : '';
    const summary = `${statusPrefix}${meta.shortLabel}: ${empName}${halfDaySuffix}`;

    const descParts: string[] = [
      `Mitarbeiter: ${empName}`,
      `Art: ${meta.label}${halfDaySuffix}`,
      `Status: ${absence.status === 'approved' ? 'Genehmigt' : 'Ausstehend'}`,
    ];
    if (team) descParts.push(`Team: ${team.name}`);
    if (sub) descParts.push(`Vertretung: ${sub.name}`);
    if (absence.note) descParts.push(`Notiz: ${absence.note}`);

    const dtStart = toIcsDate(absence.startDate);
    const dtEnd = toIcsDate(addOneDayIso(absence.endDate));
    const isOutOfOffice = meta.countsAsAbsent;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(`${absence.id}@urlaubsplanner.dachser-koblenz`)}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
    lines.push(`CATEGORIES:${escapeIcsText(meta.shortLabel)}`);
    lines.push(`STATUS:${absence.status === 'approved' ? 'CONFIRMED' : 'TENTATIVE'}`);
    lines.push(`TRANSP:${isOutOfOffice ? 'OPAQUE' : 'TRANSPARENT'}`);
    lines.push(`X-MICROSOFT-CDO-BUSYSTATUS:${isOutOfOffice ? 'OOF' : 'FREE'}`);
    lines.push('END:VEVENT');
  }

  for (const ev of activeShiftEvents) {
    const endDateIso =
      ev.endTime <= ev.startTime ? addOneDayIso(ev.assignment.date) : ev.assignment.date;
    const summary = `Schicht ${ev.shortCode}: ${ev.empName}${ev.isRemote ? ' [HO]' : ''}`;
    const descParts: string[] = [
      `Mitarbeiter: ${ev.empName}`,
      `Schicht: ${ev.label} (${ev.shortCode})`,
      `Zeitfenster: ${ev.startTime}–${ev.endTime} Uhr`,
      `Pause: ${ev.breakMinutes} Min.`,
      `Netto: ${formatNetHours(ev.netMinutes)}`,
    ];
    if (ev.teamName) descParts.push(`Team: ${ev.teamName}`);
    if (ev.isRemote) descParts.push('Homeoffice: Ja');
    if (ev.assignment.note) descParts.push(`Notiz: ${ev.assignment.note}`);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(`shift-${ev.assignment.id}@urlaubsplanner.dachser-koblenz`)}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;TZID=Europe/Berlin:${toIcsLocalDateTime(ev.assignment.date, ev.startTime)}`);
    lines.push(`DTEND;TZID=Europe/Berlin:${toIcsLocalDateTime(endDateIso, ev.endTime)}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
    lines.push('CATEGORIES:Schichtplan');
    lines.push('STATUS:CONFIRMED');
    lines.push('TRANSP:TRANSPARENT');
    lines.push('X-MICROSOFT-CDO-BUSYSTATUS:FREE');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
