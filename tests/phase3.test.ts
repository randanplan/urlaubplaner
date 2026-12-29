import { describe, expect, it } from 'vitest';
import { buildAbsencesCsv, buildAnnualSummaryCsv, escapeCsvCell } from '../shared/csvExport';
import { addOneDayIso, buildIcsCalendar } from '../shared/ics';
import { getSchoolHolidayMap, getSchoolHolidayPeriods } from '../shared/schoolHolidays';
import type { Absence, Employee, Team, TeamSettings } from '../shared/types';

const TEAMS: Team[] = [
  {
    id: 'team-1',
    name: 'Service Ausgang',
    description: 'Koblenz',
    color: '#004B9B',
    minPresentEmployees: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const EMPLOYEES: Employee[] = [
  {
    id: 'emp-1',
    name: 'Max Mustermann',
    email: 'max@dachser-koblenz.de',
    role: 'employee',
    teamId: 'team-1',
    department: 'Service Ausgang',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 2.5,
    workingDays: [1, 2, 3, 4, 5],
    color: '#004B9B',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const SETTINGS: TeamSettings = {
  id: 'default',
  teamName: 'DACHSER Koblenz',
  defaultState: 'DE-RP',
  minPresentEmployees: 2,
  halfDayChristmasEve: true,
  halfDayNewYearsEve: true,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const ABSENCES: Absence[] = [
  {
    id: 'abs-1',
    employeeId: 'emp-1',
    type: 'vacation',
    status: 'approved',
    startDate: '2026-07-06',
    endDate: '2026-07-10',
    isHalfDay: false,
    deductedDays: 5,
    substituteEmployeeId: null,
    note: 'Sommerurlaub; Familie',
    adminNote: null,
    decidedBy: 'admin-1',
    decidedAt: '2026-06-01T10:00:00.000Z',
    createdAt: '2026-05-20T10:00:00.000Z',
  },
  {
    id: 'abs-2',
    employeeId: 'emp-1',
    type: 'remote',
    status: 'approved',
    startDate: '2026-07-15',
    endDate: '2026-07-15',
    isHalfDay: false,
    deductedDays: 0,
    substituteEmployeeId: null,
    note: '=SUM(A1:A2)',
    adminNote: null,
    decidedBy: 'admin-1',
    decidedAt: '2026-06-02T10:00:00.000Z',
    createdAt: '2026-06-01T10:00:00.000Z',
  },
  {
    id: 'abs-3',
    employeeId: 'emp-1',
    type: 'vacation',
    status: 'pending',
    startDate: '2026-08-03',
    endDate: '2026-08-04',
    isHalfDay: false,
    deductedDays: 2,
    substituteEmployeeId: null,
    note: null,
    adminNote: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: '2026-06-10T10:00:00.000Z',
  },
];

describe('ICS calendar generator (shared/ics.ts)', () => {
  it('computes exclusive DTEND date across month boundaries', () => {
    expect(addOneDayIso('2026-07-31')).toBe('2026-08-01');
    expect(addOneDayIso('2026-12-31')).toBe('2027-01-01');
  });

  it('generates RFC 5545 VCALENDAR with approved absences only by default', () => {
    const ics = buildIcsCalendar({
      calendarName: 'DACHSER Koblenz · Service Ausgang',
      absences: ABSENCES,
      employees: EMPLOYEES,
      teams: TEAMS,
      generatedAt: new Date(Date.UTC(2026, 5, 15, 8, 30, 0)),
    });

    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('END:VCALENDAR\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260706');
    expect(ics).toContain('DTEND;VALUE=DATE:20260711');
    expect(ics).toContain('SUMMARY:Urlaub: Max Mustermann');
    expect(ics).toContain('X-MICROSOFT-CDO-BUSYSTATUS:OOF');
    expect(ics).toContain('X-MICROSOFT-CDO-BUSYSTATUS:FREE');
    expect(ics).not.toContain('20260803'); // pending excluded by default
  });

  it('includes pending absences when includePending is enabled', () => {
    const ics = buildIcsCalendar({
      calendarName: 'Test',
      absences: ABSENCES,
      employees: EMPLOYEES,
      includePending: true,
    });
    expect(ics).toContain('[Ausstehend] Urlaub: Max Mustermann');
    expect(ics).toContain('STATUS:TENTATIVE');
  });
});

describe('German Excel CSV exporter (shared/csvExport.ts)', () => {
  it('neutralizes formula injection and escapes semicolons', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('A; B')).toBe('"A; B"');
  });

  it('builds annual HR summary CSV with UTF-8 BOM and German decimals', () => {
    const csv = buildAnnualSummaryCsv(EMPLOYEES, ABSENCES, TEAMS, 2026, SETTINGS);
    expect(csv.startsWith('\uFEFFJahr;Mitarbeiter;')).toBe(true);
    expect(csv).toContain('2026;Max Mustermann;max@dachser-koblenz.de;Service Ausgang;');
    expect(csv).toContain(';30;2,5;32,5;5;2;25,5;0;0;0;1');
  });

  it('builds individual absences CSV with German dates and sanitized notes', () => {
    const csv = buildAbsencesCsv(EMPLOYEES, ABSENCES, TEAMS, 2026);
    expect(csv).toContain('06.07.2026;10.07.2026;Nein;5;;"Sommerurlaub; Familie";');
    expect(csv).toContain("15.07.2026;15.07.2026;Nein;0;;'=SUM(A1:A2);");
  });
});

describe('RLP school holidays (shared/schoolHolidays.ts)', () => {
  it('returns official 2026 RLP school holiday periods and lookup map', () => {
    const periods = getSchoolHolidayPeriods(2026, 'DE-RP');
    expect(periods.length).toBeGreaterThanOrEqual(5);

    const map = getSchoolHolidayMap(2026, 'DE-RP');
    expect(map.get('2026-07-06')).toBe('Sommerferien');
    expect(map.get('2026-04-02')).toBe('Osterferien');
    expect(map.get('2026-05-15')).toBeUndefined();
  });
});
