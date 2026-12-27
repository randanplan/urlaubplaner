import { describe, expect, it } from 'vitest';
import {
  buildAbsenceHistory,
  diffAbsenceChanges,
  diffEmployeeChanges,
  diffSettingsChanges,
  diffTeamChanges,
  mergeAuditTimeline,
} from '../shared/history.js';
import type { Absence, AuditLogEntry, Employee, Team, TeamSettings } from '../shared/types.js';

const admin: Employee = {
  id: 'emp-admin',
  name: 'Thomas Weber',
  email: 'admin@example.de',
  role: 'admin',
  department: 'Leitung',
  position: 'Teamleiter',
  annualAllowance: 30,
  carryoverDays: 3,
  workingDays: [1, 2, 3, 4, 5],
  color: '#2563eb',
  isActive: true,
  createdAt: '2026-01-01T08:00:00Z',
};

const employee: Employee = {
  id: 'emp-2',
  name: 'Anna Becker',
  email: 'anna@example.de',
  role: 'employee',
  department: 'Projekte',
  position: 'Projektleiterin',
  annualAllowance: 30,
  carryoverDays: 0,
  workingDays: [1, 2, 3, 4, 5],
  color: '#059669',
  isActive: true,
  createdAt: '2026-01-01T08:00:00Z',
};

const empMap = new Map<string, Employee>([
  [admin.id, admin],
  [employee.id, employee],
]);

describe('buildAbsenceHistory', () => {
  it('rekonstruiert Erstellung und Entscheidung chronologisch für Legacy-Einträge', () => {
    const base: Absence = {
      id: 'abs-1',
      employeeId: employee.id,
      type: 'vacation',
      status: 'approved',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      isHalfDay: false,
      deductedDays: 4,
      substituteEmployeeId: admin.id,
      note: 'Fronleichnam',
      adminNote: 'Geht klar',
      decidedBy: admin.id,
      decidedAt: '2026-05-02T10:00:00Z',
      createdAt: '2026-05-01T09:00:00Z',
    };

    const approvedEvents = buildAbsenceHistory(base, empMap);
    expect(approvedEvents).toHaveLength(2);
    expect(approvedEvents[0].action).toBe('created');
    expect(approvedEvents[0].actorName).toBe('Anna Becker');
    expect(approvedEvents[1].action).toBe('approved');
    expect(approvedEvents[1].actorName).toBe('Thomas Weber');
    expect(approvedEvents[1].note).toBe('Geht klar');

    const pendingEvents = buildAbsenceHistory({ ...base, status: 'pending', decidedBy: null, decidedAt: null }, empMap);
    expect(pendingEvents).toHaveLength(1);
    expect(pendingEvents[0].action).toBe('created');

    const rejectedEvents = buildAbsenceHistory({ ...base, status: 'rejected' }, empMap);
    expect(rejectedEvents[1].action).toBe('rejected');

    const cancelledEvents = buildAbsenceHistory({ ...base, status: 'cancelled', decidedBy: employee.id }, empMap);
    expect(cancelledEvents[1].action).toBe('cancelled');
    expect(cancelledEvents[1].actorName).toBe('Anna Becker');
  });
});

