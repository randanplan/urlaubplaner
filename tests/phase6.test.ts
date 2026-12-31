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

import { signCalendarFeedToken, verifyCalendarFeedToken } from '../api/_lib/auth.js';
import { buildIcsCalendar } from '../shared/ics.js';
import type { Employee } from '../shared/types.js';

describe('Phase 6 – Task 3: ICS-Kalenderabo mit optionalen Schichten & v1/v2-Tokens', () => {
  const emp: Employee = {
    id: 'emp-m',
    name: 'Markus Klein',
    email: 'markus@dachser.de',
    role: 'employee',
    teamId: 'team-1',
    department: 'Disposition',
    position: 'Disponent',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#004B9B',
    isActive: true,
    createdAt: '2027-01-01T00:00:00Z',
  };

  it('separates v1 (absences-only) and v2 (with shifts) signed calendar feed tokens', () => {
    const v1Token = signCalendarFeedToken('employee', 'emp-m', false);
    const v2Token = signCalendarFeedToken('employee', 'emp-m', true);

    expect(v1Token).not.toBe(v2Token);
    expect(verifyCalendarFeedToken('employee', 'emp-m', v1Token)).toBe(true);
    expect(verifyCalendarFeedToken('employee', 'emp-m', v1Token, false)).toBe(true);
    expect(verifyCalendarFeedToken('employee', 'emp-m', v1Token, true)).toBe(false);
    expect(verifyCalendarFeedToken('employee', 'emp-m', v2Token, true)).toBe(true);
    expect(verifyCalendarFeedToken('employee', 'emp-m', v2Token, false)).toBe(false);
  });

  it('emits NO VTIMEZONE block when shifts option is omitted (backwards compatibility)', () => {
    const ics = buildIcsCalendar({
      calendarName: 'Urlaubsplanner · Test',
      absences: [],
      employees: [emp],
      generatedAt: new Date('2027-01-01T00:00:00Z'),
    });

    expect(ics).not.toContain('BEGIN:VTIMEZONE');
    expect(ics).not.toContain('CATEGORIES:Schichtplan');
  });

  it('emits Europe/Berlin VTIMEZONE, active FREE shift events, [HO] suffix, skips overridden/holiday shifts, and handles overnight wrap', () => {
    const assignments: ShiftAssignment[] = [
      // Active normal shift (Monday 2027-01-11)
      {
        id: 'asg-active',
        employeeId: 'emp-m',
        date: '2027-01-11',
        templateId: 'shift-f',
        customLabel: null,
        customStartTime: null,
        customEndTime: null,
        customBreakMinutes: null,
        note: 'Rampe 3',
        source: 'manual',
        updatedBy: 'admin-1',
        updatedAt: '2027-01-01T00:00:00Z',
      },
      // Active shift on approved Homeoffice day (Tuesday 2027-01-12)
      {
        id: 'asg-ho',
        employeeId: 'emp-m',
        date: '2027-01-12',
        templateId: 'shift-f',
        customLabel: null,
        customStartTime: null,
        customEndTime: null,
        customBreakMinutes: null,
        note: null,
        source: 'rotation',
        updatedBy: 'admin-1',
        updatedAt: '2027-01-01T00:00:00Z',
      },
      // Overridden by approved vacation (Wednesday 2027-01-13)
      {
        id: 'asg-vac',
        employeeId: 'emp-m',
        date: '2027-01-13',
        templateId: 'shift-f',
        customLabel: null,
        customStartTime: null,
        customEndTime: null,
        customBreakMinutes: null,
        note: null,
        source: 'manual',
        updatedBy: 'admin-1',
        updatedAt: '2027-01-01T00:00:00Z',
      },
      // Overridden by approved sick leave (Thursday 2027-01-14)
      {
        id: 'asg-sick',
        employeeId: 'emp-m',
        date: '2027-01-14',
        templateId: 'shift-s',
        customLabel: null,
        customStartTime: null,
        customEndTime: null,
        customBreakMinutes: null,
        note: null,
        source: 'manual',
        updatedBy: 'admin-1',
        updatedAt: '2027-01-01T00:00:00Z',
      },
      // Overridden by DE-RP holiday Fronleichnam (2027-05-27)
      {
        id: 'asg-holiday',
        employeeId: 'emp-m',
        date: '2027-05-27',
        templateId: 'shift-f',
        customLabel: null,
        customStartTime: null,
        customEndTime: null,
        customBreakMinutes: null,
        note: null,
        source: 'rotation',
        updatedBy: 'admin-1',
        updatedAt: '2027-01-01T00:00:00Z',
      },
      // Overnight custom shift 22:00 -> 06:00 on 2027-01-15
      {
        id: 'asg-night',
        employeeId: 'emp-m',
        date: '2027-01-15',
        templateId: null,
        customLabel: 'Nacht',
        customStartTime: '22:00',
        customEndTime: '06:00',
        customBreakMinutes: 30,
        note: null,
        source: 'manual',
        updatedBy: 'admin-1',
        updatedAt: '2027-01-01T00:00:00Z',
      },
    ];

    const allAbsences: Absence[] = [
      makeAbsence({ employeeId: 'emp-m', type: 'remote', startDate: '2027-01-12', endDate: '2027-01-12' }),
      makeAbsence({ employeeId: 'emp-m', type: 'vacation', startDate: '2027-01-13', endDate: '2027-01-13' }),
      makeAbsence({ employeeId: 'emp-m', type: 'sick', startDate: '2027-01-14', endDate: '2027-01-14' }),
    ];

    const rawIcs = buildIcsCalendar({
      calendarName: 'Urlaubsplanner · Markus Klein',
      absences: [],
      employees: [emp],
      generatedAt: new Date('2027-01-01T00:00:00Z'),
      shifts: {
        assignments,
        templates: [...DEFAULT_SHIFT_TEMPLATES],
        allAbsences,
        settings,
      },
    });
    const ics = rawIcs.replace(/\r\n /g, '');

    expect(ics.match(/BEGIN:VTIMEZONE/g)?.length).toBe(1);
    expect(ics).toContain('TZID:Europe/Berlin');
    expect(ics).toContain('DTSTART;TZID=Europe/Berlin:20270111T070000');
    expect(ics).toContain('DTEND;TZID=Europe/Berlin:20270111T153000');
    expect(ics).toContain('SUMMARY:Schicht F: Markus Klein');
    expect(ics).toContain('SUMMARY:Schicht F: Markus Klein [HO]');
    expect(ics).toContain('TRANSP:TRANSPARENT');
    expect(ics).toContain('X-MICROSOFT-CDO-BUSYSTATUS:FREE');
    expect(ics).toContain('CATEGORIES:Schichtplan');
    expect(ics).toContain('Rampe 3');

    // Overridden shifts must NOT be emitted
    expect(ics).not.toContain('shift-asg-vac@');
    expect(ics).not.toContain('shift-asg-sick@');
    expect(ics).not.toContain('shift-asg-holiday@');

    // Overnight shift wraps DTEND to next UTC-ISO day (2027-01-16)
    expect(ics).toContain('DTSTART;TZID=Europe/Berlin:20270115T220000');
    expect(ics).toContain('DTEND;TZID=Europe/Berlin:20270116T060000');
  });
});



