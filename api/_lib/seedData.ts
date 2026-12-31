import { buildAbsenceHistory } from '../../shared/history.js';
import { calculateAbsenceDays } from '../../shared/holidays.js';
import {
  DEFAULT_SHIFT_TEMPLATES,
  DEFAULT_STANDARD_ROTATION_IDS,
  generateRotationAssignments,
  getIsoWeekMonday,
} from '../../shared/shifts.js';
import type {
  Absence,
  AuditLogEntry,
  Employee,
  ShiftAssignment,
  ShiftGroup,
  ShiftRotation,
  ShiftSwapRequest,
  ShiftTemplate,
  Team,
  TeamSettings,
} from '../../shared/types.js';

export const DEMO_SETTINGS: TeamSettings = {
  id: 'default',
  teamName: 'Team Rheinland-Pfalz',
  defaultState: 'DE-RP',
  minPresentEmployees: 3,
  halfDayChristmasEve: true,
  halfDayNewYearsEve: true,
  notifyOnNewRequest: true,
  notifyOnDecision: true,
  notifySubstitute: true,
  notifyShiftSwap: true,
  updatedAt: '2026-12-01T08:00:00Z',
};

export const DEMO_TEAMS: Team[] = [
  {
    id: 'team-default',
    name: 'Team Rheinland-Pfalz',
    description: 'Leitung & Projektmanagement',
    color: '#2563eb',
    minPresentEmployees: 1,
    createdAt: '2025-01-01T08:00:00Z',
  },
  {
    id: 'team-betrieb',
    name: 'Betrieb & Service',
    description: 'Technik, Außendienst & Verwaltung',
    color: '#059669',
    minPresentEmployees: 2,
    createdAt: '2025-02-01T08:00:00Z',
  },
];

export const DEMO_EMPLOYEES: Employee[] = [
  {
    id: 'emp-admin-1',
    name: 'Thomas Weber',
    email: 'admin@team-rlp.de',
    role: 'admin',
    teamId: 'team-default',
    department: 'Leitung',
    position: 'Abteilungsleiter/in',
    annualAllowance: 30,
    carryoverDays: 3,
    workingDays: [1, 2, 3, 4, 5],
    color: '#2563eb',
    isActive: true,
    createdAt: '2025-01-10T08:00:00Z',
  },
  {
    id: 'emp-2',
    name: 'Anna Becker',
    email: 'anna@team-rlp.de',
    role: 'employee',
    teamId: 'team-default',
    department: 'Projektmanagement',
    position: 'Gruppenleiter/in',
    annualAllowance: 30,
    carryoverDays: 2,
    workingDays: [1, 2, 3, 4, 5],
    color: '#059669',
    isActive: true,
    createdAt: '2025-02-01T08:00:00Z',
  },
  {
    id: 'emp-3',
    name: 'Markus Klein',
    email: 'markus@team-rlp.de',
    role: 'employee',
    teamId: 'team-betrieb',
    department: 'Betrieb',
    position: 'Mitarbeiter/in',
    annualAllowance: 24,
    carryoverDays: 1,
    workingDays: [1, 2, 3, 4],
    color: '#d97706',
    isActive: true,
    createdAt: '2025-03-15T08:00:00Z',
  },
  {
    id: 'emp-4',
    name: 'Sarah Hoffmann',
    email: 'sarah@team-rlp.de',
    role: 'employee',
    teamId: 'team-betrieb',
    department: 'Verwaltung',
    position: 'Mitarbeiter/in',
    annualAllowance: 18,
    carryoverDays: 0,
    workingDays: [1, 2, 3],
    color: '#7c3aed',
    isActive: true,
    createdAt: '2025-04-01T08:00:00Z',
  },
  {
    id: 'emp-5',
    name: 'Lukas Schmitt',
    email: 'lukas@team-rlp.de',
    role: 'employee',
    teamId: 'team-betrieb',
    department: 'Betrieb',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#0891b2',
    isActive: true,
    createdAt: '2025-06-01T08:00:00Z',
  },
];

const DEMO_EMPLOYEE_MAP = new Map(DEMO_EMPLOYEES.map((e) => [e.id, e]));

function makeDemoAbsence(
  partial: Omit<Absence, 'deductedDays' | 'history'>,
): Absence {
  const emp = DEMO_EMPLOYEE_MAP.get(partial.employeeId);
  const calc = calculateAbsenceDays({
    startDate: partial.startDate,
    endDate: partial.endDate,
    type: partial.type,
    workingDays: emp?.workingDays ?? [1, 2, 3, 4, 5],
    state: DEMO_SETTINGS.defaultState,
    isHalfDay: partial.isHalfDay,
    halfDayChristmasEve: DEMO_SETTINGS.halfDayChristmasEve,
    halfDayNewYearsEve: DEMO_SETTINGS.halfDayNewYearsEve,
  });
  const base: Absence = {
    ...partial,
    deductedDays: calc.deductedVacationDays,
  };
  return {
    ...base,
    history: buildAbsenceHistory(base, DEMO_EMPLOYEE_MAP),
  };
}

