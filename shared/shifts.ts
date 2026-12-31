import {
  addDaysIso,
  enumerateDateRange,
  getGermanHolidays,
  getIsoWeekday,
  parseIsoDate,
} from './holidays.js';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type EffectiveShiftDisplay,
  type Employee,
  type FederalState,
  type ShiftAssignment,
  type ShiftDayBlockInfo,
  type ShiftDaySummary,
  type ShiftDayTemplateCount,
  type ShiftGroup,
  type ShiftRotation,
  type ShiftTemplate,
  type TeamSettings,
} from './types.js';

export const CUSTOM_SHIFT_TEMPLATE_ID = '__custom__';
export const CUSTOM_SHIFT_COLOR = '#A21CAF'; // Rotviolett / Purpur (Tertiärfarbe)

/**
 * 6 DACHSER-Standardschichten (immer inkl. 30 Min. Pause -> 8,0 Std. netto)
 * mit klassischer Farbkreis-Palette inkl. Tertiärfarben für klare visuelle Trennung.
 * Feste Reihenfolge: BO1, BO2 (Backoffice oben fixiert), dann F -> FF -> S -> M.
 */
export const DEFAULT_SHIFT_TEMPLATES: ReadonlyArray<ShiftTemplate> = [
  {
    id: 'shift-bo1',
    name: 'Backoffice 1',
    shortCode: 'BO1',
    startTime: '06:00',
    endTime: '14:30',
    breakMinutes: 30,
    color: '#0D9488', // Blaugrün / Petrol (Tertiärfarbe)
    isBackoffice: true,
    sortOrder: 1,
    isActive: true,
  },
  {
    id: 'shift-bo2',
    name: 'Backoffice 2',
    shortCode: 'BO2',
    startTime: '08:00',
    endTime: '16:30',
    breakMinutes: 30,
    color: '#4F46E5', // Blauviolett / Indigo (Tertiärfarbe)
    isBackoffice: true,
    sortOrder: 2,
    isActive: true,
  },
  {
    id: 'shift-f',
    name: 'Früh',
    shortCode: 'F',
    startTime: '07:00',
    endTime: '15:30',
    breakMinutes: 30,
    color: '#65A30D', // Gelbgrün / Limette (Tertiärfarbe)
    isBackoffice: false,
    sortOrder: 3,
    isActive: true,
  },
  {
    id: 'shift-ff',
    name: 'Früh-Früh',
    shortCode: 'FF',
    startTime: '06:00',
    endTime: '14:30',
    breakMinutes: 30,
    color: '#1D4ED8', // Kobaltblau (Primärfarbe)
    isBackoffice: false,
    sortOrder: 4,
    isActive: true,
  },
  {
    id: 'shift-s',
    name: 'Spät',
    shortCode: 'S',
    startTime: '08:30',
    endTime: '17:00',
    breakMinutes: 30,
    color: '#EA580C', // Rotorange / Zinnober (Tertiärfarbe)
    isBackoffice: false,
    sortOrder: 5,
    isActive: true,
  },
  {
    id: 'shift-m',
    name: 'Mittel',
    shortCode: 'M',
    startTime: '08:00',
    endTime: '16:30',
    breakMinutes: 30,
    color: '#D97706', // Gelborange / Ocker (Tertiärfarbe)
    isBackoffice: false,
    sortOrder: 6,
    isActive: true,
  },
];

/** Standard-Rotationsreihenfolge für Standard-Schichten: F -> FF -> S -> M */
export const DEFAULT_STANDARD_ROTATION_IDS: readonly string[] = [
  'shift-f',
  'shift-ff',
  'shift-s',
  'shift-m',
];

const MS_PER_WEEK = 7 * 86_400_000;

/** Parses HH:MM (00:00..23:59) into minutes since midnight. */
export function parseTimeToMinutes(timeStr: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) {
    throw new Error(`Ungültiges Zeitformat (erwartet HH:MM): ${timeStr}`);
  }
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error(`Ungültige Uhrzeit: ${timeStr}`);
  }
  return h * 60 + m;
}

