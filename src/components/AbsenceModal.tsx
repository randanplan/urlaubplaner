import { useId, useMemo, useState, type FormEvent } from 'react';
import { Calculator, X } from 'lucide-react';
import { ConflictWarningsList } from './ConflictWarningsList';
import { ModalOverlay } from './ModalOverlay';
import { calculateAbsenceDays, evaluateConflicts } from '../../shared/holidays';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type AbsenceType,
  type Employee,
  type Team,
  type TeamSettings,
} from '../../shared/types';
import type { CreateAbsenceInput } from '../lib/apiClient';
import { formatDaysDe, getStateName } from '../lib/format';

interface AbsenceModalProps {
  currentUser: Employee;
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  prefillDate?: string;
  onClose: () => void;
  onSubmit: (input: CreateAbsenceInput) => Promise<void>;
}

export function AbsenceModal({
  currentUser,
  teams,
  employees,
  absences,
  settings,
  prefillDate,
  onClose,
  onSubmit,
}: AbsenceModalProps) {
  const defaultDate = prefillDate || new Date().toISOString().slice(0, 10);
  const [employeeId, setEmployeeId] = useState(currentUser.id);
  const [type, setType] = useState<AbsenceType>('vacation');
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [substituteEmployeeId, setSubstituteEmployeeId] = useState<string>('');
  const [note, setNote] = useState('');
  const [autoApprove, setAutoApprove] = useState(currentUser.role === 'admin');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === employeeId) ?? currentUser,
    [employees, employeeId, currentUser],
  );

  const isSingleDay = startDate === endDate;

  const calculation = useMemo(() => {
    if (!startDate || !endDate || startDate > endDate) {
      return null;
    }
    return calculateAbsenceDays({
      startDate,
      endDate,
      type,
      workingDays: selectedEmployee.workingDays,
      state: settings.defaultState,
      isHalfDay: isSingleDay && isHalfDay,
      halfDayChristmasEve: settings.halfDayChristmasEve,
      halfDayNewYearsEve: settings.halfDayNewYearsEve,
    });
  }, [startDate, endDate, type, selectedEmployee.workingDays, settings, isSingleDay, isHalfDay]);

  const conflicts = useMemo(() => {
    if (!startDate || !endDate || startDate > endDate) return null;
    const empTeam = selectedEmployee.teamId ? teamMap.get(selectedEmployee.teamId) : undefined;
    const conflictEmployees = empTeam
      ? employees.filter((e) => e.teamId === empTeam.id)
      : employees;
    const conflictSettings = empTeam
      ? { ...settings, minPresentEmployees: empTeam.minPresentEmployees }
      : settings;
    return evaluateConflicts(
      {
        employeeId,
        type,
        startDate,
        endDate,
        substituteEmployeeId: substituteEmployeeId || null,
      },
      conflictEmployees,
      absences,
      conflictSettings,
    );
  }, [
    employeeId,
    selectedEmployee.teamId,
    teamMap,
    type,
    startDate,
    endDate,
    substituteEmployeeId,
    employees,
    absences,
    settings,
  ]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!startDate || !endDate || startDate > endDate) {
      setError('Das Enddatum darf nicht vor dem Startdatum liegen.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        employeeId,
        type,
        startDate,
        endDate,
        isHalfDay: isSingleDay && isHalfDay,
        substituteEmployeeId: substituteEmployeeId || null,
        note: note.trim() || null,
        autoApprove: currentUser.role === 'admin' && autoApprove,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eintrag konnte nicht gespeichert werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const colleagueOptions = employees.filter((e) => e.isActive && e.id !== employeeId);
  const titleId = useId();
  const employeeFieldId = useId();
  const typeFieldId = useId();
  const startDateFieldId = useId();
  const endDateFieldId = useId();
  const substituteFieldId = useId();
  const noteFieldId = useId();

  return (
    <ModalOverlay
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="bg-slate-900/40"
      panelClassName="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto"
    >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 id={titleId} className="text-lg font-bold text-slate-900">
            Abwesenheit eintragen
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {currentUser.role === 'admin' && (
            <div>
              <label
                htmlFor={employeeFieldId}
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Mitarbeiter
              </label>
              <select
                id={employeeFieldId}
                data-autofocus
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              >
                {employees
                  .filter((e) => e.isActive)
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.teamId ? teamMap.get(emp.teamId)?.name ?? emp.department : emp.department})
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor={typeFieldId}
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Abwesenheitsart
            </label>
            <select
              id={typeFieldId}
              data-autofocus={currentUser.role !== 'admin' ? true : undefined}
              value={type}
              onChange={(e) => setType(e.target.value as AbsenceType)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            >
              {(Object.keys(ABSENCE_TYPE_META) as AbsenceType[]).map((t) => (
                <option key={t} value={t}>
                  {ABSENCE_TYPE_META[t].label}
                  {ABSENCE_TYPE_META[t].deductsVacation ? ' (zieht Urlaubstage ab)' : ' (kein Abzug)'}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor={startDateFieldId}
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Von
              </label>
              <input
                id={startDateFieldId}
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
              <label
                htmlFor={endDateFieldId}
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Bis
              </label>
              <input
                id={endDateFieldId}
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
            <label
              htmlFor={substituteFieldId}
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Vertretung (optional)
            </label>
            <select
              id={substituteFieldId}
              value={substituteEmployeeId}
              onChange={(e) => setSubstituteEmployeeId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            >
              <option value="">Keine Vertretung ausgewählt</option>
              {colleagueOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.teamId ? teamMap.get(c.teamId)?.name ?? c.department : c.department})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={noteFieldId}
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Notiz (optional)
            </label>
            <input
              id={noteFieldId}
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="z. B. Sommerurlaub, AU folgt, Rücksprache mit Team"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>

          {currentUser.role === 'admin' && (
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoApprove}
                onChange={(e) => setAutoApprove(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              Direkt als <strong>genehmigt</strong> speichern
            </label>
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
                  Berücksichtigte Feiertage (0 Abzug):{' '}
                  {calculation.holidayDates.join(', ')}
                </div>
              )}
            </div>
          )}

          {/* Soft Conflict Warnings */}
          {conflicts && conflicts.warnings.length > 0 && (
            <ConflictWarningsList
              conflicts={conflicts}
              employees={employees}
              absences={absences}
              settings={settings}
              referenceYear={Number(startDate.slice(0, 4))}
              suffixNote="(Hinweis – Antrag bleibt möglich.)"
            />
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-[#004B9B] text-white text-sm font-semibold hover:bg-[#003B7A] transition cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Speichere…' : 'Speichern'}
            </button>
          </div>
        </form>
    </ModalOverlay>
  );
}
