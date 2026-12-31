import { ABSENCE_TYPE_META, type AbsenceType, type ConflictWarning } from './types.js';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function fmtRange(startDate: string, endDate: string, isHalfDay: boolean): string {
  const base = startDate === endDate ? fmtDate(startDate) : `${fmtDate(startDate)} – ${fmtDate(endDate)}`;
  return isHalfDay ? `${base} (½ Tag)` : base;
}

function fmtDays(days: number): string {
  const num = Number.isInteger(days) ? String(days) : days.toFixed(1).replace('.', ',');
  return `${num} ${days === 1 ? 'Tag' : 'Tage'}`;
}

function wrapDachserHtmlLayout(title: string, badgeLabel: string, badgeBg: string, badgeColor: string, bodyHtml: string, appUrl: string): string {
  const safeUrl = escapeHtml(appUrl);
  return `<!doctype html>
<html lang="de">
<body style="margin:0;padding:24px;background:#F4F6F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#222222;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #DDE3EC;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background:#003B7A;padding:18px 24px;border-bottom:4px solid #FBBA00;">
        <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#FBBA00;font-weight:700;">DACHSER · Niederlassung Koblenz</div>
        <div style="font-size:18px;font-weight:700;color:#FFFFFF;margin-top:4px;">${escapeHtml(title)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${badgeBg};color:${badgeColor};margin-bottom:16px;">
          ${escapeHtml(badgeLabel)}
        </div>
        ${bodyHtml}
        <div style="margin-top:24px;padding-top:16px;border-top:1px solid #E5EAF1;">
          <a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#004B9B;color:#FFFFFF;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">
            Im Urlaubsplanner öffnen
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="background:#F4F6F9;padding:12px 24px;font-size:11px;color:#64748B;">
        Automatische Benachrichtigung · Urlaubsplanner Niederlassung Koblenz (DE-RP)
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildNewRequestAdminEmail(params: {
  employeeName: string;
  teamName?: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  deductedDays: number;
  substituteName?: string | null;
  note?: string | null;
  warnings?: ConflictWarning[];
  appUrl: string;
}): RenderedEmail {
  const typeLabel = ABSENCE_TYPE_META[params.type].label;
  const rangeText = fmtRange(params.startDate, params.endDate, params.isHalfDay);
  const daysText = fmtDays(params.deductedDays);

  const subject = `Neuer Abwesenheitsantrag: ${params.employeeName} (${typeLabel}, ${rangeText})`;

  const rowsHtml = [
    ['Mitarbeiter', params.employeeName],
    ...(params.teamName ? [['Team', params.teamName]] : []),
    ['Abwesenheitsart', typeLabel],
    ['Zeitraum', rangeText],
    ['Urlaubsabzug', daysText],
    ...(params.substituteName ? [['Vertretung', params.substituteName]] : []),
    ...(params.note ? [['Notiz', params.note]] : []),
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#64748B;white-space:nowrap;">${escapeHtml(k)}:</td><td style="padding:6px 0;font-size:13px;font-weight:600;color:#222222;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const warningList = params.warnings ?? [];
  const warningsHtml =
    warningList.length > 0
      ? `<div style="margin-top:14px;padding:12px 14px;border-radius:8px;background:#FFFBEB;border:1px solid #FDE68A;font-size:12px;color:#7A5400;">
          <strong>Hinweise zur Planung:</strong>
          <ul style="margin:6px 0 0 18px;padding:0;">
            ${warningList.map((w) => `<li>${escapeHtml(w.message)}</li>`).join('')}
          </ul>
        </div>`
      : '';

  const html = wrapDachserHtmlLayout(
    'Neuer Antrag zur Freigabe',
    'Ausstehend · Freigabe erforderlich',
    '#FFFBEB',
    '#7A5400',
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;"><strong>${escapeHtml(params.employeeName)}</strong> hat eine neue Abwesenheit eingereicht:</p>
     <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${rowsHtml}</table>
     ${warningsHtml}`,
    params.appUrl,
  );

  const textLines = [
    `Neuer Abwesenheitsantrag zur Freigabe`,
    ``,
    `Mitarbeiter: ${params.employeeName}`,
    ...(params.teamName ? [`Team: ${params.teamName}`] : []),
    `Art: ${typeLabel}`,
    `Zeitraum: ${rangeText}`,
    `Urlaubsabzug: ${daysText}`,
    ...(params.substituteName ? [`Vertretung: ${params.substituteName}`] : []),
    ...(params.note ? [`Notiz: ${params.note}`] : []),
    ...(warningList.length > 0 ? ['', 'Hinweise:', ...warningList.map((w) => `- ${w.message}`)] : []),
    ``,
    `Im Urlaubsplanner öffnen: ${params.appUrl}`,
  ];

  return { subject, html, text: textLines.join('\n') };
}

