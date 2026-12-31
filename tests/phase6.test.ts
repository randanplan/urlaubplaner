import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHIFT_TEMPLATES,
  formatShiftLabelForEmail,
  validateShiftSwapBlock,
} from '../shared/shifts.js';
import type { Absence, ShiftAssignment, ShiftTemplate } from '../shared/types.js';

const settings = { defaultState: 'DE-RP' as const };
const templateMap = new Map<string, ShiftTemplate>(
  DEFAULT_SHIFT_TEMPLATES.map((t) => [t.id, t]),
);

function makeAbsence(partial: Partial<Absence> & Pick<Absence, 'employeeId' | 'type' | 'startDate' | 'endDate'>): Absence {
  return {
    id: `abs-${Math.random().toString(36).slice(2, 8)}`,
    status: 'approved',
    isHalfDay: false,
    deductedDays: 0,
    substituteEmployeeId: null,
    note: null,
    adminNote: null,
    decidedBy: 'admin-1',
    decidedAt: '2027-01-01T00:00:00Z',
    createdAt: '2027-01-01T00:00:00Z',
    ...partial,
  };
}

describe('Phase 6 – Task 1: Schichttausch-Sperrprüfung & Formatierung', () => {
  it('allows cross-date swap when requester is sick on targetDate (opposite) but free on requesterDate (own)', () => {
    const absences: Absence[] = [
      makeAbsence({
        employeeId: 'emp-a',
        type: 'sick',
        startDate: '2027-01-14',
        endDate: '2027-01-14',
      }),
    ];

    const result = validateShiftSwapBlock({
      requesterId: 'emp-a',
      requesterDate: '2027-01-11',
      targetEmployeeId: 'emp-b',
      targetDate: '2027-01-14',
      absences,
      settings,
    });

    expect(result.blocked).toBe(false);
  });

  it('blocks swap when requester has approved vacation on own requesterDate, target is sick on own targetDate, or either date is DE-RP holiday', () => {
    const vacA = makeAbsence({
      employeeId: 'emp-a',
      type: 'vacation',
      startDate: '2027-01-11',
      endDate: '2027-01-11',
    });
    expect(
      validateShiftSwapBlock({
        requesterId: 'emp-a',
        requesterDate: '2027-01-11',
        targetEmployeeId: 'emp-b',
        targetDate: '2027-01-14',
        absences: [vacA],
        settings,
      }),
    ).toMatchObject({
      blocked: true,
      blockedEmployeeId: 'emp-a',
      blockedDate: '2027-01-11',
      reasonLabel: 'Urlaub',
    });

    const sickB = makeAbsence({
      employeeId: 'emp-b',
      type: 'sick',
      startDate: '2027-01-14',
      endDate: '2027-01-14',
    });
    expect(
      validateShiftSwapBlock({
        requesterId: 'emp-a',
        requesterDate: '2027-01-11',
        targetEmployeeId: 'emp-b',
        targetDate: '2027-01-14',
        absences: [sickB],
        settings,
      }),
    ).toMatchObject({
      blocked: true,
      blockedEmployeeId: 'emp-b',
      blockedDate: '2027-01-14',
      reasonLabel: 'Krank',
    });

    // Fronleichnam DE-RP: 2027-05-27
    expect(
      validateShiftSwapBlock({
        requesterId: 'emp-a',
        requesterDate: '2027-05-27',
        targetEmployeeId: 'emp-b',
        targetDate: '2027-05-28',
        absences: [],
        settings,
      }),
    ).toMatchObject({
      blocked: true,
      blockedEmployeeId: 'emp-a',
      blockedDate: '2027-05-27',
      reasonLabel: 'Fronleichnam',
    });
  });

  it('allows swap when requester has approved Homeoffice (remote) on requesterDate', () => {
    const remoteA = makeAbsence({
      employeeId: 'emp-a',
      type: 'remote',
      startDate: '2027-01-11',
      endDate: '2027-01-11',
    });

    const result = validateShiftSwapBlock({
      requesterId: 'emp-a',
      requesterDate: '2027-01-11',
      targetEmployeeId: 'emp-b',
      targetDate: '2027-01-11',
      absences: [remoteA],
      settings,
    });

    expect(result.blocked).toBe(false);
  });

  it('formats standard template and custom shift labels for emails', () => {
    const tplAssign: Pick<ShiftAssignment, 'templateId' | 'customLabel' | 'customStartTime' | 'customEndTime'> = {
      templateId: 'shift-f',
      customLabel: null,
      customStartTime: null,
      customEndTime: null,
    };
    const customAssign: Pick<ShiftAssignment, 'templateId' | 'customLabel' | 'customStartTime' | 'customEndTime'> = {
      templateId: null,
      customLabel: 'Teilzeit',
      customStartTime: '08:00',
      customEndTime: '12:30',
    };

    expect(formatShiftLabelForEmail(tplAssign, templateMap)).toBe('Früh (F) · 07:00–15:30 Uhr');
    expect(formatShiftLabelForEmail(customAssign, templateMap)).toBe('Teilzeit (IND) · 08:00–12:30 Uhr');
  });
});
