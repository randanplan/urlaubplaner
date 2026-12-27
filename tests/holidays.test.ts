import { describe, expect, it } from 'vitest';
import {
  calculateAbsenceDays,
  calculateVacationBalance,
  evaluateConflicts,
  getEasterSunday,
  getGermanHolidays,
} from '../shared/holidays.js';
import type { Absence, Employee, TeamSettings } from '../shared/types.js';

const baseEmployees: Employee[] = [
  {
    id: 'emp-1',
    name: 'Thomas Weber',
    email: 'thomas@example.de',
    role: 'admin',
    department: 'Leitung',
    position: 'Teamleiter',
    annualAllowance: 30,
    carryoverDays: 3,
    workingDays: [1, 2, 3, 4, 5],
    color: '#2563eb',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-2',
    name: 'Anna Becker',
    email: 'anna@example.de',
    role: 'employee',
    department: 'Projektmanagement',
    position: 'Projektleiterin',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#059669',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-3',
    name: 'Markus Klein',
    email: 'markus@example.de',
    role: 'employee',
    department: 'Betrieb',
    position: 'Techniker',
    annualAllowance: 24,
    carryoverDays: 2,
    workingDays: [1, 2, 3, 4],
    color: '#d97706',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-4',
    name: 'Sarah Hoffmann',
    email: 'sarah@example.de',
    role: 'employee',
    department: 'Verwaltung',
    position: 'Sachbearbeiterin',
    annualAllowance: 18,
    carryoverDays: 0,
    workingDays: [1, 2, 3],
    color: '#7c3aed',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const defaultSettings: TeamSettings = {
  id: 'default',
  teamName: 'Team RLP',
  defaultState: 'DE-RP',
  minPresentEmployees: 3,
  halfDayChristmasEve: true,
  halfDayNewYearsEve: true,
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('Ostern & gesetzliche Feiertage Rheinland-Pfalz (DE-RP)', () => {
  it('berechnet Ostersonntag korrekt für 2026 und 2027', () => {
    expect(getEasterSunday(2026)).toBe('2026-04-05');
    expect(getEasterSunday(2027)).toBe('2027-03-28');
  });

  it('enthält exakt die 11 gesetzlichen Feiertage für RLP 2026 (inkl. Fronleichnam & Allerheiligen)', () => {
    const holidays = getGermanHolidays(2026, 'DE-RP');
    expect(holidays).toHaveLength(11);
    expect(holidays.map((h) => h.date)).toEqual([
      '2026-01-01', // Neujahr
      '2026-04-03', // Karfreitag
      '2026-04-06', // Ostermontag
      '2026-05-01', // Tag der Arbeit
      '2026-05-14', // Christi Himmelfahrt
      '2026-05-25', // Pfingstmontag
      '2026-06-04', // Fronleichnam
      '2026-10-03', // Tag der Deutschen Einheit
      '2026-11-01', // Allerheiligen
      '2026-12-25', // 1. Weihnachtsfeiertag
      '2026-12-26', // 2. Weihnachtsfeiertag
    ]);
  });

  it('enthält exakt die 11 gesetzlichen Feiertage für RLP 2027', () => {
    const holidays = getGermanHolidays(2027, 'DE-RP');
    expect(holidays).toHaveLength(11);
    expect(holidays.find((h) => h.name === 'Fronleichnam')?.date).toBe('2027-05-27');
    expect(holidays.find((h) => h.name === 'Allerheiligen')?.date).toBe('2027-11-01');
  });
});

describe('Urlaubstage-Berechnung (Feiertage, Teilzeit, 0,5-Tage, 24.12./31.12.)', () => {
  it('zieht in der Fronleichnam-Woche in RLP nur 4 statt 5 Urlaubstage ab', () => {
    const result = calculateAbsenceDays({
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      type: 'vacation',
      state: 'DE-RP',
    });
    expect(result.workingDays).toBe(4);
    expect(result.deductedVacationDays).toBe(4);
    expect(result.holidayDates).toEqual(['2026-06-04']);
  });

  it('zieht in einem Bundesland ohne Fronleichnam (z. B. Berlin) 5 Urlaubstage ab', () => {
    const result = calculateAbsenceDays({
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      type: 'vacation',
      state: 'DE-BE',
    });
    expect(result.deductedVacationDays).toBe(5);
    expect(result.holidayDates).toEqual([]);
  });

  it('berücksichtigt Teilzeit-Arbeitstage korrekt (Mo–Mi => Do/Fr kosten 0 Tage)', () => {
    const result = calculateAbsenceDays({
      startDate: '2026-07-06', // Mo
      endDate: '2026-07-12', // So
      type: 'vacation',
      workingDays: [1, 2, 3],
      state: 'DE-RP',
    });
    expect(result.workingDays).toBe(3);
    expect(result.deductedVacationDays).toBe(3);
  });

  it('berechnet 24.12. und 31.12. als je 0,5 Tage, wenn sie auf Arbeitstage fallen', () => {
    // 2026-12-24 ist Donnerstag, 2026-12-31 ist Donnerstag
    const result = calculateAbsenceDays({
      startDate: '2026-12-24',
      endDate: '2026-12-31',
      type: 'vacation',
      workingDays: [1, 2, 3, 4, 5],
      state: 'DE-RP',
      halfDayChristmasEve: true,
      halfDayNewYearsEve: true,
    });
    // Do 24.12 (0.5) + Fr 25.12 (Feiertag 0) + Sa/So (0) + Mo 28 (1) + Di 29 (1) + Mi 30 (1) + Do 31.12 (0.5) = 4
    expect(result.deductedVacationDays).toBe(4);
  });

  it('berechnet 0 Tage am 24.12., wenn er auf das Wochenende fällt (2028-12-24 ist Sonntag)', () => {
    const result = calculateAbsenceDays({
      startDate: '2028-12-24',
      endDate: '2028-12-24',
      type: 'vacation',
      workingDays: [1, 2, 3, 4, 5],
      state: 'DE-RP',
      halfDayChristmasEve: true,
    });
    expect(result.deductedVacationDays).toBe(0);
  });

  it('unterstützt halbe Urlaubstage (0,5) bei Eintagesanträgen', () => {
    const result = calculateAbsenceDays({
      startDate: '2026-07-07',
      endDate: '2026-07-07',
      type: 'vacation',
      isHalfDay: true,
      state: 'DE-RP',
    });
    expect(result.deductedVacationDays).toBe(0.5);
  });

  it('zieht bei Krankheit, Sonderurlaub, Gleitzeit und Homeoffice niemals Urlaubstage ab', () => {
    for (const type of ['sick', 'special', 'flextime', 'remote'] as const) {
      const result = calculateAbsenceDays({
        startDate: '2026-07-06',
        endDate: '2026-07-10',
        type,
        state: 'DE-RP',
      });
      expect(result.workingDays).toBe(5);
      expect(result.deductedVacationDays).toBe(0);
    }
  });
});

describe('Urlaubskonto & Soft-Conflict-Prüfung', () => {
  it('berechnet Jahresanspruch, Resturlaub, genehmigt, ausstehend & verbleibend korrekt', () => {
    const absences: Absence[] = [
      {
        id: 'a-1',
        employeeId: 'emp-1',
        type: 'vacation',
        status: 'approved',
        startDate: '2026-06-01',
        endDate: '2026-06-05',
        isHalfDay: false,
        deductedDays: 4,
        substituteEmployeeId: 'emp-2',
        note: null,
        adminNote: null,
        decidedBy: 'emp-1',
        decidedAt: '2026-05-01T00:00:00Z',
        createdAt: '2026-04-20T00:00:00Z',
      },
      {
        id: 'a-2',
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
        createdAt: '2026-05-10T00:00:00Z',
      },
      {
        id: 'a-3',
        employeeId: 'emp-1',
        type: 'sick',
        status: 'approved',
        startDate: '2026-02-02',
        endDate: '2026-02-04',
        isHalfDay: false,
        deductedDays: 0,
        substituteEmployeeId: null,
        note: null,
        adminNote: null,
        decidedBy: 'emp-1',
        decidedAt: '2026-02-02T00:00:00Z',
        createdAt: '2026-02-02T00:00:00Z',
      },
      {
        id: 'a-4',
        employeeId: 'emp-1',
        type: 'vacation',
        status: 'rejected',
        startDate: '2026-09-01',
        endDate: '2026-09-02',
        isHalfDay: false,
        deductedDays: 2,
        substituteEmployeeId: null,
        note: null,
        adminNote: null,
        decidedBy: 'emp-1',
        decidedAt: '2026-05-01T00:00:00Z',
        createdAt: '2026-04-25T00:00:00Z',
      },
    ];

    const balance = calculateVacationBalance(baseEmployees[0], absences, 2026, defaultSettings);
    expect(balance.totalAllowance).toBe(33);
    expect(balance.usedDays).toBe(4);
    expect(balance.pendingDays).toBe(2);
    expect(balance.remainingDays).toBe(27);
  });

  it('erkennt Überschneidung, abwesende Vertretung und unterschrittene Mindestbesetzung als Warnung', () => {
    const existing: Absence[] = [
      {
        id: 'ex-1',
        employeeId: 'emp-2',
        type: 'vacation',
        status: 'approved',
        startDate: '2026-07-06',
        endDate: '2026-07-10',
        isHalfDay: false,
        deductedDays: 5,
        substituteEmployeeId: null,
        note: null,
        adminNote: null,
        decidedBy: 'emp-1',
        decidedAt: '2026-05-01T00:00:00Z',
        createdAt: '2026-04-10T00:00:00Z',
      },
    ];

    const result = evaluateConflicts(
      {
        employeeId: 'emp-1',
        type: 'vacation',
        startDate: '2026-07-06', // Mo (4 geplant, Anna + Thomas abwesend => 2 < 3)
        endDate: '2026-07-08',
        substituteEmployeeId: 'emp-2',
      },
      baseEmployees,
      existing,
      defaultSettings,
    );

    expect(result.overlappingAbsences).toHaveLength(1);
    expect(result.substituteConflicts).toHaveLength(1);
    expect(result.minPresentViolationDays.length).toBeGreaterThan(0);
    expect(result.warnings.map((w) => w.code)).toEqual([
      'substitute_absent',
      'overlap',
      'min_staffing',
    ]);
  });
});
