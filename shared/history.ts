import {
  ABSENCE_TYPE_META,
  FEDERAL_STATES,
  type Absence,
  type AbsenceHistoryEvent,
  type AuditLogEntry,
  type Employee,
  type HistoryAction,
  type IsoWeekday,
  type Team,
  type TeamSettings,
} from './types.js';

const WEEKDAY_LABELS: Record<IsoWeekday, string> = {
  1: 'Mo',
  2: 'Di',
  3: 'Mi',
  4: 'Do',
  5: 'Fr',
  6: 'Sa',
  7: 'So',
};

function fmtDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function fmtRange(startDate: string, endDate: string): string {
  if (startDate === endDate) return fmtDate(startDate);
  return `${fmtDate(startDate)} – ${fmtDate(endDate)}`;
}

function fmtDays(days: number): string {
  const num = Number.isInteger(days) ? String(days) : days.toFixed(1).replace('.', ',');
  return `${num} ${days === 1 ? 'Tag' : 'Tage'}`;
}

function fmtWorkingDays(days: IsoWeekday[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  return sorted.map((d) => WEEKDAY_LABELS[d]).join(', ');
}

function fmtState(code: string): string {
  return FEDERAL_STATES.find((s) => s.code === code)?.name ?? code;
}

function mapEventActionToHistoryAction(action: AbsenceHistoryEvent['action']): HistoryAction {
  switch (action) {
    case 'created':
      return 'absence_created';
    case 'updated':
      return 'absence_updated';
    case 'approved':
      return 'absence_approved';
    case 'rejected':
      return 'absence_rejected';
    case 'cancelled':
      return 'absence_cancelled';
  }
}

/**
 * Returns chronological (oldest -> newest) event history for an absence.
 * Falls back deterministically to metadata fields for legacy entries without explicit history.
 */
export function buildAbsenceHistory(
  absence: Absence,
  employeeMap: Map<string, Employee>,
): AbsenceHistoryEvent[] {
  if (absence.history && absence.history.length > 0) {
    return [...absence.history].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }

  const emp = employeeMap.get(absence.employeeId);
  const empName = emp?.name ?? 'Mitarbeiter';
  const typeLabel = ABSENCE_TYPE_META[absence.type].label;
  const rangeText = `${fmtRange(absence.startDate, absence.endDate)}${absence.isHalfDay ? ' (½ Tag)' : ''}`;
  const events: AbsenceHistoryEvent[] = [];

  events.push({
    id: `${absence.id}-created`,
    action: 'created',
    timestamp: absence.createdAt,
    actorId: absence.employeeId,
    actorName: empName,
    summary: `${typeLabel} eingetragen (${rangeText}, Abzug: ${fmtDays(absence.deductedDays)})`,
    note: absence.note,
  });

  if (
    absence.status === 'approved' ||
    absence.status === 'rejected' ||
    absence.status === 'cancelled'
  ) {
    const actor = absence.decidedBy ? employeeMap.get(absence.decidedBy) : undefined;
    const actorName = actor?.name ?? (absence.status === 'cancelled' ? empName : 'Admin');
    const timestamp = absence.decidedAt ?? absence.createdAt;
    const verb =
      absence.status === 'approved'
        ? 'Antrag freigegeben'
        : absence.status === 'rejected'
          ? 'Antrag abgelehnt'
          : 'Antrag storniert';

    events.push({
      id: `${absence.id}-${absence.status}`,
      action: absence.status,
      timestamp,
      actorId: absence.decidedBy,
      actorName,
      summary: `${verb} (${typeLabel}, ${rangeText})`,
      note: absence.adminNote,
    });
  }

  return events.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

/**
 * Generates human-readable German before -> after diffs for employee updates.
 */
export function diffEmployeeChanges(
  before: Employee,
  after: Employee,
  teamNameMap?: Map<string, string>,
): string[] {
  const changes: string[] = [];

  if (before.name !== after.name) {
    changes.push(`Name: ${before.name} → ${after.name}`);
  }
  if (before.email !== after.email) {
    changes.push(`E-Mail: ${before.email} → ${after.email}`);
  }
  if (before.role !== after.role) {
    const roleLabel = (r: Employee['role']) => (r === 'admin' ? 'Admin' : 'Mitarbeiter');
    changes.push(`Rolle: ${roleLabel(before.role)} → ${roleLabel(after.role)}`);
  }
  if (before.teamId !== after.teamId && (before.teamId || after.teamId)) {
    const prevName = (before.teamId && teamNameMap?.get(before.teamId)) || before.teamId || 'Keins';
    const nextName = (after.teamId && teamNameMap?.get(after.teamId)) || after.teamId || 'Keins';
    changes.push(`Team: ${prevName} → ${nextName}`);
  }
  if (before.department !== after.department) {
    changes.push(`Abteilung: ${before.department} → ${after.department}`);
  }
  if (before.position !== after.position) {
    changes.push(`Position: ${before.position} → ${after.position}`);
  }
  if (before.annualAllowance !== after.annualAllowance) {
    changes.push(
      `Jahresurlaub: ${fmtDays(before.annualAllowance)} → ${fmtDays(after.annualAllowance)}`,
    );
  }
  if (before.carryoverDays !== after.carryoverDays) {
    changes.push(`Resturlaub: ${fmtDays(before.carryoverDays)} → ${fmtDays(after.carryoverDays)}`);
  }

  const beforeDays = fmtWorkingDays(before.workingDays);
  const afterDays = fmtWorkingDays(after.workingDays);
  if (beforeDays !== afterDays) {
    changes.push(`Arbeitstage: ${beforeDays} → ${afterDays}`);
  }

  if (before.isActive !== after.isActive) {
    changes.push(`Status: ${before.isActive ? 'Aktiv' : 'Inaktiv'} → ${after.isActive ? 'Aktiv' : 'Inaktiv'}`);
  }

  return changes;
}

/**
 * Generates human-readable German before -> after diffs for team updates.
 */
export function diffTeamChanges(before: Team, after: Team): string[] {
  const changes: string[] = [];

  if (before.name !== after.name) {
    changes.push(`Name: ${before.name} → ${after.name}`);
  }
  if (before.description !== after.description) {
    changes.push(
      `Beschreibung: ${before.description || '–'} → ${after.description || '–'}`,
    );
  }
  if (before.minPresentEmployees !== after.minPresentEmployees) {
    changes.push(
      `Mindestbesetzung: ${before.minPresentEmployees} → ${after.minPresentEmployees} Personen`,
    );
  }
  if (before.color !== after.color) {
    changes.push(`Farbe: ${before.color} → ${after.color}`);
  }

  return changes;
}

/**
 * Generates human-readable German before -> after diffs for team settings updates.
 */
export function diffSettingsChanges(before: TeamSettings, after: TeamSettings): string[] {
  const changes: string[] = [];

  if (before.teamName !== after.teamName) {
    changes.push(`Teamname: ${before.teamName} → ${after.teamName}`);
  }
  if (before.defaultState !== after.defaultState) {
    changes.push(
      `Bundesland: ${fmtState(before.defaultState)} (${before.defaultState}) → ${fmtState(
        after.defaultState,
      )} (${after.defaultState})`,
    );
  }
  if (before.minPresentEmployees !== after.minPresentEmployees) {
    changes.push(
      `Mindestbesetzung: ${before.minPresentEmployees} → ${after.minPresentEmployees} Personen`,
    );
  }
  if (before.halfDayChristmasEve !== after.halfDayChristmasEve) {
    changes.push(
      `Heiligabend (24.12.): ${before.halfDayChristmasEve ? '½ Tag' : 'Ganzer Tag'} → ${
        after.halfDayChristmasEve ? '½ Tag' : 'Ganzer Tag'
      }`,
    );
  }
  if (before.halfDayNewYearsEve !== after.halfDayNewYearsEve) {
    changes.push(
      `Silvester (31.12.): ${before.halfDayNewYearsEve ? '½ Tag' : 'Ganzer Tag'} → ${
        after.halfDayNewYearsEve ? '½ Tag' : 'Ganzer Tag'
      }`,
    );
  }

  return changes;
}

const ABSENCE_STATUS_LABELS: Record<Absence['status'], string> = {
  pending: 'Ausstehend',
  approved: 'Genehmigt',
  rejected: 'Abgelehnt',
  cancelled: 'Storniert',
};

/**
 * Generates human-readable German before -> after diffs for absence updates.
 */
export function diffAbsenceChanges(
  before: Absence,
  after: Absence,
  employeeMap: Map<string, Employee>,
): string[] {
  const changes: string[] = [];

  if (before.type !== after.type) {
    changes.push(`Art: ${ABSENCE_TYPE_META[before.type].label} → ${ABSENCE_TYPE_META[after.type].label}`);
  }

  const beforeRange = `${fmtRange(before.startDate, before.endDate)}${before.isHalfDay ? ' (½ Tag)' : ''}`;
  const afterRange = `${fmtRange(after.startDate, after.endDate)}${after.isHalfDay ? ' (½ Tag)' : ''}`;
  if (beforeRange !== afterRange) {
    changes.push(`Zeitraum: ${beforeRange} → ${afterRange}`);
  }

  if (before.deductedDays !== after.deductedDays) {
    changes.push(`Urlaubsabzug: ${fmtDays(before.deductedDays)} → ${fmtDays(after.deductedDays)}`);
  }

  if ((before.substituteEmployeeId ?? null) !== (after.substituteEmployeeId ?? null)) {
    const prevSub = before.substituteEmployeeId
      ? (employeeMap.get(before.substituteEmployeeId)?.name ?? 'Unbekannt')
      : 'Keine';
    const nextSub = after.substituteEmployeeId
      ? (employeeMap.get(after.substituteEmployeeId)?.name ?? 'Unbekannt')
      : 'Keine';
    changes.push(`Vertretung: ${prevSub} → ${nextSub}`);
  }

  if ((before.note ?? null) !== (after.note ?? null)) {
    changes.push(`Notiz: ${before.note || '–'} → ${after.note || '–'}`);
  }

  if ((before.adminNote ?? null) !== (after.adminNote ?? null)) {
    changes.push(`Admin-Notiz: ${before.adminNote || '–'} → ${after.adminNote || '–'}`);
  }

  if (before.status !== after.status) {
    if (before.status === 'approved' && after.status === 'pending') {
      changes.push('Status: Genehmigt → Ausstehend (erneute Freigabe erforderlich)');
    } else {
      changes.push(
        `Status: ${ABSENCE_STATUS_LABELS[before.status]} → ${ABSENCE_STATUS_LABELS[after.status]}`,
      );
    }
  }

  return changes;
}

/**
 * Merges explicit audit logs with events derived from absences,
 * deduplicating on (absenceId, action) and sorting newest-first.
 */
export function mergeAuditTimeline(
  absences: Absence[],
  auditLogs: AuditLogEntry[],
  employees: Employee[],
): AuditLogEntry[] {
  const employeeMap = new Map(employees.map((e) => [e.id, e]));
  const explicitKeys = new Set<string>();
  const combined: AuditLogEntry[] = [...auditLogs];

  for (const log of auditLogs) {
    if (log.absenceId) {
      explicitKeys.add(`${log.absenceId}:${log.action}`);
    }
  }

  for (const absence of absences) {
    const targetEmp = employeeMap.get(absence.employeeId);
    const subEmp = absence.substituteEmployeeId
      ? employeeMap.get(absence.substituteEmployeeId)
      : undefined;
    const events = buildAbsenceHistory(absence, employeeMap);

    for (const ev of events) {
      const action = mapEventActionToHistoryAction(ev.action);
      const key = `${absence.id}:${action}`;
      if (explicitKeys.has(key)) continue;
      explicitKeys.add(key);

      const details: string[] = [
        `Art: ${ABSENCE_TYPE_META[absence.type].label}`,
        `Zeitraum: ${fmtRange(absence.startDate, absence.endDate)}${
          absence.isHalfDay ? ' (½ Tag)' : ''
        }`,
        `Urlaubsabzug: ${fmtDays(absence.deductedDays)}`,
      ];
      if (subEmp && ev.action === 'created') {
        details.push(`Vertretung: ${subEmp.name}`);
      }

      combined.push({
        id: `derived-${ev.id}`,
        category: 'absence',
        action,
        timestamp: ev.timestamp,
        actorId: ev.actorId,
        actorName: ev.actorName,
        targetEmployeeId: absence.employeeId,
        targetEmployeeName: targetEmp?.name ?? 'Mitarbeiter',
        absenceId: absence.id,
        summary: ev.summary,
        details,
        note: ev.note ?? null,
      });
    }
  }

  return combined.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}
