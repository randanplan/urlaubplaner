import { describe, expect, it } from 'vitest';
import { calculateYearEndCarryoverPreview } from '../shared/carryover';
import { buildSubstituteNotificationEmail, buildTestEmail } from '../shared/mailTemplates';
import { buildAbsenceVoucherHtml } from '../shared/printDocuments';
import type { Absence, Employee, TeamSettings } from '../shared/types';

const SETTINGS: TeamSettings = {
  id: 'default',
  teamName: 'DACHSER Koblenz',
  defaultState: 'DE-RP',
  minPresentEmployees: 2,
  halfDayChristmasEve: true,
  halfDayNewYearsEve: true,
  notifyOnNewRequest: true,
  notifyOnDecision: true,
  notifySubstitute: true,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const EMPLOYEES: Employee[] = [
  {
    id: 'emp-1',
    name: 'Anna Becker',
    email: 'anna@dachser.local',
    role: 'employee',
    teamId: 'team-1',
    department: 'Service Ausgang',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 2,
    workingDays: [1, 2, 3, 4, 5],
    color: '#004B9B',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'emp-2',
    name: 'Lukas Meyer',
    email: 'lukas@dachser.local',
    role: 'employee',
    teamId: 'team-1',
    department: 'Service Ausgang',
    position: 'Mitarbeiter/in',
    annualAllowance: 28,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#059669',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const ABSENCES: Absence[] = [
  {
    id: 'abs-100',
    employeeId: 'emp-1',
    type: 'vacation',
    status: 'approved',
    startDate: '2026-07-06',
    endDate: '2026-07-17',
    isHalfDay: false,
    deductedDays: 10,
    substituteEmployeeId: 'emp-2',
    note: 'Übergabe erledigt',
    adminNote: 'Genehmigt',
    decidedBy: 'admin-1',
    decidedAt: '2026-06-01T10:00:00.000Z',
    createdAt: '2026-05-20T10:00:00.000Z',
  },
];

describe('Phase 4 carryover preview (shared/carryover.ts)', () => {
  it('computes remaining vacation days and respects optional max cap', () => {
    // Anna: 30 + 2 - 10 = 22 remaining; Lukas: 28 remaining
    const uncapped = calculateYearEndCarryoverPreview(EMPLOYEES, ABSENCES, 2026, SETTINGS);
    expect(uncapped).toHaveLength(2);
    expect(uncapped[0].remainingDays).toBe(22);
    expect(uncapped[0].suggestedCarryoverDays).toBe(22);
    expect(uncapped[0].wasCapped).toBe(false);

    const capped = calculateYearEndCarryoverPreview(EMPLOYEES, ABSENCES, 2026, SETTINGS, 10);
    expect(capped[0].suggestedCarryoverDays).toBe(10);
    expect(capped[0].wasCapped).toBe(true);
    expect(capped[1].suggestedCarryoverDays).toBe(10);
    expect(capped[1].wasCapped).toBe(true);
  });
});

describe('Phase 4 substitute & test mail templates', () => {
  it('renders substitute notification email cleanly', () => {
    const mail = buildSubstituteNotificationEmail({
      substituteName: 'Lukas Meyer',
      absentEmployeeName: 'Anna Becker',
      teamName: 'Service Ausgang',
      type: 'vacation',
      startDate: '2026-07-06',
      endDate: '2026-07-17',
      isHalfDay: false,
      note: 'Übergabe erledigt',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });
    expect(mail.subject).toContain('Vertretungs-Info');
    expect(mail.subject).toContain('Anna Becker');
    expect(mail.html).toContain('Hallo Lukas Meyer');
    expect(mail.text).toContain('Übergabe erledigt');
  });

  it('renders admin test email cleanly', () => {
    const mail = buildTestEmail({
      triggeredByName: 'Administrator',
      providerLabel: 'Resend',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });
    expect(mail.subject).toContain('Test-Benachrichtigung');
    expect(mail.html).toContain('Provider: Resend');
  });
});

describe('Phase 4 printable voucher (shared/printDocuments.ts)', () => {
  it('builds escaped DACHSER A4 absence voucher HTML', () => {
    const html = buildAbsenceVoucherHtml({
      absence: ABSENCES[0],
      employee: EMPLOYEES[0],
      teamName: 'Service Ausgang',
      organizationName: 'Niederlassung Koblenz',
      substituteName: 'Lukas Meyer',
      decidedByName: 'Administrator',
      generatedAtIso: '2026-12-30T08:00:00.000Z',
    });
    expect(html).toContain('Abwesenheits- &amp; Urlaubsschein');
    expect(html).toContain('Anna Becker');
    expect(html).toContain('06.07.2026 – 17.07.2026');
    expect(html).toContain('Lukas Meyer');
    expect(html).toContain('window.print()');
  });
});
