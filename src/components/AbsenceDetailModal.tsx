import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calculator,
  CalendarDays,
  Check,
  History,
  Info,
  Pencil,
  Printer,
  Save,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { buildAbsenceHistory } from '../../shared/history';
import { calculateAbsenceDays, evaluateConflicts } from '../../shared/holidays';
import { buildAbsenceVoucherHtml } from '../../shared/printDocuments';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type AbsenceType,
  type Employee,
  type Team,
  type TeamSettings,
} from '../../shared/types';
import type { UpdateAbsenceInput } from '../lib/apiClient';
import {
  ABSENCE_BADGE_STYLES,
  STATUS_META,
  formatDateRangeDe,
  formatDateTimeDe,
  formatDaysDe,
  getInitials,
  getStateName,
} from '../lib/format';
import { ConflictWarningsList } from './ConflictWarningsList';

interface AbsenceDetailModalProps {
  absence: Absence;
  currentUser: Employee;
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  initialEditMode?: boolean;
  onClose: () => void;
  onUpdate: (input: UpdateAbsenceInput) => Promise<void>;
  onDecide: (
    id: string,
    action: 'approve' | 'reject' | 'cancel',
    adminNote?: string | null,
  ) => Promise<void>;
}

export function AbsenceDetailModal({
  absence,
  currentUser,
  teams,
  employees,
  absences,
  settings,
  initialEditMode = false,
  onClose,
  onUpdate,
  onDecide,
}: AbsenceDetailModalProps) {
  const isAdmin = currentUser.role === 'admin';
  const isOwner = absence.employeeId === currentUser.id;
  const canEdit =
    isAdmin || (isOwner && (absence.status === 'pending' || absence.status === 'approved'));
  const canCancel =
    (isAdmin && absence.status !== 'cancelled') || (isOwner && absence.status === 'pending');

  const [editing, setEditing] = useState(Boolean(initialEditMode && canEdit));
  const [type, setType] = useState<AbsenceType>(absence.type);
  const [startDate, setStartDate] = useState(absence.startDate);
  const [endDate, setEndDate] = useState(absence.endDate);
  const [isHalfDay, setIsHalfDay] = useState(absence.isHalfDay);
  const [substituteEmployeeId, setSubstituteEmployeeId] = useState(
    absence.substituteEmployeeId ?? '',
  );
  const [note, setNote] = useState(absence.note ?? '');
  const [adminNote, setAdminNote] = useState(absence.adminNote ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setType(absence.type);
    setStartDate(absence.startDate);
    setEndDate(absence.endDate);
    setIsHalfDay(absence.isHalfDay);
    setSubstituteEmployeeId(absence.substituteEmployeeId ?? '');
    setNote(absence.note ?? '');
    setAdminNote(absence.adminNote ?? '');
  }, [absence]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const owner = employeeMap.get(absence.employeeId);
  const ownerTeam = owner?.teamId ? teamMap.get(owner.teamId) : undefined;
  const substituteEmp = absence.substituteEmployeeId
    ? employeeMap.get(absence.substituteEmployeeId)
    : undefined;
  const isSingleDay = startDate === endDate;

  const calculation = useMemo(() => {
    if (!startDate || !endDate || startDate > endDate) return null;
    return calculateAbsenceDays({
      startDate,
      endDate,
      type,
      workingDays: owner?.workingDays ?? [1, 2, 3, 4, 5],
      state: settings.defaultState,
      isHalfDay: isSingleDay && isHalfDay,
      halfDayChristmasEve: settings.halfDayChristmasEve,
      halfDayNewYearsEve: settings.halfDayNewYearsEve,
    });
  }, [startDate, endDate, type, owner?.workingDays, settings, isSingleDay, isHalfDay]);

  const conflicts = useMemo(() => {
    const targetStart = editing ? startDate : absence.startDate;
    const targetEnd = editing ? endDate : absence.endDate;
    const targetType = editing ? type : absence.type;
    const targetSub = editing
      ? substituteEmployeeId || null
      : absence.substituteEmployeeId ?? null;

    if (!targetStart || !targetEnd || targetStart > targetEnd) return null;
    const conflictEmployees = ownerTeam
      ? employees.filter((e) => e.teamId === ownerTeam.id)
      : employees;
    const conflictSettings = ownerTeam
      ? { ...settings, minPresentEmployees: ownerTeam.minPresentEmployees }
      : settings;

    return evaluateConflicts(
      {
        id: absence.id,
        employeeId: absence.employeeId,
        type: targetType,
        startDate: targetStart,
        endDate: targetEnd,
        substituteEmployeeId: targetSub,
      },
      conflictEmployees,
      absences,
      conflictSettings,
    );
  }, [
    editing,
    startDate,
    endDate,
    type,
    substituteEmployeeId,
    absence,
    ownerTeam,
    employees,
    absences,
    settings,
  ]);

  const historyEvents = useMemo(
    () => buildAbsenceHistory(absence, employeeMap),
    [absence, employeeMap],
  );

  const colleagueOptions = useMemo(
    () => employees.filter((e) => e.isActive && e.id !== absence.employeeId),
    [employees, absence.employeeId],
  );

  const saveEdit = async (approveAfterUpdate = false) => {
    setError(null);
    if (!startDate || !endDate || startDate > endDate) {
      setError('Das Enddatum darf nicht vor dem Startdatum liegen.');
      return;
    }
    setSubmitting(true);
    try {
      await onUpdate({
        id: absence.id,
        type,
        startDate,
        endDate,
        isHalfDay: isSingleDay && isHalfDay,
        substituteEmployeeId: substituteEmployeeId || null,
        note: note.trim() || null,
        adminNote: isAdmin ? adminNote.trim() || null : undefined,
        approveAfterUpdate: isAdmin && approveAfterUpdate,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Änderungen konnten nicht gespeichert werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await saveEdit(false);
  };

  const handleQuickDecision = async (action: 'approve' | 'reject' | 'cancel') => {
    setError(null);
    setSubmitting(true);
    try {
      await onDecide(absence.id, action, isAdmin ? adminNote.trim() || null : undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aktion fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusMeta = STATUS_META[absence.status];
  const typeStyle = ABSENCE_BADGE_STYLES[absence.type];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="absence-detail-modal-title"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 shadow-xs"
              style={{ backgroundColor: owner?.color ?? '#2563eb' }}
            >
              {getInitials(owner?.name ?? '??')}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="absence-detail-modal-title"
                  className="text-base sm:text-lg font-bold text-slate-900 truncate"
                >
                  {owner?.name ?? 'Mitarbeiter'}
                </h2>
                <span
                  className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full ${statusMeta.className}`}
                >
                  {statusMeta.label}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                {ownerTeam && (
                  <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: ownerTeam.color }}
                    />
                    {ownerTeam.name}
                  </span>
                )}
                {owner?.position && <span>· {owner.position}</span>}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {!editing ? (
          <div className="p-6 space-y-5">
            {/* Summary Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                <div className="text-[11px] font-medium text-slate-500 mb-1">Abwesenheitsart</div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${typeStyle.bg} ${typeStyle.text} ${typeStyle.border}`}
                >
                  <span className={`w-2 h-2 rounded-full ${typeStyle.dot}`} />
                  {ABSENCE_TYPE_META[absence.type].label}
                </span>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                <div className="text-[11px] font-medium text-slate-500 mb-1 flex items-center gap-1">
                  <CalendarDays className="w-3.5 h-3.5" />
                  Zeitraum
                </div>
                <div className="text-sm font-bold text-slate-900">
                  {formatDateRangeDe(absence.startDate, absence.endDate)}
                  {absence.isHalfDay && (
                    <span className="text-xs font-medium text-slate-500 ml-1.5">(½ Tag)</span>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                <div className="text-[11px] font-medium text-slate-500 mb-1">Urlaubsabzug</div>
                <div
                  className={`text-sm font-bold ${
                    absence.deductedDays > 0 ? 'text-blue-700' : 'text-emerald-700'
                  }`}
                >
                  {formatDaysDe(absence.deductedDays)}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                <div className="text-[11px] font-medium text-slate-500 mb-1 flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5" />
                  Vertretung
                </div>
                <div className="text-sm font-medium text-slate-900">
                  {substituteEmp?.name ?? 'Keine Vertretung'}
                </div>
              </div>
            </div>

            {(absence.note || absence.adminNote) && (
              <div className="space-y-2">
                {absence.note && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">Notiz: </span>
                    {absence.note}
                  </div>
                )}
                {absence.adminNote && (
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-900">
                    <span className="font-semibold">Admin-Notiz: </span>
                    {absence.adminNote}
                  </div>
                )}
              </div>
            )}

            {/* Conflicts */}
            {conflicts && conflicts.warnings.length > 0 && (
              <ConflictWarningsList
                conflicts={conflicts}
                employees={employees}
                absences={absences}
                settings={settings}
                referenceYear={Number(absence.startDate.slice(0, 4))}
              />
            )}

            {/* History */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <History className="w-3.5 h-3.5" />
                Änderungs- &amp; Antragsverlauf
              </div>
              <ol className="space-y-2 border-l-2 border-slate-200 pl-3.5">
                {historyEvents.map((ev) => (
                  <li key={ev.id} className="text-xs">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-slate-900">{ev.summary}</span>
                      <span className="text-slate-500">
                        · {formatDateTimeDe(ev.timestamp)} · von{' '}
                        <strong className="text-slate-700">{ev.actorName}</strong>
                      </span>
                    </div>
                    {ev.note && <div className="text-slate-600 mt-0.5">Notiz: „{ev.note}“</div>}
                  </li>
                ))}
              </ol>
            </div>

            {error && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            {/* Footer actions (view mode) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                {canCancel && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleQuickDecision('cancel')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Stornieren
                  </button>
                )}
                {owner && (
                  <button
                    type="button"
                    onClick={() => {
                      const subEmp = absence.substituteEmployeeId
                        ? employeeMap.get(absence.substituteEmployeeId)
                        : undefined;
                      const decider = absence.decidedBy
                        ? employeeMap.get(absence.decidedBy)
                        : undefined;
                      const team = owner.teamId
                        ? teams.find((t) => t.id === owner.teamId)
                        : undefined;
                      const html = buildAbsenceVoucherHtml({
                        absence,
                        employee: owner,
                        teamName: team?.name ?? owner.department,
                        organizationName: settings.teamName,
                        substituteName: subEmp?.name ?? null,
                        decidedByName: decider?.name ?? null,
                      });
                      const win = window.open('', '_blank', 'width=860,height=920');
                      if (win) {
                        win.document.open();
                        win.document.write(html);
                        win.document.close();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DDE3EC] bg-white text-xs font-semibold text-[#003B7A] hover:bg-[#EEF4FB] transition cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#004B9B]" />
                    Urlaubsschein / PDF
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setEditing(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] transition cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {!isAdmin && absence.status === 'approved'
                      ? 'Änderung beantragen'
                      : 'Bearbeiten'}
                  </button>
                )}
                {isAdmin && absence.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickDecision('approve')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Freigeben
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickDecision('reject')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      Ablehnen
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Schließen
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Edit Form */
          <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
            {!isAdmin && absence.status === 'approved' && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Dieser Eintrag ist bereits <strong>genehmigt</strong>. Nach dem Speichern wird er
                  automatisch wieder auf <strong>„Ausstehend“</strong> gesetzt und muss erneut vom
                  Admin freigegeben werden.
                </span>
              </div>
            )}

            {!isAdmin && absence.status === 'pending' && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-900 flex items-start gap-2">
                <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>
                  Deine Änderungen werden gespeichert und dem Admin zur Freigabe vorgelegt.
                </span>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Abwesenheitsart
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as AbsenceType)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              >
                {(Object.keys(ABSENCE_TYPE_META) as AbsenceType[]).map((t) => (
                  <option key={t} value={t}>
                    {ABSENCE_TYPE_META[t].label}
                    {ABSENCE_TYPE_META[t].deductsVacation
                      ? ' (zieht Urlaubstage ab)'
                      : ' (kein Abzug)'}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Von</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStartDate(val);
                    if (val > endDate) setEndDate(val);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Bis</label>
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
            </div>

            {isSingleDay && (
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isHalfDay}
                  onChange={(e) => setIsHalfDay(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Halber Tag (0,5 Tage)
              </label>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Vertretung (optional)
              </label>
              <select
                value={substituteEmployeeId}
                onChange={(e) => setSubstituteEmployeeId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              >
                <option value="">Keine Vertretung ausgewählt</option>
                {colleagueOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (
                    {c.teamId ? teamMap.get(c.teamId)?.name ?? c.department : c.department})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Notiz (optional)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="z. B. Zeitraum angepasst, Vertretung abgestimmt"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Admin-Notiz (optional)
                </label>
                <input
                  type="text"
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder="z. B. Rücksprache mit Team erfolgt, angepasst & freigegeben"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
            )}

            {/* Live Calculation Preview */}
            {calculation && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <Calculator className="w-3.5 h-3.5" />
                  Live-Berechnung ({getStateName(settings.defaultState)})
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="text-slate-600">Arbeitstage im Zeitraum:</span>
                  <span className="font-semibold text-slate-900">
                    {formatDaysDe(calculation.workingDays)}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="text-slate-600">Abzug vom Urlaubskonto:</span>
                  <span
                    className={`font-bold ${
                      calculation.deductedVacationDays > 0 ? 'text-blue-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatDaysDe(calculation.deductedVacationDays)}
                  </span>
                </div>
                {calculation.holidayDates.length > 0 && (
                  <div className="text-xs text-violet-700 bg-violet-50 border border-violet-200 rounded-lg px-2.5 py-1.5">
                    Berücksichtigte Feiertage (0 Abzug): {calculation.holidayDates.join(', ')}
                  </div>
                )}
              </div>
            )}

            {/* Live Soft Conflicts */}
            {conflicts && conflicts.warnings.length > 0 && (
              <ConflictWarningsList
                conflicts={conflicts}
                employees={employees}
                absences={absences}
                settings={settings}
                referenceYear={Number(startDate.slice(0, 4))}
                suffixNote="(Hinweis – Speichern bleibt möglich.)"
              />
            )}

            {error && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            {/* Footer actions (edit mode) */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (initialEditMode) {
                    onClose();
                  } else {
                    setError(null);
                    setEditing(false);
                  }
                }}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Abbrechen
              </button>

              {isAdmin && absence.status === 'pending' ? (
                <>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {submitting ? 'Speichere…' : 'Speichern'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => saveEdit(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    {submitting ? 'Speichere…' : 'Speichern & freigeben'}
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#004B9B] text-white text-xs sm:text-sm font-semibold hover:bg-[#003B7A] transition cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {submitting
                    ? 'Speichere…'
                    : !isAdmin && absence.status === 'approved'
                      ? 'Änderung zur Freigabe einreichen'
                      : 'Änderungen speichern'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
