export type Role = 'admin' | 'employee';

export type FederalState =
  | 'DE-RP'
  | 'DE-BW'
  | 'DE-BY'
  | 'DE-BE'
  | 'DE-BB'
  | 'DE-HB'
  | 'DE-HH'
  | 'DE-HE'
  | 'DE-MV'
  | 'DE-NI'
  | 'DE-NW'
  | 'DE-SL'
  | 'DE-SN'
  | 'DE-ST'
  | 'DE-SH'
  | 'DE-TH';

export type AbsenceType = 'vacation' | 'sick' | 'special' | 'flextime' | 'remote';

export type AbsenceStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** ISO weekday: 1 = Monday ... 7 = Sunday */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface Team {
  id: string;
  name: string;
  description: string;
  color: string;
  minPresentEmployees: number;
  createdAt: string;
}

export interface Employee {
  id: string;
  name: string;
  email: string;
  role: Role;
  teamId?: string;
  department: string;
  position: string;
  annualAllowance: number;
  carryoverDays: number;
  workingDays: IsoWeekday[];
  color: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
}

export type HistoryAction =
  | 'absence_created'
  | 'absence_updated'
  | 'absence_approved'
  | 'absence_rejected'
  | 'absence_cancelled'
  | 'employee_created'
  | 'employee_updated'
  | 'employee_deleted'
  | 'team_created'
  | 'team_updated'
  | 'team_deleted'
  | 'settings_updated'
  | 'shift_template_updated'
  | 'shift_group_updated'
  | 'shift_assigned'
  | 'shift_rotation_applied'
  | 'shift_swap_requested'
  | 'shift_swap_approved'
  | 'shift_swap_rejected';

export type HistoryCategory = 'absence' | 'employee' | 'team' | 'settings' | 'shift';

export interface AbsenceHistoryEvent {
  id: string;
  action: 'created' | 'updated' | 'approved' | 'rejected' | 'cancelled';
  timestamp: string;
  actorId: string | null;
  actorName: string;
  summary: string;
  note?: string | null;
}

export interface AuditLogEntry {
  id: string;
  category: HistoryCategory;
  action: HistoryAction;
  timestamp: string;
  actorId: string | null;
  actorName: string;
  targetEmployeeId: string | null;
  targetEmployeeName: string | null;
  absenceId: string | null;
  summary: string;
  details: string[];
  note?: string | null;
}

export interface Absence {
  id: string;
  employeeId: string;
  type: AbsenceType;
  status: AbsenceStatus;
  startDate: string; // YYYY-MM-DD (UTC ISO)
  endDate: string; // YYYY-MM-DD (UTC ISO)
  isHalfDay: boolean;
  deductedDays: number;
  substituteEmployeeId: string | null;
  note: string | null;
  adminNote: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  history?: AbsenceHistoryEvent[];
}

export interface TeamSettings {
  id: string;
  teamName: string;
  defaultState: FederalState;
  minPresentEmployees: number;
  halfDayChristmasEve: boolean;
  halfDayNewYearsEve: boolean;
  notifyOnNewRequest?: boolean;
  notifyOnDecision?: boolean;
  notifySubstitute?: boolean;
  notifyShiftSwap?: boolean;
  updatedAt: string;
}

export interface HolidayEntry {
  date: string; // YYYY-MM-DD
  name: string;
  isStateSpecific: boolean;
}

export interface DayBreakdownItem {
  date: string;
  isoWeekday: IsoWeekday;
  isWorkingDay: boolean;
  holidayName: string | null;
  countedDays: number;
  reason: 'workday' | 'half-day' | 'christmas-eve' | 'new-years-eve' | 'holiday' | 'non-working-day';
}

export interface AbsenceCalculationResult {
  workingDays: number;
  deductedVacationDays: number;
  holidayDates: string[];
  breakdown: DayBreakdownItem[];
}

export interface VacationBalance {
  year: number;
  annualAllowance: number;
  carryoverDays: number;
  totalAllowance: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
}

export interface ConflictWarning {
  code: 'overlap' | 'substitute_absent' | 'min_staffing';
  severity: 'info' | 'warning';
  message: string;
  dates?: string[];
  relatedEmployeeIds?: string[];
}

export interface ConflictCheckResult {
  overlappingAbsences: Absence[];
  substituteConflicts: Absence[];
  minPresentViolationDays: Array<{ date: string; presentCount: number; required: number }>;
  warnings: ConflictWarning[];
}

export interface ApiHealthResponse {
  ok: boolean;
  mode: 'postgres' | 'demo';
  dbInitialized?: boolean;
  defaultState: FederalState;
  mail?: {
    configured: boolean;
    provider: 'resend' | 'microsoft365' | 'smtp' | 'none';
    testOverrideActive: boolean;
  };
  timestamp: string;
}

