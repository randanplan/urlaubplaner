import { useEffect, useState } from 'react';
import { ModalOverlay } from './ModalOverlay';
import {
  CalendarPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import {
  buildAbsencesCsv,
  buildAnnualSummaryCsv,
  buildShiftAssignmentsCsv,
} from '../../shared/csvExport';
import { buildIcsCalendar } from '../../shared/ics';
import type { Absence, Employee, ShiftPlanData, Team, TeamSettings } from '../../shared/types';
import {
  requestCalendarSubscription,
  type AppMode,
  type CalendarSubscriptionResult,
} from '../lib/apiClient';

interface CalendarExportModalProps {
  mode: AppMode;
  currentUserId: string;
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  shifts: ShiftPlanData;
  initialYear: number;
  initialTeamId: string; // 'all' or teamId
  initialScope?: 'employee' | 'team' | 'all';
  initialIncludeShifts?: boolean;
  initialSection?: 'ics' | 'csv';
  onClose: () => void;
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'alle'
  );
}

export function CalendarExportModal({
  mode,
  currentUserId,
  teams,
  employees,
  absences,
  settings,
  shifts,
  initialYear,
  initialTeamId,
  initialScope,
  initialIncludeShifts,
  initialSection = 'ics',
  onClose,
}: CalendarExportModalProps) {
  const resolvedInitialScope: 'employee' | 'team' | 'all' =
    initialScope ?? (initialTeamId !== 'all' ? 'team' : 'all');

  const [activeSection, setActiveSection] = useState<'ics' | 'csv'>(initialSection);

  // ICS state
  const [icsScope, setIcsScope] = useState<'employee' | 'team' | 'all'>(resolvedInitialScope);
  const [icsTeamId, setIcsTeamId] = useState<string>(
    initialTeamId !== 'all' ? initialTeamId : (teams[0]?.id ?? 'team-default'),
  );
  const [icsIncludePending, setIcsIncludePending] = useState(false);
  const [icsIncludeShifts, setIcsIncludeShifts] = useState<boolean>(
    initialIncludeShifts ?? resolvedInitialScope === 'employee',
  );
  const [shiftsToggledManually, setShiftsToggledManually] = useState<boolean>(
    initialIncludeShifts !== undefined,
  );
  const [subscription, setSubscription] = useState<CalendarSubscriptionResult | null>(null);
  const [loadingSub, setLoadingSub] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // CSV state
  const [csvYear, setCsvYear] = useState<number>(initialYear);
  const [csvTeamId, setCsvTeamId] = useState<string>(initialTeamId);

  useEffect(() => {
    if (activeSection !== 'ics' || mode === 'demo') {
      setSubscription(null);
      setSubError(null);
      return;
    }

    let cancelled = false;
    setLoadingSub(true);
    setSubError(null);

    requestCalendarSubscription(mode, {
      scope: icsScope,
      teamId: icsScope === 'team' ? icsTeamId : undefined,
      employeeId: icsScope === 'employee' ? currentUserId : undefined,
      includePending: icsIncludePending,
      includeShifts: icsIncludeShifts,
    })
      .then((res) => {
        if (!cancelled) setSubscription(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setSubError(err instanceof Error ? err.message : 'Abo-Link konnte nicht geladen werden.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSub(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSection, mode, icsScope, icsTeamId, icsIncludePending, icsIncludeShifts, currentUserId]);

  const handleCopyFeedUrl = async () => {
    if (!subscription?.feedUrl) return;
    try {
      await navigator.clipboard.writeText(subscription.feedUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // User can still copy manually from select-all input
    }
  };

  const handleScopeChange = (nextScope: 'employee' | 'team' | 'all') => {
    setIcsScope(nextScope);
    if (!shiftsToggledManually) {
      setIcsIncludeShifts(nextScope === 'employee');
    }
  };

  const handleDownloadIcs = () => {
    let filteredEmployees = employees;
    let calendarName = `Team-Kalender · ${settings.teamName}`;

    if (icsScope === 'employee') {
      const me = employees.find((e) => e.id === currentUserId);
      filteredEmployees = me ? [me] : [];
      calendarName = me ? `Team-Kalender · ${me.name}` : 'Team-Kalender · Mein Kalender';
    } else if (icsScope === 'team') {
      const team = teams.find((t) => t.id === icsTeamId);
      filteredEmployees = employees.filter((e) => e.teamId === icsTeamId);
      calendarName = team ? `Team-Kalender · ${team.name}` : 'Team-Kalender · Team';
    }

    const empIds = new Set(filteredEmployees.map((e) => e.id));
    const filteredAbsences = absences.filter((a) => empIds.has(a.employeeId));
    const ics = buildIcsCalendar({
      calendarName,
      absences: filteredAbsences,
      employees,
      teams,
      includePending: icsIncludePending,
      shifts: icsIncludeShifts
        ? {
            assignments: shifts.assignments.filter((a) => empIds.has(a.employeeId)),
            templates: shifts.templates,
            allAbsences: absences,
            settings: { defaultState: settings.defaultState },
          }
        : undefined,
    });

    triggerFileDownload(
      ics,
      `${slugify(calendarName)}.ics`,
      'text/calendar;charset=utf-8',
    );
  };

  const getCsvFilteredEmployees = (): { list: Employee[]; label: string } => {
    if (csvTeamId === 'all') {
      return { list: employees, label: 'alle-teams' };
    }
    const team = teams.find((t) => t.id === csvTeamId);
    return {
      list: employees.filter((e) => e.teamId === csvTeamId),
      label: slugify(team?.name ?? 'team'),
    };
  };

  const handleDownloadAnnualCsv = () => {
    const { list, label } = getCsvFilteredEmployees();
    const csv = buildAnnualSummaryCsv(list, absences, teams, csvYear, settings);
    triggerFileDownload(
      csv,
      `team-kalender-jahresuebersicht-${csvYear}-${label}.csv`,
      'text/csv;charset=utf-8',
    );
  };

  const handleDownloadAbsencesCsv = () => {
    const { list, label } = getCsvFilteredEmployees();
    const csv = buildAbsencesCsv(list, absences, teams, csvYear);
    triggerFileDownload(
      csv,
      `team-kalender-abwesenheiten-${csvYear}-${label}.csv`,
      'text/csv;charset=utf-8',
    );
  };

  const handleDownloadShiftsCsv = () => {
    const { list, label } = getCsvFilteredEmployees();
    const csv = buildShiftAssignmentsCsv({
      employees: list,
      teams,
      assignments: shifts.assignments,
      templates: shifts.templates,
      absences,
      settings: { defaultState: settings.defaultState },
      year: csvYear,
    });
    triggerFileDownload(
      csv,
      `team-kalender-schichtliste-${csvYear}-${label}.csv`,
      'text/csv;charset=utf-8',
    );
  };

  const yearOptions = [initialYear - 1, initialYear, initialYear + 1];

  return (
    <ModalOverlay
      onClose={onClose}
      labelledBy="calendar-export-modal-title"
      backdropClassName="bg-slate-900/50"
      panelClassName="w-full max-w-lg bg-white rounded-2xl border border-[#DDE3EC] shadow-xl overflow-hidden max-h-[92vh] overflow-y-auto"
    >
        {/* Header */}
        <div className="bg-[#003B7A] text-white px-5 py-4 flex items-center justify-between border-b-2 border-[#FBBA00]">
          <div className="flex items-center gap-2.5 min-w-0">
            <CalendarPlus className="w-5 h-5 text-[#FBBA00] shrink-0" />
            <div className="min-w-0">
              <h2 id="calendar-export-modal-title" className="text-sm font-bold truncate">Kalender-Abo &amp; Excel-Export</h2>
              <p className="text-[11px] text-blue-100/80 truncate">
                Outlook / Google / Apple (.ics) &amp; HR-Jahresübersicht (.csv)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="p-1.5 rounded-lg text-blue-100 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-4 flex gap-2 border-b border-slate-100 pb-3">
          <button
            type="button"
            onClick={() => setActiveSection('ics')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSection === 'ics'
                ? 'bg-[#003B7A] text-white'
                : 'bg-slate-100 text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Kalender-Abo (.ics)
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('csv')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSection === 'csv'
                ? 'bg-[#003B7A] text-white'
                : 'bg-slate-100 text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel / CSV-Export
          </button>
        </div>

        <div className="p-5 space-y-4">
          {activeSection === 'ics' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kalender-Umfang
                  </label>
                  <select
                    value={icsScope}
                    onChange={(e) => handleScopeChange(e.target.value as 'employee' | 'team' | 'all')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                  >
                    <option value="all">Alle Teams ({settings.teamName})</option>
                    <option value="team">Einzelnes Team</option>
                    <option value="employee">Nur meine Abwesenheiten</option>
                  </select>
                </div>

                {icsScope === 'team' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Team</label>
                    <select
                      value={icsTeamId}
                      onChange={(e) => setIcsTeamId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                    >
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={icsIncludePending}
                    onChange={(e) => setIcsIncludePending(e.target.checked)}
                    className="rounded border-slate-300 text-[#004B9B]"
                  />
                  Ausstehende (noch nicht freigegebene) Anträge ebenfalls anzeigen
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={icsIncludeShifts}
                    onChange={(e) => {
                      setShiftsToggledManually(true);
                      setIcsIncludeShifts(e.target.checked);
                    }}
                    className="rounded border-slate-300 text-[#004B9B]"
                  />
                  Geplante Schichten mit ausliefern (Zeitfenster, Outlook-Status: Frei)
                </label>
              </div>

              {mode === 'postgres' ? (
                <div className="rounded-xl bg-[#F4F6F9] border border-[#DDE3EC] p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-[#003B7A]">
                    Live-Abo-Link für Outlook, Google &amp; Apple Calendar
                  </div>
                  {loadingSub ? (
                    <div className="text-xs text-slate-500">Erzeuge signierten Abo-Link…</div>
                  ) : subError ? (
                    <div className="text-xs text-rose-700">{subError}</div>
                  ) : subscription ? (
                    <>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={subscription.feedUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-mono text-slate-700"
                        />
                        <button
                          type="button"
                          onClick={handleCopyFeedUrl}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] cursor-pointer shrink-0"
                        >
                          {copiedUrl ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Kopiert
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Kopieren
                            </>
                          )}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-600">
                          Outlook: <em>Kalender hinzufügen → Aus dem Web abonnieren</em>
                        </span>
                        <a
                          href={subscription.webcalUrl}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#004B9B] hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Direkt abonnieren
                        </a>
                      </div>
                    </>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  Demo-Modus: Live-Abo-URLs stehen im Postgres-Betrieb bereit. Du kannst die{' '}
                  <code>.ics</code>-Datei aber direkt unten herunterladen und in Outlook importieren.
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDownloadIcs}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#004B9B] text-[#004B9B] bg-white text-xs font-semibold hover:bg-[#EEF4FB] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  .ics-Datei herunterladen
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                >
                  Schließen
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-slate-600">
                Exportiert UTF-8-CSV-Dateien mit Semikolon-Trennzeichen und deutschem Zahlenformat –
                direkt per Doppelklick in <strong>Microsoft Excel</strong> zu öffnen.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jahr</label>
                  <select
                    value={csvYear}
                    onChange={(e) => setCsvYear(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Team</label>
                  <select
                    value={csvTeamId}
                    onChange={(e) => setCsvTeamId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                  >
                    <option value="all">Alle Teams ({employees.length} MA)</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadAnnualCsv}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#004B9B] text-white hover:bg-[#003B7A] transition cursor-pointer text-left"
                >
                  <div>
                    <div className="text-xs font-bold">
                      Jahresübersicht {csvYear} (HR / Kontingente)
                    </div>
                    <div className="text-[11px] text-blue-100/85 mt-0.5">
                      Anspruch, Resturlaub, genommen, beantragt, verbleibend &amp; Krank-/Homeoffice-Tage
                    </div>
                  </div>
                  <Download className="w-4 h-4 shrink-0 text-[#FBBA00]" />
                </button>

                <button
                  type="button"
                  onClick={handleDownloadAbsencesCsv}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white border border-[#DDE3EC] text-[#222222] hover:bg-[#F4F6F9] transition cursor-pointer text-left"
                >
                  <div>
                    <div className="text-xs font-bold">
                      Abwesenheitsliste {csvYear} (Einzelbuchungen)
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Alle einzelnen Anträge &amp; Einträge inkl. Zeitraum, Status, Abzug &amp; Vertretung
                    </div>
                  </div>
                  <Download className="w-4 h-4 shrink-0 text-[#004B9B]" />
                </button>

                <button
                  type="button"
                  onClick={handleDownloadShiftsCsv}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white border border-[#DDE3EC] text-[#222222] hover:bg-[#F4F6F9] transition cursor-pointer text-left"
                >
                  <div>
                    <div className="text-xs font-bold">
                      Schichtliste {csvYear} (Einzelbuchungen)
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Alle geplanten Schichten inkl. Status, Netto-Stunden &amp; Quelle
                    </div>
                  </div>
                  <Download className="w-4 h-4 shrink-0 text-[#004B9B]" />
                </button>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                >
                  Schließen
                </button>
              </div>
            </>
          )}
        </div>
    </ModalOverlay>
  );
}