describe('diffEmployeeChanges & diffSettingsChanges', () => {
  it('erstellt lesbare Vorher-Nachher-Änderungen für Mitarbeiter inkl. Team-Wechsel', () => {
    const teamMap = new Map<string, string>([
      ['team-default', 'Team Rheinland-Pfalz'],
      ['team-betrieb', 'Betrieb & Service'],
    ]);
    const beforeEmp: Employee = { ...employee, teamId: 'team-default' };
    const updated: Employee = {
      ...employee,
      teamId: 'team-betrieb',
      role: 'admin',
      annualAllowance: 32,
      carryoverDays: 2.5,
      workingDays: [1, 2, 3, 4],
    };

    const diffs = diffEmployeeChanges(beforeEmp, updated, teamMap);
    expect(diffs).toContain('Rolle: Mitarbeiter → Admin');
    expect(diffs).toContain('Team: Team Rheinland-Pfalz → Betrieb & Service');
    expect(diffs).toContain('Jahresurlaub: 30 Tage → 32 Tage');
    expect(diffs).toContain('Resturlaub: 0 Tage → 2,5 Tage');
    expect(diffs).toContain('Arbeitstage: Mo, Di, Mi, Do, Fr → Mo, Di, Mi, Do');
  });

  it('erstellt lesbare Vorher-Nachher-Änderungen für Teams', () => {
    const beforeTeam: Team = {
      id: 'team-1',
      name: 'Betrieb',
      description: 'Technik',
      color: '#059669',
      minPresentEmployees: 2,
      createdAt: '2026-01-01T00:00:00Z',
    };
    const afterTeam: Team = {
      ...beforeTeam,
      name: 'Betrieb & Service',
      description: 'Technik und Außendienst',
      minPresentEmployees: 3,
      color: '#2563eb',
    };

    const diffs = diffTeamChanges(beforeTeam, afterTeam);
    expect(diffs).toContain('Name: Betrieb → Betrieb & Service');
    expect(diffs).toContain('Beschreibung: Technik → Technik und Außendienst');
    expect(diffs).toContain('Mindestbesetzung: 2 → 3 Personen');
    expect(diffs).toContain('Farbe: #059669 → #2563eb');
  });

  it('erstellt lesbare Vorher-Nachher-Änderungen für Team-Einstellungen', () => {
    const before: TeamSettings = {
      id: 'default',
      teamName: 'Team RLP',
      defaultState: 'DE-RP',
      minPresentEmployees: 3,
      halfDayChristmasEve: true,
      halfDayNewYearsEve: true,
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const after: TeamSettings = {
      ...before,
      defaultState: 'DE-BW',
      minPresentEmployees: 4,
      halfDayChristmasEve: false,
    };

    const diffs = diffSettingsChanges(before, after);
    expect(diffs).toContain('Bundesland: Rheinland-Pfalz (DE-RP) → Baden-Württemberg (DE-BW)');
    expect(diffs).toContain('Mindestbesetzung: 3 → 4 Personen');
    expect(diffs).toContain('Heiligabend (24.12.): ½ Tag → Ganzer Tag');
  });

  it('erstellt lesbare Vorher-Nachher-Änderungen für Abwesenheiten inkl. Status-Rücksetzung', () => {
    const before: Absence = {
      id: 'abs-edit',
      employeeId: employee.id,
      type: 'vacation',
      status: 'approved',
      startDate: '2026-07-06',
      endDate: '2026-07-10',
      isHalfDay: false,
      deductedDays: 5,
      substituteEmployeeId: null,
      note: 'Alt',
      adminNote: null,
      decidedBy: admin.id,
      decidedAt: '2026-06-10T10:00:00Z',
      createdAt: '2026-06-01T08:00:00Z',
    };
    const after: Absence = {
      ...before,
      type: 'flextime',
      startDate: '2026-07-08',
      endDate: '2026-07-08',
      isHalfDay: true,
      deductedDays: 0,
      substituteEmployeeId: admin.id,
      note: 'Neu',
      status: 'pending',
      decidedBy: null,
      decidedAt: null,
    };

    const diffs = diffAbsenceChanges(before, after, empMap);
    expect(diffs).toContain('Art: Erholungsurlaub → Gleitzeit / Überstundenabbau');
    expect(diffs).toContain('Zeitraum: 06.07.2026 – 10.07.2026 → 08.07.2026 (½ Tag)');
    expect(diffs).toContain('Urlaubsabzug: 5 Tage → 0 Tage');
    expect(diffs).toContain('Vertretung: Keine → Thomas Weber');
    expect(diffs).toContain('Notiz: Alt → Neu');
    expect(diffs).toContain('Status: Genehmigt → Ausstehend (erneute Freigabe erforderlich)');
  });
});

describe('mergeAuditTimeline', () => {
  it('dedupliziert explizite Audit-Logs gegen abgeleitete Abwesenheits-Events und sortiert neueste zuerst', () => {
    const absence: Absence = {
      id: 'abs-99',
      employeeId: employee.id,
      type: 'vacation',
      status: 'approved',
      startDate: '2026-07-06',
      endDate: '2026-07-10',
      isHalfDay: false,
      deductedDays: 5,
      substituteEmployeeId: null,
      note: null,
      adminNote: null,
      decidedBy: admin.id,
      decidedAt: '2026-06-10T12:00:00Z',
      createdAt: '2026-06-01T09:00:00Z',
    };

    const explicitLogs: AuditLogEntry[] = [
      {
        id: 'log-1',
        category: 'absence',
        action: 'absence_approved',
        timestamp: '2026-06-10T12:00:00Z',
        actorId: admin.id,
        actorName: admin.name,
        targetEmployeeId: employee.id,
        targetEmployeeName: employee.name,
        absenceId: 'abs-99',
        summary: 'Explizite Freigabe',
        details: ['Zeitraum: 06.07.2026 – 10.07.2026'],
      },
      {
        id: 'log-2',
        category: 'settings',
        action: 'settings_updated',
        timestamp: '2026-06-15T15:00:00Z',
        actorId: admin.id,
        actorName: admin.name,
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: 'Einstellungen geändert',
        details: ['Mindestbesetzung: 2 → 3 Personen'],
      },
    ];

    const merged = mergeAuditTimeline([absence], explicitLogs, [admin, employee]);
    // 1x settings_updated + 1x absence_approved (dedupliziert) + 1x absence_created (abgeleitet)
    expect(merged).toHaveLength(3);
    expect(merged.map((m) => m.action)).toEqual([
      'settings_updated',
      'absence_approved',
      'absence_created',
    ]);
    expect(merged[1].summary).toBe('Explizite Freigabe');
  });
});