export const FEDERAL_STATES: ReadonlyArray<{ code: FederalState; name: string }> = [
  { code: 'DE-RP', name: 'Rheinland-Pfalz' },
  { code: 'DE-BW', name: 'Baden-Württemberg' },
  { code: 'DE-BY', name: 'Bayern' },
  { code: 'DE-BE', name: 'Berlin' },
  { code: 'DE-BB', name: 'Brandenburg' },
  { code: 'DE-HB', name: 'Bremen' },
  { code: 'DE-HH', name: 'Hamburg' },
  { code: 'DE-HE', name: 'Hessen' },
  { code: 'DE-MV', name: 'Mecklenburg-Vorpommern' },
  { code: 'DE-NI', name: 'Niedersachsen' },
  { code: 'DE-NW', name: 'Nordrhein-Westfalen' },
  { code: 'DE-SL', name: 'Saarland' },
  { code: 'DE-SN', name: 'Sachsen' },
  { code: 'DE-ST', name: 'Sachsen-Anhalt' },
  { code: 'DE-SH', name: 'Schleswig-Holstein' },
  { code: 'DE-TH', name: 'Thüringen' },
];

export const ABSENCE_TYPE_META: Record<
  AbsenceType,
  { label: string; shortLabel: string; deductsVacation: boolean; countsAsAbsent: boolean }
> = {
  vacation: {
    label: 'Erholungsurlaub',
    shortLabel: 'Urlaub',
    deductsVacation: true,
    countsAsAbsent: true,
  },
  sick: {
    label: 'Krankheit',
    shortLabel: 'Krank',
    deductsVacation: false,
    countsAsAbsent: true,
  },
  special: {
    label: 'Sonderurlaub',
    shortLabel: 'Sonderurlaub',
    deductsVacation: false,
    countsAsAbsent: true,
  },
  flextime: {
    label: 'Gleitzeit / Überstundenabbau',
    shortLabel: 'Gleitzeit',
    deductsVacation: false,
    countsAsAbsent: true,
  },
  remote: {
    label: 'Homeoffice',
    shortLabel: 'Homeoffice',
    deductsVacation: false,
    countsAsAbsent: false,
  },
};

// ---------------------------------------------------------------------------
// Schichtplan-Datenmodelle (ADR-08)
// ---------------------------------------------------------------------------

export interface ShiftTemplate {
  id: string;
  name: string;
  shortCode: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  breakMinutes: number;
  color: string;
  isBackoffice: boolean;
  sortOrder: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type ShiftGroupMode = 'fixed' | 'rotating';

export interface ShiftGroup {
  id: string;
  name: string;
  mode: ShiftGroupMode;
  primaryTemplateId: string;
  secondaryTemplateId: string | null;
  anchorWeekStart: string; // YYYY-MM-DD (Monday of anchor ISO week)
  memberEmployeeIds: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ShiftRotation {
  employeeId: string;
  templateIds: string[]; // ordered sequence, default F -> FF -> S -> M
  anchorWeekStart: string; // YYYY-MM-DD (Monday of anchor ISO week)
  updatedAt?: string;
}

export type ShiftAssignmentSource = 'rotation' | 'manual' | 'swap';

export interface ShiftAssignment {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD (UTC ISO)
  templateId: string | null; // null => custom time slot
  customLabel: string | null;
  customStartTime: string | null; // HH:MM
  customEndTime: string | null; // HH:MM
  customBreakMinutes: number | null;
  note: string | null;
  source: ShiftAssignmentSource;
  updatedBy: string | null;
  updatedAt: string;
}

export type ShiftSwapStatus =
  | 'pending_colleague'
  | 'colleague_approved'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface ShiftSwapRequest {
  id: string;
  requesterId: string;
  targetEmployeeId: string;
  requesterDate: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  status: ShiftSwapStatus;
  note: string | null;
  adminNote: string | null;
  colleagueRespondedAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ShiftPlanData {
  templates: ShiftTemplate[];
  groups: ShiftGroup[];
  rotations: ShiftRotation[];
  assignments: ShiftAssignment[];
  swapRequests: ShiftSwapRequest[];
}

export interface ShiftDayBlockInfo {
  blocked: boolean;
  reason?: 'holiday' | 'absence';
  label?: string;
  holidayName?: string;
  absence?: Absence;
  isRemote: boolean;
  remoteAbsence?: Absence;
  pendingAbsence?: Absence;
}

export interface EffectiveShiftDisplay {
  status: 'active' | 'overridden_by_absence' | 'blocked' | 'empty';
  assignment: ShiftAssignment | null;
  template: ShiftTemplate | null;
  label: string | null;
  shortCode: string | null;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number;
  netMinutes: number;
  color: string | null;
  blockInfo: ShiftDayBlockInfo;
}

export interface ShiftDayTemplateCount {
  templateId: string; // template.id or '__custom__'
  shortCode: string;
  name: string;
  color: string;
  isBackoffice: boolean;
  activeCount: number;
  plannedCount: number;
  overriddenCount: number;
  isWarningZero: boolean;
}

export interface ShiftDaySummary {
  date: string;
  isHoliday: boolean;
  holidayName: string | null;
  totalActive: number;
  warningZeroCount: number;
  countsByTemplate: ShiftDayTemplateCount[];
}