export const DEMO_ABSENCES: Absence[] = [
  makeDemoAbsence({
    id: 'abs-1',
    employeeId: 'emp-admin-1',
    type: 'vacation',
    status: 'approved',
    startDate: '2026-06-01',
    endDate: '2026-06-05',
    isHalfDay: false,
    substituteEmployeeId: 'emp-2',
    note: 'Fronleichnam-Woche Mosel',
    adminNote: null,
    decidedBy: 'emp-admin-1',
    decidedAt: '2026-04-12T09:00:00Z',
    createdAt: '2026-04-10T10:00:00Z',
  }),
  makeDemoAbsence({
    id: 'abs-2',
    employeeId: 'emp-2',
    type: 'vacation',
    status: 'approved',
    startDate: '2026-12-28',
    endDate: '2026-12-31',
    isHalfDay: false,
    substituteEmployeeId: 'emp-5',
    note: 'Jahreswechsel bei Familie',
    adminNote: 'Genehmigt, schöne Feiertage!',
    decidedBy: 'emp-admin-1',
    decidedAt: '2026-11-05T11:30:00Z',
    createdAt: '2026-11-02T14:20:00Z',
  }),
  makeDemoAbsence({
    id: 'abs-3',
    employeeId: 'emp-3',
    type: 'sick',
    status: 'approved',
    startDate: '2026-12-14',
    endDate: '2026-12-15',
    isHalfDay: false,
    substituteEmployeeId: null,
    note: 'AU liegt vor',
    adminNote: 'Vom Admin eingetragen',
    decidedBy: 'emp-admin-1',
    decidedAt: '2026-12-14T08:15:00Z',
    createdAt: '2026-12-14T08:15:00Z',
  }),
  makeDemoAbsence({
    id: 'abs-4',
    employeeId: 'emp-4',
    type: 'remote',
    status: 'approved',
    startDate: '2026-12-21',
    endDate: '2026-12-22',
    isHalfDay: false,
    substituteEmployeeId: null,
    note: 'Homeoffice vor Weihnachten',
    adminNote: null,
    decidedBy: 'emp-admin-1',
    decidedAt: '2026-12-10T10:00:00Z',
    createdAt: '2026-12-09T15:00:00Z',
  }),
  makeDemoAbsence({
    id: 'abs-5',
    employeeId: 'emp-5',
    type: 'vacation',
    status: 'pending',
    startDate: '2026-12-28',
    endDate: '2026-12-30',
    isHalfDay: false,
    substituteEmployeeId: 'emp-2',
    note: 'Kurzurlaub Pfalz',
    adminNote: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: '2026-12-18T12:00:00Z',
  }),
  makeDemoAbsence({
    id: 'abs-6',
    employeeId: 'emp-2',
    type: 'flextime',
    status: 'pending',
    startDate: '2027-01-08',
    endDate: '2027-01-08',
    isHalfDay: false,
    substituteEmployeeId: 'emp-admin-1',
    note: 'Überstundenabbau aus Dezember',
    adminNote: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: '2026-12-20T09:45:00Z',
  }),
  makeDemoAbsence({
    id: 'abs-7',
    employeeId: 'emp-3',
    type: 'vacation',
    status: 'approved',
    startDate: '2027-05-24',
    endDate: '2027-05-28',
    isHalfDay: false,
    substituteEmployeeId: 'emp-5',
    note: 'Fronleichnam-Woche 2027',
    adminNote: null,
    decidedBy: 'emp-admin-1',
    decidedAt: '2026-12-02T10:00:00Z',
    createdAt: '2026-12-01T10:00:00Z',
  }),
];

