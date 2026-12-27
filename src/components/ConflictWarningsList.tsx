import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CalendarDays,
  Clock,
  Info,
  Mail,
  X,
} from 'lucide-react';
import { calculateVacationBalance } from '../../shared/holidays';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type ConflictCheckResult,
  type Employee,
  type TeamSettings,
} from '../../shared/types';
import {
  ABSENCE_BADGE_STYLES,
  STATUS_META,
  formatDateDe,
  formatDateRangeDe,
  formatDaysDe,
  formatWorkingDaysCompact,
  getInitials,
} from '../lib/format';

interface ConflictWarningsListProps {
  conflicts: ConflictCheckResult;
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  referenceYear: number;
  suffixNote?: string;
}

export function ConflictWarningsList({
  conflicts,
  employees,
  absences,
  settings,
  referenceYear,
  suffixNote,
}: ConflictWarningsListProps) {
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);
  const [showMinStaffDetails, setShowMinStaffDetails] = useState(false);

  const employeeMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees],
  );

  useEffect(() => {
    if (!selectedEmployeeId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedEmployeeId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedEmployeeId]);

  const selectedEmployee = selectedEmployeeId
    ? employeeMap.get(selectedEmployeeId) ?? null
    : null;

  const selectedBalance = useMemo(() => {
    if (!selectedEmployee) return null;
    return calculateVacationBalance(selectedEmployee, absences, referenceYear, settings);
  }, [selectedEmployee, absences, referenceYear, settings]);

  const selectedOverlaps = useMemo(() => {
    if (!selectedEmployee) return [];
    const seen = new Set<string>();
    return [...conflicts.substituteConflicts, ...conflicts.overlappingAbsences].filter((a) => {
      if (a.employeeId !== selectedEmployee.id || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
  }, [selectedEmployee, conflicts]);

  const selectedOtherAbsences = useMemo(() => {
    if (!selectedEmployee) return [];
    const overlapIds = new Set(selectedOverlaps.map((a) => a.id));
    const yearStart = `${referenceYear}-01-01`;
    const yearEnd = `${referenceYear}-12-31`;
    return absences
      .filter(
        (a) =>
          a.employeeId === selectedEmployee.id &&
          !overlapIds.has(a.id) &&
          (a.status === 'approved' || a.status === 'pending') &&
          a.endDate >= yearStart &&
          a.startDate <= yearEnd,
      )
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [selectedEmployee, selectedOverlaps, absences, referenceYear]);

  if (conflicts.warnings.length === 0) return null;

  return (
    <>
      <div className="space-y-1.5">
        {conflicts.warnings.map((w, idx) => {
          const relatedEmployees = (w.relatedEmployeeIds ?? [])
            .map((id) => employeeMap.get(id))
            .filter((e): e is Employee => Boolean(e));

          const singleEmp = relatedEmployees.length === 1 ? relatedEmployees[0] : null;
          const isMinStaffing = w.code === 'min_staffing';
          const isWarning = w.severity === 'warning';

          const boxClass = isWarning
            ? 'bg-amber-50 border-amber-200 text-amber-900'
            : 'bg-sky-50 border-sky-200 text-sky-900';

          return (
            <div
              key={idx}
              className={`rounded-lg border text-xs px-2.5 py-2 ${boxClass} ${
                singleEmp ? 'cursor-pointer hover:brightness-[0.98] transition' : ''
              }`}
              onClick={singleEmp ? () => setSelectedEmployeeId(singleEmp.id) : undefined}
            >
              <div className="flex items-start gap-2">
                {isWarning ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                ) : (
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-600" />
                )}

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="leading-relaxed">
                    <span>{w.message}</span>
                    {suffixNote && <span className="opacity-75 ml-1">{suffixNote}</span>}
                  </div>

                  {relatedEmployees.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {relatedEmployees.map((emp) => (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEmployeeId(emp.id);
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-full bg-white/95 hover:bg-white px-2 py-0.5 font-semibold border shadow-2xs transition cursor-pointer ${
                            isWarning
                              ? 'border-amber-300 text-amber-950'
                              : 'border-sky-300 text-sky-950'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: emp.color }}
                          />
                          <span>{emp.name}</span>
                          <span className="text-[10px] font-normal opacity-75">Info anzeigen</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {isMinStaffing && conflicts.minPresentViolationDays.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowMinStaffDetails((v) => !v)}
                        className="font-semibold underline decoration-amber-400 underline-offset-2 hover:text-amber-950 cursor-pointer"
                      >
                        {showMinStaffDetails
                          ? 'Details ausblenden'
                          : 'Betroffene Tage & abwesende Kollegen anzeigen'}
                      </button>

                      {showMinStaffDetails && (
                        <div className="mt-2 space-y-1.5">
                          {conflicts.minPresentViolationDays.map((day) => {
                            const absentOnDay = employees.filter(
                              (e) =>
                                e.isActive &&
                                conflicts.overlappingAbsences.some(
                                  (a) =>
                                    a.employeeId === e.id &&
                                    a.startDate <= day.date &&
                                    day.date <= a.endDate,
                                ),
                            );
                            return (
                              <div
                                key={day.date}
                                className="rounded-md bg-white/80 border border-amber-200 px-2 py-1.5 flex flex-wrap items-center gap-1.5"
                              >
                                <span className="font-semibold text-amber-950">
                                  {formatDateDe(day.date)}
                                </span>
                                <span className="text-amber-800">
                                  ({day.presentCount}/{day.required} anwesend)
                                </span>
                                {absentOnDay.map((emp) => (
                                  <button
                                    key={emp.id}
                                    type="button"
                                    onClick={() => setSelectedEmployeeId(emp.id)}
                                    className="inline-flex items-center gap-1 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-300 px-2 py-0.5 font-medium text-amber-950 cursor-pointer"
                                  >
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: emp.color }}
                                    />
                                    {emp.name}
                                  </button>
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Employee Info Modal (z-[60] so it renders cleanly above AbsenceModal at z-50) */}
      {selectedEmployee && selectedBalance && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4"
          onClick={() => setSelectedEmployeeId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="employee-info-modal-title"
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 shadow-xs"
                  style={{ backgroundColor: selectedEmployee.color }}
                >
                  {getInitials(selectedEmployee.name)}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      id="employee-info-modal-title"
                      className="text-base font-bold text-slate-900 truncate"
                    >
                      {selectedEmployee.name}
                    </h3>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        selectedEmployee.role === 'admin'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {selectedEmployee.role === 'admin' ? 'Admin' : 'Mitarbeiter'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 truncate mt-0.5">
                    {selectedEmployee.position} · {selectedEmployee.department}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmployeeId(null)}
                aria-label="Schließen"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Contact & Work Schedule */}
              <div className="space-y-2 text-xs text-slate-700 bg-slate-50 rounded-xl border border-slate-200 p-3.5">
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{selectedEmployee.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{formatWorkingDaysCompact(selectedEmployee.workingDays)}</span>
                </div>
              </div>

              {/* Vacation Balance */}
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  <Clock className="w-3.5 h-3.5" />
                  Urlaubskonto {referenceYear}
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 p-2.5">
                    <div className="text-slate-500">Gesamtanspruch</div>
                    <div className="font-bold text-slate-900 text-sm mt-0.5">
                      {formatDaysDe(selectedBalance.totalAllowance)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {selectedBalance.annualAllowance} + {selectedBalance.carryoverDays} Rest
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5">
                    <div className="text-emerald-800">Verbleibend</div>
                    <div className="font-bold text-emerald-700 text-sm mt-0.5">
                      {formatDaysDe(selectedBalance.remainingDays)}
                    </div>
                    <div className="text-[11px] text-emerald-800/80">
                      {selectedBalance.usedDays} gen. · {selectedBalance.pendingDays} offen
                    </div>
                  </div>
                </div>
              </div>

              {/* Overlapping Absences */}
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  <CalendarDays className="w-3.5 h-3.5" />
                  Überschneidende Abwesenheit(en)
                </div>
                {selectedOverlaps.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Keine direkte Überschneidung für diesen Antrag.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedOverlaps.map((a) => {
                      const typeStyle = ABSENCE_BADGE_STYLES[a.type];
                      const statusMeta = STATUS_META[a.status];
                      const sub = a.substituteEmployeeId
                        ? employeeMap.get(a.substituteEmployeeId)
                        : null;
                      return (
                        <div
                          key={a.id}
                          className="rounded-xl border border-slate-200 p-3 space-y-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-medium ${typeStyle.bg} ${typeStyle.text} ${typeStyle.border}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${typeStyle.dot}`} />
                              {ABSENCE_TYPE_META[a.type].label}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full font-medium ${statusMeta.className}`}>
                              {statusMeta.label}
                            </span>
                          </div>
                          <div className="font-semibold text-slate-900">
                            {formatDateRangeDe(a.startDate, a.endDate)}
                            {a.isHalfDay ? ' (½ Tag)' : ''} · {formatDaysDe(a.deductedDays)}
                          </div>
                          {sub && (
                            <div className="text-slate-600">
                              Vertretung: <strong className="text-slate-800">{sub.name}</strong>
                            </div>
                          )}
                          {a.note && <div className="text-slate-600">Notiz: „{a.note}“</div>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Other Absences in referenceYear */}
              {selectedOtherAbsences.length > 0 && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Weitere Abwesenheiten {referenceYear} ({selectedOtherAbsences.length})
                  </div>
                  <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {selectedOtherAbsences.map((a) => {
                      const typeStyle = ABSENCE_BADGE_STYLES[a.type];
                      const statusMeta = STATUS_META[a.status];
                      return (
                        <li
                          key={a.id}
                          className="flex items-center justify-between gap-2 text-xs rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-slate-800">
                              {formatDateRangeDe(a.startDate, a.endDate)}
                            </span>
                            <span className={`ml-1.5 ${typeStyle.text}`}>
                              ({ABSENCE_TYPE_META[a.type].shortLabel})
                            </span>
                          </div>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedEmployeeId(null)}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition cursor-pointer"
                >
                  Schließen
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