export function buildUpdatedRequestAdminEmail(params: {
  employeeName: string;
  teamName?: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  changes: string[];
  appUrl: string;
}): RenderedEmail {
  const typeLabel = ABSENCE_TYPE_META[params.type].label;
  const rangeText = fmtRange(params.startDate, params.endDate, params.isHalfDay);

  const subject = `Geänderter Antrag (erneute Freigabe): ${params.employeeName} (${rangeText})`;

  const changesHtml = params.changes
    .map((c) => `<li style="margin:4px 0;font-size:13px;">${escapeHtml(c)}</li>`)
    .join('');

  const html = wrapDachserHtmlLayout(
    'Antrag geändert – erneute Freigabe',
    'Geändert · Wartet auf Freigabe',
    '#FFFBEB',
    '#7A5400',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;"><strong>${escapeHtml(params.employeeName)}</strong>${
      params.teamName ? ` (${escapeHtml(params.teamName)})` : ''
    } hat eine bestehende Abwesenheit (${escapeHtml(typeLabel)}, ${escapeHtml(rangeText)}) geändert:</p>
     <ul style="margin:0;padding-left:18px;color:#222222;">${changesHtml}</ul>`,
    params.appUrl,
  );

  const text = [
    `Geänderter Antrag – erneute Freigabe erforderlich`,
    ``,
    `Mitarbeiter: ${params.employeeName}${params.teamName ? ` (${params.teamName})` : ''}`,
    `Aktueller Stand: ${typeLabel}, ${rangeText}`,
    ``,
    `Änderungen:`,
    ...params.changes.map((c) => `- ${c}`),
    ``,
    `Im Urlaubsplanner öffnen: ${params.appUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildDecisionEmployeeEmail(params: {
  employeeName: string;
  decision: 'approved' | 'rejected';
  decidedByName: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  deductedDays: number;
  adminNote?: string | null;
  appUrl: string;
}): RenderedEmail {
  const typeLabel = ABSENCE_TYPE_META[params.type].label;
  const rangeText = fmtRange(params.startDate, params.endDate, params.isHalfDay);
  const approved = params.decision === 'approved';
  const statusWord = approved ? 'freigegeben' : 'abgelehnt';

  const subject = `Dein Antrag wurde ${statusWord}: ${typeLabel} (${rangeText})`;

  const rowsHtml = [
    ['Abwesenheitsart', typeLabel],
    ['Zeitraum', rangeText],
    ['Urlaubsabzug', fmtDays(params.deductedDays)],
    ['Entschieden von', params.decidedByName],
    ...(params.adminNote ? [['Admin-Notiz', params.adminNote]] : []),
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#64748B;white-space:nowrap;">${escapeHtml(k)}:</td><td style="padding:6px 0;font-size:13px;font-weight:600;color:#222222;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const html = wrapDachserHtmlLayout(
    approved ? 'Antrag freigegeben' : 'Antrag abgelehnt',
    approved ? 'Genehmigt' : 'Abgelehnt',
    approved ? '#ECFDF5' : '#FFF1F2',
    approved ? '#047857' : '#BE123C',
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;">Hallo ${escapeHtml(params.employeeName)}, dein Antrag wurde <strong>${statusWord}</strong>:</p>
     <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${rowsHtml}</table>`,
    params.appUrl,
  );

  const text = [
    `Hallo ${params.employeeName},`,
    ``,
    `dein Antrag wurde ${statusWord}:`,
    `Art: ${typeLabel}`,
    `Zeitraum: ${rangeText}`,
    `Urlaubsabzug: ${fmtDays(params.deductedDays)}`,
    `Entschieden von: ${params.decidedByName}`,
    ...(params.adminNote ? [`Admin-Notiz: ${params.adminNote}`] : []),
    ``,
    `Im Urlaubsplanner öffnen: ${params.appUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildSubstituteNotificationEmail(params: {
  substituteName: string;
  absentEmployeeName: string;
  teamName?: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  note?: string | null;
  appUrl: string;
}): RenderedEmail {
  const typeLabel = ABSENCE_TYPE_META[params.type].label;
  const rangeText = fmtRange(params.startDate, params.endDate, params.isHalfDay);

  const subject = `Vertretungs-Info: Du vertrittst ${params.absentEmployeeName} (${rangeText})`;

  const rowsHtml = [
    ['Abwesender Kollege', params.absentEmployeeName],
    ...(params.teamName ? [['Team', params.teamName]] : []),
    ['Abwesenheitsart', typeLabel],
    ['Zeitraum', rangeText],
    ...(params.note ? [['Hinweis / Übergabe', params.note]] : []),
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#64748B;white-space:nowrap;">${escapeHtml(k)}:</td><td style="padding:6px 0;font-size:13px;font-weight:600;color:#222222;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const html = wrapDachserHtmlLayout(
    'Vertretungs-Benachrichtigung',
    'Genehmigt · Du bist als Vertretung eingetragen',
    '#EEF4FB',
    '#003B7A',
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;">Hallo ${escapeHtml(params.substituteName)}, die Abwesenheit von <strong>${escapeHtml(params.absentEmployeeName)}</strong> wurde freigegeben und du bist als <strong>Vertretung</strong> eingetragen:</p>
     <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${rowsHtml}</table>`,
    params.appUrl,
  );

  const text = [
    `Hallo ${params.substituteName},`,
    ``,
    `die Abwesenheit von ${params.absentEmployeeName} wurde freigegeben und du bist als Vertretung eingetragen:`,
    ...(params.teamName ? [`Team: ${params.teamName}`] : []),
    `Art: ${typeLabel}`,
    `Zeitraum: ${rangeText}`,
    ...(params.note ? [`Hinweis: ${params.note}`] : []),
    ``,
    `Im Urlaubsplanner öffnen: ${params.appUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildTestEmail(params: {
  triggeredByName: string;
  providerLabel: string;
  appUrl: string;
}): RenderedEmail {
  const subject = 'Test-Benachrichtigung · DACHSER Koblenz Urlaubsplanner';
  const html = wrapDachserHtmlLayout(
    'E-Mail-Versand erfolgreich getestet',
    `Provider: ${params.providerLabel}`,
    '#ECFDF5',
    '#047857',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Diese Test-E-Mail wurde von <strong>${escapeHtml(params.triggeredByName)}</strong> im Admin-Bereich ausgelöst.</p>
     <p style="margin:0;font-size:13px;color:#475569;">Der automatische E-Mail-Versand für neue Anträge, Freigaben, Ablehnungen und Vertretungs-Infos funktioniert einwandfrei.</p>`,
    params.appUrl,
  );

  const text = [
    `Test-Benachrichtigung · DACHSER Koblenz Urlaubsplanner`,
    ``,
    `Ausgelöst von: ${params.triggeredByName}`,
    `Aktiver Mail-Provider: ${params.providerLabel}`,
    ``,
    `Der E-Mail-Versand funktioniert einwandfrei.`,
    `App: ${params.appUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildShiftSwapColleagueRequestEmail(params: {
  requesterName: string;
  targetName: string;
  requesterDate: string;
  targetDate: string;
  requesterShiftLabel: string;
  targetShiftLabel: string;
  note?: string | null;
  appUrl: string;
}): RenderedEmail {
  const reqDateDe = fmtDate(params.requesterDate);
  const tgtDateDe = fmtDate(params.targetDate);
  const subject = `Schichttausch-Anfrage von ${params.requesterName} (${reqDateDe}${params.requesterDate !== params.targetDate ? ` / ${tgtDateDe}` : ''})`;

  const rowsHtml = [
    ['Anfrage von', params.requesterName],
    [`Schicht ${params.requesterName} (${reqDateDe})`, params.requesterShiftLabel],
    [`Deine Schicht (${tgtDateDe})`, params.targetShiftLabel],
    ...(params.note ? [['Notiz', params.note]] : []),
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#64748B;white-space:nowrap;">${escapeHtml(k)}:</td><td style="padding:6px 0;font-size:13px;font-weight:600;color:#222222;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const html = wrapDachserHtmlLayout(
    'Schichttausch-Anfrage',
    'Antwort erforderlich · Bitte zustimmen oder ablehnen',
    '#FFFBEB',
    '#7A5400',
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;">Hallo ${escapeHtml(params.targetName)}, <strong>${escapeHtml(params.requesterName)}</strong> möchte eine Schicht mit dir tauschen:</p>
     <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${rowsHtml}</table>
     <p style="margin:14px 0 0;font-size:12px;color:#475569;">Nach deiner Zustimmung geht die Anfrage zur finalen 1-Klick-Freigabe an den Admin.</p>`,
    params.appUrl,
  );

  const text = [
    `Hallo ${params.targetName},`,
    ``,
    `${params.requesterName} hat eine Schichttausch-Anfrage gestellt:`,
    `${params.requesterName} (${reqDateDe}): ${params.requesterShiftLabel}`,
    `Deine Schicht (${tgtDateDe}): ${params.targetShiftLabel}`,
    ...(params.note ? [`Notiz: ${params.note}`] : []),
    ``,
    `Im Urlaubsplanner antworten: ${params.appUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildShiftSwapAdminApprovalEmail(params: {
  requesterName: string;
  targetName: string;
  requesterDate: string;
  targetDate: string;
  requesterShiftLabel: string;
  targetShiftLabel: string;
  note?: string | null;
  appUrl: string;
}): RenderedEmail {
  const reqDateDe = fmtDate(params.requesterDate);
  const tgtDateDe = fmtDate(params.targetDate);
  const subject = `Schichttausch zur Freigabe: ${params.requesterName} ↔ ${params.targetName} (${reqDateDe})`;

  const rowsHtml = [
    [`${params.requesterName} (${reqDateDe})`, params.requesterShiftLabel],
    [`${params.targetName} (${tgtDateDe})`, params.targetShiftLabel],
    ...(params.note ? [['Notiz', params.note]] : []),
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#64748B;white-space:nowrap;">${escapeHtml(k)}:</td><td style="padding:6px 0;font-size:13px;font-weight:600;color:#222222;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const html = wrapDachserHtmlLayout(
    'Schichttausch zur Freigabe',
    'Kollege zugestimmt · Freigabe erforderlich',
    '#EEF4FB',
    '#003B7A',
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;"><strong>${escapeHtml(params.targetName)}</strong> hat dem Schichttausch mit <strong>${escapeHtml(params.requesterName)}</strong> zugestimmt. Der Tausch wartet jetzt auf deine Freigabe:</p>
     <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${rowsHtml}</table>`,
    params.appUrl,
  );

  const text = [
    `Schichttausch zur Freigabe (Kollege zugestimmt):`,
    `${params.requesterName} (${reqDateDe}): ${params.requesterShiftLabel}`,
    `${params.targetName} (${tgtDateDe}): ${params.targetShiftLabel}`,
    ...(params.note ? [`Notiz: ${params.note}`] : []),
    ``,
    `Im Urlaubsplanner freigeben: ${params.appUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildShiftSwapDecisionEmail(params: {
  approved: boolean;
  decidedByName: string;
  decidedByRole: 'admin' | 'colleague';
  requesterName: string;
  targetName: string;
  requesterDate: string;
  targetDate: string;
  requesterOldShift: string;
  requesterNewShift: string;
  targetOldShift: string;
  targetNewShift: string;
  colleagueHadApproved?: boolean;
  adminNote?: string | null;
  appUrl: string;
}): RenderedEmail {
  const reqDateDe = fmtDate(params.requesterDate);
  const tgtDateDe = fmtDate(params.targetDate);
  const statusWord = params.approved ? 'freigegeben' : 'abgelehnt';
  const subject = `Schichttausch ${statusWord}: ${params.requesterName} ↔ ${params.targetName} (${reqDateDe})`;

  const reqChangeText = params.approved
    ? `${params.requesterOldShift} → ${params.requesterNewShift}`
    : params.requesterOldShift;
  const tgtChangeText = params.approved
    ? `${params.targetOldShift} → ${params.targetNewShift}`
    : params.targetOldShift;

  const badgeLabel = params.approved
    ? params.colleagueHadApproved
      ? 'Genehmigt & getauscht'
      : 'Direkt durch Admin freigegeben'
    : params.decidedByRole === 'colleague'
      ? 'Vom Kollegen abgelehnt'
      : 'Vom Admin abgelehnt';

  const rowsHtml = [
    [
      `${params.requesterName} am ${reqDateDe}`,
      reqChangeText,
    ],
    [
      `${params.targetName} am ${tgtDateDe}`,
      tgtChangeText,
    ],
    ['Entschieden durch', params.decidedByName],
    ...(params.adminNote ? [['Hinweis / Begründung', params.adminNote]] : []),
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#64748B;white-space:nowrap;">${escapeHtml(k)}:</td><td style="padding:6px 0;font-size:13px;font-weight:600;color:#222222;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const introText = params.approved
    ? `Der Schichttausch zwischen <strong>${escapeHtml(params.requesterName)}</strong> und <strong>${escapeHtml(params.targetName)}</strong> wurde freigegeben und im Schichtplan aktualisiert:`
    : params.decidedByRole === 'colleague'
      ? `<strong>${escapeHtml(params.decidedByName)}</strong> hat die Schichttausch-Anfrage abgelehnt:`
      : `Der Schichttausch zwischen <strong>${escapeHtml(params.requesterName)}</strong> und <strong>${escapeHtml(params.targetName)}</strong> wurde von <strong>${escapeHtml(params.decidedByName)}</strong> abgelehnt:`;

  const html = wrapDachserHtmlLayout(
    `Schichttausch ${statusWord}`,
    badgeLabel,
    params.approved ? '#ECFDF5' : '#FEF2F2',
    params.approved ? '#047857' : '#B91C1C',
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;">${introText}</p>
     <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${rowsHtml}</table>`,
    params.appUrl,
  );

  const text = [
    `Schichttausch ${statusWord} (${badgeLabel})`,
    ``,
    `${params.requesterName} am ${reqDateDe}: ${reqChangeText}`,
    `${params.targetName} am ${tgtDateDe}: ${tgtChangeText}`,
    `Entschieden durch: ${params.decidedByName}`,
    ...(params.adminNote ? [`Hinweis: ${params.adminNote}`] : []),
    ``,
    `Im Urlaubsplanner öffnen: ${params.appUrl}`,
  ].join('\n');

  return { subject, html, text };
}