export const DEMO_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'audit-seed-1',
    category: 'settings',
    action: 'settings_updated',
    timestamp: '2026-12-01T08:00:00Z',
    actorId: 'emp-admin-1',
    actorName: 'Thomas Weber',
    targetEmployeeId: null,
    targetEmployeeName: null,
    absenceId: null,
    summary: 'Team- & Feiertagsregeln aktualisiert',
    details: [
      'Bundesland: Rheinland-Pfalz (DE-RP)',
      'Mindestbesetzung: 3 Personen',
      'Heiligabend (24.12.) & Silvester (31.12.): ½ Tag',
    ],
    note: 'RLP-Standard für 2026/2027 bestätigt.',
  },
  {
    id: 'audit-seed-2',
    category: 'employee',
    action: 'employee_updated',
    timestamp: '2026-01-12T09:30:00Z',
    actorId: 'emp-admin-1',
    actorName: 'Thomas Weber',
    targetEmployeeId: 'emp-2',
    targetEmployeeName: 'Anna Becker',
    absenceId: null,
    summary: 'Urlaubskontingent angepasst für Anna Becker',
    details: ['Resturlaub: 0 Tage → 2 Tage'],
    note: 'Resturlaub aus 2025 übernommen.',
  },
  {
    id: 'audit-seed-3',
    category: 'employee',
    action: 'employee_updated',
    timestamp: '2026-01-10T10:15:00Z',
    actorId: 'emp-admin-1',
    actorName: 'Thomas Weber',
    targetEmployeeId: 'emp-admin-1',
    targetEmployeeName: 'Thomas Weber',
    absenceId: null,
    summary: 'Urlaubskontingent angepasst für Thomas Weber',
    details: ['Resturlaub: 0 Tage → 3 Tage'],
    note: 'Resturlaub aus 2025 übernommen.',
  },
];

/**
 * Shared demo credentials for testing without Postgres.
 * Only accepted when DATABASE_URL is not configured.
 */
export const DEMO_PASSWORD = 'demo';

export const DEMO_SHIFT_TEMPLATES: ShiftTemplate[] = DEFAULT_SHIFT_TEMPLATES.map((t) => ({ ...t }));

const DEMO_ANCHOR_WEEK = getIsoWeekMonday('2026-12-28');

export const DEMO_SHIFT_GROUPS: ShiftGroup[] = [
  {
    id: 'grp-backoffice-1',
    name: 'Backoffice 1 (Wechsel BO1 ↔ BO2)',
    mode: 'rotating',
    primaryTemplateId: 'shift-bo1',
    secondaryTemplateId: 'shift-bo2',
    anchorWeekStart: DEMO_ANCHOR_WEEK,
    memberEmployeeIds: ['emp-admin-1'],
  },
  {
    id: 'grp-backoffice-2',
    name: 'Backoffice 2 (Wechsel BO2 ↔ BO1)',
    mode: 'rotating',
    primaryTemplateId: 'shift-bo2',
    secondaryTemplateId: 'shift-bo1',
    anchorWeekStart: DEMO_ANCHOR_WEEK,
    memberEmployeeIds: ['emp-2'],
  },
];

export const DEMO_SHIFT_ROTATIONS: ShiftRotation[] = [
  {
    employeeId: 'emp-3',
    templateIds: [...DEFAULT_STANDARD_ROTATION_IDS], // F -> FF -> S -> M
    anchorWeekStart: DEMO_ANCHOR_WEEK,
  },
  {
    employeeId: 'emp-4',
    templateIds: ['shift-ff', 'shift-s', 'shift-m', 'shift-f'],
    anchorWeekStart: DEMO_ANCHOR_WEEK,
  },
  {
    employeeId: 'emp-5',
    templateIds: ['shift-s', 'shift-m', 'shift-f', 'shift-ff'],
    anchorWeekStart: DEMO_ANCHOR_WEEK,
  },
];

function buildDemoShiftAssignments(): ShiftAssignment[] {
  const generated = generateRotationAssignments({
    startDate: '2026-12-01',
    endDate: '2027-02-28',
    employees: DEMO_EMPLOYEES,
    groups: DEMO_SHIFT_GROUPS,
    rotations: DEMO_SHIFT_ROTATIONS,
    templates: DEMO_SHIFT_TEMPLATES,
    existingAssignments: [],
    absences: DEMO_ABSENCES,
    settings: DEMO_SETTINGS,
    preserveManual: true,
  });

  const nowIso = '2026-12-28T08:00:00Z';
  return generated.assignmentsToUpsert.map((d, idx) => ({
    id: `sa-demo-${idx + 1}`,
    employeeId: d.employeeId,
    date: d.date,
    templateId: d.templateId,
    customLabel: null,
    customStartTime: null,
    customEndTime: null,
    customBreakMinutes: null,
    note: null,
    source: d.source,
    updatedBy: 'emp-admin-1',
    updatedAt: nowIso,
  }));
}

export const DEMO_SHIFT_ASSIGNMENTS: ShiftAssignment[] = buildDemoShiftAssignments();

export const DEMO_SHIFT_SWAP_REQUESTS: ShiftSwapRequest[] = [];