/** Calculates net working minutes (handles overnight wrap if endTime <= startTime). */
export function calculateNetShiftMinutes(
  startTime: string,
  endTime: string,
  breakMinutes = 30,
): number {
  const start = parseTimeToMinutes(startTime);
  let end = parseTimeToMinutes(endTime);
  if (end <= start) {
    end += 24 * 60;
  }
  const gross = end - start;
  return Math.max(0, gross - Math.max(0, Math.round(breakMinutes)));
}

export function formatNetHours(netMinutes: number): string {
  const hours = netMinutes / 60;
  return `${hours.toFixed(1).replace('.', ',')} Std.`;
}

/** Returns the UTC ISO date (YYYY-MM-DD) of the Monday of the ISO week containing dateStr. */
export function getIsoWeekMonday(dateStr: string): string {
  const weekday = getIsoWeekday(dateStr); // 1 = Mon ... 7 = Sun
  return addDaysIso(dateStr, -(weekday - 1));
}

/** Returns ISO 8601 calendar week number (1..53) in UTC. */
export function getIsoWeekNumber(dateStr: string): number {
  const date = parseIsoDate(dateStr);
  const dayNum = date.getUTCDay() || 7; // 1..7 (Mon..Sun)
  date.setUTCDate(date.getUTCDate() + 4 - dayNum); // Thursday of the same ISO week
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/** Signed whole-week difference between anchorWeekStart and targetWeekStart (both Mondays). */
export function diffWeeksIso(anchorWeekStart: string, targetWeekStart: string): number {
  const a = parseIsoDate(getIsoWeekMonday(anchorWeekStart)).getTime();
  const b = parseIsoDate(getIsoWeekMonday(targetWeekStart)).getTime();
  return Math.round((b - a) / MS_PER_WEEK);
}

function positiveModulo(value: number, mod: number): number {
  return ((value % mod) + mod) % mod;
}

/**
 * Sorts templates strictly for matrix display:
 * Backoffice templates first (BO1, BO2, ...), then Standard templates (F, FF, S, M, ...).
 */
export function sortShiftTemplatesForMatrix(templates: ShiftTemplate[]): ShiftTemplate[] {
  return [...templates]
    .filter((t) => t.isActive)
    .sort((a, b) => {
      if (a.isBackoffice !== b.isBackoffice) {
        return a.isBackoffice ? -1 : 1;
      }
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.name.localeCompare(b.name, 'de');
    });
}

/**
 * Partitions employees so fixed Backoffice group members always appear at the top,
 * followed by standard-shift employees.
 */
export function partitionEmployeesForShiftPlan(
  employees: Employee[],
  groups: ShiftGroup[],
): {
  backofficeEmployees: Employee[];
  standardEmployees: Employee[];
  employeeGroupMap: Map<string, ShiftGroup>;
} {
  const employeeGroupMap = new Map<string, ShiftGroup>();
  for (const group of groups) {
    for (const empId of group.memberEmployeeIds) {
      if (!employeeGroupMap.has(empId)) {
        employeeGroupMap.set(empId, group);
      }
    }
  }

  const backofficeEmployees: Employee[] = [];
  const standardEmployees: Employee[] = [];

  for (const emp of employees) {
    if (employeeGroupMap.has(emp.id)) {
      backofficeEmployees.push(emp);
    } else {
      standardEmployees.push(emp);
    }
  }

  return { backofficeEmployees, standardEmployees, employeeGroupMap };
}

/** Builds a holiday lookup map (date -> holidayName) for all years spanned by dates. */
export function buildHolidayMapForDates(
  dates: string[],
  state: FederalState = 'DE-RP',
): Map<string, string> {
  const years = new Set<number>();
  for (const d of dates) {
    const y = Number(d.slice(0, 4));
    if (Number.isFinite(y)) years.add(y);
  }
  const map = new Map<string, string>();
  for (const year of years) {
    for (const entry of getGermanHolidays(year, state)) {
      map.set(entry.date, entry.name);
    }
  }
  return map;
}

/**
 * Determines whether a specific date is hard-blocked for an employee
 * (statutory holiday or approved absence with countsAsAbsent=true),
 * whether Homeoffice (remote) applies, or whether a pending absence exists.
 */
export function getShiftDayBlockInfo(
  date: string,
  employeeId: string,
  absences: Absence[],
  settings: Pick<TeamSettings, 'defaultState'>,
  holidayMap?: Map<string, string>,
): ShiftDayBlockInfo {
  const hMap = holidayMap ?? buildHolidayMapForDates([date], settings.defaultState);
  const holidayName = hMap.get(date);

  const dayAbsences = absences.filter(
    (a) =>
      a.employeeId === employeeId &&
      a.startDate <= date &&
      a.endDate >= date &&
      (a.status === 'approved' || a.status === 'pending'),
  );

  const approvedBlocking = dayAbsences.find(
    (a) => a.status === 'approved' && ABSENCE_TYPE_META[a.type].countsAsAbsent,
  );
  const approvedRemote = dayAbsences.find(
    (a) => a.status === 'approved' && a.type === 'remote',
  );
  const pendingAbsence = dayAbsences.find((a) => a.status === 'pending');

  if (holidayName) {
    return {
      blocked: true,
      reason: 'holiday',
      label: holidayName,
      holidayName,
      isRemote: false,
      pendingAbsence,
    };
  }

  if (approvedBlocking) {
    return {
      blocked: true,
      reason: 'absence',
      label: ABSENCE_TYPE_META[approvedBlocking.type].shortLabel,
      absence: approvedBlocking,
      isRemote: false,
      pendingAbsence,
    };
  }

  return {
    blocked: false,
    isRemote: Boolean(approvedRemote),
    remoteAbsence: approvedRemote,
    pendingAbsence,
  };
}

/**
 * Resolves the effective visual & counting state of a shift cell for (employee, date).
 * If an assignment exists on a blocked day (e.g. Urlaub/Krank entered later),
 * status becomes 'overridden_by_absence': the underlying assignment is kept,
 * but visually overlaid and excluded from active counts.
 */
export function resolveEffectiveShift(
  date: string,
  employeeId: string,
  assignment: ShiftAssignment | null,
  templateMap: Map<string, ShiftTemplate>,
  absences: Absence[],
  settings: Pick<TeamSettings, 'defaultState'>,
  holidayMap?: Map<string, string>,
): EffectiveShiftDisplay {
  const blockInfo = getShiftDayBlockInfo(date, employeeId, absences, settings, holidayMap);

  if (!assignment) {
    return {
      status: blockInfo.blocked ? 'blocked' : 'empty',
      assignment: null,
      template: null,
      label: null,
      shortCode: null,
      startTime: null,
      endTime: null,
      breakMinutes: 0,
      netMinutes: 0,
      color: null,
      blockInfo,
    };
  }

  const template = assignment.templateId ? (templateMap.get(assignment.templateId) ?? null) : null;
  const startTime = template ? template.startTime : assignment.customStartTime;
  const endTime = template ? template.endTime : assignment.customEndTime;
  const breakMinutes = template ? template.breakMinutes : (assignment.customBreakMinutes ?? 30);
  const netMinutes =
    startTime && endTime ? calculateNetShiftMinutes(startTime, endTime, breakMinutes) : 0;
  const label = template ? template.name : (assignment.customLabel?.trim() || 'Individuell');
  const shortCode = template ? template.shortCode : 'IND';
  const color = template ? template.color : CUSTOM_SHIFT_COLOR;

  return {
    status: blockInfo.blocked ? 'overridden_by_absence' : 'active',
    assignment,
    template,
    label,
    shortCode,
    startTime,
    endTime,
    breakMinutes,
    netMinutes,
    color,
    blockInfo,
  };
}

/**
 * Resolves which ShiftTemplate an employee should receive in a given ISO week
 * based on Backoffice group membership (priority) or individual rotation (F -> FF -> S -> M).
 */
export function resolveRotationTemplateForWeek(
  employeeId: string,
  weekMonday: string,
  groups: ShiftGroup[],
  rotations: ShiftRotation[],
  templates: ShiftTemplate[],
): ShiftTemplate | null {
  const activeTemplateMap = new Map(templates.filter((t) => t.isActive).map((t) => [t.id, t]));

  // 1. Check Backoffice / fixed shift groups first (strictly separated from standard shifts)
  const group = groups.find((g) => g.memberEmployeeIds.includes(employeeId));
  if (group) {
    if (group.mode === 'fixed' || !group.secondaryTemplateId) {
      return activeTemplateMap.get(group.primaryTemplateId) ?? null;
    }
    const weeksDiff = diffWeeksIso(group.anchorWeekStart, weekMonday);
    const useSecondary = positiveModulo(weeksDiff, 2) === 1;
    const chosenId = useSecondary ? group.secondaryTemplateId : group.primaryTemplateId;
    return activeTemplateMap.get(chosenId) ?? activeTemplateMap.get(group.primaryTemplateId) ?? null;
  }

  // 2. Standard employee rotation (default F -> FF -> S -> M)
  const rotation = rotations.find((r) => r.employeeId === employeeId);
  if (!rotation || rotation.templateIds.length === 0) {
    return null;
  }

  const validSequence = rotation.templateIds.filter((id) => activeTemplateMap.has(id));
  if (validSequence.length === 0) {
    return null;
  }

  const weeksDiff = diffWeeksIso(rotation.anchorWeekStart, weekMonday);
  const idx = positiveModulo(weeksDiff, validSequence.length);
  return activeTemplateMap.get(validSequence[idx]) ?? null;
}

export interface GenerateRotationParams {
  startDate: string;
  endDate: string;
  employees: Employee[];
  groups: ShiftGroup[];
  rotations: ShiftRotation[];
  templates: ShiftTemplate[];
  existingAssignments: ShiftAssignment[];
  absences: Absence[];
  settings: Pick<TeamSettings, 'defaultState'>;
  preserveManual?: boolean;
  actorId?: string | null;
}

export interface GeneratedRotationDraft {
  employeeId: string;
  date: string;
  templateId: string;
  source: 'rotation';
}

/**
 * Generates rotation shift assignments for a date range (week or month).
 * - Respects employee.workingDays
 * - Skips hard-blocked days (statutory holidays & approved absences)
 * - Keeps manual / swap overrides intact when preserveManual is true (default)
 */
export function generateRotationAssignments(
  params: GenerateRotationParams,
): {
  assignmentsToUpsert: GeneratedRotationDraft[];
  skippedBlocked: number;
  skippedManual: number;
} {
  const {
    startDate,
    endDate,
    employees,
    groups,
    rotations,
    templates,
    existingAssignments,
    absences,
    settings,
    preserveManual = true,
  } = params;

  const dates = enumerateDateRange(startDate, endDate);
  const holidayMap = buildHolidayMapForDates(dates, settings.defaultState);
  const existingMap = new Map<string, ShiftAssignment>();
  for (const a of existingAssignments) {
    existingMap.set(`${a.employeeId}::${a.date}`, a);
  }

  const assignmentsToUpsert: GeneratedRotationDraft[] = [];
  let skippedBlocked = 0;
  let skippedManual = 0;

  for (const emp of employees) {
    if (!emp.isActive) continue;
    for (const date of dates) {
      const weekday = getIsoWeekday(date);
      if (!emp.workingDays.includes(weekday)) continue;

      const block = getShiftDayBlockInfo(date, emp.id, absences, settings, holidayMap);
      if (block.blocked) {
        skippedBlocked += 1;
        continue;
      }

      const existing = existingMap.get(`${emp.id}::${date}`);
      if (preserveManual && existing && (existing.source === 'manual' || existing.source === 'swap')) {
        skippedManual += 1;
        continue;
      }

      const weekMonday = getIsoWeekMonday(date);
      const template = resolveRotationTemplateForWeek(emp.id, weekMonday, groups, rotations, templates);
      if (!template) continue;

      assignmentsToUpsert.push({
        employeeId: emp.id,
        date,
        templateId: template.id,
        source: 'rotation',
      });
    }
  }

  return { assignmentsToUpsert, skippedBlocked, skippedManual };
}

/**
 * Aggregates shift staffing counts per day in strict matrix order:
 * 1. BO1, 2. BO2 (Backoffice), then F, FF, S, M (Standard), plus optional IND if present.
 * Marks isWarningZero = true whenever a planned shift has 0 active employees due to absence (Urlaub/Krank).
 */
export function aggregateShiftCountsByDay(
  dates: string[],
  employees: Employee[],
  assignments: ShiftAssignment[],
  templates: ShiftTemplate[],
  absences: Absence[],
  settings: Pick<TeamSettings, 'defaultState'>,
): {
  matrixTemplates: Array<{
    templateId: string;
    shortCode: string;
    name: string;
    startTime: string | null;
    endTime: string | null;
    color: string;
    isBackoffice: boolean;
  }>;
  summariesByDate: Map<string, ShiftDaySummary>;
} {
  const orderedTemplates = sortShiftTemplatesForMatrix(templates);
  const templateMap = new Map(templates.map((t) => [t.id, t]));
  const holidayMap = buildHolidayMapForDates(dates, settings.defaultState);
  const employeeIdSet = new Set(employees.map((e) => e.id));
  const dateSet = new Set(dates);

  const assignmentLookup = new Map<string, ShiftAssignment>();
  let hasAnyCustomInRange = false;

  for (const a of assignments) {
    if (!employeeIdSet.has(a.employeeId) || !dateSet.has(a.date)) continue;
    assignmentLookup.set(`${a.employeeId}::${a.date}`, a);
    if (!a.templateId) {
      hasAnyCustomInRange = true;
    }
  }

  const matrixTemplates: Array<{
    templateId: string;
    shortCode: string;
    name: string;
    startTime: string | null;
    endTime: string | null;
    color: string;
    isBackoffice: boolean;
  }> = orderedTemplates.map((t) => ({
    templateId: t.id,
    shortCode: t.shortCode,
    name: t.name,
    startTime: t.startTime,
    endTime: t.endTime,
    color: t.color,
    isBackoffice: t.isBackoffice,
  }));

  if (hasAnyCustomInRange) {
    matrixTemplates.push({
      templateId: CUSTOM_SHIFT_TEMPLATE_ID,
      shortCode: 'IND',
      name: 'Individuell',
      startTime: null,
      endTime: null,
      color: CUSTOM_SHIFT_COLOR,
      isBackoffice: false,
    });
  }

  const summariesByDate = new Map<string, ShiftDaySummary>();

  for (const date of dates) {
    const holidayName = holidayMap.get(date) ?? null;
    const counters = new Map<string, { active: number; planned: number; overriddenByAbsence: number }>();

    for (const mt of matrixTemplates) {
      counters.set(mt.templateId, { active: 0, planned: 0, overriddenByAbsence: 0 });
    }

    for (const emp of employees) {
      const assignment = assignmentLookup.get(`${emp.id}::${date}`) ?? null;
      if (!assignment) continue;

      const effective = resolveEffectiveShift(
        date,
        emp.id,
        assignment,
        templateMap,
        absences,
        settings,
        holidayMap,
      );

      const key = assignment.templateId && counters.has(assignment.templateId)
        ? assignment.templateId
        : !assignment.templateId
          ? CUSTOM_SHIFT_TEMPLATE_ID
          : null;

      if (!key) continue;
      const bucket = counters.get(key);
      if (!bucket) continue;

      if (effective.status === 'active') {
        bucket.active += 1;
        bucket.planned += 1;
      } else if (effective.status === 'overridden_by_absence') {
        // Only count as absence-caused unstaffed warning (not statutory holidays)
        if (effective.blockInfo.reason === 'absence') {
          bucket.planned += 1;
          bucket.overriddenByAbsence += 1;
        }
      }
    }

    let totalActive = 0;
    let warningZeroCount = 0;

    const countsByTemplate: ShiftDayTemplateCount[] = matrixTemplates.map((mt) => {
      const bucket = counters.get(mt.templateId) ?? { active: 0, planned: 0, overriddenByAbsence: 0 };
      const isWarningZero = bucket.overriddenByAbsence > 0 && bucket.active === 0;
      totalActive += bucket.active;
      if (isWarningZero) {
        warningZeroCount += 1;
      }
      return {
        templateId: mt.templateId,
        shortCode: mt.shortCode,
        name: mt.name,
        color: mt.color,
        isBackoffice: mt.isBackoffice,
        activeCount: bucket.active,
        plannedCount: bucket.planned,
        overriddenCount: bucket.overriddenByAbsence,
        isWarningZero,
      };
    });

    summariesByDate.set(date, {
      date,
      isHoliday: Boolean(holidayName),
      holidayName,
      totalActive,
      warningZeroCount,
      countsByTemplate,
    });
  }

  return { matrixTemplates, summariesByDate };
}

/**
 * Formats a shift assignment concisely for emails and dashboard cards.
 */
export function formatShiftLabelForEmail(
  assignment: Pick<ShiftAssignment, 'templateId' | 'customLabel' | 'customStartTime' | 'customEndTime'>,
  templateMap: Map<string, ShiftTemplate>,
): string {
  const tpl = assignment.templateId ? templateMap.get(assignment.templateId) : undefined;
  if (tpl) {
    return `${tpl.name} (${tpl.shortCode}) · ${tpl.startTime}–${tpl.endTime} Uhr`;
  }
  const label = assignment.customLabel?.trim() || 'Individuell';
  return `${label} (IND) · ${assignment.customStartTime ?? '??:??'}–${assignment.customEndTime ?? '??:??'} Uhr`;
}

/**
 * Checks whether either participant's OWN assigned date is hard-blocked
 * (statutory holiday or approved absence with countsAsAbsent=true).
 * Shift definitions swap while each employee stays on their original date.
 */
export function validateShiftSwapBlock(params: {
  requesterId: string;
  requesterDate: string;
  targetEmployeeId: string;
  targetDate: string;
  absences: Absence[];
  settings: Pick<TeamSettings, 'defaultState'>;
}): {
  blocked: boolean;
  reasonLabel?: string;
  blockedEmployeeId?: string;
  blockedDate?: string;
} {
  const { requesterId, requesterDate, targetEmployeeId, targetDate, absences, settings } = params;
  const holidayMap = buildHolidayMapForDates([requesterDate, targetDate], settings.defaultState);

  const reqBlock = getShiftDayBlockInfo(requesterDate, requesterId, absences, settings, holidayMap);
  if (reqBlock.blocked) {
    return {
      blocked: true,
      reasonLabel: reqBlock.label,
      blockedEmployeeId: requesterId,
      blockedDate: requesterDate,
    };
  }

  const tgtBlock = getShiftDayBlockInfo(targetDate, targetEmployeeId, absences, settings, holidayMap);
  if (tgtBlock.blocked) {
    return {
      blocked: true,
      reasonLabel: tgtBlock.label,
      blockedEmployeeId: targetEmployeeId,
      blockedDate: targetDate,
    };
  }

  return { blocked: false };
}

