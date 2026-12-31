import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHIFT_TEMPLATES,
  DEFAULT_STANDARD_ROTATION_IDS,
  aggregateShiftCountsByDay,
  calculateNetShiftMinutes,
  generateRotationAssignments,
  getIsoWeekMonday,
  getIsoWeekNumber,
  partitionEmployeesForShiftPlan,
  resolveEffectiveShift,
  resolveRotationTemplateForWeek,
  sortShiftTemplatesForMatrix,
} from '../shared/shifts.js';
import type { Absence, Employee, ShiftAssignment, ShiftGroup, ShiftRotation } from '../shared/types.js';

const settings = { defaultState: 'DE-RP' as const };

const employees: Employee[] = [
  {
    id: 'emp-bo-1',
    name: 'Anna Weber',
    email: 'anna@example.de',
    role: 'employee',
    teamId: 'team-1',
    department: 'Backoffice',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#0D9488',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-bo-2',
    name: 'Sarah Müller',
    email: 'sarah@example.de',
    role: 'employee',
    teamId: 'team-1',
    department: 'Backoffice',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#4F46E5',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-std-1',
    name: 'Markus Klein',
    email: 'markus@example.de',
    role: 'employee',
    teamId: 'team-1',
    department: 'Service',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#2563EB',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-std-2',
    name: 'Lisa Hoffmann',
    email: 'lisa@example.de',
    role: 'employee',
    teamId: 'team-1',
    department: 'Service',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#EA580C',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const templates = [...DEFAULT_SHIFT_TEMPLATES];

describe('shared/shifts.ts – Standardschichten, Rotation, Sperren & Fußzeile', () => {
  it('defines all 6 standard shifts with 30 min break (8.0h net) in strict matrix order', () => {
    const ordered = sortShiftTemplatesForMatrix(templates);
    expect(ordered.map((t) => t.shortCode)).toEqual(['BO1', 'BO2', 'F', 'FF', 'S', 'M']);
    for (const t of ordered) {
      expect(t.breakMinutes).toBe(30);
      expect(calculateNetShiftMinutes(t.startTime, t.endTime, t.breakMinutes)).toBe(480);
    }
  });

  it('pins Backoffice employees above standard employees', () => {
    const groups: ShiftGroup[] = [
      {
        id: 'grp-bo1',
        name: 'Backoffice 1',
        mode: 'rotating',
        primaryTemplateId: 'shift-bo1',
        secondaryTemplateId: 'shift-bo2',
        anchorWeekStart: '2027-01-04',
        memberEmployeeIds: ['emp-bo-1'],
      },
      {
        id: 'grp-bo2',
        name: 'Backoffice 2',
        mode: 'fixed',
        primaryTemplateId: 'shift-bo2',
        secondaryTemplateId: null,
        anchorWeekStart: '2027-01-04',
        memberEmployeeIds: ['emp-bo-2'],
      },
    ];
    // Shuffle input order to verify Backoffice is always partitioned to top
    const shuffled = [employees[2], employees[0], employees[3], employees[1]];
    const { backofficeEmployees, standardEmployees } = partitionEmployeesForShiftPlan(shuffled, groups);
    expect(backofficeEmployees.map((e) => e.id)).toEqual(['emp-bo-1', 'emp-bo-2']);
    expect(standardEmployees.map((e) => e.id)).toEqual(['emp-std-1', 'emp-std-2']);
  });

  it('rotates standard shifts strictly along F -> FF -> S -> M across ISO weeks', () => {
    const rotations: ShiftRotation[] = [
      {
        employeeId: 'emp-std-1',
        templateIds: [...DEFAULT_STANDARD_ROTATION_IDS],
        anchorWeekStart: '2027-01-04', // KW 1
      },
    ];
    expect(getIsoWeekNumber('2027-01-04')).toBe(1);
    expect(getIsoWeekMonday('2027-01-07')).toBe('2027-01-04');

    const kw1 = resolveRotationTemplateForWeek('emp-std-1', '2027-01-04', [], rotations, templates);
    const kw2 = resolveRotationTemplateForWeek('emp-std-1', '2027-01-11', [], rotations, templates);
    const kw3 = resolveRotationTemplateForWeek('emp-std-1', '2027-01-18', [], rotations, templates);
    const kw4 = resolveRotationTemplateForWeek('emp-std-1', '2027-01-25', [], rotations, templates);
    const kw5 = resolveRotationTemplateForWeek('emp-std-1', '2027-02-01', [], rotations, templates);

    expect([kw1?.shortCode, kw2?.shortCode, kw3?.shortCode, kw4?.shortCode, kw5?.shortCode]).toEqual([
      'F',
      'FF',
      'S',
      'M',
      'F',
    ]);
  });

  it('handles Backoffice groups in fixed and alternating BO1 <-> BO2 modes independently of standard rotation', () => {
    const groups: ShiftGroup[] = [
      {
        id: 'grp-rot',
        name: 'Backoffice Wechsel',
        mode: 'rotating',
        primaryTemplateId: 'shift-bo1',
        secondaryTemplateId: 'shift-bo2',
        anchorWeekStart: '2027-01-04',
        memberEmployeeIds: ['emp-bo-1'],
      },
      {
        id: 'grp-fix',
        name: 'Backoffice Fix BO2',
        mode: 'fixed',
        primaryTemplateId: 'shift-bo2',
        secondaryTemplateId: 'shift-bo1',
        anchorWeekStart: '2027-01-04',
        memberEmployeeIds: ['emp-bo-2'],
      },
    ];

    expect(resolveRotationTemplateForWeek('emp-bo-1', '2027-01-04', groups, [], templates)?.shortCode).toBe('BO1');
    expect(resolveRotationTemplateForWeek('emp-bo-1', '2027-01-11', groups, [], templates)?.shortCode).toBe('BO2');
    expect(resolveRotationTemplateForWeek('emp-bo-1', '2027-01-18', groups, [], templates)?.shortCode).toBe('BO1');

    expect(resolveRotationTemplateForWeek('emp-bo-2', '2027-01-04', groups, [], templates)?.shortCode).toBe('BO2');
    expect(resolveRotationTemplateForWeek('emp-bo-2', '2027-01-11', groups, [], templates)?.shortCode).toBe('BO2');
  });

  it('hard-blocks statutory RLP holidays & approved absences, allows Homeoffice (remote), and preserves manual overrides on rotation rollout', () => {
    const absences: Absence[] = [
      {
        id: 'abs-vac',
        employeeId: 'emp-std-1',
        type: 'vacation',
        status: 'approved',
        startDate: '2027-05-26',
        endDate: '2027-05-26',
        isHalfDay: false,
        deductedDays: 1,
        substituteEmployeeId: null,
        note: null,
        adminNote: null,
        decidedBy: 'admin',
        decidedAt: '2027-01-01T00:00:00Z',
        createdAt: '2027-01-01T00:00:00Z',
      },
      {
        id: 'abs-ho',
        employeeId: 'emp-std-1',
        type: 'remote',
        status: 'approved',
        startDate: '2027-05-25',
        endDate: '2027-05-25',
        isHalfDay: false,
        deductedDays: 0,
        substituteEmployeeId: null,
        note: null,
        adminNote: null,
        decidedBy: 'admin',
        decidedAt: '2027-01-01T00:00:00Z',
        createdAt: '2027-01-01T00:00:00Z',
      },
    ];

    const rotations: ShiftRotation[] = [
      {
        employeeId: 'emp-std-1',
        templateIds: [...DEFAULT_STANDARD_ROTATION_IDS],
        anchorWeekStart: '2027-05-24',
      },
    ];

    const existingAssignments: ShiftAssignment[] = [
      {
        id: 'a-manual',
        employeeId: 'emp-std-1',
        date: '2027-05-28',
        templateId: null,
        customLabel: 'Teilzeit',
        customStartTime: '08:00',
        customEndTime: '12:30',
        customBreakMinutes: 0,
        note: null,
        source: 'manual',
        updatedBy: 'admin',
        updatedAt: '2027-01-01T00:00:00Z',
      },
    ];

    // 2027-05-24 (Mo), 2027-05-25 (Di, Homeoffice -> allowed), 2027-05-26 (Mi, Urlaub -> blocked),
    // 2027-05-27 (Do, Fronleichnam DE-RP -> blocked!), 2027-05-28 (Fr, manual -> preserved)
    const result = generateRotationAssignments({
      startDate: '2027-05-24',
      endDate: '2027-05-28',
      employees: [employees[2]],
      groups: [],
      rotations,
      templates,
      existingAssignments,
      absences,
      settings,
      preserveManual: true,
    });

    expect(result.assignmentsToUpsert.map((a) => a.date)).toEqual(['2027-05-24', '2027-05-25']);
    expect(result.skippedBlocked).toBe(2); // Urlaub + Fronleichnam
    expect(result.skippedManual).toBe(1);
  });

  it('overlays shift on subsequent sick/vacation absence and flags warningZero=true in footer matrix', () => {
    const assignments: ShiftAssignment[] = [
      {
        id: 'a-1',
        employeeId: 'emp-std-1',
        date: '2027-01-11',
        templateId: 'shift-s',
        customLabel: null,
        customStartTime: null,
        customEndTime: null,
        customBreakMinutes: null,
        note: null,
        source: 'rotation',
        updatedBy: 'admin',
        updatedAt: '2027-01-01T00:00:00Z',
      },
      {
        id: 'a-2',
        employeeId: 'emp-std-2',
        date: '2027-01-11',
        templateId: 'shift-f',
        customLabel: null,
        customStartTime: null,
        customEndTime: null,
        customBreakMinutes: null,
        note: null,
        source: 'rotation',
        updatedBy: 'admin',
        updatedAt: '2027-01-01T00:00:00Z',
      },
    ];

    const absences: Absence[] = [
      {
        id: 'abs-sick',
        employeeId: 'emp-std-1',
        type: 'sick',
        status: 'approved',
        startDate: '2027-01-11',
        endDate: '2027-01-11',
        isHalfDay: false,
        deductedDays: 0,
        substituteEmployeeId: null,
        note: null,
        adminNote: null,
        decidedBy: 'admin',
        decidedAt: '2027-01-11T07:00:00Z',
        createdAt: '2027-01-11T07:00:00Z',
      },
    ];

    const templateMap = new Map(templates.map((t) => [t.id, t]));
    const eff = resolveEffectiveShift(
      '2027-01-11',
      'emp-std-1',
      assignments[0],
      templateMap,
      absences,
      settings,
    );
    expect(eff.status).toBe('overridden_by_absence');
    expect(eff.assignment?.id).toBe('a-1');

    const { summariesByDate } = aggregateShiftCountsByDay(
      ['2027-01-11'],
      [employees[2], employees[3]],
      assignments,
      templates,
      absences,
      settings,
    );

    const daySummary = summariesByDate.get('2027-01-11')!;
    expect(daySummary.totalActive).toBe(1);
    expect(daySummary.warningZeroCount).toBe(1);

    const sCount = daySummary.countsByTemplate.find((c) => c.shortCode === 'S')!;
    expect(sCount.activeCount).toBe(0);
    expect(sCount.plannedCount).toBe(1);
    expect(sCount.isWarningZero).toBe(true);

    const fCount = daySummary.countsByTemplate.find((c) => c.shortCode === 'F')!;
    expect(fCount.activeCount).toBe(1);
    expect(fCount.isWarningZero).toBe(false);

    // If absence is later cancelled, the underlying shift becomes active again automatically
    const cancelledAbsences: Absence[] = [{ ...absences[0], status: 'cancelled' }];
    const restored = resolveEffectiveShift(
      '2027-01-11',
      'emp-std-1',
      assignments[0],
      templateMap,
      cancelledAbsences,
      settings,
    );
    expect(restored.status).toBe('active');
  });
});
