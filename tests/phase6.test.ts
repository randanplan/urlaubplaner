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

import {
  buildShiftSwapAdminApprovalEmail,
  buildShiftSwapColleagueRequestEmail,
  buildShiftSwapDecisionEmail,
} from '../shared/mailTemplates.js';
import { resolveSwapAdminEmails } from '../api/_lib/recipients.js';

describe('Phase 6 – Task 2: Schichttausch-Mails & Admin-Empfängerlogik', () => {
  it('builds colleague request email with German dates, shift labels and HTML escaping', () => {
    const mail = buildShiftSwapColleagueRequestEmail({
      requesterName: 'Markus <script>alert(1)</script>',
      targetName: 'Lisa Hoffmann',
      requesterDate: '2027-01-11',
      targetDate: '2027-01-14',
      requesterShiftLabel: 'Früh (F) · 07:00–15:30 Uhr',
      targetShiftLabel: 'Spät (S) · 08:30–17:00 Uhr',
      note: 'Arzttermin & Rücksprache',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(mail.subject).toContain('Schichttausch-Anfrage');
    expect(mail.html).toContain('11.01.2027');
    expect(mail.html).toContain('14.01.2027');
    expect(mail.html).toContain('Früh (F) · 07:00–15:30 Uhr');
    expect(mail.html).toContain('Spät (S) · 08:30–17:00 Uhr');
    expect(mail.html).not.toContain('<script>alert(1)</script>');
    expect(mail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(mail.text).toContain('11.01.2027');
    expect(mail.text).toContain('Arzttermin & Rücksprache');
  });

  it('builds admin approval email with colleague-approved badge and escaped HTML', () => {
    const mail = buildShiftSwapAdminApprovalEmail({
      requesterName: 'Markus Klein',
      targetName: 'Lisa "L." Hoffmann',
      requesterDate: '2027-01-11',
      targetDate: '2027-01-11',
      requesterShiftLabel: 'Früh (F) · 07:00–15:30 Uhr',
      targetShiftLabel: 'Spät (S) · 08:30–17:00 Uhr',
      note: '<img src=x onerror=alert(1)>',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(mail.html).toContain('Kollege zugestimmt');
    expect(mail.html).not.toContain('<img src=x onerror=alert(1)>');
    expect(mail.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(mail.text).toContain('Kollege zugestimmt');
  });

  it('builds decision emails showing old -> new shifts on own dates and colleague rejection wording', () => {
    const approved = buildShiftSwapDecisionEmail({
      approved: true,
      decidedByName: 'Admin Chef',
      decidedByRole: 'admin',
      requesterName: 'Markus Klein',
      targetName: 'Lisa Hoffmann',
      requesterDate: '2027-01-11',
      targetDate: '2027-01-14',
      requesterOldShift: 'Früh (F) · 07:00–15:30 Uhr',
      requesterNewShift: 'Spät (S) · 08:30–17:00 Uhr',
      targetOldShift: 'Spät (S) · 08:30–17:00 Uhr',
      targetNewShift: 'Früh (F) · 07:00–15:30 Uhr',
      colleagueHadApproved: true,
      adminNote: 'Passt <gut>',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(approved.html).toContain('11.01.2027');
    expect(approved.html).toContain('14.01.2027');
    expect(approved.html).toContain('Früh (F) · 07:00–15:30 Uhr → Spät (S) · 08:30–17:00 Uhr');
    expect(approved.html).toContain('Spät (S) · 08:30–17:00 Uhr → Früh (F) · 07:00–15:30 Uhr');
    expect(approved.html).not.toContain('Passt <gut>');
    expect(approved.html).toContain('Passt &lt;gut&gt;');
    expect(approved.text).toContain('11.01.2027: Früh (F) · 07:00–15:30 Uhr → Spät (S) · 08:30–17:00 Uhr');
    expect(approved.text).toContain('14.01.2027: Spät (S) · 08:30–17:00 Uhr → Früh (F) · 07:00–15:30 Uhr');

    const rejectedByColleague = buildShiftSwapDecisionEmail({
      approved: false,
      decidedByName: 'Lisa Hoffmann',
      decidedByRole: 'colleague',
      requesterName: 'Markus Klein',
      targetName: 'Lisa Hoffmann',
      requesterDate: '2027-01-11',
      targetDate: '2027-01-11',
      requesterOldShift: 'Früh (F) · 07:00–15:30 Uhr',
      requesterNewShift: 'Spät (S) · 08:30–17:00 Uhr',
      targetOldShift: 'Spät (S) · 08:30–17:00 Uhr',
      targetNewShift: 'Früh (F) · 07:00–15:30 Uhr',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(rejectedByColleague.subject).toContain('abgelehnt');
    expect(rejectedByColleague.text).toContain('Lisa Hoffmann');
  });

  it('resolves swap admin emails per team with fallback and deduplication, ignoring inactive admins', () => {
    const emps = [
      { isActive: true, role: 'admin' as const, teamId: 'team-a', email: 'admin-a@dachser.de' },
      { isActive: true, role: 'admin' as const, teamId: 'team-c', email: 'admin-c@dachser.de' },
      { isActive: false, role: 'admin' as const, teamId: 'team-b', email: 'inactive@dachser.de' },
      { isActive: true, role: 'employee' as const, teamId: 'team-b', email: 'emp-b@dachser.de' },
    ];

    // Same team with local admin -> only that admin
    expect(resolveSwapAdminEmails(emps, ['team-a', 'team-a'])).toEqual(['admin-a@dachser.de']);

    // Cross-team: team-a has local admin, team-b has NONE -> fallback to all active admins, deduplicated
    expect(resolveSwapAdminEmails(emps, ['team-a', 'team-b']).sort()).toEqual([
      'admin-a@dachser.de',
      'admin-c@dachser.de',
    ]);
  });
});

