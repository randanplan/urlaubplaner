import { useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, CalendarRange, Check, X } from 'lucide-react';
import { ModalOverlay } from './ModalOverlay';
import { calculateYearEndCarryoverPreview } from '../../shared/carryover';
import type { Absence, Employee, Team, TeamSettings } from '../../shared/types';
import { formatDaysDe } from '../lib/format';

interface CarryoverModalProps {
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  onClose: () => void;
  onApply: (
    fromYear: number,
    toYear: number,
    entries: Array<{ employeeId: string; nextCarryoverDays: number }>,
  ) => Promise<void>;
}

export function CarryoverModal({
  teams,
  employees,
  absences,
  settings,
  onClose,
  onApply,
}: CarryoverModalProps) {
  const currentYear = new Date().getUTCFullYear();
  const [fromYear, setFromYear] = useState(currentYear);
  const [useCap, setUseCap] = useState(false);
  const [maxCap, setMaxCap] = useState(10);
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);

  const preview = useMemo(
    () =>
      calculateYearEndCarryoverPreview(
        employees,
        absences,
        fromYear,
        settings,
        useCap ? maxCap : null,
      ),
    [employees, absences, fromYear, settings, useCap, maxCap],
  );

  const toYear = fromYear + 1;

  const getEffectiveValue = (empId: string, suggested: number): number => {
    const val = overrides[empId];
    return val !== undefined ? val : suggested;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const entries = preview.map((item) => ({
        employeeId: item.employeeId,
        nextCarryoverDays: getEffectiveValue(item.employeeId, item.suggestedCarryoverDays),
      }));
      await onApply(fromYear, toYear, entries);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Übertrag konnte nicht gespeichert werden.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalOverlay
      onClose={onClose}
      labelledBy="carryover-modal-title"
      backdropClassName="bg-slate-900/50"
      panelClassName="w-full max-w-2xl bg-white rounded-2xl border border-[#DDE3EC] shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
    >
        {/* Header */}
        <div className="bg-[#003B7A] text-white px-5 py-4 flex items-center justify-between border-b-2 border-[#FBBA00] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <CalendarRange className="w-5 h-5 text-[#FBBA00] shrink-0" />
            <div className="min-w-0">
              <h3 id="carryover-modal-title" className="text-sm font-bold truncate">
                Jahreswechsel-Assistent (Resturlaub-Übertrag)
              </h3>
              <p className="text-[11px] text-blue-100/80 truncate">
                Berechnet offenen Resturlaub aus {fromYear} und überträgt ihn als Übertrag für {toYear}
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-[#F4F6F9] border border-[#DDE3EC] p-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Abschlussjahr → Zieljahr
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={fromYear}
                  onChange={(e) => {
                    setFromYear(Number(e.target.value));
                    setOverrides({});
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <ArrowRight className="w-4 h-4 text-slate-400" />
                <span className="text-xs font-bold text-[#003B7A]">{toYear}</span>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useCap}
                  onChange={(e) => {
                    setUseCap(e.target.checked);
                    setOverrides({});
                  }}
                  className="rounded border-slate-300 text-[#004B9B]"
                />
                Maximalen Übertrag begrenzen
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="40"
                  step="0.5"
                  disabled={!useCap}
                  value={maxCap}
                  onChange={(e) => {
                    setMaxCap(Number(e.target.value));
                    setOverrides({});
                  }}
                  className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-40"
                />
                <span className="text-xs text-slate-600">Tage Obergrenze</span>
              </div>
            </div>
          </div>

          {/* Preview Table */}
          <div className="overflow-x-auto rounded-xl border border-[#DDE3EC]">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wide">
                <tr>
                  <th className="text-left px-3.5 py-2.5 font-semibold">Mitarbeiter</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Alt-Übertrag</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Rest {fromYear}</th>
                  <th className="text-right px-3.5 py-2.5 font-semibold">
                    Neuer Übertrag {toYear}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.map((item) => {
                  const effective = getEffectiveValue(item.employeeId, item.suggestedCarryoverDays);
                  return (
                    <tr key={item.employeeId} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-900">{item.employeeName}</div>
                        {item.teamId && teamMap.get(item.teamId) && (
                          <div className="text-[11px] text-slate-500">
                            {teamMap.get(item.teamId)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-500">
                        {formatDaysDe(item.currentCarryoverDays)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium text-slate-800">
                        {formatDaysDe(item.remainingDays)}
                        {item.wasCapped && (
                          <span className="ml-1 text-[10px] font-semibold text-amber-700">
                            (gekappt)
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          max="60"
                          step="0.5"
                          value={effective}
                          onChange={(e) =>
                            setOverrides((prev) => ({
                              ...prev,
                              [item.employeeId]: Math.max(0, Number(e.target.value)),
                            }))
                          }
                          className="w-20 text-right rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-[#003B7A]"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <span className="text-[11px] text-slate-500">
              Alle Änderungen werden gesammelt im Audit-Log protokolliert.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={submitting || preview.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] transition cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                {submitting ? 'Übertrage…' : `Übertrag für ${preview.length} MA anwenden`}
              </button>
            </div>
          </div>
        </form>
    </ModalOverlay>
  );
}