import { buildShiftAssignmentsCsv, buildShiftPlanMatrixCsv } from '../shared/csvExport.js';
import type { ShiftGroup, Team } from '../shared/types.js';

describe('Phase 6 – Task 4: Schichtplan-CSV-Exporte (Matrix & Einzelbuchungen)', () => {
  const baseEmployee = (id: string, name: string): Employee => ({
    id,
    name,
    email: `${id}@dachser.de`,
    role: 'employee',
    teamId: 'team-1',
    department: 'Disposition',
    position: 'Disponent',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#004B9B',
    isActive: true,
    createdAt: '2027-01-01T00:00:00Z',
  });
  const empBo = baseEmployee('emp-bo', 'Anna Backoffice');
  const empStd = baseEmployee('emp-std', 'Ben Standard');
  const teams: Team[] = [
    {
      id: 'team-1',
      name: 'Disposition',
      description: '',
      color: '#004B9B',
      minPresentEmployees: 1,
      createdAt: '2027-01-01T00:00:00Z',
    },
  ];
  const groups: ShiftGroup[] = [
    {
      id: 'grp-1',
      name: '=CMD()',
      mode: 'fixed',
      primaryTemplateId: 'shift-bo1',
      secondaryTemplateId: null,
      anchorWeekStart: '2027-01-04',
      memberEmployeeIds: ['emp-bo'],
    },
  ];
  const templates = DEFAULT_SHIFT_TEMPLATES.map((t) => ({ ...t }));
  const asg = (
    id: string,
    employeeId: string,
    date: string,
    templateId: string | null,
    extra: Partial<ShiftAssignment> = {},
  ): ShiftAssignment => ({
    id,
    employeeId,
    date,
    templateId,
    customLabel: null,
    customStartTime: null,
    customEndTime: null,
    customBreakMinutes: null,
    note: null,
    source: 'manual',
    updatedBy: 'admin-1',
    updatedAt: '2027-01-01T00:00:00Z',
    ...extra,
  });
  const assignments: ShiftAssignment[] = [
    asg('a1', 'emp-bo', '2027-01-04', 'shift-bo1'),
    asg('a2', 'emp-std', '2027-01-04', 'shift-f'),
    asg('a3', 'emp-std', '2027-01-05', 'shift-s'),
    asg('a4', 'emp-std', '2027-05-27', 'shift-f'),
    asg('a5', 'emp-std', '2027-01-06', null, {
      customLabel: '=EVIL()',
      customStartTime: '09:00',
      customEndTime: '17:30',
      customBreakMinutes: 30,
      note: '+SUM(A1)',
      source: 'swap',
    }),
  ];
  const absences: Absence[] = [
    makeAbsence({ employeeId: 'emp-std', type: 'sick', startDate: '2027-01-05', endDate: '2027-01-05' }),
    makeAbsence({ employeeId: 'emp-bo', type: 'remote', startDate: '2027-01-04', endDate: '2027-01-04' }),
  ];
  const dates = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-05-27'];

  it('builds a BOM/semicolon matrix with Backoffice first, HO, overridden shifts, holidays and footer counts', () => {
    const csv = buildShiftPlanMatrixCsv({
      dates,
      employees: [empStd, empBo],
      groups,
      assignments,
      templates,
      absences,
      settings,
      teams,
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace('\uFEFF', '').split('\r\n');
    expect(lines[0]).toBe(
      'Bereich;Mitarbeiter;Team;Gruppe;Mo 04.01.;Di 05.01.;Mi 06.01.;Do 27.05.;Aktive Schichten;Netto-Stunden',
    );
    expect(lines[1].startsWith('Backoffice;Anna Backoffice;Disposition;')).toBe(true);
    expect(lines[1]).toContain("'=CMD()");
    expect(lines[1]).toContain('BO1 (06:00-14:30) [HO]');
    expect(lines[2].startsWith('Standard;Ben Standard;Disposition;')).toBe(true);
    expect(lines[2]).toContain('F (07:00-15:30)');
    expect(lines[2]).toContain('Krank (geplant: S)');
    expect(lines[2]).toContain('Feiertag');
    // Aktive Schichten: F (Mo) + IND (Mi) = 2; Netto: 8 + 8 = 16
    expect(lines[2].endsWith(';2;16')).toBe(true);
    // Footer: blank row then template counts in order
    const footerStart = lines.findIndex((l, i) => i > 2 && /^;*$/.test(l));
    const footer = lines.slice(footerStart + 1).filter((l) => l.length > 0);
    const labels = footer.map((l) => l.split(';')[0]);
    expect(labels.slice(0, 6)).toEqual(['BO1', 'BO2', 'F', 'FF', 'S', 'M']);
    // Sick colleague on S (Di 05.01.) leaves the planned late shift unstaffed
    const lateRow = footer.find((l) => l.startsWith('S;'))!;
    expect(lateRow).toContain('0 (!)');
    const bo2 = footer.find((l) => l.startsWith('BO2;'))!;
    expect(bo2).not.toContain('(!)');
  });

  it('builds assignment detail CSV filtered by year/employees with Status, Netto and escaped notes', () => {
    const extra = [asg('a-old', 'emp-std', '2026-12-30', 'shift-f'), asg('a-other', 'emp-xyz', '2027-01-04', 'shift-f')];
    const csv = buildShiftAssignmentsCsv({
      employees: [empStd],
      teams,
      assignments: [...assignments, ...extra],
      templates,
      absences,
      settings,
      year: 2027,
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace('\uFEFF', '').split('\r\n').filter((l) => l.length > 0);
    expect(lines[0]).toBe(
      'Datum;Wochentag;KW;Mitarbeiter;E-Mail;Team;Schicht;Kürzel;Start;Ende;Pause (Min.);Netto (Std.);Homeoffice;Status;Quelle;Notiz',
    );
    expect(lines).toHaveLength(1 + 4); // a2, a3, a5, a4 for emp-std in 2027 only
    expect(lines[1].startsWith('04.01.2027;Mo;1;Ben Standard;')).toBe(true);
    expect(lines[1]).toContain(';Aktiv;Manuell;');
    expect(lines[1]).toContain(';8;');
    const sick = lines.find((l) => l.startsWith('05.01.2027'))!;
    expect(sick).toContain('Überlagert (Krank)');
    expect(sick).toContain(';0;');
    const swap = lines.find((l) => l.startsWith('06.01.2027'))!;
    expect(swap).toContain(';Tausch;');
    expect(swap).toContain("'+SUM(A1)");
    expect(swap).toContain("'=EVIL()");
    expect(csv).not.toContain('2026');
  });
});
