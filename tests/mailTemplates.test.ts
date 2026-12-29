import { describe, expect, it } from 'vitest';
import {
  buildDecisionEmployeeEmail,
  buildNewRequestAdminEmail,
  buildUpdatedRequestAdminEmail,
  escapeHtml,
} from '../shared/mailTemplates';

describe('mail templates (shared/mailTemplates.ts)', () => {
  it('escapes HTML special characters safely', () => {
    expect(escapeHtml('<script>alert("x")</script> & \'test\'')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;test&#39;',
    );
  });

  it('builds admin notification email for new absence request with warnings', () => {
    const mail = buildNewRequestAdminEmail({
      employeeName: 'Max Mustermann',
      teamName: 'Service Ausgang',
      type: 'vacation',
      startDate: '2026-07-06',
      endDate: '2026-07-10',
      isHalfDay: false,
      deductedDays: 5,
      substituteName: 'Anna Schmidt',
      note: 'Sommerurlaub <Familie>',
      warnings: [
        {
          code: 'overlap',
          severity: 'info',
          message: 'Überschneidung mit 1 Kollegen',
        },
      ],
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(mail.subject).toContain('Neuer Abwesenheitsantrag: Max Mustermann');
    expect(mail.html).toContain('DACHSER · Niederlassung Koblenz');
    expect(mail.html).toContain('Sommerurlaub &lt;Familie&gt;');
    expect(mail.html).toContain('Überschneidung mit 1 Kollegen');
    expect(mail.text).toContain('Vertretung: Anna Schmidt');
  });

  it('builds admin notification email for updated absence request', () => {
    const mail = buildUpdatedRequestAdminEmail({
      employeeName: 'Max Mustermann',
      teamName: 'Service Ausgang',
      type: 'vacation',
      startDate: '2026-07-07',
      endDate: '2026-07-10',
      isHalfDay: false,
      changes: ['Zeitraum: 06.07.2026 – 10.07.2026 → 07.07.2026 – 10.07.2026'],
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(mail.subject).toContain('Geänderter Antrag');
    expect(mail.html).toContain('06.07.2026 – 10.07.2026 → 07.07.2026 – 10.07.2026');
  });

  it('builds employee decision email for approved and rejected requests', () => {
    const approved = buildDecisionEmployeeEmail({
      employeeName: 'Max Mustermann',
      decision: 'approved',
      decidedByName: 'Administrator',
      type: 'vacation',
      startDate: '2026-07-06',
      endDate: '2026-07-10',
      isHalfDay: false,
      deductedDays: 5,
      adminNote: 'Gute Erholung!',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(approved.subject).toContain('freigegeben');
    expect(approved.html).toContain('Genehmigt');
    expect(approved.html).toContain('Gute Erholung!');

    const rejected = buildDecisionEmployeeEmail({
      employeeName: 'Max Mustermann',
      decision: 'rejected',
      decidedByName: 'Administrator',
      type: 'vacation',
      startDate: '2026-07-06',
      endDate: '2026-07-10',
      isHalfDay: false,
      deductedDays: 5,
      adminNote: 'Mindestbesetzung nicht erreicht',
      appUrl: 'https://urlaubsplanner-two.vercel.app',
    });

    expect(rejected.subject).toContain('abgelehnt');
    expect(rejected.html).toContain('Abgelehnt');
  });
});
