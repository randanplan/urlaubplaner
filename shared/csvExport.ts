import { calculateAbsenceDays, calculateVacationBalance } from './holidays.js';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type AbsenceStatus,
  type Employee,
  type IsoWeekday,
  type Team,
  type TeamSettings,
} from './types.js';

const WEEKDAY_SHORT: Record<IsoWeekday, string> = {
  1: 'Mo',
  2: 'Di',
  3: 'Mi',
  4: 'Do',
  5: 'Fr',
  6: 'Sa',
  7: 'So',
};

const STATUS_LABELS_DE: Record<AbsenceStatus, string> = {
  pending: 'Ausstehend',
  approved: 'Genehmigt',
  rejected: 'Abgelehnt',
  cancelled: 'Storniert',
};

function formatDateDeCsv(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function formatNumberDeCsv(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
}

function formatWorkingDaysCsv(days: IsoWeekday[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  return sorted.map((d) => WEEKDAY_SHORT[d]).join(', ');
}

/**
 * Escapes a CSV cell for German Excel (semicolon separator) and neutralizes
 * spreadsheet formula injection (=, +, -, @ at start of free text).
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);
  if (typeof raw === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[;"\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsvDocument(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(';'),
    ...rows.map((row) => row.map(escapeCsvCell).join(';')),
  ];
  // UTF-8 BOM ensures Microsoft Excel on Windows/macOS opens German umlauts cleanly
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * Counts working days for a specific absence type within a given year (approved only).
 */
function countApprovedTypeDaysInYear(
  emp: Employee,
  absences: Absence[],
  year: number,
  type: Absence['type'],
  settings: TeamSettings,
): number {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  let total = 0;

  for (const abs of absences) {
    if (abs.employeeId !== emp.id || abs.status !== 'approved' || abs.type !== type) {
      continue;
    }
    if (abs.endDate < yearStart || abs.startDate > yearEnd) continue;
    const clampedStart = abs.startDate < yearStart ? yearStart : abs.startDate;
    const clampedEnd = abs.endDate > yearEnd ? yearEnd : abs.endDate;
    const calc = calculateAbsenceDays({
      startDate: clampedStart,
      endDate: clampedEnd,
      type: abs.type,
      workingDays: emp.workingDays,
      state: settings.defaultState,
      isHalfDay: abs.isHalfDay && abs.startDate === abs.endDate,
      halfDayChristmasEve: settings.halfDayChristmasEve,
      halfDayNewYearsEve: settings.halfDayNewYearsEve,
    });
    total += calc.workingDays;
  }

  return Math.round(total * 10) / 10;
}

/**
 * Builds the annual HR / payroll summary CSV (one row per employee).
 */
export function buildAnnualSummaryCsv(
  employees: Employee[],
  absences: Absence[],
  teams: Team[],
  year: number,
  settings: TeamSettings,
): string {
  const teamMap = new Map(teams.map((t) => [t.id, t.name]));
  const headers = [
    'Jahr',
    'Mitarbeiter',
    'E-Mail',
    'Team',
    'Position',
    'Arbeitszeitmodell',
    'Jahresurlaub',
    'Resturlaub Vorjahr',
    'Gesamtanspruch',
    'Urlaub genommen',
    'Urlaub beantragt',
    'Urlaub verbleibend',
    'Krankheit (Tage)',
    'Sonderurlaub (Tage)',
    'Gleitzeit (Tage)',
    'Homeoffice (Tage)',
  ];

  const sortedEmployees = [...employees].sort((a, b) => a.name.localeCompare(b.name, 'de'));

  const rows = sortedEmployees.map((emp) => {
    const bal = calculateVacationBalance(emp, absences, year, settings);
    const sickDays = countApprovedTypeDaysInYear(emp, absences, year, 'sick', settings);
    const specialDays = countApprovedTypeDaysInYear(emp, absences, year, 'special', settings);
    const flexDays = countApprovedTypeDaysInYear(emp, absences, year, 'flextime', settings);
    const remoteDays = countApprovedTypeDaysInYear(emp, absences, year, 'remote', settings);

    return [
      year,
      emp.name,
      emp.email,
      emp.teamId ? (teamMap.get(emp.teamId) ?? '') : '',
      emp.position,
      formatWorkingDaysCsv(emp.workingDays),
      formatNumberDeCsv(bal.annualAllowance),
      formatNumberDeCsv(bal.carryoverDays),
      formatNumberDeCsv(bal.totalAllowance),
      formatNumberDeCsv(bal.usedDays),
      formatNumberDeCsv(bal.pendingDays),
      formatNumberDeCsv(bal.remainingDays),
      formatNumberDeCsv(sickDays),
      formatNumberDeCsv(specialDays),
      formatNumberDeCsv(flexDays),
      formatNumberDeCsv(remoteDays),
    ];
  });

  return toCsvDocument(headers, rows);
}

/**
 * Builds a detailed CSV of all individual absence entries overlapping the given year.
 */
export function buildAbsencesCsv(
  employees: Employee[],
  absences: Absence[],
  teams: Team[],
  year: number,
): string {
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const teamMap = new Map(teams.map((t) => [t.id, t.name]));
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  const headers = [
    'Mitarbeiter',
    'E-Mail',
    'Team',
    'Abwesenheitsart',
    'Status',
    'Von',
    'Bis',
    'Halbtag',
    'Urlaubsabzug (Tage)',
    'Vertretung',
    'Notiz',
    'Admin-Notiz',
  ];

  const visible = absences
    .filter(
      (a) =>
        empMap.has(a.employeeId) &&
        a.endDate >= yearStart &&
        a.startDate <= yearEnd,
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));

  const rows = visible.map((abs) => {
    const emp = empMap.get(abs.employeeId)!;
    const sub = abs.substituteEmployeeId ? empMap.get(abs.substituteEmployeeId) : undefined;
    return [
      emp.name,
      emp.email,
      emp.teamId ? (teamMap.get(emp.teamId) ?? '') : '',
      ABSENCE_TYPE_META[abs.type].label,
      STATUS_LABELS_DE[abs.status],
      formatDateDeCsv(abs.startDate),
      formatDateDeCsv(abs.endDate),
      abs.isHalfDay ? 'Ja' : 'Nein',
      formatNumberDeCsv(abs.deductedDays),
      sub?.name ?? '',
      abs.note ?? '',
      abs.adminNote ?? '',
    ];
  });

  return toCsvDocument(headers, rows);
}
