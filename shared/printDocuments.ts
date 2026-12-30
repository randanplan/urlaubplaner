import { escapeHtml } from './mailTemplates.js';
import { ABSENCE_TYPE_META, type Absence, type AbsenceStatus, type Employee } from './types.js';

const STATUS_LABELS: Record<AbsenceStatus, string> = {
  pending: 'Ausstehend (zur Freigabe)',
  approved: 'Genehmigt',
  rejected: 'Abgelehnt',
  cancelled: 'Storniert',
};

function fmtDateDe(isoDate: string): string {
  const parts = isoDate.split('-');
  return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : isoDate;
}

function fmtDaysDe(days: number): string {
  const n = Number.isInteger(days) ? String(days) : days.toFixed(1).replace('.', ',');
  return `${n} ${days === 1 ? 'Tag' : 'Tage'}`;
}

export function buildAbsenceVoucherHtml(params: {
  absence: Absence;
  employee: Employee;
  teamName: string;
  organizationName: string;
  substituteName: string | null;
  decidedByName: string | null;
  generatedAtIso?: string;
}): string {
  const {
    absence,
    employee,
    teamName,
    organizationName,
    substituteName,
    decidedByName,
    generatedAtIso = new Date().toISOString(),
  } = params;

  const typeLabel = ABSENCE_TYPE_META[absence.type].label;
  const rangeText =
    absence.startDate === absence.endDate
      ? fmtDateDe(absence.startDate)
      : `${fmtDateDe(absence.startDate)} – ${fmtDateDe(absence.endDate)}`;
  const statusLabel = STATUS_LABELS[absence.status];
  const printedDate = fmtDateDe(generatedAtIso.slice(0, 10));
  const decidedDate = absence.decidedAt ? fmtDateDe(absence.decidedAt.slice(0, 10)) : '–';

  const badgeBg =
    absence.status === 'approved'
      ? '#ECFDF5'
      : absence.status === 'rejected'
        ? '#FFF1F2'
        : '#FFFBEB';
  const badgeColor =
    absence.status === 'approved'
      ? '#047857'
      : absence.status === 'rejected'
        ? '#BE123C'
        : '#7A5400';

  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <title>Urlaubsschein – ${escapeHtml(employee.name)} (${escapeHtml(rangeText)})</title>
  <style>
    @page { size: A4; margin: 18mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #222222; background: #ffffff; }
    .sheet { max-width: 720px; margin: 0 auto; border: 1px solid #DDE3EC; border-radius: 10px; overflow: hidden; }
    .header { background: #003B7A; color: #ffffff; padding: 20px 26px; border-bottom: 5px solid #FBBA00; display: flex; justify-content: space-between; align-items: center; }
    .brand-sub { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #FBBA00; font-weight: 700; }
    .title { font-size: 20px; font-weight: 800; margin-top: 4px; }
    .meta { text-align: right; font-size: 11px; color: #DBEAFE; }
    .body { padding: 24px 26px; }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; background: ${badgeBg}; color: ${badgeColor}; border: 1px solid rgba(0,0,0,0.08); margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    th, td { padding: 9px 10px; border-bottom: 1px solid #E5EAF1; text-align: left; font-size: 13px; }
    th { width: 36%; color: #475569; font-weight: 600; background: #F8FAFC; }
    td { font-weight: 600; color: #1E293B; }
    .notes { background: #F4F6F9; border: 1px solid #DDE3EC; border-radius: 8px; padding: 12px 14px; font-size: 12px; margin-bottom: 26px; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 36px; }
    .sig-line { border-top: 1px solid #94A3B8; padding-top: 6px; font-size: 11px; color: #475569; }
    .footer { background: #F4F6F9; border-top: 1px solid #DDE3EC; padding: 10px 26px; font-size: 11px; color: #64748B; display: flex; justify-content: space-between; }
    @media print { .sheet { border: none; } .no-print { display: none !important; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand-sub">DACHSER SE · ${escapeHtml(organizationName)}</div>
        <div class="title">Abwesenheits- &amp; Urlaubsschein</div>
      </div>
      <div class="meta">
        <div>Beleg-ID: ${escapeHtml(absence.id)}</div>
        <div>Stand: ${escapeHtml(printedDate)}</div>
      </div>
    </div>
    <div class="body">
      <div class="badge">Status: ${escapeHtml(statusLabel)}</div>
      <table>
        <tr><th>Mitarbeiter/in</th><td>${escapeHtml(employee.name)} (${escapeHtml(employee.email)})</td></tr>
        <tr><th>Team / Position</th><td>${escapeHtml(teamName)} · ${escapeHtml(employee.position)}</td></tr>
        <tr><th>Abwesenheitsart</th><td>${escapeHtml(typeLabel)}${absence.isHalfDay ? ' (Halbtag / ½ Tag)' : ''}</td></tr>
        <tr><th>Zeitraum</th><td>${escapeHtml(rangeText)}</td></tr>
        <tr><th>Urlaubsabzug</th><td>${escapeHtml(fmtDaysDe(absence.deductedDays))}</td></tr>
        <tr><th>Vertretung</th><td>${escapeHtml(substituteName ?? 'Keine Vertretung eingetragen')}</td></tr>
        <tr><th>Entschieden von / am</th><td>${escapeHtml(decidedByName ?? '–')} (${escapeHtml(decidedDate)})</td></tr>
      </table>

      ${
        absence.note || absence.adminNote
          ? `<div class="notes">
              ${absence.note ? `<div><strong>Mitarbeiter-Notiz:</strong> ${escapeHtml(absence.note)}</div>` : ''}
              ${absence.adminNote ? `<div style="margin-top:6px;"><strong>Admin-Notiz:</strong> ${escapeHtml(absence.adminNote)}</div>` : ''}
            </div>`
          : ''
      }

      <div class="signatures">
        <div class="sig-line">Datum, Unterschrift Mitarbeiter/in (${escapeHtml(employee.name)})</div>
        <div class="sig-line">Datum, Unterschrift Vorgesetzte/r / Leitung</div>
      </div>
    </div>
    <div class="footer">
      <span>DACHSER Niederlassung Koblenz · Urlaubsplanner (DE-RP)</span>
      <span>Automatisch erstellt am ${escapeHtml(printedDate)}</span>
    </div>
  </div>
  <script>window.addEventListener('load', function () { window.print(); });</script>
</body>
</html>`;
}
